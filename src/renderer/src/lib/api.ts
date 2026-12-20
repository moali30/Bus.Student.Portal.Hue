import { useCallback, useEffect, useRef, useState } from 'react';
import type { Api, ApiMethod, Events } from '@shared/api';
import type { ChangeEvent } from '@shared/types';

export function cleanError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.replace(/^Error invoking remote method '[^']+':\s*/, '').replace(/^Error:\s*/, '');
}

export function call<M extends ApiMethod>(method: M, ...args: Parameters<Api[M]>): Promise<Awaited<ReturnType<Api[M]>>> {
  return window.marsad.call(method, ...args);
}

export function on<E extends keyof Events>(event: E, cb: (p: Events[E]) => void): () => void {
  return window.marsad.on(event, cb);
}

export type ChangeMatcher = (ev: ChangeEvent) => boolean;

/**
 * تحميل بيانات من العملية الرئيسية، وإعادة التحميل تلقائياً لما تتغير
 * (تعديل محلي أو تعديل وصل من جهاز تاني)
 */
export function useLive<T>(load: () => Promise<T>, deps: unknown[], match: ChangeMatcher = () => true) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadRef = useRef(load);
  const matchRef = useRef(match);
  loadRef.current = load;
  matchRef.current = match;
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const my = ++seq.current;
    try {
      const d = await loadRef.current();
      if (my === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (my === seq.current) setError(cleanError(e));
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    void reload();
    let pending: ReturnType<typeof setTimeout> | null = null;
    const off = on('changed', (ev) => {
      if (!ev.all && !matchRef.current(ev)) return;
      if (pending) return;
      pending = setTimeout(() => {
        pending = null;
        void reload();
      }, 40);
    });
    return () => {
      off();
      if (pending) clearTimeout(pending);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, loading, error, reload, setData };
}

export function fmtDate(ms: number | null | undefined, withTime = true): string {
  if (!ms) return '—';
  const d = new Date(ms);
  const date = d.toLocaleDateString('ar-EG-u-nu-latn', { year: 'numeric', month: 'short', day: 'numeric' });
  if (!withTime) return date;
  const time = d.toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
  return `${date} — ${time}`;
}

export function timeAgo(ms: number | null | undefined): string {
  if (!ms) return 'أبداً';
  const diff = Math.max(0, Date.now() - ms);
  const s = Math.floor(diff / 1000);
  if (s < 45) return 'دلوقتي';
  const m = Math.floor(s / 60);
  if (m < 60) return m <= 1 ? 'من دقيقة' : m === 2 ? 'من دقيقتين' : m <= 10 ? `من ${m} دقايق` : `من ${m} دقيقة`;
  const h = Math.floor(m / 60);
  if (h < 24) return h === 1 ? 'من ساعة' : h === 2 ? 'من ساعتين' : `من ${h} ساعات`;
  const d = Math.floor(h / 24);
  if (d < 30) return d === 1 ? 'امبارح' : d === 2 ? 'من يومين' : `من ${d} أيام`;
  return fmtDate(ms, false);
}
