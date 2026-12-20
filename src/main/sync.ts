/**
 * محرك المزامنة: بيبعت التعديلات المحلية لكل مشاركة، وبيسحب تعديلات الباقيين.
 * - بيشتغل في الخلفية، والبرنامج شغال عادي من غير نت
 * - لما النت يرجع بيبعت كل اللي اتراكم
 * - اتصال WebSocket مع السيرفر عشان التعديلات توصل لحظياً، ومعاه سحب دوري احتياطي
 */
import { decodeInvite, decrypt, encodeInvite, encrypt, newInviteSecret, newShareKey, randomToken } from './crypto';
import { RelayClient, RelayError, type Credentials, type RemoteMember } from './relay-client';
import type { ShareRow, Store } from './store';
import {
  FULL_PERMS,
  type MemberPerms,
  type Op,
  type ShareInfo,
  type ShareScopeType,
  type ShareStatus,
  type SyncOverview,
} from '../shared/types';

const OPS_PER_PAYLOAD = 300;
const PAYLOADS_PER_PUSH = 20;
const POLL_MS = 20000;

interface ShareMeta {
  v: 1;
  scopeType: ShareScopeType;
  scopeId: string;
  yearId: string;
}

export interface SyncOptions {
  pollMs?: number;
  sockets?: boolean;
}

export class SyncEngine {
  readonly relay: RelayClient;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private running = new Map<string, Promise<void>>();
  private again = new Set<string>();
  private sockets = new Map<string, { ws: WebSocket; ping: ReturnType<typeof setInterval> }>();
  private reconnect = new Map<string, { timer: ReturnType<typeof setTimeout> | null; delay: number }>();
  private poll: ReturnType<typeof setInterval> | null = null;
  private statusListeners = new Set<() => void>();
  private stopped = true;
  private live = new Map<string, ShareStatus>();

  constructor(
    private readonly store: Store,
    relayUrl: () => string,
    private readonly opts: SyncOptions = {},
  ) {
    this.relay = new RelayClient(relayUrl);
    store.onOutbox((ids) => ids.forEach((id) => this.kick(id)));
  }

  start() {
    this.stopped = false;
    for (const sh of this.store.shares()) this.ensureSocket(sh);
    this.kickAll();
    this.poll = setInterval(() => this.kickAll(), this.opts.pollMs ?? POLL_MS);
  }

  stop() {
    this.stopped = true;
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    for (const id of [...this.sockets.keys()]) this.closeSocket(id);
    for (const r of this.reconnect.values()) if (r.timer) clearTimeout(r.timer);
    this.reconnect.clear();
  }

