import type { SettingsApi } from '../settings';
import { readKuttSettings } from '../settings';
import type { KuttSettings, LinkRecord } from '../types';
import { normalizeDomain, normalizeKuttOrigin } from '../utils/config';
import type { Log } from '../utils/log';
import { publishedNoteUrl } from '../utils/publicUrl';
import { slugFromTitle } from '../utils/slug';
import type { FetchImpl } from './http';
import type { JoplinShares } from './joplinShares';
import { KuttClient, KuttError } from './kutt';
import { sameLink, shouldDelete, nextCustomurl } from './mapping';
import type { Store } from './store';

export type ShortenResult = { ok: true; record: LinkRecord; title: string } | {
  ok: false;
  reason: 'not-connected' | 'not-published' | 'no-share' | 'kutt-config' | 'kutt';
  message: string;
};

export type ShortenNote = (noteId: string, source: 'auto' | 'manual') => Promise<ShortenResult>;

type Failure = Extract<ShortenResult, { ok: false }>;
const configMessage = 'Set the Kutt server URL and API key in Joplin settings, section Kutt.';
export const notConnected = 'Connect Joplin to Joplin Server or Joplin Cloud before shortening published notes.';

export function configuredKutt(settings: KuttSettings, fetchImpl: FetchImpl): KuttClient {
  const apiKey = settings.apiKey.trim();
  if (!apiKey) throw new Error(configMessage);
  let origin: string;
  try { origin = normalizeKuttOrigin(settings.serverUrl); } catch { throw new Error(configMessage); }
  return new KuttClient({ origin, apiKey, fetchImpl, allowInsecureHttp: settings.allowInsecureHttp });
}

export function createShortener(
  settingsApi: SettingsApi, shares: JoplinShares, store: Store, log: Log, fetchImpl: FetchImpl,
): ShortenNote {
  const inFlight = new Map<string, Promise<ShortenResult>>();
  const fail = (reason: Failure['reason'], message: string): Failure => ({ ok: false, reason, message });

  async function createLink(settings: KuttSettings, kutt: KuttClient, target: string, title: string) {
    const domain = normalizeDomain(settings.domain);
    const reuse = settings.reuseLinks;
    const base = settings.customSlugs ? slugFromTitle(title) : '';
    for (let attempt = 0; ; attempt++) {
      const customurl = nextCustomurl(base, attempt);
      try {
        return await kutt.create(target, { reuse, domain, customurl });
      } catch (error) {
        if (!customurl || !(error instanceof KuttError)) throw error;
        if (error.message.includes('already in use')) continue;
        if (error.status === 500) return kutt.create(target, { reuse, domain });
        throw error;
      }
    }
  }

  async function run(noteId: string, source: 'auto' | 'manual'): Promise<ShortenResult> {
    const settings = await readKuttSettings(settingsApi);
    let kutt: KuttClient;
    try { kutt = configuredKutt(settings, fetchImpl); } catch { return fail('kutt-config', configMessage); }
    const sync = await shares.readSyncContext();
    if (!sync.connected) return fail('not-connected', notConnected);
    const note = await shares.notePublishState(noteId);
    if (!note || note.deleted) return fail('not-published', 'That note is not available.');
    if (!note.isShared) return fail('not-published', 'Publish the note in Joplin first. This plugin does not publish notes.');
    const resolved = await shares.waitForNoteShare(sync, noteId);
    if (!resolved) return fail('no-share', 'Joplin has not listed a public share for this note yet. Sync, then try Generate shortened URL again.');

    const { share, context } = resolved;
    const publicUrl = publishedNoteUrl(context.origin, share.id);
    const old = await store.readRecord(noteId);
    if (old && sameLink(old, share.id, publicUrl)) return { ok: true, record: old, title: note.title };
    const { link, owned } = await createLink(settings, kutt, publicUrl, note.title);
    const now = Date.now();
    const record: LinkRecord = {
      shareId: share.id, publicUrl, kuttId: link.id, shortUrl: link.link,
      owned, createdAt: now, verifiedAt: now, removeWhenUnpublished: false,
    };
    await store.writeRecord(noteId, record);
    if (old && old.shareId !== share.id && old.kuttId !== record.kuttId && shouldDelete(old, false, settings.deleteOnUnpublish)) {
      try { await kutt.remove(old.kuttId); } catch (error) { await log.warn(error); }
    }
    if (settings.debug) await log.debug(`Saved shortened URL (${source}).`);
    return { ok: true, record, title: note.title };
  }

  return function shortenNote(noteId: string, source: 'auto' | 'manual'): Promise<ShortenResult> {
    const existing = inFlight.get(noteId);
    if (existing) return existing;
    const pending = store.withNoteLock(noteId, () => run(noteId, source))
      .catch(async error => fail('kutt', await log.clean(error)))
      .finally(() => { inFlight.delete(noteId); });
    inFlight.set(noteId, pending);
    return pending;
  };
}
