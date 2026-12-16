import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { registerCommands } from '../src/commands';
import type { JoplinApi } from '../src/joplin';
import type { FetchImpl } from '../src/services/http';
import { createJoplinShares } from '../src/services/joplinShares';
import { createLifecycle } from '../src/services/lifecycle';
import { createShortener } from '../src/services/shorten';
import { createStore } from '../src/services/store';
import type { LinkRecord } from '../src/types';
import { createLog } from '../src/utils/log';

const noteId = 'note';
const target = 'https://notes.example.test/shares/share';
const shortUrl = 'https://go.example.test/short';
const cachedShare = { id: 'share', type: 1, note_id: noteId, folder_id: '' };
const link: LinkRecord = {
  shareId: cachedShare.id, publicUrl: target, kuttId: 'uuid', shortUrl, owned: true,
  createdAt: 10, verifiedAt: 10, removeWhenUnpublished: false,
};

async function setup(fetch: FetchImpl) {
  const settings: Record<string, unknown> = {
    serverUrl: 'https://go.example.test', apiKey: 'kutt-key', domain: '', autoShorten: true,
    autoCopy: false, reuseLinks: true, customSlugs: false, deleteOnUnpublish: false, debug: false,
  };
  const globals: Record<string, unknown> = {
    'sync.target': 11, 'sync.11.path': 'https://notes.example.test', 'sync.11.id': 'joplin-session',
    'sync.shareCache': { shares: [cachedShare] },
  };
  const note = { id: noteId, title: 'Home & Lab', is_shared: 1, deleted_time: 0 };
  let record: unknown;
  let unpublishChoice = 'unpublish';
  let publishChoice = 'continue';
  let syncComplete: () => void | Promise<void>;
  let noteChanged: (event: { id: string; event: number }) => void | Promise<void>;
  const actions = new Map<string, (ids?: string[]) => Promise<void>>();
  const toasts: string[] = [];
  const pages: string[] = [];
  const clipboard: string[] = [];
  const nativeCommands: string[] = [];
  const api: JoplinApi = {
    fetch,
    settings: {
      registerSection: async () => {}, registerSettings: async () => {},
      values: async keys => Object.fromEntries(keys.map(key => [key, settings[key]])),
      value: async key => settings[key], setValue: async (key, value) => { settings[key] = value; },
      globalValues: async keys => keys.map(key => globals[key]),
    },
    data: {
      get: async () => ({ ...note }), put: async (_path, _query, body) => { Object.assign(note, body); },
      userDataGet: async <T>() => record as T, userDataSet: async (_type, _id, _key, value) => { record = value; },
      userDataDelete: async () => { record = undefined; },
    },
    workspace: {
      selectedNote: async () => ({ id: noteId }), selectedNoteIds: async () => [noteId],
      onNoteChange: async handler => { noteChanged = handler; },
      onSyncComplete: async handler => { syncComplete = handler; },
      filterEditorContextMenu: () => {},
    },
    commands: {
      register: async command => { actions.set(command.name, command.execute); },
      execute: async name => { nativeCommands.push(name); },
    },
    clipboard: { writeText: async value => { clipboard.push(value); } },
    dialogs: {
      create: async id => id, setHtml: async (_handle, html) => { pages.push(html); },
      setButtons: async () => {}, setFitToContent: async () => {},
      open: async handle => ({
        id: handle === 'kutt-publish-prompt' ? publishChoice : handle === 'kutt-unpublish-prompt' ? unpublishChoice : 'copy',
      }),
      showMessageBox: async () => 0,
    },
    showToast: async ({ message }) => { toasts.push(message); },
    createToolsMenu: async () => {}, createNoteMenuItem: async () => {}, createNoteToolbarButton: async () => {},
  };
  const log = createLog(api.settings);
  const shares = createJoplinShares(api);
  const store = createStore(api, shares.notePublishState);
  const shorten = createShortener(api.settings, shares, store, log, fetch);
  const lifecycle = createLifecycle(api, shares, store, shorten, log);
  await registerCommands(api, shares, store, shorten, lifecycle, log);
  return {
    note, settings, globals, store, shorten, lifecycle, toasts, nativeCommands, clipboard, pages,
    run: (name: string) => actions.get(`kutt.${name}`)([noteId]),
    chooseUnpublish: (choice: 'unpublish' | 'cancel') => { unpublishChoice = choice; },
    cancelPublish: () => { publishChoice = 'cancel'; },
    sync: () => syncComplete(), update: () => noteChanged({ id: noteId, event: 2 }),
  };
}

