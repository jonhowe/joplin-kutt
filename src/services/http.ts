export interface HttpResponse extends Pick<Response, 'status' | 'ok' | 'text'> {
  dispose?(): void;
}

export type FetchImpl = (url: string, init: RequestInit) => Promise<HttpResponse>;

export async function request<T>(
  fetchImpl: FetchImpl, url: string, init: RequestInit, timeoutMs: number,
  handle: (response: HttpResponse) => Promise<T>, networkError: () => Error,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: HttpResponse | undefined;
  try {
    try {
      // Never forward credentials to another origin via an HTTP redirect.
      response = await fetchImpl(url, { ...init, signal: controller.signal, redirect: 'error' });
    } catch {
      throw networkError();
    }
    return await handle(response);
  } catch (error) {
    if (controller.signal.aborted || error instanceof TypeError || (error as Error)?.name === 'AbortError') {
      throw networkError();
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
