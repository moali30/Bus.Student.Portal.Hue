/** التواصل مع سيرفر المزامنة الوسيط */

export class RelayError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
  }

  get offline(): boolean {
    return this.status === 0;
  }
}

export interface PullItem {
  seq: number;
  mid: string;
  p: string;
}

export interface RemoteMember {
  id: string;
  owner: boolean;
  revoked: boolean;
  joined: boolean;
  joinedAt: number | null;
  lastSeen: number | null;
  online: boolean;
}

export interface Credentials {
  memberId: string;
  token: string;
}

const TIMEOUT_MS = 20000;

export class RelayClient {
  constructor(private readonly baseUrl: () => string) {}

  private url(path: string): string {
    return `${this.baseUrl().replace(/\/+$/, '')}/v1/shares${path}`;
  }

  private async call<T>(method: string, path: string, opts: { cred?: Credentials; body?: unknown } = {}): Promise<T> {
    const headers: Record<string, string> = { 'x-marsad-client': '1' };
    if (opts.cred) headers.authorization = `Bearer ${opts.cred.memberId}:${opts.cred.token}`;
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    let res: Response;
    try {
      res = await fetch(this.url(path), {
        method,
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      throw new RelayError(0, 'offline', (e as Error).message);
    }
    let data: Record<string, unknown> = {};
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      /* not json */
    }
    if (!res.ok) {
      if (res.status >= 500 || res.status === 429) throw new RelayError(0, 'offline', `HTTP ${res.status}`);
      throw new RelayError(res.status, String(data.error ?? `http_${res.status}`), String(data.message ?? ''));
    }
    return data as T;
  }

  createShare(ownerToken: string, meta: string) {
    return this.call<{ shareId: string; memberId: string }>('POST', '', { body: { ownerToken, meta } });
  }

  invite(shareId: string, cred: Credentials, inviteSecret: string) {
    return this.call<{ memberId: string }>('POST', `/${shareId}/invites`, { cred, body: { inviteSecret } });
  }

  join(shareId: string, memberId: string, inviteSecret: string, token: string) {
    return this.call<{ ok: boolean; meta: string | null; ownerId: string | null }>('POST', `/${shareId}/join`, {
      body: { memberId, inviteSecret, token },
    });
  }

  meta(shareId: string, cred: Credentials) {
    return this.call<{ meta: string | null; ownerId: string | null; head: number }>('GET', `/${shareId}/meta`, { cred });
  }

  push(shareId: string, cred: Credentials, payloads: string[]) {
    return this.call<{ seqs: number[] }>('POST', `/${shareId}/push`, { cred, body: { payloads } });
  }

  pull(shareId: string, cred: Credentials, after: number, limit = 200) {
    return this.call<{ items: PullItem[]; more: boolean; head: number }>(
      'GET',
      `/${shareId}/pull?after=${after}&limit=${limit}`,
      { cred },
    );
  }

  members(shareId: string, cred: Credentials) {
    return this.call<{ members: RemoteMember[] }>('GET', `/${shareId}/members`, { cred });
  }

  revoke(shareId: string, cred: Credentials, memberId: string) {
    return this.call<{ ok: boolean }>('POST', `/${shareId}/revoke`, { cred, body: { memberId } });
  }

  leave(shareId: string, cred: Credentials) {
    return this.call<{ ok: boolean }>('POST', `/${shareId}/leave`, { cred, body: {} });
  }

  deleteShare(shareId: string, cred: Credentials) {
    return this.call<{ ok: boolean }>('DELETE', `/${shareId}`, { cred });
  }

  async health(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl().replace(/\/+$/, '')}/v1/health`, { signal: AbortSignal.timeout(8000) });
      return res.ok;
    } catch {
      return false;
    }
  }

  socketUrl(shareId: string, cred: Credentials): string {
    const base = this.baseUrl().replace(/\/+$/, '').replace(/^http/, 'ws');
    return `${base}/v1/shares/${shareId}/ws?auth=${encodeURIComponent(`${cred.memberId}:${cred.token}`)}`;
  }
}
