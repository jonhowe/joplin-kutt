export interface CachedShare { id: string; type: number; note_id: string; folder_id: string }

export function parseShareCache(raw: unknown): CachedShare[] {
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return []; }
  }
  const shares = (raw as { shares?: unknown } | null)?.shares;
  if (!Array.isArray(shares)) return [];
  return shares.filter((share): share is CachedShare => share !== null && typeof share === 'object'
    && typeof share.id === 'string' && typeof share.type === 'number' && typeof share.note_id === 'string');
}

export function noteShare(shares: CachedShare[], noteId: string): CachedShare | null {
  return shares.find(share => share.type === 1 && share.note_id === noteId) ?? null;
}
