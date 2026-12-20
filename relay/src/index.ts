/**
 * سيرفر المزامنة الوسيط لبرنامج رصد الدرجات.
 *
 * السيرفر "ساعي بريد" بس: بيستقبل حزم تعديلات مشفرة من الأجهزة ويخزنها
 * بالترتيب، وكل جهاز بيسحب اللي فاته. المحتوى مشفر بمفتاح المشاركة اللي
 * مش بيوصل للسيرفر أبداً، فالسيرفر مش بيقدر يقرا أي درجة أو اسم.
 *
 * كل مشاركة ليها Durable Object خاص بيها (قاعدة SQLite صغيرة):
 *   meta     بيانات المشاركة (منها ملخص مشفر بيوصف نطاق المشاركة)
 *   members  الأعضاء: هاش التوكن، هاش كود الدعوة، مالك أو لأ، ملغي أو لأ
 *   ops      حزم التعديلات المشفرة بترقيم متسلسل
 */
import { DurableObject } from 'cloudflare:workers';

export interface Env {
  ROOMS: DurableObjectNamespace<ShareRoom>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_PAYLOADS_PER_PUSH = 50;
const MAX_PAYLOAD_CHARS = 1_500_000;
const MAX_PULL = 200;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function fail(status: number, error: string, message?: string): Response {
  return json({ error, message: message ?? error }, status);
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function isToken(v: unknown): v is string {
  return typeof v === 'string' && v.length >= 20 && v.length <= 200;
}

async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const parts = url.pathname.split('/').filter(Boolean);

    if (parts.length === 0 || (parts[0] === 'v1' && parts[1] === 'health')) {
      return json({ ok: true, service: 'marsad-sync', version: 1, time: Date.now() });
    }
    if (parts[0] !== 'v1' || parts[1] !== 'shares') return fail(404, 'not_found');

    // إنشاء مشاركة جديدة
    if (parts.length === 2) {
      if (req.method !== 'POST') return fail(405, 'method_not_allowed');
      if (req.headers.get('x-marsad-client') !== '1') return fail(400, 'bad_client');
      const shareId = crypto.randomUUID();
      const stub = env.ROOMS.get(env.ROOMS.idFromName(shareId));
      return stub.fetch(
        new Request(`https://room/${shareId}/init`, { method: 'POST', headers: req.headers, body: req.body }),
      );
    }

    const shareId = parts[2];
    if (!UUID_RE.test(shareId)) return fail(404, 'share_not_found');
    const inner = new URL(`https://room/${shareId}/${parts.slice(3).join('/')}`);
    inner.search = url.search;
    const stub = env.ROOMS.get(env.ROOMS.idFromName(shareId));
    return stub.fetch(new Request(inner.toString(), req));
  },
} satisfies ExportedHandler<Env>;

interface MemberRow {
  id: string;
  token_hash: string | null;
  invite_hash: string | null;
  owner: number;
  revoked: number;
  created_at: number;
  joined_at: number | null;
  last_seen: number | null;
  [key: string]: SqlStorageValue;
}

