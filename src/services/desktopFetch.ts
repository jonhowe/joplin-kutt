import { request as httpRequest } from 'http';
import { request as httpsRequest } from 'https';
import type { LookupFunction } from 'net';
import type { FetchImpl } from './http';

const ipv4Loopback = { address: '127.0.0.1', family: 4 };
const ipv6Loopback = { address: '::1', family: 6 };
const loopbacks = [ipv4Loopback, ipv6Loopback];

// A cleartext localhost request must stay local even if name resolution is misconfigured.
const lookupLocalhost: LookupFunction = (_hostname, { all, family }, callback) => {
  const address = family === 6 ? ipv6Loopback : ipv4Loopback;
  if (all) callback(null, family ? [address] : loopbacks);
  else callback(null, address.address, address.family);
};

// Joplin's plugin window is file://. The renderer's fetch would preflight
// authenticated calls with Origin: null, which Joplin Server denies.
export const desktopFetch: FetchImpl = (url, init) => new Promise((resolve, reject) => {
  const target = new URL(url);
  const secure = target.protocol === 'https:';
  const send = secure ? httpsRequest : httpRequest;
  const request = send(target, {
    method: init.method,
    headers: init.headers as Record<string, string>,
    signal: init.signal,
    agent: secure ? undefined : false,
    lookup: !secure && target.hostname === 'localhost' ? lookupLocalhost : undefined,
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
