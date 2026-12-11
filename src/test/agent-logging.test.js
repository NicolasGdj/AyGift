import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runAgent } from '../agent/openai.js';

const searchArguments = query => JSON.stringify({
  query, category_id: null, price_min: null, price_max: null, owned: null, sort: 'recent', offset: 0
});

function useEnvironment(t, value) {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = value;
  t.after(() => {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  });
}

test('Agent logs exchanges, usage, and failures without recording private payloads', async t => {
  useEnvironment(t, 'production');
  const entries = [];
  t.mock.method(console, 'info', (_prefix, line) => entries.push(JSON.parse(line)));
  const payloads = t.mock.method(console, 'log', () => {});
  const options = {
    key: 'secret-api-key',
    model: 'gpt-6-luna',
    catalog: {
      Category: { findAll: async () => [{ id: 1, name: 'private-category' }] },
      Item: { findAll: async () => [{ id: 1, name: 'private-item' }] }
    },
    message: 'private-message',
    draft: [],
    progress() {},
    propose() {}
  };
  const responses = [
    Response.json({
      status: 'completed',
      usage: { input_tokens: 120, output_tokens: 40, input_tokens_details: { cached_tokens: 20 } },
      output: [
        { type: 'web_search_call', results: [] },
        { type: 'function_call', name: 'search_catalog', call_id: 'call_1', arguments: searchArguments('private-query') }
      ]
    }),
    Response.json({
      status: 'completed',
      usage: { input_tokens: 170, output_tokens: 20, output_tokens_details: { reasoning_tokens: 5 } },
      output: [{ type: 'message', content: [{ type: 'output_text', text: 'private-reply' }] }]
    })
  ];
  assert.equal((await runAgent({ ...options, request: async () => responses.shift() })).text, 'private-reply');
  assert.deepEqual(entries.map(entry => entry.event), [
    'openai.request', 'openai.response', 'tool.result', 'openai.request', 'openai.response', 'turn.finished'
  ]);
  assert.equal(new Set(entries.map(entry => entry.exchangeId)).size, 1);
  assert.equal(entries[2].name, 'search_catalog');
  assert.equal(entries[2].count, 1);
  assert.equal(entries.at(-1).webSearches, 1);
  assert.deepEqual(entries.at(-1).tokens, { input: 290, cached: 20, output: 60, reasoning: 5 });

  await assert.rejects(runAgent({ ...options, request: async () => new Response('private-error', { status: 429 }) }), /429/);
  assert.equal(entries.at(-2).httpStatus, 429);
  assert.equal(entries.at(-1).status, 'failed');
  assert.equal(entries.at(-1).tokens, null);
  assert.doesNotMatch(JSON.stringify(entries), /secret-api-key|private-/);
  assert.equal(payloads.mock.callCount(), 0);
});

test('Agent prints the OpenAI requests and responses with secrets redacted in development', async t => {
  useEnvironment(t, 'development');
  t.mock.method(console, 'info', () => {});
  const output = t.mock.method(console, 'log', () => {});
  const key = 'secret-api-key';
  const requests = [];
  const firstResponse = {
      status: 'completed',
      output: [
        { type: 'reasoning', id: 'rs_123', encrypted_content: 'encrypted-private-reasoning' },
        { type: 'function_call', name: 'search_catalog', call_id: 'call_1', arguments: searchArguments('test book') },
        { type: 'web_search_call', id: 'ws_1', status: 'completed', results: [{ snippet: 'large result '.repeat(4000) }] }
      ]
  };
  const progress = [];
  const responses = [
    new Response([
      { type: 'response.web_search_call.searching' },
      { type: 'response.completed', response: firstResponse }
    ].map(event => `data: ${JSON.stringify(event)}\r\n\r\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } }),
    Response.json({
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: 'I found a book.' }] }]
    }),
    Response.json({ error: { code: 'rate_limit_exceeded', message: `Too many requests for ${key}` } }, { status: 429 })
  ];
  const options = {
    key,
    model: 'gpt-6-luna',
    allowTrace: true,
    catalog: {
      Category: { findAll: async () => [{ id: 1, name: 'Books' }] },
      Item: { findAll: async () => [{ id: 1, name: 'Test book' }] }
    },
    message: 'Find my book.',
    draft: [],
    progress: status => progress.push(status),
    propose() {},
    request: async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return responses.shift();
    }
  };
  await runAgent(options);
  await assert.rejects(runAgent(options), /429/);

  const blocks = output.mock.calls.map(({ arguments: args }) => ({
    header: args.slice(0, -1).join(' '),
    payload: JSON.parse(args.at(-1))
  }));
  assert.equal(blocks.length, 6);
  assert.match(blocks[0].header, /Envoyé à OpenAI/);
  assert.match(blocks[1].header, /Reçu d’OpenAI/);
  assert.match(blocks[0].header, /appel 1/);
  assert.match(blocks[2].header, /appel 2/);
  assert.match(blocks[5].header, /HTTP 429/i);
  assert.deepEqual(blocks[0].payload, requests[0]);
  assert.deepEqual(blocks[1].payload.output[1], requests[1].input[3]);
  assert.equal(requests[1].input[4].id, 'ws_1');
  assert.equal(requests[1].input[4].results, undefined);
  assert.deepEqual(blocks[2].payload.input.at(-1), requests[1].input.at(-1));
  assert.match(blocks[2].payload.input.at(-1).output, /Test book/);
  assert.equal(blocks[3].payload.output[0].content[0].text, 'I found a book.');
  assert.equal(blocks[5].payload.error.code, 'rate_limit_exceeded');
  assert.match(blocks[5].payload.error.message, /Too many requests/);
  assert.deepEqual(progress, [
    'Recherche de produits sur le Web…', 'Recherche d’articles · « test book »', 'Résultats de la recherche · « Test book »'
  ]);
  assert.doesNotMatch(JSON.stringify(blocks), /secret-api-key|encrypted-private-reasoning/);
});
