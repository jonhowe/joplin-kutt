export function shareOrigin(baseUrl: string, userContentBaseUrl: string, userId: string): string {
  if (userContentBaseUrl && userContentBaseUrl !== baseUrl) {
    if (!userId) throw new Error('Joplin has not stored a user id for the public share domain.');
    const url = new URL(userContentBaseUrl);
    return `${url.protocol}//${userId.slice(0, 10).toLowerCase()}.${url.host}`;
  }
  return baseUrl.replace(/\/+$/, '');
}

export function validateShareId(shareId: string): void {
  if (!/^[A-Za-z0-9_-]{1,72}$/.test(shareId)) throw new Error('Invalid Joplin share id.');
}

export function publishedNoteUrl(origin: string, shareId: string): string {
  validateShareId(shareId);
  return `${origin}/shares/${shareId}`;
}
