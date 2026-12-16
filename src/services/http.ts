export interface HttpResponse extends Pick<Response, 'status' | 'ok' | 'text'> {
  dispose?(): void;
}

export type FetchImpl = (url: string, init: RequestInit) => Promise<HttpResponse>;

export function errorDetail(cause: unknown): string {
  if (typeof cause === 'string') return cause;
  if (!cause || typeof cause !== 'object') return '';
  const code = 'code' in cause && typeof cause.code === 'string' ? cause.code : '';
  const message = 'message' in cause && typeof cause.message === 'string' ? cause.message : '';
  return code && message.includes(code) ? message : [code, message].filter(Boolean).join(': ');
}

function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(hostname);
}

export async function request<T>(
  fetchImpl: FetchImpl, url: string, init: RequestInit, timeoutMs: number,
  handle: (response: HttpResponse) => Promise<T>, networkError: (cause: unknown) => Error,
  allowInsecureHttp = false,
): Promise<T> {
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'https:' && protocol !== 'http:') throw new Error('The server URL must use HTTP or HTTPS.');
  if (protocol === 'http:' && allowInsecureHttp !== true && !isLoopback(hostname)) {
    throw new Error('Use HTTPS for remote servers, or check “I accept the risk of using plain HTTP” in Options → Kutt.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: HttpResponse | undefined;
  try {
    // Never forward credentials to another origin via an HTTP redirect.
    response = await fetchImpl(url, { ...init, signal: controller.signal, redirect: 'error' });
    return await handle(response);
  } catch (error) {
    if (controller.signal.aborted) throw networkError(`Request timed out after ${timeoutMs} ms.`);
    if (!response || error instanceof TypeError || (error instanceof Error && error.name === 'AbortError')) {
      throw networkError(error);
    }
    throw error;
  } finally {
    clearTimeout(timer);
    response?.dispose?.();
  }
}

export function parseJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return undefined; }
}