test('parallel shortening and later title edits produce one link; Generate escapes the title', async () => {
  let requests = 0;
  const app = await setup(async (url, request) => {
    requests++;
    assert.equal(url, 'https://go.example.test/api/v2/links');
    assert.deepEqual(JSON.parse(request.body as string), { target, reuse: true });
    return new Response(JSON.stringify({ id: 'uuid', link: shortUrl }), { status: 201 });
  });
  const first = app.shorten(noteId, 'auto');
  const second = app.shorten(noteId, 'manual');
  const [a, b] = await Promise.all([first, second]);
  assert.ok(a.ok && b.ok);
  assert.equal(a.record.shortUrl, b.record.shortUrl);
  app.note.title = '<renamed> & copied';
  await app.run('generate');
  assert.equal(requests, 1);
  assert.match(app.pages[0], /&lt;renamed&gt; &amp; copied/);
  assert.deepEqual(app.clipboard, [shortUrl]);
});

test('watchers skip the baseline and retry a newly published share after failure', async () => {
  const targets: string[] = [];
  const app = await setup(async (_url, request) => {
    targets.push(JSON.parse(request.body as string).target);
    return targets.length <= 2 ? new Response('{}', { status: 503 })
      : new Response(JSON.stringify({ id: 'uuid', link: shortUrl }), { status: 201 });
  });
  await app.lifecycle.watch();
  await app.sync();
  assert.deepEqual(targets, []);
  app.settings.autoCopy = true;
  app.globals['sync.shareCache'] = { shares: [{ ...cachedShare, id: 'republished' }] };
  await app.update();
  await app.sync();
  await app.sync();
  await app.sync();
  assert.deepEqual(targets, Array(3).fill('https://notes.example.test/shares/republished'));
  assert.deepEqual(app.clipboard, [shortUrl]);
  assert.equal(app.toasts.filter(message => message.includes('was not created')).length, 1);
  assert.equal(app.toasts.at(-1), `Short URL copied: ${shortUrl}`);
});

test('generating for a private note only opens Joplin publishing after Continue', async () => {
  let requests = 0;
  const app = await setup(async () => { requests++; return new Response('{}'); });
  app.note.is_shared = 0;
  await app.run('generate');
  assert.equal(requests, 0);
  assert.deepEqual(app.nativeCommands, ['showShareNoteDialog']);
  assert.equal(app.note.is_shared, 0);
  assert.deepEqual(app.clipboard, []);
});

test('Cancel leaves a private note alone and does not start publishing', async () => {
  const app = await setup(async () => new Response('{}'));
  app.note.is_shared = 0;
  app.cancelPublish();
  await app.run('generate');
  assert.deepEqual(app.nativeCommands, []);
  assert.equal(app.note.is_shared, 0);
  assert.deepEqual(app.clipboard, []);
});

test('slug collision retries end with one unslugged POST', async () => {
  const slugs: (string | undefined)[] = [];
  const app = await setup(async (_url, request) => {
    slugs.push(JSON.parse(request.body as string).customurl);
    if (slugs.length <= 9) return new Response(JSON.stringify({ error: 'Custom URL is already in use.' }), { status: 500 });
    return new Response(JSON.stringify({ id: 'uuid', link: shortUrl }), { status: 201 });
  });
  app.settings.customSlugs = true;
  assert.equal((await app.shorten(noteId, 'manual')).ok, true);
  assert.deepEqual(slugs, ['home-lab', ...Array.from({ length: 8 }, (_, i) => `home-lab-${i + 2}`), undefined]);
});

test('confirmed unpublish never deletes a reused Kutt link', async () => {
  const paths: string[] = [];
  const app = await setup(async (url, request) => {
    paths.push(`${request.method} ${url}`);
    return new Response(null, { status: 204 });
  });
  await app.store.writeRecord(noteId, { ...link, owned: false });
  await app.run('unpublish');
  assert.deepEqual(paths, ['DELETE https://notes.example.test/api/shares/share']);
  assert.equal(app.note.is_shared, 0);
  assert.equal(await app.store.readRecord(noteId), null);
  assert.match(app.pages.at(-1) ?? '', /The short link will stay in Kutt/);
});

test('unpublish waits for confirmation and leaves Kutt untouched if Joplin refuses', async () => {
  const paths: string[] = [];
  const app = await setup(async (url, request) => {
    paths.push(`${request.method} ${url}`);
    return new Response(null, { status: 403 });
  });
  await app.store.writeRecord(noteId, link);
  app.chooseUnpublish('cancel');
  await app.run('unpublish');
  assert.deepEqual(paths, []);
  assert.equal(app.note.is_shared, 1);
  assert.deepEqual(await app.store.readRecord(noteId), link);
  const dialog = app.pages.at(-1) ?? '';
  assert.match(dialog, /Home &amp; Lab/);
  assert.match(dialog, /https:\/\/go\.example\.test\/short/);
  assert.match(dialog, /The short link below will also be deleted/);

  app.chooseUnpublish('unpublish');
  await app.run('unpublish');
  assert.deepEqual(paths, ['DELETE https://notes.example.test/api/shares/share']);
  assert.equal(app.note.is_shared, 1);
  assert.deepEqual(await app.store.readRecord(noteId), link);
});

