import type { JoplinApi, ToastType } from './joplin';
import { readKuttSettings } from './settings';
import type { FetchImpl } from './services/http';
import { JoplinServerClient, JoplinServerError } from './services/joplinServer';
import { KuttClient, KuttError } from './services/kutt';
import type { ConnectedSyncContext, JoplinShares } from './services/joplinShares';
import { shouldDelete } from './services/mapping';
import { normalizeKuttOrigin } from './utils/config';
import type { Lifecycle } from './services/lifecycle';
import { configuredKutt, notConnected, type ShortenNote } from './services/shorten';
import type { Store } from './services/store';
import { createDialog } from './ui/dialog';
import { createResultDialog } from './ui/resultDialog';
import { createStatsDialog } from './ui/statsDialog';
import type { Log } from './utils/log';
import { redact } from './utils/redact';
import { noteShare } from './utils/shareCache';

const condition = 'oneNoteSelected && !noteIsDeleted && joplinServerConnected';

const editorLabels = {
  generate: 'Generate shortened URL',
  copy: 'Copy shortened URL',
  unpublish: 'Unpublish and remove shortened URL',
  remove: 'Remove shortened URL',
};

export function editorLinkActions(note: { isShared: boolean; deleted: boolean } | null, hasRecord: boolean): (keyof typeof editorLabels)[] {
  if (!note || note.deleted) return [];
  if (note.isShared) return [hasRecord ? 'copy' : 'generate', 'unpublish'];
  return hasRecord ? ['remove'] : [];
}
const noRecord = 'No short URL yet. Use Generate shortened URL.';

function joplinClient(
  sync: ConnectedSyncContext, password: string, fetchImpl: FetchImpl, allowInsecureHttp: boolean,
): JoplinServerClient {
  if (!sync.baseUrl.trim() || (sync.target !== 11 && !sync.email.trim())) {
    throw new Error('Joplin sync settings are missing a server URL or email.');
  }
  const options = { baseUrl: sync.baseUrl, fetchImpl, allowInsecureHttp };
  if (sync.target === 11) {
    if (!sync.sessionId) throw new Error('Reconnect Joplin Server in the sync settings. No session is stored.');
    return new JoplinServerClient({ ...options, sessionId: sync.sessionId });
  }
  if (!password) throw new Error('Set the Joplin Server password in Joplin settings, section Kutt, to unpublish from the plugin.');
  return new JoplinServerClient({ ...options, email: sync.email, password });
}