  /** بيستنى لحد ما كل المزامنات الشغالة تخلص (للاختبارات والإغلاق) */
  async idle() {
    for (let i = 0; i < 50; i++) {
      if (!this.timers.size && !this.running.size) return;
      await Promise.all([...this.running.values()]);
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  onStatus(fn: () => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  private notify() {
    for (const fn of this.statusListeners) fn();
  }

  private cred(sh: ShareRow): Credentials {
    return { memberId: sh.member_id, token: sh.token };
  }

  private isActive(sh: ShareRow | undefined): sh is ShareRow {
    return !!sh && sh.status !== 'revoked' && sh.status !== 'deleted';
  }

  kickAll() {
    for (const sh of this.store.shares()) if (this.isActive(sh)) this.kick(sh.id);
  }

  kick(shareId: string, delay = 150) {
    if (this.stopped) return;
    if (this.timers.has(shareId)) return;
    this.timers.set(
      shareId,
      setTimeout(() => {
        this.timers.delete(shareId);
        void this.run(shareId);
      }, delay),
    );
  }

  /** مزامنة فورية لكل المشاركات (زرار "زامن الآن") */
  async syncNow() {
    const ids = this.store.shares().filter((s) => this.isActive(s)).map((s) => s.id);
    await Promise.all(ids.map((id) => this.run(id)));
  }

  private async run(shareId: string): Promise<void> {
    const current = this.running.get(shareId);
    if (current) {
      this.again.add(shareId);
      return current;
    }
    const p = this.cycle(shareId).finally(() => {
      this.running.delete(shareId);
      if (this.again.delete(shareId)) this.kick(shareId, 50);
    });
    this.running.set(shareId, p);
    return p;
  }

  private setLive(shareId: string, status: ShareStatus | null) {
    if (status) this.live.set(shareId, status);
    else this.live.delete(shareId);
    this.notify();
  }

  private async cycle(shareId: string) {
    const sh = this.store.share(shareId);
    if (!this.isActive(sh)) return;
    this.setLive(shareId, 'syncing');
    try {
      await this.push(sh);
      await this.pull(sh);
      this.store.updateShare(shareId, { status: 'ok', error: null, last_sync_at: Date.now() });
      this.ensureSocket(this.store.share(shareId));
    } catch (e) {
      this.handleError(shareId, e);
    } finally {
      this.setLive(shareId, null);
      this.store.emit({ years: [], courses: [], shares: true });
    }
  }

  private handleError(shareId: string, e: unknown) {
    if (e instanceof RelayError) {
      if (e.offline) {
        this.store.updateShare(shareId, { status: 'offline', error: null });
        return;
      }
      if (e.code === 'revoked') {
        this.store.updateShare(shareId, { status: 'revoked', error: null });
        this.closeSocket(shareId);
        return;
      }
      if (e.code === 'share_deleted' || e.code === 'share_not_found') {
        this.store.updateShare(shareId, { status: 'deleted', error: null });
        this.closeSocket(shareId);
        return;
      }
      this.store.updateShare(shareId, { status: 'error', error: `${e.code}: ${e.message}` });
      return;
    }
    this.store.updateShare(shareId, { status: 'error', error: (e as Error)?.message ?? String(e) });
  }

  private async push(sh: ShareRow) {
    for (let guard = 0; guard < 1000; guard++) {
      const ops = this.store.pendingOps(sh.id, OPS_PER_PAYLOAD * PAYLOADS_PER_PUSH);
      if (!ops.length) return;
      const payloads: string[] = [];
      const groups: string[][] = [];
      for (let i = 0; i < ops.length; i += OPS_PER_PAYLOAD) {
        const chunk = ops.slice(i, i + OPS_PER_PAYLOAD);
        payloads.push(encrypt(sh.key, sh.id, chunk));
        groups.push(chunk.map((o) => o.id));
      }
      await this.relay.push(sh.id, this.cred(sh), payloads);
      this.store.ackOps(sh.id, groups.flat());
    }
  }

  private async pull(sh: ShareRow) {
    let after = sh.last_seq;
    for (let guard = 0; guard < 10000; guard++) {
      const res = await this.relay.pull(sh.id, this.cred(sh), after);
      for (const item of res.items) {
        let ops: Op[] = [];
        try {
          ops = decrypt<Op[]>(sh.key, sh.id, item.p);
        } catch {
          ops = []; // حزمة تالفة أو مش متشفرة بمفتاحنا: نتجاهلها
        }
        if (Array.isArray(ops) && ops.length) {
          // نتأكد إن السنة معروفة لمشاركة المادة قبل التطبيق
          if (!sh.year_id) {
            const y = ops.find((o) => o && o.c === sh.scope_id && o.y)?.y;
            if (y) {
              this.store.updateShare(sh.id, { year_id: y });
              sh.year_id = y;
            }
          }
          this.store.applyRemote(sh.id, item.mid, ops);
        }
        after = item.seq;
      }
      if (res.items.length) this.store.updateShare(sh.id, { last_seq: after });
      if (!res.more) return;
    }
  }

  // ───────────────────────── الاتصال اللحظي ─────────────────────────

  private ensureSocket(sh: ShareRow | undefined) {
    if (this.stopped || this.opts.sockets === false || !this.isActive(sh) || this.sockets.has(sh.id)) return;
    if (typeof WebSocket === 'undefined') return;
    const r = this.reconnect.get(sh.id);
    if (r?.timer) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.relay.socketUrl(sh.id, this.cred(sh)));
    } catch {
      this.scheduleReconnect(sh.id);
      return;
    }
    const ping = setInterval(() => {
      try {
        if (ws.readyState === WebSocket.OPEN) ws.send('ping');
      } catch {
        /* ignore */
      }
    }, 25000);
    this.sockets.set(sh.id, { ws, ping });
    ws.addEventListener('open', () => {
      this.reconnect.set(sh.id, { timer: null, delay: 2000 });
    });
    ws.addEventListener('message', (ev) => {
      const text = typeof ev.data === 'string' ? ev.data : '';
      if (text === 'pong') return;
      let msg: { type?: string } = {};
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }
      if (msg.type === 'ops' || msg.type === 'revoked' || msg.type === 'deleted' || msg.type === 'left') this.kick(sh.id, 50);
      if (msg.type === 'members') this.store.emit({ years: [], courses: [], shares: true });
    });
    const onGone = () => {
      const entry = this.sockets.get(sh.id);
      if (entry?.ws !== ws) return;
      clearInterval(entry.ping);
      this.sockets.delete(sh.id);
      this.scheduleReconnect(sh.id);
    };
    ws.addEventListener('close', onGone);
    ws.addEventListener('error', onGone);
  }

