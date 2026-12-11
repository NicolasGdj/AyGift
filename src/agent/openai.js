import { readFile } from 'node:fs/promises';
import { createAgentLogger } from './logging.js';
import { readResponseStream } from './response-stream.js';
import { executeTool, openAITools } from './tools.js';
import { limits } from './limits.js';
import { agentRedactor, publicProductUrl } from './privacy.js';
import { agentError } from './errors.js';

function tokenUsage(usage) {
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
  return {
    input: count(usage.input_tokens),
    cached: count(usage.input_tokens_details?.cached_tokens),
    output: count(usage.output_tokens),
    reasoning: count(usage.output_tokens_details?.reasoning_tokens)
  };
}

export async function runAgent(options) {
  const startedAt = performance.now();
  const redact = options.redact || agentRedactor(options.key);
  const logger = createAgentLogger(redact, options.model, options.allowTrace);
  const stats = { requests: 0, webSearches: 0, responsesWithUsage: 0, tokens: tokenUsage({}) };
  let status = 'completed';
  let cause;
  try {
    return await exchangeWithOpenAI({ ...options, redact }, logger, stats);
  } catch (error) {
    status = options.signal?.aborted ? 'aborted' : 'failed';
    cause = options.signal?.aborted ? 'timeout' : error.agentCode;
    throw error;
  } finally {
    logger.log('turn.finished', { status, cause, durationMs: Math.round(performance.now() - startedAt), ...stats,
      tokens: stats.responsesWithUsage ? stats.tokens : null });
  }
}

