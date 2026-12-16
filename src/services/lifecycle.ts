import type { JoplinApi, ToastType } from '../joplin';
import { readKuttSettings } from '../settings';
import type { KuttSettings, PluginState } from '../types';
import type { Log } from '../utils/log';
import type { CachedShare } from '../utils/shareCache';
import type { ConnectedSyncContext, JoplinShares } from './joplinShares';
import { shouldDelete } from './mapping';
import { configuredKutt, type ShortenNote } from './shorten';
import type { Store } from './store';

export function ensureBaseline(state: PluginState, shares: CachedShare[] | null): PluginState {
  if (state.baselineShareIds !== null || shares === null) return state;
  return { ...state, baselineShareIds: shares.filter(share => share.type === 1).map(share => share.id) };
}

export function newShareIds(state: PluginState, shares: CachedShare[]): Set<string> {
  const seen = new Set(state.baselineShareIds);
  const unseen = new Set<string>();
  for (const share of shares) if (share.type === 1 && !seen.has(share.id)) unseen.add(share.id);
  return unseen;
}

export function markSeen(state: PluginState, shareId: string): PluginState {
  const baseline = state.baselineShareIds;
  if (!baseline || baseline.includes(shareId)) return state;
  return { ...state, baselineShareIds: [...baseline, shareId] };
}

export interface Lifecycle {
  watch(): Promise<void>;
  reconcile(): Promise<string | undefined>;
}

export function createLifecycle(
  api: JoplinApi, shares: JoplinShares, store: Store, shortenNote: ShortenNote, log: Log,
): Lifecycle {
  const autoErrors = new Map<string, number>();
  const cleanupErrors = new Set<string>();
  let events = Promise.resolve();
  const toast = (message: string, type: ToastType, duration?: number) => api.showToast({ message, type, duration });

  // Serialize observations so note-change and sync-complete cannot both announce the same share.
  function enqueue(action: () => Promise<void>): Promise<void> {
    events = events.then(action).catch(log.error);
    return events;
  }

  function baseline(sync: ConnectedSyncContext): Promise<boolean> {
    return store.saveState(state => ensureBaseline(state, sync.cacheAvailable ? sync.shares : null));
  }

  async function autoShorten(noteId: string, config: KuttSettings, title: string): Promise<void> {
    const result = await shortenNote(noteId, 'auto');
    if (result.ok === false) {
      const time = Date.now();
      if (time - (autoErrors.get(noteId) ?? -Infinity) >= 10 * 60 * 1000) {
        autoErrors.set(noteId, time);
        await toast(await log.clean(`Kutt link was not created for "${title}". ${result.message}`), 'error');
      }
      return;
    }
    await store.saveState(state => markSeen(state, result.record.shareId));
    autoErrors.delete(noteId);
    if (config.autoCopy) await api.clipboard.writeText(result.record.shortUrl);
    await toast(`${config.autoCopy ? 'Short URL copied' : 'Short URL'}: ${result.record.shortUrl}`, 'success', 8000);
  }

  async function cleanup(noteId: string, cachedIds: Set<string>, config: KuttSettings): Promise<string | undefined> {
    return store.withNoteLock(noteId, async () => {
      try {
        const note = await shares.notePublishState(noteId);
        if (note?.isShared && !note.deleted) return;
        const record = await store.readRecord(noteId);
        if (!record || cachedIds.has(record.shareId)) return;
        if (shouldDelete(record, false, config.deleteOnUnpublish)) await configuredKutt(config, api.fetch).remove(record.kuttId);
        await store.forgetRecord(noteId);
        cleanupErrors.delete(noteId);
        autoErrors.delete(noteId);
      } catch (error) {
        return log.clean(error);
      }
    });
  }

  async function cleanupAll(sync: ConnectedSyncContext, config: KuttSettings, report: boolean): Promise<string | undefined> {
    if (!sync.cacheAvailable) return;
    const { linkIndex } = await store.loadState();
    const cachedIds = new Set(sync.shares.map(share => share.id));
    let firstError: string | undefined;
    for (const entry of Object.values(linkIndex)) {
      if (cachedIds.has(entry.shareId)) continue;
      const error = await cleanup(entry.noteId, cachedIds, config);
      if (error) {
        firstError ??= error;
        if (report) await reportCleanup(entry.noteId, error);
      }
    }
    return firstError;
  }

  async function reportCleanup(noteId: string, error: string): Promise<void> {
    if (cleanupErrors.has(noteId)) return;
    cleanupErrors.add(noteId);
    await toast(error, 'error');
  }

  async function onNoteChange(id: string, event: number): Promise<void> {
    const sync = await shares.readSyncContext();
    if (!sync.connected) return;
    const established = await baseline(sync);
    if (!sync.cacheAvailable) return;
    const note = event === 2 ? await shares.notePublishState(id) : null;
    const config = await readKuttSettings(api.settings);
    if (note?.isShared && !note.deleted) {
      if (established || !config.autoShorten) return;
      const seen = (await store.loadState()).baselineShareIds;
      // The flag is written before ShareService refreshes the cache.
      const resolved = await shares.waitForNoteShare(sync, id);
      if (resolved && seen && !seen.includes(resolved.share.id)) await autoShorten(id, config, note.title);
    } else {
      const error = await cleanup(id, new Set(sync.shares.map(share => share.id)), config);
      if (error) await reportCleanup(id, error);
    }
  }

  async function onSyncComplete(): Promise<void> {
    const sync = await shares.readSyncContext();
    if (!sync.connected || !sync.cacheAvailable || await baseline(sync)) return;
    const config = await readKuttSettings(api.settings);
    if (config.autoShorten) {
      const unseen = newShareIds(await store.loadState(), sync.shares);
      const notes = new Set<string>();
      for (const share of sync.shares) {
        if (share.type !== 1 || notes.has(share.note_id)) continue;
        notes.add(share.note_id);
        if (!unseen.delete(share.id)) continue;
        const note = await shares.notePublishState(share.note_id);
        if (note?.isShared && !note.deleted) await autoShorten(share.note_id, config, note.title);
      }
    }
    await cleanupAll(sync, config, true);
  }

  async function reconcile(): Promise<string | undefined> {
    const sync = await shares.readSyncContext();
    if (!sync.connected) return;
    return cleanupAll(sync, await readKuttSettings(api.settings), false);
  }

  async function watch(): Promise<void> {
    const sync = await shares.readSyncContext();
    if (sync.connected) await baseline(sync);
    await api.workspace.onNoteChange(({ id, event }) => {
      if (event === 2 || event === 3) return enqueue(() => onNoteChange(id, event));
    });
    await api.workspace.onSyncComplete(() => enqueue(onSyncComplete));
  }

  return { watch, reconcile };
}