  private scheduleReconnect(shareId: string) {
    if (this.stopped) return;
    const sh = this.store.share(shareId);
    if (!this.isActive(sh)) return;
    const r = this.reconnect.get(shareId) ?? { timer: null, delay: 2000 };
    if (r.timer) return;
    r.timer = setTimeout(() => {
      r.timer = null;
      r.delay = Math.min(60000, r.delay * 2);
      this.ensureSocket(this.store.share(shareId));
      this.kick(shareId);
    }, r.delay);
    this.reconnect.set(shareId, r);
  }

  private closeSocket(shareId: string) {
    const entry = this.sockets.get(shareId);
    if (!entry) return;
    clearInterval(entry.ping);
    this.sockets.delete(shareId);
    try {
      entry.ws.close();
    } catch {
      /* ignore */
    }
  }

  // ───────────────────────── إدارة المشاركات ─────────────────────────

  overview(): SyncOverview {
    const shares = this.store.shares();
    const active = shares.filter((s) => this.isActive(s));
    const pending = this.store.pendingCount();
    const lastSyncAt = shares.reduce<number | null>((m, s) => (s.last_sync_at && (!m || s.last_sync_at > m) ? s.last_sync_at : m), null);
    let state: SyncOverview['state'] = 'local';
    if (active.length) {
      state = 'ok';
      if (active.some((s) => s.status === 'error')) state = 'error';
      if (active.some((s) => s.status === 'offline')) state = 'offline';
      if (this.live.size) state = 'syncing';
    }
    return { state, pending, lastSyncAt, shares: active.length };
  }

  /** مشاركة سنة أو مادة (المالك) */
  async createShare(scopeType: ShareScopeType, scopeId: string): Promise<ShareInfo> {
    let yearId = scopeId;
    if (scopeType === 'course') {
      const c = this.store.course(scopeId);
      if (!c) throw new Error('المادة مش موجودة');
      yearId = c.yearId;
    } else if (!this.store.year(scopeId)) throw new Error('السنة مش موجودة');
    const access = this.store.access(yearId, scopeType === 'course' ? scopeId : null);
    if (access.role !== 'owner') throw new Error('مينفعش تشارك بيانات جاتلك من مشاركة حد تاني');

    const ownerToken = randomToken();
    const key = newShareKey();
    const meta: ShareMeta = { v: 1, scopeType, scopeId, yearId };
    const res = await this.relay.createShare(ownerToken, encrypt(key, 'meta', meta));
    this.store.insertShare({
      id: res.shareId,
      role: 'owner',
      scope_type: scopeType,
      scope_id: scopeId,
      year_id: yearId,
      key,
      member_id: res.memberId,
      token: ownerToken,
      owner_member_id: res.memberId,
      status: 'pending',
      created_at: Date.now(),
    });
    this.store.mutate([
      { e: 'member', i: res.memberId, f: 'name', v: this.store.deviceName, y: null, c: null, s: res.shareId },
      { e: 'member', i: res.memberId, f: 'owner', v: true, y: null, c: null, s: res.shareId },
      { e: 'member', i: res.memberId, f: 'perms', v: FULL_PERMS, y: null, c: null, s: res.shareId },
    ]);
    this.store.enqueueSnapshot(res.shareId);
    this.ensureSocket(this.store.share(res.shareId));
    this.kick(res.shareId);
    const row = this.store.share(res.shareId)!;
    return this.store.shareInfo(row);
  }

  private ownedShare(shareId: string): ShareRow {
    const sh = this.store.share(shareId);
    if (!sh) throw new Error('المشاركة مش موجودة');
    if (sh.role !== 'owner') throw new Error('المالك بس يقدر يعمل كده');
    return sh;
  }

  /** إضافة شخص للمشاركة: بيرجع كود الدعوة */
  async inviteMember(shareId: string, name: string, perms: MemberPerms): Promise<{ memberId: string; code: string }> {
    const sh = this.ownedShare(shareId);
    const inviteSecret = newInviteSecret();
    const res = await this.relay.invite(shareId, this.cred(sh), inviteSecret);
    this.store.mutate([
      { e: 'member', i: res.memberId, f: 'name', v: name.trim() || 'زميل', y: null, c: null, s: shareId },
      { e: 'member', i: res.memberId, f: 'perms', v: perms, y: null, c: null, s: shareId },
      { e: 'member', i: res.memberId, f: 'owner', v: false, y: null, c: null, s: shareId },
      { e: 'member', i: res.memberId, f: 'revoked', v: false, y: null, c: null, s: shareId },
    ]);
    const code = encodeInvite({ shareId, memberId: res.memberId, inviteSecret, key: sh.key });
    this.store.setSetting(`invite:${res.memberId}`, code);
    return { memberId: res.memberId, code };
  }

  inviteCode(memberId: string): string | null {
    return this.store.getSetting<string>(`invite:${memberId}`) ?? null;
  }

