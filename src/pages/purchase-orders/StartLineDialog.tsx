import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2 } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import SizePills from '@/components/production/SizePills';
import { SIZE_PRESETS } from '@/lib/sizes';
import type { CreateBatchBody } from '@/api/production';
import type { PurchaseOrderLine } from '@/api/purchaseOrders';

type Lot = Record<string, number>;

/** Splits a PO line into one or more lots for the pipeline; a total off the line qty warns, never blocks. */
export default function StartLineDialog({
  line,
  busy,
  onClose,
  onConfirm,
}: {
  line: PurchaseOrderLine | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: (batches: CreateBatchBody[]) => void;
}) {
  const { t } = useTranslation();
  const [sizes, setSizes] = useState<string[]>([]);
  const [lots, setLots] = useState<Lot[]>([{}]);

  useEffect(() => {
    if (!line) return;
    setSizes([]);
    setLots([{}]);
  }, [line]);

  if (!line) return null;
  const code = line.style.styleId ?? '';
  const ordered = SIZE_PRESETS.filter((s) => sizes.includes(s));
  const lotTotal = (l: Lot) => ordered.reduce((a, s) => a + (l[s] ?? 0), 0);
  const total = lots.reduce((a, l) => a + lotTotal(l), 0);
  // What this start should cover: the line less what earlier lots already planned.
  const target = Math.max(0, line.qty - line.progress.planned);
  const diff = total - target;
  const dirty = sizes.length > 0 || total > 0;

  const setQty = (i: number, size: string, raw: string) => {
    const n = Math.max(0, Number.parseInt(raw, 10) || 0);
    setLots((prev) => prev.map((l, j) => (j === i ? { ...l, [size]: n } : l)));
  };

  const submit = () =>
    onConfirm(
      lots
        .filter((l) => lotTotal(l) > 0)
        .map((l) => ({
          origin: 'style',
          styleId: line.style.id,
          productionType: 'bulk',
          items: ordered
            .filter((s) => (l[s] ?? 0) > 0)
            .map((s) => ({ sku: `${code}-${s}`, size: s, qtyPlanned: l[s] })),
        })),
    );

  return (
    <Dialog
      open
      onClose={onClose}
      confirmOnClose={dirty && !busy}
      maxWidthClassName="max-w-3xl"
      title={
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-primary)]">
            {t('po.start.eyebrow', { defaultValue: 'Start line {{n}}', n: line.lineNo })}
          </div>
          <div className="text-base font-semibold">
            {code} · {line.description}
          </div>
        </div>
      }
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className={`text-sm ${diff === 0 ? 'text-[var(--color-muted-foreground)]' : 'text-amber-700'}`}>
            {t('po.start.total', { defaultValue: '{{total}} of {{target}} pcs', total, target })}
            {diff > 0 && ` · ${t('po.start.over', { defaultValue: 'over by {{n}}', n: diff })}`}
            {diff < 0 && total > 0 && ` · ${t('po.start.short', { defaultValue: 'short by {{n}}', n: -diff })}`}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={busy}>
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button onClick={submit} disabled={busy || total === 0}>
              {busy
                ? t('common.saving', { defaultValue: 'Saving…' })
                : t('po.start.toPipeline', { defaultValue: 'Add to pipeline · {{n}}', n: total })}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <div className="mb-1 text-xs text-[var(--color-muted-foreground)]">
            {t('po.start.sizes', { defaultValue: 'Pick sizes' })}
          </div>
          <SizePills
            sizes={[...SIZE_PRESETS]}
            isOn={(s) => sizes.includes(s)}
            onToggle={(s) => setSizes((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]))}
          />
        </div>

        {ordered.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-[var(--color-muted-foreground)]">
              <tr>
                <th className="py-1 pr-2">{t('po.start.lot', { defaultValue: 'Lot' })}</th>
                {ordered.map((s) => (
                  <th key={s} className="px-1 py-1 text-center">{s}</th>
                ))}
                <th className="px-1 py-1 text-right">{t('po.pieces', { defaultValue: 'Pieces' })}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lots.map((l, i) => (
                <tr key={i} className="border-t border-[var(--color-border)]">
                  <td className="py-1.5 pr-2 text-[var(--color-muted-foreground)]">{i + 1}</td>
                  {ordered.map((s) => (
                    <td key={s} className="px-1 py-1.5">
                      <Input
                        className="h-9 w-16 text-center text-[13px]"
                        type="number"
                        min={0}
                        value={l[s] ? String(l[s]) : ''}
                        onChange={(e) => setQty(i, s, e.target.value)}
                      />
                    </td>
                  ))}
                  <td className="px-1 py-1.5 text-right tabular-nums">{lotTotal(l)}</td>
                  <td className="py-1.5 pl-1">
                    {lots.length > 1 && (
                      <Button
                        size="xs"
                        variant="outline"
                        aria-label={t('po.start.removeLot', { defaultValue: 'Remove lot' })}
                        onClick={() => setLots((prev) => prev.filter((_, j) => j !== i))}
                      >
                        <Trash2 size={14} />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {ordered.length > 0 && (
          <Button size="sm" variant="outline" onClick={() => setLots((prev) => [...prev, {}])}>
            <Plus size={16} />
            {t('po.start.addLot', { defaultValue: 'Add lot' })}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
