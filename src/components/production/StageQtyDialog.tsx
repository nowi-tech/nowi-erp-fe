import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Factory } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import TailorPicker from '@/components/production/TailorPicker';
import FabricUsedField, {
  estimateFabric,
  fabricUsedValue,
  type FabricUsedEdit,
} from '@/components/production/FabricUsedField';
import { type ProductionBatch, type SendExtra, type StageQtyItem } from '@/api/production';

/** Pipeline → floor: pieces cut per size and the tailor (whose code suffixes the lot number), or a relabel straight into finishing. */
export default function StageQtyDialog({
  open,
  busy,
  batch,
  onClose,
  onConfirm,
}: {
  open: boolean;
  busy: boolean;
  batch: ProductionBatch | null;
  onClose: () => void;
  onConfirm: (items: StageQtyItem[], extra?: SendExtra) => void;
}) {
  const { t } = useTranslation();
  const [qty, setQty] = useState<Record<string, number>>({});
  const [tailorId, setTailorId] = useState<number | ''>('');
  const [fabricUsed, setFabricUsed] = useState<FabricUsedEdit>(null);
  const [relabel, setRelabel] = useState(false);

  useEffect(() => {
    if (!open || !batch) return;
    // Seeded with the plan; cutting over plan is allowed, it happens on the floor.
    setQty(
      Object.fromEntries(batch.sizes.map((s) => [s.sku, Math.max(0, s.qtyPlanned - s.qtyCut)])),
    );
    setTailorId(batch.tailorId ?? '');
    setFabricUsed(null);
    setRelabel(false);
  }, [open, batch]);

  const total = useMemo(() => Object.values(qty).reduce((a, b) => a + b, 0), [qty]);

  if (!batch) return null;
  const estimate = estimateFabric(batch, qty);
  const used = Number(fabricUsedValue(fabricUsed, estimate));

  const set = (sku: string, raw: string) =>
    setQty((p) => ({ ...p, [sku]: Math.max(0, Number.parseInt(raw, 10) || 0) }));
  const verb = relabel
    ? t('admin.production.relabel', { defaultValue: 'Relabeling' })
    : t('admin.production.stage.cutting', { defaultValue: 'Cutting' });
  // The server refuses a cut with no fabric; a relabel uses none.
  const noFabric = !relabel && batch.fabric == null;
  const fabricIssued = (batch.fabric?.issued ?? 0) > 0;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidthClassName="max-w-2xl"
      title={
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-primary)]">
            {verb}
          </div>
          <div className="truncate text-base font-semibold">
            {batch.name ?? batch.styleRef ?? batch.batchNo}
          </div>
          <div className="truncate font-mono text-[11px] font-normal text-[var(--color-muted-foreground)]">
            {batch.batchNo}
            {batch.tailorName ? ` · ${batch.tailorName}` : ''}
          </div>
        </div>
      }
      footer={
        <>
          <Button variant="outline" size="sm" disabled={busy} onClick={onClose}>
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </Button>
          <Button
            size="sm"
            disabled={
              busy ||
              total <= 0 ||
              noFabric ||
              (!relabel && (tailorId === '' || (batch.fabric != null && !(used > 0))))
            }
            title={
              noFabric
                ? t('admin.production.blockedNoFabricColour', { defaultValue: 'Set fabric first.' })
                : undefined
            }
            onClick={() =>
              onConfirm(
                batch.sizes.map((s) => ({ sku: s.sku, qty: qty[s.sku] ?? 0 })),
                relabel
                  ? { relabel: true }
                  : {
                      tailorId: tailorId === '' ? undefined : tailorId,
                      ...(batch.fabric && used > 0 ? { fabricUsed: used } : {}),
                    },
              )
            }
          >
            <Factory size={14} />
            <span className="ml-1">
              {t('admin.production.stage.confirm', {
                defaultValue: '{{verb}} · {{n}}',
                verb,
                n: total,
              })}
            </span>
          </Button>
        </>
      }
    >
      {/* Relabeling drops planned fabric, but fabric already issued must come back first. */}
      <label
        className="mb-4 flex cursor-pointer items-center gap-2 text-sm font-medium has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60"
        title={
          fabricIssued
            ? t('admin.production.relabelFabricIssued', { defaultValue: 'Fabric is issued to this lot. Return it first.' })
            : undefined
        }
      >
        <input
          type="checkbox"
          className="h-4 w-4 accent-[var(--color-primary)]"
          checked={relabel}
          disabled={fabricIssued}
          onChange={(e) => setRelabel(e.target.checked)}
        />
        {t('admin.production.relabel', { defaultValue: 'Relabeling' })}
      </label>

      {!relabel && (
        <div className="mb-4">
          <label className="mb-1 block text-xs font-medium">
            {t('admin.production.stage.tailor', { defaultValue: 'Tailor' })}
          </label>
          <TailorPicker
            value={tailorId === '' ? null : tailorId}
            onChange={(id) => setTailorId(id ?? '')}
          />
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--color-border)] text-[10.5px] uppercase tracking-wider text-[var(--color-muted-foreground)]">
              <th className="py-2 pr-3 text-left font-semibold">
                {t('admin.production.size', { defaultValue: 'Size' })}
              </th>
              <th className="py-2 pr-3 text-right font-semibold">
                {t('admin.production.stage.prev.qtyPlanned', { defaultValue: 'Planned' })}
              </th>
              <th className="py-2 pr-3 text-left font-semibold">{verb}</th>
            </tr>
          </thead>
          <tbody>
            {batch.sizes.map((s) => (
              <tr key={s.sku} className="border-b border-[var(--color-border)]/60">
                <td className="py-2 pr-3 font-semibold">{s.size}</td>
                <td className="py-2 pr-3 text-right text-[var(--color-muted-foreground)]">
                  {s.qtyPlanned}
                </td>
                <td className="py-2 pr-3">
                  <Input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    className="h-9 w-24 text-center text-sm font-semibold"
                    value={qty[s.sku] === 0 ? '' : String(qty[s.sku] ?? '')}
                    placeholder="0"
                    onChange={(e) => set(s.sku, e.target.value)}
                    aria-label={t('admin.production.send.qtyFor', {
                      defaultValue: 'Quantity for size {{size}}',
                      size: s.size,
                    })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!relabel && batch.fabric && total > 0 && (
        <FabricUsedField
          fabric={batch.fabric}
          estimate={estimate}
          value={fabricUsed}
          onChange={setFabricUsed}
        />
      )}
    </Dialog>
  );
}