  updateMember(shareId: string, memberId: string, patch: { name?: string; perms?: MemberPerms }) {
    this.ownedShare(shareId);
    const changes = [];
    if (patch.name !== undefined) changes.push({ e: 'member' as const, i: memberId, f: 'name', v: patch.name, y: null, c: null, s: shareId });
    if (patch.perms) changes.push({ e: 'member' as const, i: memberId, f: 'perms', v: patch.perms, y: null, c: null, s: shareId });
    return this.store.mutate(changes);
  }

  async revokeMember(shareId: string, memberId: string) {
    const sh = this.ownedShare(shareId);
    await this.relay.revoke(shareId, this.cred(sh), memberId);
    this.store.mutate([{ e: 'member', i: memberId, f: 'revoked', v: true, y: null, c: null, s: shareId }]);
    this.store.setSetting(`invite:${memberId}`, null);
  }

  async remoteMembers(shareId: string): Promise<RemoteMember[]> {
    const sh = this.store.share(shareId);
    if (!sh) return [];
    return (await this.relay.members(shareId, this.cred(sh))).members;
  }

  /** إيقاف المشاركة نهائياً (المالك): البيانات بتفضل عنده */
  async deleteShare(shareId: string) {
    const sh = this.ownedShare(shareId);
    try {
      await this.relay.deleteShare(shareId, this.cred(sh));
    } catch (e) {
      if (!(e instanceof RelayError) || (e.code !== 'share_deleted' && e.code !== 'share_not_found')) throw e;
    }
    this.closeSocket(shareId);
    this.store.removeShareLocal(shareId, false);
    this.notify();
  }

  /** الانضمام لمشاركة بكود دعوة */
  async joinShare(code: string): Promise<ShareInfo> {
    const inv = decodeInvite(code);
    if (!inv) throw new Error('الكود ده مش صحيح. اتأكد إنك نسخته كله');
    const existing = this.store.share(inv.shareId);
    if (existing) {
      if (existing.role === 'owner') throw new Error('دي مشاركة إنت اللي عاملها');
      if (existing.status !== 'revoked' && existing.status !== 'deleted') throw new Error('إنت منضم للمشاركة دي بالفعل');
      this.store.removeShareLocal(existing.id, false);
    }

    const token = randomToken();
    let res;
    try {
      res = await this.relay.join(inv.shareId, inv.memberId, inv.inviteSecret, token);
    } catch (e) {
      if (e instanceof RelayError) {
        if (e.offline) throw new Error('مفيش اتصال بالسيرفر. اتأكد من النت وجرب تاني');
        if (e.code === 'invite_used') throw new Error('الكود ده اتستخدم قبل كده على جهاز تاني. اطلب كود جديد');
        if (e.code === 'revoked') throw new Error('الدعوة دي اتلغت');
        if (e.code === 'invite_not_found' || e.code === 'share_not_found' || e.code === 'share_deleted') {
          throw new Error('الدعوة مش موجودة أو المشاركة اتقفلت');
        }
      }
      throw e;
    }
    let meta: ShareMeta;
    try {
      meta = decrypt<ShareMeta>(inv.key, 'meta', res.meta ?? '');
    } catch {
      throw new Error('الكود ده مش صحيح (المفتاح مش مطابق)');
    }
    const yearShares = this.store.shares().filter((s) => s.year_id === meta.yearId);
    if (yearShares.some((s) => s.role === 'owner') || (this.store.year(meta.yearId) && !yearShares.length)) {
      throw new Error('البيانات دي أصلاً بتاعتك على الجهاز ده');
    }
    this.store.insertShare({
      id: inv.shareId,
      role: 'member',
      scope_type: meta.scopeType,
      scope_id: meta.scopeId,
      year_id: meta.yearId,
      key: inv.key,
      member_id: inv.memberId,
      token,
      owner_member_id: res.ownerId,
      status: 'pending',
      created_at: Date.now(),
    });
    await this.run(inv.shareId);
    this.ensureSocket(this.store.share(inv.shareId));
    return this.store.shareInfo(this.store.share(inv.shareId)!);
  }

  /** الخروج من مشاركة (عضو) */
  async leaveShare(shareId: string, deleteData: boolean) {
    const sh = this.store.share(shareId);
    if (!sh || sh.role !== 'member') throw new Error('المشاركة مش موجودة');
    if (this.isActive(sh)) {
      try {
        await this.relay.leave(shareId, this.cred(sh));
      } catch (e) {
        if (e instanceof RelayError && e.offline) throw new Error('محتاج نت عشان تخرج من المشاركة');
        // ملغية أو محذوفة بالفعل: نكمل
      }
    }
    this.closeSocket(shareId);
    this.store.removeShareLocal(shareId, deleteData);
    this.notify();
  }
}
