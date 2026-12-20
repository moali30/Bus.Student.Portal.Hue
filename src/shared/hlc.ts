/**
 * ساعة منطقية هجينة (HLC): بتدي كل تعديل ختم زمني قابل للمقارنة بين الأجهزة
 * حتى لو ساعات الأجهزة مش مظبوطة بالظبط. الختم نص بيترتب أبجدياً:
 *   <الوقت بالملي ثانية base36 (9)>.<عدّاد base36 (4)>.<معرّف الجهاز>
 * التعديل صاحب الختم الأكبر هو اللي بيكسب (آخر تعديل يفضل).
 */
export class Hlc {
  private last = 0;
  private counter = 0;

  constructor(
    private readonly deviceId: string,
    private readonly now: () => number = Date.now,
  ) {}

  tick(): string {
    const wall = this.now();
    if (wall > this.last) {
      this.last = wall;
      this.counter = 0;
    } else {
      this.counter++;
    }
    return format(this.last, this.counter, this.deviceId);
  }

  /** لما يوصل تعديل من جهاز تاني: نقدّم الساعة عشان التعديلات الجاية تبقى بعده */
  receive(remote: string) {
    const p = parse(remote);
    if (!p) return;
    const wall = this.now();
    if (p.ms > this.last && p.ms > wall) {
      this.last = p.ms;
      this.counter = p.counter;
    } else if (p.ms === this.last) {
      this.counter = Math.max(this.counter, p.counter);
    }
  }
}

export function format(ms: number, counter: number, deviceId: string): string {
  return `${ms.toString(36).padStart(9, '0')}.${counter.toString(36).padStart(4, '0')}.${deviceId}`;
}

export function parse(t: string): { ms: number; counter: number; device: string } | null {
  const parts = t.split('.');
  if (parts.length < 3) return null;
  const ms = parseInt(parts[0], 36);
  const counter = parseInt(parts[1], 36);
  if (!Number.isFinite(ms) || !Number.isFinite(counter)) return null;
  return { ms, counter, device: parts.slice(2).join('.') };
}

export function hlcTime(t: string): number {
  return parse(t)?.ms ?? 0;
}
