import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { JoplinServerClient } from '../src/services/joplinServer';

const baseUrl = 'https://notes.example.test/joplin';
const email = 'user@example.test';
const password = 'private-password';
const sessionId = 'that-id';

test('Joplin email login sends the password only on login', async () => {
  let requests = 0;
  const client = new JoplinServerClient({ baseUrl, email, password, fetchImpl: async (url, request) => {
    const headers = new Headers(request.headers);
    if (++requests === 1) {
      assert.equal(url, `${baseUrl}/api/sessions`);
      assert.equal(request.method, 'POST');
      assert.equal(headers.has('X-API-AUTH'), false);
      assert.deepEqual(JSON.parse(request.body as string), { email, password });
      return new Response(JSON.stringify({ id: sessionId }));
    }
    assert.equal(url, `${baseUrl}/api/shares/abc`);
    assert.equal(request.method, 'DELETE');
    assert.equal(headers.get('X-API-AUTH'), sessionId);
    assert.equal(request.body, undefined);
    return new Response(null, { status: 204 });
  } });
  await client.login();
  assert.equal(await client.unpublish('abc'), 'deleted');
  assert.equal(requests, 2);
});

test('Joplin SAML skips email login; missing shares are success', async () => {
  const client = new JoplinServerClient({ baseUrl, sessionId, fetchImpl: async (url, request) => {
    assert.equal(url, `${baseUrl}/api/shares/abc`);
    assert.equal(request.method, 'DELETE');
    assert.equal(new Headers(request.headers).get('X-API-AUTH'), sessionId);
    return new Response(null, { status: 404 });
  } });
  assert.equal(await client.unpublish('abc'), 'missing');
});

test('Joplin sends neither passwords nor sessions to a remote HTTP server', async () => {
  let requests = 0;
  const options = { baseUrl: 'http://notes.example.test/joplin', fetchImpl: async () => {
    requests++;
    return new Response(JSON.stringify({ id: sessionId }));
  } };
  await assert.rejects(new JoplinServerClient({ ...options, email, password }).login(), {
    message: /^Use HTTPS for remote servers/,
  });
  await assert.rejects(new JoplinServerClient({ ...options, sessionId }).ping(), {
    message: /^Use HTTPS for remote servers/,
  });
  assert.equal(requests, 0);
});

test('Joplin rejects a traversal-shaped share id before login', async () => {
  let requests = 0;
  const client = new JoplinServerClient({ baseUrl, email, password, fetchImpl: async () => {
    requests++;
    return new Response('{}');
  } });
  await assert.rejects(client.unpublish('../x'), { message: 'Invalid Joplin share id.' });
  assert.equal(requests, 0);
});

test('Joplin retries failed delete auth once and redacts server error details', async () => {
  let logins = 0;
  const usedSessions: string[] = [];
  const client = new JoplinServerClient({ baseUrl, email, password, fetchImpl: async (_url, request) => {
    if (request.method === 'POST') return new Response(JSON.stringify({ id: `session-${++logins}` }));
    const session = new Headers(request.headers).get('X-API-AUTH');
    usedSessions.push(session);
    return new Response(`${password} X-API-AUTH: ${session}`, { status: 401 });
  } });
  await assert.rejects(client.unpublish('abc'), { status: 401, message: 'Joplin Server rejected the password or session.' });
  assert.deepEqual(usedSessions, ['session-1', 'session-2']);
  assert.equal(logins, 2);
});

test('Joplin reports disabled API email sign-in without leaking the response', async () => {
  const client = new JoplinServerClient({ baseUrl, email, password, fetchImpl: async () =>
    new Response(`Email and password sign-in is not supported on this server. ${password}`, { status: 403 }),
  });
  await assert.rejects(client.ping(), {
    status: 403,
    message: "This Joplin Server does not allow email sign-in from the API. Unpublish from Joplin's Publish dialog, then use Remove shortened URL.",
  });
});
