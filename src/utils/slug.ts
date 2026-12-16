const preserved = new Set([
  'login', 'logout', 'create-admin', '404', 'settings', 'admin', 'stats', 'signup',
  'banned', 'report', 'reset-password', 'resetpassword', 'verify-email', 'verifyemail',
  'verify', 'terms', 'confirm-link-delete', 'confirm-link-ban', 'confirm-user-delete',
  'confirm-user-ban', 'create-user', 'confirm-domain-delete-admin', 'confirm-domain-ban',
  'add-domain-form', 'confirm-domain-delete', 'get-report-email', 'get-support-email',
  'link', 'url-password', 'url-info', 'api', 'static', 'images', 'privacy',
]);

export function slugFromTitle(title: string): string {
  // The generator targets ES2015; Electron supports Unicode property escapes.
  const slug = title.normalize('NFKD').replace(combiningMarks, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, '');
  return preserved.has(slug) ? '' : slug;
}

const combiningMarks = new RegExp('\\p{M}', 'gu');
