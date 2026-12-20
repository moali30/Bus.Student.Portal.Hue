import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button, Input } from './ui';

export function ProgramsEditor({ value, onChange, disabled }: { value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const p = draft.trim();
    if (!p || value.includes(p)) return;
    onChange([...value, p]);
    setDraft('');
  };
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {value.map((p) => (
          <span key={p} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 py-1 pl-1.5 pr-3 text-sm font-medium text-slate-700">
            {p}
            {!disabled && (
              <button type="button" className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700" onClick={() => onChange(value.filter((x) => x !== p))}>
                <X className="size-3.5" />
              </button>
            )}
          </span>
        ))}
        {value.length === 0 && <span className="text-sm text-slate-400">مفيش برامج</span>}
      </div>
      {!disabled && (
        <div className="mt-3 flex gap-2">
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="اسم برنامج جديد"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
          />
          <Button type="button" onClick={add} icon={<Plus className="size-4" />}>
            إضافة
          </Button>
        </div>
      )}
    </div>
  );
}