export class ShareRoom extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.migrate();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  private migrate() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS members (
        id TEXT PRIMARY KEY,
        token_hash TEXT,
        invite_hash TEXT,
        owner INTEGER NOT NULL DEFAULT 0,
        revoked INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        joined_at INTEGER,
        last_seen INTEGER
      );
      CREATE TABLE IF NOT EXISTS ops (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        mid TEXT NOT NULL,
        p TEXT NOT NULL,
        at INTEGER NOT NULL
      );
    `);
  }

  private meta(k: string): string | null {
    const row = this.sql.exec<{ v: string }>('SELECT v FROM meta WHERE k = ?', k).toArray()[0];
    return row ? row.v : null;
  }

  private member(id: string): MemberRow | undefined {
    return this.sql.exec<MemberRow>('SELECT * FROM members WHERE id = ?', id).toArray()[0];
  }

  private async authenticate(req: Request, url: URL): Promise<MemberRow | Response> {
    const header = req.headers.get('authorization') ?? '';
    const cred = header.startsWith('Bearer ') ? header.slice(7) : (url.searchParams.get('auth') ?? '');
    const sep = cred.indexOf(':');
    if (sep < 0) return fail(401, 'unauthorized');
    const memberId = cred.slice(0, sep);
    const token = cred.slice(sep + 1);
    const row = this.member(memberId);
    if (!row || !row.token_hash || (await sha256Hex(token)) !== row.token_hash) return fail(401, 'unauthorized');
    if (row.revoked) return fail(403, 'revoked');
    this.sql.exec('UPDATE members SET last_seen = ? WHERE id = ?', Date.now(), memberId);
    return row;
  }

  private broadcast(message: unknown, exceptMember?: string) {
    const text = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      if (exceptMember && this.ctx.getTags(ws).includes(exceptMember)) continue;
      try {
        ws.send(text);
      } catch {
        /* اتصال مقفول */
      }
    }
  }

  private closeMember(memberId: string, reason: string) {
    for (const ws of this.ctx.getWebSockets(memberId)) {
      try {
        ws.send(JSON.stringify({ type: reason }));
        ws.close(4003, reason);
      } catch {
        /* ignore */
      }
    }
  }

  private ownerId(): string | null {
    const row = this.sql.exec<{ id: string }>('SELECT id FROM members WHERE owner = 1 LIMIT 1').toArray()[0];
    return row ? row.id : null;
  }

  private head(): number {
    const row = this.sql.exec<{ s: number | null }>('SELECT MAX(seq) AS s FROM ops').toArray()[0];
    return row?.s ?? 0;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const [, shareId, ...rest] = url.pathname.split('/');
    const action = rest.join('/');
    const method = req.method;

    if (this.meta('deleted')) return fail(404, 'share_deleted');

    if (action === 'init') {
      if (method !== 'POST') return fail(405, 'method_not_allowed');
      if (this.meta('created')) return fail(409, 'exists');
      const body = await readJson(req);
      if (!isToken(body.ownerToken)) return fail(400, 'bad_request');
      const meta = typeof body.meta === 'string' ? body.meta.slice(0, 20000) : '';
      const memberId = crypto.randomUUID();
      const now = Date.now();
      this.sql.exec(
        'INSERT INTO members (id, token_hash, owner, created_at, joined_at, last_seen) VALUES (?, ?, 1, ?, ?, ?)',
        memberId,
        await sha256Hex(body.ownerToken),
        now,
        now,
        now,
      );
      this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?), (?, ?), (?, ?)', 'created', String(now), 'share', shareId, 'meta', meta);
      return json({ shareId, memberId });
    }

    if (!this.meta('created')) return fail(404, 'share_not_found');

    // الانضمام بكود دعوة (مش محتاج توكن لسه)
    if (action === 'join') {
      if (method !== 'POST') return fail(405, 'method_not_allowed');
      const body = await readJson(req);
      if (typeof body.memberId !== 'string' || !isToken(body.inviteSecret) || !isToken(body.token)) {
        return fail(400, 'bad_request');
      }
      const row = this.member(body.memberId);
      if (!row) return fail(404, 'invite_not_found');
      if (row.revoked) return fail(403, 'revoked');
      const tokenHash = await sha256Hex(body.token);
      if (row.token_hash) {
        // إعادة محاولة من نفس الجهاز بعد انقطاع: نقبلها
        if (row.token_hash === tokenHash) return json({ ok: true, meta: this.meta('meta'), ownerId: this.ownerId() });
        return fail(409, 'invite_used');
      }
      if (!row.invite_hash || (await sha256Hex(body.inviteSecret)) !== row.invite_hash) {
        return fail(404, 'invite_not_found');
      }
      const now = Date.now();
      this.sql.exec(
        'UPDATE members SET token_hash = ?, invite_hash = NULL, joined_at = ?, last_seen = ? WHERE id = ?',
        tokenHash,
        now,
        now,
        row.id,
      );
      this.broadcast({ type: 'members' });
      return json({ ok: true, meta: this.meta('meta'), ownerId: this.ownerId() });
    }

    const auth = await this.authenticate(req, url);
    if (auth instanceof Response) return auth;
    const me = auth;

    switch (action) {
      case 'ws': {
        if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return fail(426, 'upgrade_required');
        const pair = new WebSocketPair();
        const [client, server] = Object.values(pair);
        this.ctx.acceptWebSocket(server, [me.id]);
        server.send(JSON.stringify({ type: 'hello', head: this.head() }));
        return new Response(null, { status: 101, webSocket: client });
      }

      case 'meta':
        return json({ meta: this.meta('meta'), ownerId: this.ownerId(), head: this.head() });

      case 'push': {
        if (method !== 'POST') return fail(405, 'method_not_allowed');
        const body = await readJson(req);
        const payloads = body.payloads;
        if (!Array.isArray(payloads) || payloads.length === 0 || payloads.length > MAX_PAYLOADS_PER_PUSH) {
          return fail(400, 'bad_request');
        }
        if (!payloads.every((p) => typeof p === 'string' && p.length > 0 && p.length <= MAX_PAYLOAD_CHARS)) {
          return fail(413, 'payload_too_large');
        }
        const now = Date.now();
        const seqs: number[] = [];
        this.ctx.storage.transactionSync(() => {
          for (const p of payloads as string[]) {
            const row = this.sql
              .exec<{ seq: number }>('INSERT INTO ops (mid, p, at) VALUES (?, ?, ?) RETURNING seq', me.id, p, now)
              .one();
            seqs.push(row.seq);
          }
        });
        this.broadcast({ type: 'ops', head: seqs[seqs.length - 1] }, me.id);
        return json({ seqs });
      }

      case 'pull': {
        const after = Math.max(0, Number(url.searchParams.get('after') ?? 0) || 0);
        const limit = Math.min(MAX_PULL, Math.max(1, Number(url.searchParams.get('limit') ?? MAX_PULL) || MAX_PULL));
        const items = this.sql
          .exec<{ seq: number; mid: string; p: string }>(
            'SELECT seq, mid, p FROM ops WHERE seq > ? ORDER BY seq LIMIT ?',
            after,
            limit + 1,
          )
          .toArray();
        const more = items.length > limit;
        return json({ items: more ? items.slice(0, limit) : items, more, head: this.head() });
      }

      case 'members': {
        const rows = this.sql.exec<MemberRow>('SELECT * FROM members ORDER BY created_at').toArray();
        return json({
          members: rows.map((r) => ({
            id: r.id,
            owner: !!r.owner,
            revoked: !!r.revoked,
            joined: !!r.token_hash,
            joinedAt: r.joined_at,
            lastSeen: r.last_seen,
            online: this.ctx.getWebSockets(r.id).length > 0,
          })),
        });
      }

      case 'invites': {
        if (method !== 'POST') return fail(405, 'method_not_allowed');
        if (!me.owner) return fail(403, 'owner_only');
        const body = await readJson(req);
        if (!isToken(body.inviteSecret)) return fail(400, 'bad_request');
        const memberId = crypto.randomUUID();
        this.sql.exec(
          'INSERT INTO members (id, invite_hash, owner, created_at) VALUES (?, ?, 0, ?)',
          memberId,
          await sha256Hex(body.inviteSecret),
          Date.now(),
        );
        return json({ memberId });
      }

      case 'revoke': {
        if (method !== 'POST') return fail(405, 'method_not_allowed');
        if (!me.owner) return fail(403, 'owner_only');
        const body = await readJson(req);
        const target = typeof body.memberId === 'string' ? this.member(body.memberId) : undefined;
        if (!target) return fail(404, 'member_not_found');
        if (target.owner) return fail(400, 'cannot_revoke_owner');
        this.sql.exec('UPDATE members SET revoked = 1, invite_hash = NULL WHERE id = ?', target.id);
        this.closeMember(target.id, 'revoked');
        this.broadcast({ type: 'members' });
        return json({ ok: true });
      }

      case 'leave': {
        if (method !== 'POST') return fail(405, 'method_not_allowed');
        if (me.owner) return fail(400, 'owner_cannot_leave');
        this.sql.exec('UPDATE members SET revoked = 1 WHERE id = ?', me.id);
        this.closeMember(me.id, 'left');
        this.broadcast({ type: 'members' });
        return json({ ok: true });
      }

      case '': {
        if (method !== 'DELETE') return fail(405, 'method_not_allowed');
        if (!me.owner) return fail(403, 'owner_only');
        this.broadcast({ type: 'deleted' });
        for (const ws of this.ctx.getWebSockets()) {
          try {
            ws.close(4004, 'deleted');
          } catch {
            /* ignore */
          }
        }
        await this.ctx.storage.deleteAll();
        this.migrate();
        this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?)', 'deleted', String(Date.now()));
        return json({ ok: true });
      }

      default:
        return fail(404, 'not_found');
    }
  }

  async webSocketMessage(): Promise<void> {
    // العميل بيبعت ping بس، والرد عليه تلقائي
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {
      /* already closed */
    }
  }
}
