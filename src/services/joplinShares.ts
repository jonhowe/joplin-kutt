import type { JoplinApi } from '../joplin';
import { shareOrigin } from '../utils/publicUrl';
import { parseShareCache, noteShare, type CachedShare } from '../utils/shareCache';

const syncKeys = [
  'sync.target', 'sync.userId',
  'sync.9.path', 'sync.9.userContentPath', 'sync.9.username',
  'sync.10.path', 'sync.10.userContentPath', 'sync.10.username',
  'sync.11.path', 'sync.11.userContentPath', 'sync.11.userId', 'sync.11.id', 'sync.shareCache',
];

export interface ConnectedSyncContext {
  connected: true;
  target: 9 | 10 | 11;
  baseUrl: string;
  origin: string;
  email: string;
  sessionId: string;
  cacheAvailable: boolean;
  shares: CachedShare[];
}

export type SyncContext = ConnectedSyncContext | { connected: false };
export interface NotePublishState { title: string; isShared: boolean; deleted: boolean }

export interface JoplinShares {
  readSyncContext(): Promise<SyncContext>;
  waitForNoteShare(context: ConnectedSyncContext, noteId: string): Promise<{ context: ConnectedSyncContext; share: CachedShare } | null>;
  notePublishState(noteId: string): Promise<NotePublishState | null>;
  clearLocalPublishedFlag(noteId: string): Promise<boolean>;
}

export function createJoplinShares({ settings, data }: Pick<JoplinApi, 'settings' | 'data'>): JoplinShares {
  async function readSyncContext(): Promise<SyncContext> {
    const [target, syncUserId, path9, content9, email9, path10, content10, email10,
      path11, content11, user11, id11, cache] = await settings.globalValues(syncKeys);
    if (target !== 9 && target !== 10 && target !== 11) return { connected: false };
    const [baseUrl, contentUrl, email] = target === 9 ? [path9, content9, email9]
      : target === 10 ? [path10, content10, email10] : [path11, content11, ''];
    return {
      connected: true, target, baseUrl: text(baseUrl),
      get origin() { return shareOrigin(text(baseUrl), text(contentUrl), text(syncUserId) || (target === 11 ? text(user11) : '')); },
      email: text(email), sessionId: target === 11 ? text(id11) : '',
      cacheAvailable: cache != null, shares: parseShareCache(cache),
    };
  }

  async function waitForNoteShare(initial: ConnectedSyncContext, noteId: string) {
    let context = initial;
    for (const delay of [250, 750, 2000]) {
      const share = noteShare(context.shares, noteId);
      if (share) return { context, share };
      await new Promise(resolve => setTimeout(resolve, delay));
      const current = await readSyncContext();
      if (!current.connected || current.target !== initial.target || current.baseUrl !== initial.baseUrl) return null;
      context = current;
    }
    const share = noteShare(context.shares, noteId);
    return share ? { context, share } : null;
  }

  async function notePublishState(noteId: string): Promise<NotePublishState | null> {
    try {
      const note = await data.get(['notes', noteId], { fields: ['id', 'title', 'is_shared', 'deleted_time'] }) as
        { title?: string; is_shared?: number; deleted_time?: number } | null;
      return note ? { title: note.title ?? '', isShared: note.is_shared === 1, deleted: !!note.deleted_time } : null;
    } catch (error) {
      // Joplin's plugin IPC may carry only the REST error message.
      const { httpCode, message } = (error ?? {}) as { httpCode?: number; message?: string };
      if (httpCode === 404 || message === 'Not Found' || error === 'Not Found') return null;
      throw error;
    }
  }

  async function clearLocalPublishedFlag(noteId: string): Promise<boolean> {
    try {
      await data.put(['notes', noteId], null, { is_shared: 0 });
      return true;
    } catch { return false; }
  }

  return { readSyncContext, waitForNoteShare, notePublishState, clearLocalPublishedFlag };
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
