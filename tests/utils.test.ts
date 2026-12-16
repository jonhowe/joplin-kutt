import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { normalizeDomain, normalizeKuttOrigin } from '../src/utils/config';
import { escapeHtml } from '../src/utils/html';
import { publishedNoteUrl, shareOrigin } from '../src/utils/publicUrl';
import { redact } from '../src/utils/redact';
import { noteShare, parseShareCache } from '../src/utils/shareCache';
import { slugFromTitle } from '../src/utils/slug';
import { nextCustomurl, shouldDelete } from '../src/services/mapping';
import type { LinkRecord } from '../src/types';

test('title slugs handle accents, preserved paths and punctuation', () => {
  assert.equal(slugFromTitle('Home Lab Documentation'), 'home-lab-documentation');
  assert.equal(slugFromTitle('  Café déjà-vu!!!  '), 'cafe-deja-vu');
  assert.equal(slugFromTitle('API'), '');
  assert.equal(slugFromTitle('***'), '');
  const title = `${'a'.repeat(59)} ${'b'.repeat(140)}`;
  assert.equal(title.length, 200);
  assert.equal(slugFromTitle(title), 'a'.repeat(59));
  assert.equal(slugFromTitle('a'.repeat(200)).length, 60);
});

test('public note URL handles server and Joplin Cloud origins', () => {
  const server = shareOrigin('https://notes.example.com/', '', 'ignored');
  assert.equal(server, 'https://notes.example.com');
  assert.equal(shareOrigin('https://api.joplincloud.com', 'https://joplinusercontent.com', 'd67VzcrHs6zGzROagnzwhOZJI0vKbezc'),
    'https://d67vzcrhs6.joplinusercontent.com');
  assert.throws(() => shareOrigin(server, 'https://usercontent.example.com', ''), /user id/);
  assert.equal(publishedNoteUrl(server, 'a_B-123'), 'https://notes.example.com/shares/a_B-123');
  for (const id of ['', '../x', 'a'.repeat(73)]) assert.throws(() => publishedNoteUrl(server, id), /Invalid Joplin share id/);
});

test('share-cache lookup chooses only type-1 shares', () => {
  const cache = { shares: [
    { id: 'notebook', type: 3, note_id: 'note' }, { id: 'published-folder', type: 4, note_id: 'note' },
    { id: 'invalid', type: '1', note_id: 'note' }, null,
    { id: 'public-note', type: 1, note_id: 'note', folder_id: '' },
  ] };
  for (const raw of [cache, JSON.stringify(cache)]) {
    const shares = parseShareCache(raw);
    assert.equal(noteShare(shares, 'note')?.id, 'public-note');
    assert.equal(noteShare(shares.slice(0, 2), 'note'), null);
    assert.equal(noteShare(shares, 'not-listed'), null);
  }
  assert.deepEqual(parseShareCache('{invalid'), []);
  assert.deepEqual(parseShareCache({ shares: {} }), []);
});

test('Kutt server origin accepts only HTTP(S) and the known API suffixes', () => {
  assert.equal(normalizeKuttOrigin(' https://go.example.com/api/v2/ '), 'https://go.example.com');
  assert.equal(normalizeKuttOrigin('http://localhost:3000/api'), 'http://localhost:3000');
  for (const url of ['', 'http://user:pass@x', 'http://@x', 'ftp://x', 'https://x/custom', 'https://x/?a=b', 'https://x/#fragment']) {
    assert.throws(() => normalizeKuttOrigin(url), { message: 'Kutt server URL must be an http or https origin.' });
  }
  assert.equal(normalizeDomain(' '), '');
  assert.equal(normalizeDomain(' go.example.com:8443 '), 'go.example.com:8443');
  for (const domain of ['https://x', 'x/path', 'x:99999', 'user@x']) {
    assert.throws(() => normalizeDomain(domain), { message: 'Custom domain must be a hostname, not a URL.' });
  }
});

test('custom-slug retries end with an unset slug', () => {
  assert.equal(nextCustomurl('home-lab-documentation', 1), 'home-lab-documentation-2');
  assert.equal(nextCustomurl('home-lab-documentation', 9), '');
  assert.equal(nextCustomurl('a'.repeat(60), 8), `${'a'.repeat(57)}-9`);
  assert.equal(nextCustomurl('-bad', 0), '');
  assert.equal(nextCustomurl('', 1), '');
});

test('only owned links qualify for deletion, including explicit removal', () => {
  const record: LinkRecord = { shareId: 's', publicUrl: 'p', kuttId: 'k', shortUrl: 'u', createdAt: 1, verifiedAt: 1,
    owned: false, removeWhenUnpublished: false };
  assert.equal(shouldDelete(record, true, true), false);
  assert.equal(shouldDelete({ ...record, owned: true }, true, false), true);
  assert.equal(shouldDelete({ ...record, owned: true }, false, false), false);
  assert.equal(shouldDelete({ ...record, owned: true, removeWhenUnpublished: true }, false, false), true);
});

test('credential and HTML escaping cover secrets and markup', () => {
  assert.equal(redact('key abc', ['abc']), 'key [redacted]');
  assert.equal(redact('X-API-KEY: not-known, echo a+b; a+b', ['a+b', '']), '[redacted], echo [redacted]; [redacted]');
  assert.equal(redact('x-api-auth: "secret token"', []), '[redacted]');
  assert.equal(escapeHtml(`<"x" & 'y'>`), '&lt;&quot;x&quot; &amp; &#39;y&#39;&gt;');
});