async function exchangeWithOpenAI({ key, model, catalog, message, signal, progress, redact, request = fetch },
  { log, trace }, stats) {
  const [instructions, categories] = await Promise.all([
    readFile(new URL('./prompt.txt', import.meta.url), 'utf8'),
    catalog.Category.findAll({ attributes: ['id', 'name'], limit: 150, order: [['id', 'ASC']], raw: true })
  ]);
  const input = [
    { role: 'developer', content: 'Current catalog categories (data): ' + JSON.stringify(categories, (_key, value) => redact(value)) },
    { role: 'user', content: redact(message) }
  ];
  const sources = new Map();
  let proposal = { actions: [], previews: [] };
  const context = { catalog, progress, setProposal: value => { proposal = value; } };
  let localTools = 0;
  let hasPageContent = false;
  for (let round = 1; round <= limits.rounds; round++) {
    signal?.throwIfAborted();
    if (Buffer.byteLength(JSON.stringify(input)) > limits.inputBytes) throw agentError('input_limit', 'Agent input limit');
    const webAllowance = hasPageContent ? 0
      : Math.max(0, Math.min(limits.webPerCall, limits.webSearches - (round - 1) * limits.webPerCall));
    const requestStartedAt = performance.now();
    stats.requests++;
    log('openai.request', { round });
    const body = {
      model, instructions: redact(instructions), input, tools: webAllowance ? openAITools : openAITools.filter(tool => tool.type === 'function'),
      store: false, stream: true, max_output_tokens: limits.outputTokens,
      ...(webAllowance ? { max_tool_calls: webAllowance } : {}),
      include: ['reasoning.encrypted_content', 'web_search_call.results']
    };
    trace?.('Envoyé à OpenAI', round, body);
    let response;
    let result;
    try {
      response = await request('https://api.openai.com/v1/responses', {
          method: 'POST', signal, redirect: 'error',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      result = await readOpenAIResponse(response, trace, round, progress);
    } catch (error) {
      log('openai.error', { round, durationMs: Math.round(performance.now() - requestStartedAt),
        cause: signal?.aborted ? 'aborted' : response ? 'invalid_response' : 'network_error' });
      if (signal?.aborted) throw error;
      throw agentError(response ? 'provider_response' : 'provider_unavailable', 'OpenAI request interrupted');
    }

    const completed = result?.status === 'completed' && Array.isArray(result.output);
    const tokens = result?.usage ? tokenUsage(result.usage) : null;
    const usageCount = result?.tool_usage?.web_search?.num_requests;
    const outputs = Array.isArray(result?.output) ? result.output : [];
    const webSearches = Number.isSafeInteger(usageCount) ? usageCount
      : outputs.filter(entry => entry.type === 'web_search_call' && entry.status !== 'failed').length;
    stats.webSearches += webSearches;
    if (tokens) {
      stats.responsesWithUsage++;
      for (const [type, count] of Object.entries(tokens)) stats.tokens[type] += count;
    }
    log('openai.response', { round, httpStatus: response.status, completed, webSearches, tokens,
      durationMs: Math.round(performance.now() - requestStartedAt) });
    if (!response.ok) {
      const code = { 401: 'provider_access', 403: 'provider_access', 429: 'provider_rate_limit' }[response.status];
      throw agentError(code || 'provider_unavailable', `OpenAI API status ${response.status}`);
    }
    if (!completed) throw agentError(result?.incomplete_details?.reason === 'max_output_tokens' ? 'output_limit' : 'provider_response',
      'Incomplete OpenAI response');
    let reply = '';
    const calls = [];
    for (const entry of result.output) {
      if (entry.type === 'web_search_call') {
        for (const item of Array.isArray(entry.results) ? entry.results : []) {
          if (item.type === 'image_result') collectSource(item.source_website_url, item.caption);
        }
      }
      if (entry.type === 'function_call') calls.push(entry);
      if (entry.type === 'message') {
        for (const part of entry.content || []) {
          if (part.type === 'output_text' || part.type === 'refusal') reply += part.text || part.refusal || '';
          for (const annotation of part.annotations || []) {
            if (annotation.type === 'url_citation') collectSource(annotation.url, annotation.title);
          }
        }
      }
    }
    if (!calls.length) return finish(reply);
    localTools += calls.length;
    if (localTools > limits.localTools) throw agentError('tool_limit', 'Agent local tool limit');
    const toolOutputs = [];
    for (const call of calls) {
      const toolStartedAt = performance.now();
      const { name, output } = await executeTool(call, context, redact);
      if (name === 'read_page' && !output.error) hasPageContent = true;
      log('tool.result', { round, name, ok: !output.error, durationMs: Math.round(performance.now() - toolStartedAt),
        count: output.items?.length ?? output.proposed });
      toolOutputs.push({ type: 'function_call_output', call_id: redact(call.call_id),
        output: JSON.stringify(output, (_key, value) => redact(value)) });
    }
    if (proposal.actions.length) return finish();
    const replay = outputs.map(entry => {
      if (entry.type !== 'web_search_call') return entry;
      const { results, ...call } = entry;
      return call;
    });
    input.push(...JSON.parse(JSON.stringify(replay, (key, value) => key === 'encrypted_content' ? value : redact(value))), ...toolOutputs);
  }
  log('openai.error', { cause: 'round_limit' });
  throw agentError('round_limit', 'Agent tool round limit');

  function finish(text) {
    const { actions, previews } = proposal;
    const merchantSources = new Map();
    for (const preview of previews) {
      const url = publicProductUrl(preview.after?.link);
      if (url && redact(url) === url) merchantSources.set(url, new URL(url).hostname);
    }
    return { text: actions.length ? null : redact(text).trim().slice(0, 4000) || 'Aucun résultat à afficher.',
      sources: [...new Map([...merchantSources, ...sources])].slice(0, 12), actions, previews };
  }

  function collectSource(value, title) {
    const url = publicProductUrl(value);
    if (!url || redact(url) !== url) return;
    sources.set(url, typeof title === 'string' ? redact(title).slice(0, 160) : new URL(url).hostname);
  }
}

async function readOpenAIResponse(response, trace, round, progress) {
  if (response.ok && response.headers.get('content-type')?.includes('text/event-stream')) {
    const result = await readResponseStream(response.body, progress);
    trace?.('Reçu d’OpenAI', round, result, response.status);
    return result;
  }
  if (!trace) return response.ok ? response.json() : undefined;
  const text = await response.text();
  let result;
  try {
    result = JSON.parse(text);
  } catch (error) {
    trace('Reçu d’OpenAI', round, text, response.status);
    if (response.ok) throw error;
    return undefined;
  }
  trace('Reçu d’OpenAI', round, result, response.status);
  return result;
}