export async function registerCommands(
  api: JoplinApi, shares: JoplinShares, store: Store, shortenNote: ShortenNote, lifecycle: Lifecycle, log: Log,
): Promise<void> {
  const { settings, clipboard, workspace, commands, dialogs } = api;
  const showResult = await createResultDialog(api);
  const showPublishPrompt = await createDialog(dialogs, 'kutt-publish-prompt', [
    { id: 'continue', title: 'Continue to Publish' }, { id: 'cancel', title: 'Cancel' },
  ]);
  const showUnpublishPrompt = await createDialog(dialogs, 'kutt-unpublish-prompt', [
    { id: 'unpublish', title: 'Unpublish Note' }, { id: 'cancel', title: 'Cancel' },
  ]);
  const showLinkCleanupPrompt = await createDialog(dialogs, 'kutt-unpublished-link-prompt', [
    { id: 'remove', title: 'Remove Saved Link' }, { id: 'cancel', title: 'Cancel' },
  ]);
  const showStats = await createStatsDialog(dialogs);
  const showTestLog = await createDialog(dialogs, 'kutt-test', [
    { id: 'copy', title: 'Copy log' }, { id: 'cancel', title: 'Close' },
  ]);
  const toast = (message: string, type: ToastType = 'info') => api.showToast({ message, type });
  const error = async (value: unknown) => toast(await log.clean(value), 'error');
  const kutt = async () => configuredKutt(await readKuttSettings(settings), api.fetch);
  const password = async () => {
    const value = await settings.value('joplinPassword');
    return typeof value === 'string' ? value : '';
  };

  function registerNote(name: string, label: string, run: (noteId: string) => Promise<void>, iconName?: string) {
    return commands.register({ name: `kutt.${name}`, label, iconName, enabledCondition: condition,
      execute: async noteIds => {
        try {
          const selected = noteIds ?? await workspace.selectedNoteIds();
          if (selected.length > 1) { await toast('Select a single note.'); return; }
          const id = noteIds ? noteIds[0] : (await workspace.selectedNote())?.id;
          if (id) await run(id);
        } catch (cause) { await error(cause); }
      },
    });
  }

  function registerGlobal(name: string, label: string, run: () => Promise<void>) {
    return commands.register({ name: `kutt.${name}`, label, execute: async () => {
      try { await run(); } catch (cause) { await error(cause); }
    } });
  }

  await registerNote('generate', editorLabels.generate, async id => {
    const result = await shortenNote(id, 'manual');
    if (result.ok === false) {
      if (result.reason !== 'not-published') { await error(result.message); return; }
      const choice = await showPublishPrompt('Create a short link', [],
        'First, publish this note in Joplin. Once it’s published, anyone with the link can read it.');
      if (choice === 'continue') {
        try { await commands.execute('showShareNoteDialog', [id]); } catch {
          await error("Joplin's publish dialog is not available in this app.");
        }
      }
      return;
    }
    if (await settings.value('autoCopy')) await clipboard.writeText(result.record.shortUrl);
    await showResult(result.title, result.record);
  }, 'fas fa-link');

  await registerNote('copy', editorLabels.copy, async id => {
    const record = await store.withNoteLock(id, () => store.readRecord(id));
    if (!record) { await toast(noRecord); return; }
    await clipboard.writeText(record.shortUrl);
    await toast(`Short URL copied: ${record.shortUrl}`, 'success');
  });

  await registerNote('open', 'Open shortened URL', async id => {
    const record = await store.withNoteLock(id, () => store.readRecord(id));
    if (!record) { await toast(noRecord); return; }
    const url = new URL(record.shortUrl);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new Error('The stored short URL is not an HTTP or HTTPS URL.');
    }
    await commands.execute('openItem', record.shortUrl);
  });

  await registerNote('stats', 'View link statistics', async id => {
    const stats = await store.withNoteLock(id, async () => {
      const record = await store.readRecord(id);
      if (!record) { await toast(noRecord); return; }
      try { return await (await kutt()).stats(record.kuttId); } catch (cause) {
        if (!(cause instanceof KuttError) || cause.status !== 404) throw cause;
        await store.forgetRecord(id);
        await toast('The Kutt link is gone. Generate a new short URL if you still want one.');
      }
    });
    if (stats) await showStats(stats);
  });

  await registerNote('unpublish', editorLabels.unpublish, id => store.withNoteLock(id, async () => {
    const note = await shares.notePublishState(id);
    const sync = await shares.readSyncContext();
    const record = await store.readRecord(id);
    const cached = sync.connected ? noteShare(sync.shares, id) : null;
    const shareId = cached?.id ?? record?.shareId;
    if ((!note || note.deleted) && !record) { await toast('That note is not available.'); return; }
    if (!note?.isShared && !cached && !record) { await toast('This note is not published and has no short URL.'); return; }
    const title = note?.title || '(untitled note)';
    const deleteKutt = record && shouldDelete(record, true, false);
    if (!shareId && !record) {
      await error('Joplin has not listed a public share for this note yet. Sync, then try Unpublish and remove shortened URL again.');
      return;
    }
    const rows: [string, string][] = [['Note', await log.clean(title)]];
    if (record) rows.push(['Short link', await log.clean(record.shortUrl)]);
    if (shareId) {
      let description = 'Your note will stay in Joplin, but its public link will stop working.';
      if (record) {
        description += deleteKutt ? ' The short link below will also be deleted.'
          : ' The short link will stay in Kutt, but it will no longer open this note.';
      }
      if (await showUnpublishPrompt('Unpublish this note?', rows, description) !== 'unpublish') return;
    } else {
      const description = deleteKutt ? 'This note is already unpublished. The short link below will be deleted.'
        : 'This note is already unpublished. The saved link will be removed from this note but left in Kutt.';
      if (await showLinkCleanupPrompt('Remove the saved short link?', rows, description) !== 'remove') return;
    }
    if (shareId) {
      if (!sync.connected) { await error(notConnected); return; }
      const allowInsecureHttp = await settings.value('allowInsecureHttp') === true;
      await joplinClient(sync, sync.target === 11 ? '' : await password(), api.fetch, allowInsecureHttp).unpublish(shareId);
      if (note?.isShared && !await shares.clearLocalPublishedFlag(id)) {
        await error('Joplin Server share was removed, but the local published flag could not be cleared. Sync once.');
      }
    }
    if (record) {
      if (deleteKutt) {
        try { await (await kutt()).remove(record.kuttId); } catch (cause) {
          await error(`Unpublished "${title}" on Joplin, but the Kutt link was not deleted. ${await log.clean(cause)}`);
          return;
        }
      }
      await store.forgetRecord(id);
      await toast(deleteKutt ? `Unpublished "${title}" and deleted ${record.shortUrl}.`
        : `Unpublished "${title}". The reused Kutt link was left in place.`, 'success');
    } else {
      await toast(`Unpublished "${title}".`, 'success');
    }
  }));

  await registerNote('remove', editorLabels.remove, id => store.withNoteLock(id, async () => {
    const record = await store.readRecord(id);
    if (!record) { await toast('No short URL is stored for this note.'); return; }
    const title = (await shares.notePublishState(id))?.title || '(untitled note)';
    const deleteKutt = shouldDelete(record, true, false);
    const message = deleteKutt ? `Delete the Kutt link this plugin created for "${title}"? The Joplin note stays published.`
      : `Forget the stored short URL for "${title}"? The Kutt link was not created by this plugin and will be left in place.`;
    if (await dialogs.showMessageBox(await log.clean(message)) !== 0) return;
    if (deleteKutt) await (await kutt()).remove(record.kuttId);
    await store.forgetRecord(id);
  }));

  await registerGlobal('test', 'Test Kutt connection', async () => {
    let stage = 'Kutt settings';
    let kuttSuccess = '';
    let lastRequest = '';
    let sessionId = '';
    const traceFetch: FetchImpl = async (url, init) => {
      const parsed = new URL(url);
      // Log only the origin and API route, never credentials or a sync URL prefix.
      const route = parsed.pathname.slice(parsed.pathname.lastIndexOf('/api/'));
      lastRequest = `${init.method} ${parsed.origin}${route}${stage === 'Kutt' ? parsed.search : ''}`;
      return api.fetch(url, init);
    };
    try {
      const config = await readKuttSettings(settings);
      const apiKey = config.apiKey.trim();
      if (!apiKey) throw new Error('Kutt API key is empty. Set it in Options → Kutt.');
      const origin = normalizeKuttOrigin(config.serverUrl);
      stage = 'Kutt';
      const total = await new KuttClient({ origin, apiKey, fetchImpl: traceFetch, allowInsecureHttp: config.allowInsecureHttp }).ping();
      kuttSuccess = `Kutt connection ok. ${total} links visible to this key.`;
      stage = 'Joplin Server';
      lastRequest = '';
      const sync = await shares.readSyncContext();
      if (!sync.connected) { await toast(kuttSuccess, 'success'); return; }
      sessionId = sync.sessionId;
      const secret = sync.target === 11 ? '' : await password();
      if (sync.target !== 11 && !secret) {
        await toast(`${kuttSuccess} Set the Joplin Server password to unpublish from the plugin.`, 'success');
        return;
      }
      await joplinClient(sync, secret, traceFetch, config.allowInsecureHttp).ping();
    } catch (cause) {
      const failure = cause instanceof KuttError || cause instanceof JoplinServerError ? cause : null;
      const status = failure ? (failure.status ? `HTTP ${failure.status}: ` : 'Transport error: ') : '';
      const detail = failure?.detail ? ` (${failure.detail})` : '';
      const message = cause instanceof Error ? cause.message : String(cause);
      const text = await log.clean(redact([
        kuttSuccess, `${stage}: ${lastRequest ? `${lastRequest}\n` : ''}${status}${message}${detail}`,
      ].filter(Boolean).join('\n'), [sessionId]));
      await log.error(text);
      if (await showTestLog('Connection test failed', [['Log', text]]) === 'copy') await clipboard.writeText(text);
      return;
    }
    await toast(`${kuttSuccess} Joplin Server login ok.`, 'success');
  });

  await registerGlobal('reconcile', 'Clean up unpublished Kutt links', async () => {
    const firstError = await lifecycle.reconcile();
    if (firstError) await error(firstError);
    else await toast('Cleanup finished.', 'success');
  });

  const item = (name: string) => ({ commandName: `kutt.${name}` });
  await api.createToolsMenu('kutt-tools', 'Kutt', [
    // Desktop 3.7.24 resolves every leaf as a command, even a separator.
    item('generate'), item('copy'), item('open'),
    {
      label: 'Link management',
      submenu: [item('stats'), item('unpublish'), item('remove'), item('reconcile')],
    },
    item('test'),
  ]);
  await api.createNoteMenuItem('kutt-context-generate', 'kutt.generate');
  await api.workspace.filterEditorContextMenu(async menu => {
    try {
      const noteId = (await api.workspace.selectedNote())?.id;
      if (!noteId) return menu;
      const note = await shares.notePublishState(noteId);
      if (!note || note.deleted) return menu;
      const record = await store.readRecord(noteId);
      for (const action of editorLinkActions(note, !!record)) {
        const label = action === 'unpublish' && !record ? 'Unpublish note' : editorLabels[action];
        menu.items.push({ ...item(action), commandArgs: [[noteId]], label });
      }
    } catch (cause) {
      await log.warn(cause);
    }
    return menu;
  });
  await api.createNoteToolbarButton('kutt-toolbar', 'kutt.generate');
}
