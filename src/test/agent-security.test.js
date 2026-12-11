import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { limits, openAgentBudget } from '../agent/limits.js';
import { runAgent } from '../agent/openai.js';

test('Agent budgets survive reopening and enforce catalog and global quotas', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'aygift-budget-'));
  const storage = join(folder, 'usage.sqlite');
  let budget;
  const day = new Date('2026-01-01T22:00:00Z');
  try {
    budget = await openAgentBudget(storage);
    for (let count = 0; count < limits.dailyPerCatalog; count++) assert(await budget.reserve('catalog-1', day));
    await budget.close();
    budget = await openAgentBudget(storage);
    assert.equal(await budget.reserve('catalog-1', day), false);
    for (let count = 0; count < limits.dailyGlobal - limits.dailyPerCatalog; count++) {
      assert(await budget.reserve('additional-' + count, day));
    }
    assert.equal(await budget.reserve('different-catalog', day), false);
    assert(await budget.reserve('catalog-1', new Date('2026-01-02T00:00:00Z')));
  } finally {
    await budget?.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test('Agent limits provider calls and masks secrets while preserving approved tool boundaries', async t => {
  t.mock.method(console, 'info', () => {});
  const key = 'fixture-private-key';
  const requests = [];
  const options = {
    key, model: 'gpt-6-luna',
    catalog: { Category: { findAll: async () => [{ id: 1, name: key }] }, Item: { findAll: async () => [] } },
    message: 'Find an item',
    progress() {}
  };
  await assert.rejects(runAgent({ ...options, request: async (_url, init) => {
    requests.push(JSON.parse(init.body));
    return Response.json({ status: 'completed', output: [
      { type: 'function_call', name: 'unsupported_tool', call_id: 'call_' + requests.length, arguments: '{}' }
    ] });
  } }), /round limit/);
  assert.equal(requests.length, limits.rounds);
  assert.equal(requests.reduce((sum, body) => sum + (body.max_tool_calls || 0), 0), limits.webSearches);
  assert(requests.every(body => Boolean(body.max_tool_calls) === body.tools.some(tool => tool.type === 'web_search')));
  assert(requests.every(body => body.max_output_tokens === limits.outputTokens));
  assert.doesNotMatch(JSON.stringify(requests), new RegExp(key));

  const reply = await runAgent({ ...options, request: async () => Response.json({
    status: 'completed', output: [{ type: 'message', content: [{
      type: 'output_text', text: 'Result: ' + key, annotations: [
        { type: 'url_citation', url: 'https://shop.example/item?access_token=credential', title: 'Private' },
        { type: 'url_citation', url: 'https://shop.example/item', title: key }
      ]
    }] }]
  }) });
  assert.equal(reply.text, 'Result: [masqué]');
  assert.deepEqual(reply.sources, [['https://shop.example/item', '[masqué]']]);
});