test('unpublish retries Kutt after partial failure, including a stale share cache', async () => {
  const paths: string[] = [];
  const app = await setup(async (url, request) => {
    paths.push(`${request.method} ${url}`);
    const statuses = [204, 500, 404, 200];
    return new Response(null, { status: statuses[paths.length - 1] });
  });
  await app.store.writeRecord(noteId, link);
  await app.run('unpublish');
  assert.equal(app.note.is_shared, 0);
  assert.deepEqual(await app.store.readRecord(noteId), link);
  assert.match(app.toasts[0], /Kutt link was not deleted/);
  await app.run('unpublish');
  assert.deepEqual(paths, [
    'DELETE https://notes.example.test/api/shares/share', 'DELETE https://go.example.test/api/v2/links/uuid',
    'DELETE https://notes.example.test/api/shares/share', 'DELETE https://go.example.test/api/v2/links/uuid',
  ]);
  assert.equal(await app.store.readRecord(noteId), null);
});

test('reconcile waits for both a cleared flag and an absent share', async () => {
  const paths: string[] = [];
  const app = await setup(async (url, request) => {
    paths.push(`${request.method} ${url}`);
    return new Response(null, { status: 404 });
  });
  await app.store.writeRecord(noteId, link);
  app.settings.deleteOnUnpublish = true;
  app.note.is_shared = 0;
  await app.lifecycle.reconcile();
  assert.deepEqual(await app.store.readRecord(noteId), link);
  app.globals['sync.shareCache'] = { shares: [] };
  app.note.is_shared = 1;
  await app.lifecycle.reconcile();
  assert.deepEqual(await app.store.readRecord(noteId), link);
  app.note.is_shared = 0;
  await app.lifecycle.reconcile();
  assert.deepEqual(paths, ['DELETE https://go.example.test/api/v2/links/uuid']);
  assert.equal(await app.store.readRecord(noteId), null);
});

test('connection test logs the failed request without the API key, even with debug off', async t => {
  const logged = t.mock.method(console, 'error', () => {});
  const paths: string[] = [];
  const app = await setup(async url => {
    paths.push(url);
    throw Object.assign(new Error('connect refused kutt-key'), { code: 'ECONNREFUSED' });
  });
  await app.run('test');
  assert.deepEqual(paths, ['https://go.example.test/api/v2/links?limit=1']);
  const text = 'Kutt: GET https://go.example.test/api/v2/links?limit=1\nTransport error: Kutt is unreachable. (ECONNREFUSED: connect refused [redacted])';
  assert.match(app.pages.at(-1) ?? '', /Connection test failed/);
  assert.ok(app.pages.at(-1)?.includes(text));
  assert.deepEqual(app.clipboard, [text]);
  assert.deepEqual(logged.mock.calls.map(call => call.arguments), [[`[kutt] ${text}`]]);
});

test('connection test reports the Joplin HTTP failure after a successful Kutt check', async t => {
  t.mock.method(console, 'error', () => {});
  const app = await setup(async url => url.startsWith('https://go.example.test')
    ? new Response('{"total":2}')
    : new Response('joplin-session', { status: 401 }));
  app.globals['sync.11.path'] = 'https://notes.example.test/private-prefix/';
  await app.run('test');
  assert.deepEqual(app.clipboard, [
    'Kutt connection ok. 2 links visible to this key.\nJoplin Server: GET https://notes.example.test/api/shares\nHTTP 401: Joplin Server rejected the password or session.',
  ]);
});

test('remote HTTP stays blocked unless the user checks the risk acknowledgment', async t => {
  t.mock.method(console, 'error', () => {});
  const requests: string[] = [];
  const app = await setup(async (url, init) => {
    requests.push(`${init.method} ${url}`);
    if (init.method === 'DELETE') return new Response(null, { status: 204 });
    if (init.method === 'POST') return new Response(JSON.stringify({ id: link.kuttId, link: shortUrl }), { status: 201 });
    return new Response('{"total":2}');
  });
  app.settings.serverUrl = 'http://go.example.test';
  app.globals['sync.11.path'] = 'http://notes.example.test';

  await app.run('test');
  assert.deepEqual(requests, []);
  assert.match(app.clipboard.at(-1) ?? '', /I accept the risk of using plain HTTP/);
  app.settings.allowInsecureHttp = 'false';
  await app.run('generate');
  assert.deepEqual(requests, []);

  app.settings.allowInsecureHttp = true;
  await app.run('test');
  await app.run('generate');
  assert.deepEqual(requests, [
    'GET http://go.example.test/api/v2/links?limit=1',
    'GET http://notes.example.test/api/shares',
    'POST http://go.example.test/api/v2/links',
  ]);

  app.settings.allowInsecureHttp = false;
  await app.run('unpublish');
  assert.equal(requests.length, 3);
  assert.equal(app.note.is_shared, 1);

  app.settings.allowInsecureHttp = true;
  await app.run('unpublish');
  assert.deepEqual(requests.slice(3), [
    'DELETE http://notes.example.test/api/shares/share',
    'DELETE http://go.example.test/api/v2/links/uuid',
  ]);
  assert.equal(app.note.is_shared, 0);
});
