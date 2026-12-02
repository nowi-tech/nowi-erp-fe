import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2 } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/toast';
import SizePills from '@/components/production/SizePills';
import TailorPicker from '@/components/production/TailorPicker';
import FabricPicker from '@/components/styles/intake/FabricPicker';
import { listFabrics } from '@/api/styles';
import type { Fabric } from '@/api/types';
import { SIZE_PRESETS, sizeKey } from '@/lib/sizes';
import { getStyleSizes, type CreateBatchBody } from '@/api/production';
import type { PurchaseOrderLine } from '@/api/purchaseOrders';

type Lot = Record<string, number>;

/** Splits a PO line into one or more lots, for the pipeline or straight to the floor; a total off the line qty warns, never blocks. */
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
  // Straight to the floor: one tailor and fabric for this start; cutting records each lot's own metres.
  const [used, setUsed] = useState<string[]>(['']);
  const [tailorId, setTailorId] = useState<number | null>(null);
  const [fabrics, setFabrics] = useState<Fabric[]>([]);
  const [fabricPick, setFabricPick] = useState<{ fabricId: number; fabricColourId: number | null } | null>(null);
  // A repeat style's saved SKU per size; only a size it never had gets `<Style #>-<size>`.
  const [known, setKnown] = useState<Record<string, string>>({});
  const toast = useToast();

  useEffect(() => {
    if (!line) return;
    let live = true;
    setKnown({});
    void getStyleSizes(line.style.id)
      .then((r) => live && setKnown(Object.fromEntries(r.sizes.map((z) => [sizeKey(z.size), z.sku]))))
      .catch(() => undefined);
    setSizes([]);
    setLots([{}]);
    setUsed(['']);
    setTailorId(null);
    setFabricPick(null);
    void listFabrics()
      .then(setFabrics)
      .catch(() => toast.show(t('admin.production.fabricPlan.loadError', { defaultValue: 'Could not load fabrics.' }), 'error'));
    return () => {
      live = false;
    };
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

  const fabricColourId = fabricPick?.fabricColourId ?? undefined;
  const filled = lots.map((l, i) => ({ l, used: Number(used[i]) || 0 })).filter((x) => lotTotal(x.l) > 0);
  const canSendDirect = tailorId != null && fabricColourId != null && filled.length > 0 && filled.every((x) => x.used > 0);

  const submit = (direct: boolean) =>
    onConfirm(
      filled.map(({ l, used: metres }) => ({
          origin: 'style',
          styleId: line.style.id,
          productionType: 'bulk',
          fabricColourId,
          ...(direct ? { directToProduction: true, tailorId: tailorId ?? undefined, fabricUsed: metres } : {}),
          items: ordered
            .filter((s) => (l[s] ?? 0) > 0)
            .map((s) => ({ sku: known[sizeKey(s)] ?? `${code}-${s}`, size: s, qtyPlanned: l[s] })),
        })),
    );

  return (
    <Dialog
      open
      onClose={busy ? () => undefined : onClose}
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
          <span
            className={`text-[13px] tabular-nums ${
              diff === 0 || total === 0 ? 'text-[var(--color-muted-foreground)]' : 'font-medium text-[var(--status-rework-ink)]'
            }`}
          >
            {t('po.start.total', { defaultValue: '{{total}} of {{target}} pcs', total, target })}
            {diff > 0 && ` · ${t('po.start.over', { defaultValue: 'over by {{n}}', n: diff })}`}
            {diff < 0 && total > 0 && ` · ${t('po.start.short', { defaultValue: 'short by {{n}}', n: -diff })}`}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={busy}>
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button variant="outline" onClick={() => submit(false)} disabled={busy || total === 0}>
              {t('po.start.toPipeline', { defaultValue: 'Add to pipeline · {{n}}', n: total })}
            </Button>
            <Button onClick={() => submit(true)} disabled={busy || total === 0 || !canSendDirect}>
              {busy
                ? t('common.saving', { defaultValue: 'Saving…' })
                : t('po.start.toProduction', { defaultValue: 'Send to production · {{n}}', n: total })}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <div className="mb-2 text-xs font-medium text-[var(--color-muted-foreground)]">
            {t('po.start.sizes', { defaultValue: 'Pick sizes' })}
          </div>
          <SizePills
            sizes={[...SIZE_PRESETS]}
            isOn={(s) => sizes.includes(s)}
            onToggle={(s) => setSizes((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]))}
          />
        </div>

        {ordered.length > 0 && (
          <div className="overflow-x-auto">
            <table className="text-[13px]">
              <thead className="text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
                <tr>
                  <th className="w-12 py-1.5 pr-3">{t('po.start.lot', { defaultValue: 'Lot' })}</th>
                  {ordered.map((s) => (
                    <th key={s} className="px-1 py-1.5 text-center normal-case tracking-normal">{s}</th>
                  ))}
                  <th className="py-1.5 pl-4 pr-1 text-right">{t('po.pieces', { defaultValue: 'Pieces' })}</th>
                  <th className="py-1.5 pl-4 pr-1 text-center">{t('po.start.fabricUsed', { defaultValue: 'Fabric (m)' })}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lots.map((l, i) => (
                  <tr key={i} className="border-t border-[var(--color-border)]">
                    <td className="py-1.5 pr-3 tabular-nums text-[var(--color-muted-foreground)]">{i + 1}</td>
                    {ordered.map((s) => (
                      <td key={s} className="px-1 py-1.5">
                        <Input
                          className="h-9 w-16 px-1 text-center text-[13px] tabular-nums"
                          type="number"
                          min={0}
                          value={l[s] ? String(l[s]) : ''}
                          onChange={(e) => setQty(i, s, e.target.value)}
                        />
                      </td>
                    ))}
                    <td className="py-1.5 pl-4 pr-1 text-right font-medium tabular-nums">{lotTotal(l)}</td>
                    <td className="py-1.5 pl-4 pr-1">
                      <Input
                        className="h-9 w-20 px-1 text-center text-[13px] tabular-nums"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="0.01"
                        value={used[i] ?? ''}
                        onChange={(e) => setUsed((prev) => prev.map((u, j) => (j === i ? e.target.value : u)))}
                      />
                    </td>
                    <td className="w-10 py-1.5 pl-2">
                      {lots.length > 1 && (
                        <Button
                          size="xs"
                          variant="ghost"
                          className="h-9 w-9 px-0 text-[var(--color-muted-foreground)] hover:text-[var(--color-destructive)]"
                          aria-label={t('po.start.removeLot', { defaultValue: 'Remove lot' })}
                          onClick={() => {
                            setLots((prev) => prev.filter((_, j) => j !== i));
                            setUsed((prev) => prev.filter((_, j) => j !== i));
                          }}
                        >
                          <Trash2 size={14} />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {ordered.length > 0 && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setLots((prev) => [...prev, {}]);
              setUsed((prev) => [...prev, '']);
            }}
          >
            <Plus size={15} />
            {t('po.start.addLot', { defaultValue: 'Add lot' })}
          </Button>
        )}

        {ordered.length > 0 && (
          <div className="grid gap-3 border-t border-[var(--color-border)] pt-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>{t('po.start.tailor', { defaultValue: 'Tailor' })}</Label>
              <TailorPicker value={tailorId} onChange={(id) => setTailorId(id ?? null)} />
            </div>
            <div className="space-y-1.5">
              <Label>{t('admin.production.intake.fabricLabel', { defaultValue: 'Fabric' })}</Label>
              <FabricPicker
                fabrics={fabrics}
                fabricId={fabricPick?.fabricId ?? null}
                fabricColourId={fabricPick?.fabricColourId ?? null}
                onChange={(c) => setFabricPick(c ? { fabricId: c.fabricId, fabricColourId: c.fabricColourId } : null)}
                onFabricCreated={(f) => setFabrics((fs) => [...fs, f])}
              />
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
