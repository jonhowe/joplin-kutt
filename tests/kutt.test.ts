import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { KuttClient, KuttError } from '../src/services/kutt';

const origin = 'https://kutt.example.test';
const apiKey = 'private-key';
const target = 'https://notes.example.test/shares/abc';
const link = { id: 'uuid', address: 'abc', target, link: `${origin}/abc` };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test('Kutt create distinguishes a new link from a reuse hit', async () => {
  for (const status of [201, 200]) {
    const reuse = status === 200;
    const client = new KuttClient({ origin, apiKey, fetchImpl: async (url, request) => {
      assert.equal(url, `${origin}/api/v2/links`);
      assert.equal(request.method, 'POST');
      const headers = new Headers(request.headers);
      assert.equal(headers.get('X-API-KEY'), apiKey);
      assert.equal(headers.get('Accept'), 'application/json');
      assert.equal(request.redirect, 'error');
      assert.deepEqual(JSON.parse(request.body as string), reuse ? { target, reuse: true }
        : { target, customurl: 'abc', domain: 'go.example.test' });
      return json(link, status);
    } });
    assert.deepEqual(await client.create(target, reuse ? { reuse } : { reuse, customurl: 'abc', domain: 'go.example.test' }),
      { link, owned: !reuse });
  }
});

test('Kutt refuses cleartext credentials except on loopback', async () => {
  const contacted: string[] = [];
  const ping = (origin: string) => new KuttClient({ origin, apiKey, fetchImpl: async url => {
    contacted.push(url);
    return json({ total: 1 });
  } }).ping();
  for (const origin of ['http://kutt.example.test', 'http://192.168.1.2', 'http://127.0.0.1.example.test']) {
    await assert.rejects(ping(origin), { message: /^Use HTTPS for remote servers/ });
  }
  assert.deepEqual(contacted, []);
  for (const origin of ['http://127.0.0.2:3000', 'http://[::1]:3000']) {
    assert.equal(await ping(origin), 1);
  }
  assert.deepEqual(contacted, [
    'http://127.0.0.2:3000/api/v2/links?limit=1',
    'http://[::1]:3000/api/v2/links?limit=1',
  ]);
});

test('Kutt errors are credential-safe and failed fetches report status 0', async () => {
  for (const status of [401, 403, 500]) {
    const client = new KuttClient({ origin, apiKey, fetchImpl: async () => json({ error: `X-API-KEY: ${apiKey}` }, status) });
    await assert.rejects(client.create(target, { reuse: true }), (error: KuttError) => {
      assert.equal(error.status, status);
      assert.equal(error.message, status === 500 ? '[redacted]' : 'Kutt rejected the API key.');
      assert.ok(!error.message.includes(apiKey));
      return true;
    });
  }
  const offline = new KuttClient({ origin, apiKey, fetchImpl: async () => { throw new Error(`connect ECONNREFUSED ${apiKey}`); } });
  await assert.rejects(offline.ping(), (error: KuttError) => {
    assert.equal(error.status, 0);
    assert.equal(error.message, 'Kutt is unreachable.');
    assert.equal(error.detail, 'connect ECONNREFUSED [redacted]');
    assert.equal(error.detail.includes(apiKey), false);
    return true;
  });
});

test('Kutt rejects malformed successful create responses', async () => {
  for (const [status, body] of [[201, { id: 'uuid' }], [200, { link: link.link }]] as const) {
    const client = new KuttClient({ origin, apiKey, fetchImpl: async () => json(body, status) });
    await assert.rejects(client.create(target, { reuse: true }), { status, message: 'Kutt returned an unexpected response.' });
  }
});

test('Kutt aborts a stalled request', async () => {
  const client = new KuttClient({ origin, apiKey, timeoutMs: 5, fetchImpl: async (_url, { signal }) =>
    new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
  });
  await assert.rejects(client.ping(), { status: 0, message: 'Kutt is unreachable.', detail: 'Request timed out after 5 ms.' });
});

test('Kutt connection test rejects an HTML success response from the wrong server', async () => {
  const client = new KuttClient({ origin, apiKey, fetchImpl: async () => new Response('<h1>Proxy home</h1>') });
  await assert.rejects(client.ping(), { status: 200, message: /Expected a Kutt API JSON response/ });
});

test('Kutt ping, stats and delete use the link endpoints', async () => {
  const client = new KuttClient({ origin, apiKey, fetchImpl: async (url, req) => {
    const path = url.slice(origin.length);
    if (req.method === 'GET' && path === '/api/v2/links?limit=1') return json({ total: 13 });
    if (req.method === 'GET' && path === '/api/v2/links/uuid/stats') {
      return json({ ...link, visit_count: 20, lastDay: { views: [1] }, lastWeek: { views: [1, 2] }, lastYear: {} });
    }
    if (req.method === 'DELETE' && path === '/api/v2/links/uuid') return json({});
    assert.fail(`Unexpected request: ${req.method} ${path}`);
  } });
  assert.equal(await client.ping(), 13);
  assert.deepEqual(await client.stats('uuid'), {
    visit_count: 20, lastDayViews: 1, lastWeekViews: 2, lastMonthViews: 0, lastYearViews: 0, target, link: link.link,
  });
  assert.equal(await client.remove('uuid'), 'deleted');
});

test('Kutt 404 and its pinned 500 missing-link responses are idempotent', async () => {
  for (const status of [404, 500]) {
    const client = new KuttClient({ origin, apiKey, fetchImpl: async (_url, request) => json({
      error: request.method === 'DELETE' ? 'Could not find the link.' : 'Link could not be found.',
    }, status) });
    assert.equal(await client.remove('uuid'), 'missing');
    await assert.rejects(client.stats('uuid'), { status: 404 });
  }
  const client = new KuttClient({ origin, apiKey, fetchImpl: async () => json({ error: 'Database failed.' }, 500) });
  await assert.rejects(client.remove('uuid'), { status: 500, message: 'Database failed.' });
});
