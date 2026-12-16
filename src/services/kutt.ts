import type { KuttLink } from '../types';
import { redact } from '../utils/redact';
import { errorDetail, parseJson, request, type FetchImpl, type HttpResponse } from './http';

export interface KuttStats {
  visit_count: number;
  lastDayViews: number;
  lastWeekViews: number;
  lastMonthViews: number;
  lastYearViews: number;
  target: string;
  link: string;
}

export class KuttError extends Error {
  constructor(public readonly status: number, message: string, public readonly detail = '') {
    super(message);
    this.name = 'KuttError';
  }
}

interface Options {
  origin: string;
  apiKey: string;
  allowInsecureHttp?: boolean;
  fetchImpl?: FetchImpl;
  timeoutMs?: number;
}

export class KuttClient {
  private readonly fetchImpl: FetchImpl;
  private readonly timeoutMs: number;

  constructor(private readonly options: Options) {
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 15000;
  }

  private send<T>(path: string, method: string, handle: (response: HttpResponse) => Promise<T>, body?: object): Promise<T> {
    const headers: Record<string, string> = { 'X-API-KEY': this.options.apiKey, Accept: 'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    return request(this.fetchImpl, `${this.options.origin}/api/v2/links${path}`, {
      method, headers, body: body ? JSON.stringify(body) : undefined,
    }, this.timeoutMs, handle,
    cause => new KuttError(0, 'Kutt is unreachable.', redact(errorDetail(cause), [this.options.apiKey])),
    this.options.allowInsecureHttp);
  }

  private async failure(response: HttpResponse, missingMessage?: string): Promise<never> {
    if (response.status === 401 || response.status === 403) {
      throw new KuttError(response.status, 'Kutt rejected the API key.');
    }
    const body = parseJson(await response.text()) as { error?: unknown } | undefined;
    // Kutt 3.2.6 uses a default-status CustomError for these missing-link cases.
    if (response.status === 500 && missingMessage && body?.error === missingMessage) {
      throw new KuttError(404, 'The Kutt link is gone.');
    }
    const message = typeof body?.error === 'string' && body.error
      ? redact(body.error, [this.options.apiKey]) : `Kutt request failed (HTTP ${response.status}).`;
    throw new KuttError(response.status, message);
  }

  create(target: string, options: { reuse: boolean; customurl?: string; domain?: string }): Promise<{ link: KuttLink; owned: boolean }> {
    const body = {
      target,
      ...(options.reuse && { reuse: true }),
      ...(options.customurl && { customurl: options.customurl }),
      ...(options.domain && { domain: options.domain }),
    };
    return this.send('', 'POST', async response => {
      if (response.status !== 200 && response.status !== 201) return this.failure(response);
      const link = parseJson(await response.text()) as KuttLink | undefined;
      if (typeof link?.id !== 'string' || !link.id || typeof link.link !== 'string' || !link.link) {
        throw new KuttError(response.status, 'Kutt returned an unexpected response.');
      }
      return { link, owned: response.status === 201 };
    }, body);
  }

  stats(id: string): Promise<KuttStats> {
    return this.send(`/${encodeURIComponent(id)}/stats`, 'GET', async response => {
      if (!response.ok) return this.failure(response, 'Link could not be found.');
      const body = parseJson(await response.text()) as Record<string, unknown> | undefined;
      if (typeof body?.link !== 'string' || typeof body.target !== 'string') {
        throw new KuttError(response.status, 'Kutt returned an unexpected response.');
      }
      const views = (period: string) => {
        const values = (body[period] as { views?: unknown } | null)?.views;
        return Array.isArray(values) ? values.length : 0;
      };
      return {
        visit_count: typeof body.visit_count === 'number' ? body.visit_count : 0,
        lastDayViews: views('lastDay'), lastWeekViews: views('lastWeek'),
        lastMonthViews: views('lastMonth'), lastYearViews: views('lastYear'),
        target: body.target, link: body.link,
      };
    });
  }

  remove(id: string): Promise<'deleted' | 'missing'> {
    return this.send(`/${encodeURIComponent(id)}`, 'DELETE', async response => {
      if (response.status === 200) return 'deleted';
      if (response.status === 404) return 'missing';
      try { return await this.failure(response, 'Could not find the link.'); } catch (error) {
        if (error instanceof KuttError && error.status === 404) return 'missing';
        throw error;
      }
    });
  }

  ping(): Promise<number> {
    return this.send('?limit=1', 'GET', async response => {
      if (!response.ok) return this.failure(response);
      const body = parseJson(await response.text());
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new KuttError(response.status, 'Expected a Kutt API JSON response. Check the Kutt server URL and any reverse proxy.');
      }
      return 'total' in body && typeof body.total === 'number' ? body.total : 0;
    });
  }
}
