import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { AlterationEntry } from '@/api/alteration';

/** One handover challan of the picked returns, warehouse → production. */
export default function CreateHandoverDialog({
  entries,
  busy,
  onClose,
  onConfirm,
}: {
  /** null = closed. */
  entries: AlterationEntry[] | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: (notes: string) => void;
}) {
  const { t } = useTranslation();
  const [notes, setNotes] = useState('');
  const open = entries != null;
  useEffect(() => {
    if (open) setNotes('');
  }, [open]);

  const pieces = (entries ?? []).reduce((a, e) => a + e.qtyIn, 0);
  return (
    <Dialog
      open={open}
      onClose={() => !busy && onClose()}
      maxWidthClassName="max-w-md"
      title={
        <div className="text-base font-semibold">
          {t('admin.alteration.handover.title', { defaultValue: 'Challan to production' })}
        </div>
      }
      footer={
        <>
          <Button variant="outline" size="sm" disabled={busy} onClick={onClose}>
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </Button>
          <Button size="sm" disabled={busy || !entries?.length} onClick={() => onConfirm(notes.trim())}>
            {busy
              ? t('common.saving', { defaultValue: 'Saving…' })
              : t('admin.alteration.handover.create', { defaultValue: 'Create challan · {{n}} pcs', n: pieces })}
          </Button>
        </>
      }
    >
      {entries && (
        <div className="space-y-4">
          <ul className="max-h-64 divide-y divide-[var(--color-border)] overflow-y-auto rounded-md border border-[var(--color-border)] text-sm">
            {entries.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="min-w-0 truncate">
                  <span className="font-mono text-xs">{e.entryNo}</span>
                  <span className="ml-2 text-[var(--color-muted-foreground)]">{e.styleRef}</span>
                </span>
                <span className="shrink-0 tabular-nums font-semibold">{e.qtyIn}</span>
              </li>
            ))}
          </ul>
          <div>
            <Label>{t('admin.alteration.handover.notes', { defaultValue: 'Notes' })}</Label>
            <Textarea value={notes} onChange={(ev) => setNotes(ev.target.value)} rows={2} maxLength={1000} />
          </div>
        </div>
      )}
    </Dialog>
  );
}
