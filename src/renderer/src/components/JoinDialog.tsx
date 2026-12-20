import { useState } from 'react';
import { useNavigate } from 'react-router';
import { KeyRound } from 'lucide-react';
import { call, cleanError } from '../lib/api';
import { Button, Modal, inputClass, cx, useToast } from './ui';

export function JoinDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const navigate = useNavigate();

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      const info = await call('joinShare', code.trim());
      toast('تم الانضمام للمشاركة، والبيانات وصلت');
      setCode('');
      onClose();
      if (info.scopeType === 'course') navigate(`/courses/${info.scopeId}`);
      else navigate(`/years/${info.scopeId}`);
    } catch (e) {
      setError(cleanError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="انضمام لمشاركة"
      subtitle="الصق كود الدعوة اللي وصلك من زميلك"
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" onClick={() => void join()} loading={busy} disabled={!code.trim()} icon={<KeyRound className="size-4" />}>
            انضمام
          </Button>
        </>
      }
    >
      <textarea
        autoFocus
        dir="ltr"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder="HUE1-..."
        className={cx(inputClass, 'h-28 resize-none py-2 font-mono text-xs leading-relaxed')}
      />
      {error && <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p>}
      <p className="mt-3 text-xs leading-relaxed text-slate-500">
        بعد الانضمام، المادة أو السنة هتتنزل على جهازك وتفضل متحفظة عليه حتى لو مفيش نت. أي تعديل منك أو من زميلك بيتزامن أول ما النت يكون موجود.
      </p>
    </Modal>
  );
}
