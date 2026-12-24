import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Combobox } from '@/components/ui/combobox';
import { useToast } from '@/components/ui/toast';
import { apiErrorMessage } from '@/api/apiClient';
import { listFabrics } from '@/api/styles';
import { setFabricMap } from '@/api/production';
import type { StyleFabric } from '@/api/inventoryHealth';
import type { Fabric } from '@/api/types';
import { fmtQty } from '@/lib/fabric';

export interface FabricMapTarget {
  styleKey: string;
  name: string;
  fabric: StyleFabric | null;
}

/** Sets a Sales & Stock product's fabric, colour and metres per piece by hand. */
export default function FabricMapDialog({
  target,
  onClose,
  onSaved,
}: {
  target: FabricMapTarget | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const [fabrics, setFabrics] = useState<Fabric[]>([]);
  const [form, setForm] = useState({ fabricId: null as number | null, fabricColourId: null as number | null, perPiece: '' });
  const [initial, setInitial] = useState(form);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);

  useEffect(() => {
    if (!target) return;
    const start = {
      fabricId: target.fabric?.fabricId ?? null,
      fabricColourId: target.fabric?.fabricColourId ?? null,
      perPiece: target.fabric ? String(target.fabric.perPiece) : '',
    };
    setForm(start);
    setInitial(start);
    setLoaded(false);
    let alive = true;
    listFabrics()
      .then((fs) => {
        if (!alive) return;
        setFabrics(fs);
        setLoaded(true);
      })
      .catch((e) => {
        if (alive) toast.show(apiErrorMessage(e) ?? t('admin.production.fabricPlan.loadError', { defaultValue: 'Could not load fabrics.' }), 'error');
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  if (!target) return null;

  const fabric = fabrics.find((f) => f.id === form.fabricId);
  const perPiece = Number(form.perPiece);
  const ready = loaded && form.fabricColourId != null && perPiece > 0;
  const dirty = form.fabricColourId !== initial.fabricColourId || form.perPiece !== initial.perPiece;

  const close = () => {
    if (saving) return;
    if (dirty) setAskDiscard(true);
    else onClose();
  };

  const save = async () => {
    setSaving(true);
    try {
      await setFabricMap({ styleKey: target.styleKey, fabricColourId: form.fabricColourId!, perPiece: Math.round(perPiece * 1000) / 1000 });
      onSaved();
    } catch (e) {
      toast.show(apiErrorMessage(e) ?? t('common.saveError', 'Could not save.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={close}
      confirmOnClose={false}
      maxWidthClassName="max-w-xl"
      title={
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-primary)]">
            {t('admin.inventoryHealth.fabricMap.title', { defaultValue: 'Map fabric' })}
          </div>
          <div className="truncate text-base font-semibold">{target.name}</div>
          <div className="truncate font-mono text-[11px] font-normal text-[var(--color-muted-foreground)]">{target.styleKey}</div>
        </div>
      }
      footer={
        <>
          <Button variant="outline" size="sm" onClick={close} disabled={saving}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button size="sm" disabled={saving || !ready} onClick={() => void save()}>
            {saving ? t('common.saving', 'Saving…') : t('common.save', 'Save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium">{t('admin.fabricOrders.fabric', { defaultValue: 'Fabric' })}</label>
            <Combobox
              value={form.fabricId}
              options={fabrics
                .filter((f) => f.isActive && (f.colours?.length ?? 0) > 0)
                .map((f) => ({ value: f.id, label: f.name, sublabel: f.code ?? undefined }))}
              onChange={(id) => {
                const f = fabrics.find((x) => x.id === id);
                setForm((s) => ({ ...s, fabricId: (id as number) ?? null, fabricColourId: f?.colours?.length === 1 ? f.colours[0].id : null }));
              }}
              disabled={!loaded}
              placeholder={t('admin.fabricChallan.fabricPh', { defaultValue: 'Choose a fabric…' })}
              ariaLabel={t('admin.fabricOrders.fabric', { defaultValue: 'Fabric' })}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">{t('admin.fabricOrders.colour', { defaultValue: 'Colour' })}</label>
            <Combobox
              value={form.fabricColourId}
              options={(fabric?.colours ?? []).map((c) => ({
                value: c.id,
                label: c.name,
                sublabel: t('admin.fabric.inStock', { defaultValue: '{{qty}} in stock', qty: fmtQty(c.availableQuantity ?? 0, fabric?.unitOfMeasure) }),
              }))}
              onChange={(id) => setForm((s) => ({ ...s, fabricColourId: (id as number) ?? null }))}
              disabled={!fabric}
              placeholder={t('admin.fabricChallan.colourPh', { defaultValue: 'Choose a colour…' })}
              ariaLabel={t('admin.fabricOrders.colour', { defaultValue: 'Colour' })}
            />
          </div>
        </div>

        <div>
          <label htmlFor="fabric-map-per-piece" className="mb-1 block text-xs font-medium">
            {t('admin.inventoryHealth.fabricMap.perPiece', { defaultValue: 'Fabric per piece' })}
          </label>
          <div className="flex items-center gap-2">
            <Input
              id="fabric-map-per-piece"
              type="number"
              min={0}
              step="0.001"
              inputMode="decimal"
              className="h-9 w-32 text-sm font-semibold"
              value={form.perPiece}
              onChange={(e) => setForm((s) => ({ ...s, perPiece: e.target.value }))}
            />
            <span className="text-sm">m</span>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={askDiscard}
        title={t('admin.inventoryHealth.panel.discardTitle', { defaultValue: 'Discard changes?' })}
        message={t('admin.inventoryHealth.fabricMap.discardBody', { defaultValue: 'The fabric you picked won’t be saved.' })}
        confirmLabel={t('admin.inventoryHealth.panel.discard', { defaultValue: 'Discard' })}
        cancelLabel={t('admin.inventoryHealth.panel.keepEditing', { defaultValue: 'Keep editing' })}
        destructive
        onCancel={() => setAskDiscard(false)}
        onConfirm={() => {
          setAskDiscard(false);
          onClose();
        }}
      />
    </Dialog>
  );
}
