import { request as httpRequest } from 'http';
import { request as httpsRequest } from 'https';
import type { FetchImpl } from './http';

// Joplin's plugin window is file://. The renderer's fetch would preflight
// authenticated calls with Origin: null, which Joplin Server denies.
export const desktopFetch: FetchImpl = (url, init) => new Promise((resolve, reject) => {
  const target = new URL(url);
  const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
  const request = send(target, {
    method: init.method,
    headers: init.headers as Record<string, string>,
    signal: init.signal,
  }, response => {
    const status = response.statusCode;
    if (init.redirect === 'error' && status >= 300 && status < 400) {
      response.destroy();
      reject(new Error(`HTTP ${status} redirect refused. Use the final server URL.`));
      return;
    }
    resolve({
      status,
      ok: status >= 200 && status < 300,
      async text() {
        response.setEncoding('utf8');
        let body = '';
        try {
          for await (const chunk of response) body += chunk;
        } catch {
          throw new TypeError('Could not read HTTP response.');
        }
        return body;
      },
      dispose: () => { if (!response.readableEnded) response.destroy(); },
    });
  });
  request.on('error', reject);
  request.end(init.body as string | undefined);
});
