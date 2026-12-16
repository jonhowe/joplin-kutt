import type { JoplinApi } from '../joplin';
import { emptyState } from '../settings';
import type { LinkIndexEntry, LinkRecord, PluginState } from '../types';
import type { JoplinShares } from './joplinShares';

const noteType = 1;
const recordKey = 'link';

function asRecord(value: unknown): LinkRecord | null {
  const record = value as Partial<LinkRecord> | null;
  if (typeof record?.shareId !== 'string' || typeof record.publicUrl !== 'string'
    || typeof record.kuttId !== 'string' || typeof record.shortUrl !== 'string' || typeof record.owned !== 'boolean') return null;
  return {
    shareId: record.shareId, publicUrl: record.publicUrl, kuttId: record.kuttId, shortUrl: record.shortUrl,
    owned: record.owned, createdAt: typeof record.createdAt === 'number' ? record.createdAt : 0,
    verifiedAt: typeof record.verifiedAt === 'number' ? record.verifiedAt : 0,
    removeWhenUnpublished: record.removeWhenUnpublished === true,
  };
}

function asState(value: unknown): PluginState {
  const state = value as Partial<PluginState> | null;
  const baseline = state?.baselineShareIds;
  if ((baseline !== null && (!Array.isArray(baseline) || !baseline.every(id => typeof id === 'string')))
    || !state?.linkIndex || typeof state.linkIndex !== 'object' || Array.isArray(state.linkIndex)) return emptyState();
  const index: Record<string, LinkIndexEntry> = Object.create(null);
  for (const [noteId, value] of Object.entries(state.linkIndex)) {
    const record = asRecord(value);
    if (!record || value.noteId !== noteId) return emptyState();
    index[noteId] = { ...record, noteId };
  }
  return { baselineShareIds: baseline, linkIndex: index };
}

export interface Store {
  loadState(): Promise<PluginState>;
  saveState(update: (current: PluginState) => PluginState): Promise<boolean>;
  withNoteLock<T>(noteId: string, action: () => Promise<T>): Promise<T>;
  readRecord(noteId: string): Promise<LinkRecord | null>;
  writeRecord(noteId: string, record: LinkRecord): Promise<void>;
  forgetRecord(noteId: string): Promise<void>;
}

export function createStore({ settings, data }: Pick<JoplinApi, 'settings' | 'data'>,
  notePublishState: JoplinShares['notePublishState']): Store {
  let state: PluginState | undefined;
  let loading: Promise<PluginState> | undefined;
  let writes: Promise<unknown> = Promise.resolve();
  const noteLocks = new Map<string, Promise<unknown>>();

  async function loadState(): Promise<PluginState> {
    if (state) return state;
    if (!loading) loading = settings.value('state').then(value => state = asState(value)).finally(() => { loading = undefined; });
    return loading;
  }

  function saveState(update: (current: PluginState) => PluginState): Promise<boolean> {
    const pending = writes.then(async () => {
      const current = await loadState();
      const next = update(current);
      if (current === next) return false;
      await settings.setValue('state', next);
      state = next;
      return true;
    });
    writes = pending.catch(() => undefined);
    return pending;
  }

  function withNoteLock<T>(noteId: string, action: () => Promise<T>): Promise<T> {
    const pending = (noteLocks.get(noteId) ?? Promise.resolve()).catch(() => undefined).then(action);
    noteLocks.set(noteId, pending);
    return pending.finally(() => {
      if (noteLocks.get(noteId) === pending) noteLocks.delete(noteId);
    });
  }

  function indexRecord(noteId: string, record: LinkRecord): Promise<boolean> {
    return saveState(current => {
      const old = current.linkIndex[noteId];
      if (old && old.shareId === record.shareId && old.publicUrl === record.publicUrl && old.kuttId === record.kuttId
        && old.shortUrl === record.shortUrl && old.owned === record.owned && old.createdAt === record.createdAt
        && old.verifiedAt === record.verifiedAt && old.removeWhenUnpublished === record.removeWhenUnpublished) return current;
      return { ...current, linkIndex: { ...current.linkIndex, [noteId]: { ...record, noteId } } };
    });
  }

  async function readRecord(noteId: string): Promise<LinkRecord | null> {
    let raw: unknown;
    try { raw = await data.userDataGet(noteType, noteId, recordKey); } catch (error) {
      if (await notePublishState(noteId)) throw error;
    }
    const record = asRecord(raw);
    if (record) {
      await indexRecord(noteId, record);
      return record;
    }
    return asRecord((await loadState()).linkIndex[noteId]);
  }

  async function writeRecord(noteId: string, record: LinkRecord): Promise<void> {
    await indexRecord(noteId, record);
    await data.userDataSet(noteType, noteId, recordKey, record);
  }

  async function forgetRecord(noteId: string): Promise<void> {
    try { await data.userDataDelete(noteType, noteId, recordKey); } catch (error) {
      if (await notePublishState(noteId)) throw error;
    }
    await saveState(current => {
      if (!Object.prototype.hasOwnProperty.call(current.linkIndex, noteId)) return current;
      const linkIndex = { ...current.linkIndex };
      delete linkIndex[noteId];
      return { ...current, linkIndex };
    });
  }

  return { loadState, saveState, withNoteLock, readRecord, writeRecord, forgetRecord };
}
