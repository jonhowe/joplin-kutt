import type { LinkRecord } from '../types';

export function shouldDelete(record: LinkRecord, explicit: boolean, deleteOnUnpublish: boolean): boolean {
  return record.owned && (explicit || deleteOnUnpublish || record.removeWhenUnpublished);
}

export function sameLink(record: LinkRecord, shareId: string, publicUrl: string): boolean {
  return record.shareId === shareId && record.publicUrl === publicUrl;
}

export function nextCustomurl(base: string, attempt: number): string {
  if (attempt === 0) return /^[a-z0-9][a-z0-9_-]{0,59}$/.test(base) ? base : '';
  return base && attempt >= 1 && attempt <= 8 ? `${base.slice(0, 57)}-${attempt + 1}` : '';
}
