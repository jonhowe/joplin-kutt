import { validateShareId } from '../utils/publicUrl';
import { redact } from '../utils/redact';
import { errorDetail, parseJson, request, type FetchImpl, type HttpResponse } from './http';

export class JoplinServerError extends Error {
  constructor(public readonly status: number, message: string, public readonly detail = '') {
    super(message);
    this.name = 'JoplinServerError';
  }
}

interface Options {
  baseUrl: string;
  email?: string;
  password?: string;
  sessionId?: string;
  allowInsecureHttp?: boolean;
  fetchImpl?: FetchImpl;
  timeoutMs?: number;
}

const loginRejected = 'Joplin Server rejected the password or session.';
const emailLoginDisabled = "This Joplin Server does not allow email sign-in from the API. Unpublish from Joplin's Publish dialog, then use Remove shortened URL.";

export class JoplinServerClient {
  private session = '';
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchImpl;
  private readonly timeoutMs: number;

  constructor(private readonly options: Options) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 15000;
  }

  private send<T>(path: string, method: string, handle: (response: HttpResponse) => Promise<T>, body?: object) {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    else if (this.session) headers['X-API-AUTH'] = this.session;
    return request(this.fetchImpl, `${this.baseUrl}${path}`, {
      method, headers, body: body ? JSON.stringify(body) : undefined,
    }, this.timeoutMs, handle,
    cause => new JoplinServerError(0, 'Joplin Server is unreachable.', redact(errorDetail(cause), [this.options.password ?? '', this.options.sessionId ?? '', this.session])),
    this.options.allowInsecureHttp);
  }

  private async failure(response: HttpResponse): Promise<never> {
    if (response.status === 401) throw new JoplinServerError(401, loginRejected);
    const text = await response.text();
    const message = text.includes('Email and password sign-in is not supported')
      ? emailLoginDisabled : `Joplin Server request failed (HTTP ${response.status}).`;
    throw new JoplinServerError(response.status, message);
  }

  async login(): Promise<void> {
    if (this.session) return;
    if (this.options.sessionId) {
      this.session = this.options.sessionId;
      return;
    }
    this.session = await this.send('/api/sessions', 'POST', async response => {
      if (!response.ok) return this.failure(response);
      const body = parseJson(await response.text()) as { id?: unknown } | undefined;
      if (typeof body?.id !== 'string' || !body.id) {
        throw new JoplinServerError(response.status, 'Joplin Server returned an unexpected login response.');
      }
      return body.id;
    }, { email: this.options.email, password: this.options.password });
  }

  async unpublish(shareId: string): Promise<'deleted' | 'missing'> {
    try { validateShareId(shareId); } catch {
      throw new JoplinServerError(0, 'Invalid Joplin share id.');
    }
    await this.login();
    const remove = () => this.send(`/api/shares/${shareId}`, 'DELETE', async response => {
      if (response.ok) return 'deleted' as const;
      if (response.status === 404) return 'missing' as const;
      return this.failure(response);
    });
    try {
      return await remove();
    } catch (error) {
      if (!(error instanceof JoplinServerError) || error.status !== 401) throw error;
      this.session = '';
      await this.login();
      return remove();
    }
  }

  async ping(): Promise<void> {
    await this.login();
    await this.send('/api/shares', 'GET', async response => {
      if (!response.ok) return this.failure(response);
    });
  }
}
