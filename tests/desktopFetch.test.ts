import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import * as http from 'node:http';
import { Readable } from 'node:stream';
import { desktopFetch } from '../src/services/desktopFetch';
import { KuttClient } from '../src/services/kutt';

test('desktop transport reads authenticated JSON and refuses a redirect', async t => {
  let status = 200;
  let sent = 0;
  t.mock.method(http, 'request', (url: URL, options: http.RequestOptions, onResponse: (response: Readable) => void) => {
    sent++;
    assert.equal(url.pathname, '/api/v2/links');
    assert.equal(url.search, '?limit=1');
    assert.equal(options.headers['X-API-KEY'], 'test-key');
    const request = new EventEmitter();
    return Object.assign(request, {
      end: () => onResponse(Object.assign(Readable.from([Buffer.from('{"total":'), Buffer.from('12}')]), {
        statusCode: status, headers: { location: 'https://other.example.test/' },
      })),
    });
  });
  const client = new KuttClient({ origin: 'http://go.example.test', apiKey: 'test-key', fetchImpl: desktopFetch });
  assert.equal(await client.ping(), 12);
  status = 302;
  await assert.rejects(client.ping(), { status: 0, detail: 'HTTP 302 redirect refused. Use the final server URL.' });
  assert.equal(sent, 2);
});
