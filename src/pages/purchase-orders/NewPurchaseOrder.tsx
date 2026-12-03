import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FileText, Loader2, Plus, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { PartyPicker } from '@/components/shared/PartyPicker';
import { useToast } from '@/components/ui/toast';
import { apiErrorMessage } from '@/api/apiClient';
import { listCategories } from '@/api/categories';
import { getStyle } from '@/api/styles';
import { uploadCadFile } from '@/api/storage';
import { createPurchaseOrder, readPurchaseOrder, type PurchaseOrderDraft } from '@/api/purchaseOrders';
import type { CategoryWithStyleCode } from '@/api/types';

const GENDERS = ['women', 'men', 'girls', 'boys', 'unisex'] as const;

interface Line {
  description: string;
  qty: string;
  /** The brand's style ID: an existing one is a repeat, a new one names the new style, blank = we generate. */
  styleCode: string;
  categoryId: number | '';
  gender: string;
  /** Kept from the file, never asked for. */
  hsn: string | null;
  rate: number | null;
}
const EMPTY_LINE: Line = { description: '', qty: '', styleCode: '', categoryId: '', gender: 'women', hsn: null, rate: null };

/** Upload a brand's PO and check what production needs; everything else is kept from the file. */
export default function NewPurchaseOrder() {
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const fileInput = useRef<HTMLInputElement>(null);
  const [categories, setCategories] = useState<CategoryWithStyleCode[]>([]);
  const [brandId, setBrandId] = useState<number | null>(null);
  const [poNumber, setPoNumber] = useState('');
  const [lines, setLines] = useState<Line[]>([{ ...EMPTY_LINE }]);
  const [draft, setDraft] = useState<PurchaseOrderDraft | null>(null);
  const [fileName, setFileName] = useState('');
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void listCategories()
      .then((c) => setCategories(c.filter((x) => x.isActive)))
      .catch(() => toast.show(t('po.categoriesFailed', { defaultValue: "Couldn't load categories." }), 'error'));
  }, []);

  const setLine = (i: number, patch: Partial<Line>) =>
    setLines((prev) => prev.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const readFile = async (file: File) => {
    const prevName = fileName;
    setReading(true);
    setFileName(file.name);
    try {
      const { objectPath } = await uploadCadFile('purchase_order', 'new', file);
      const d = await readPurchaseOrder(objectPath);
      setDraft(d);
      setBrandId(d.brandId);
      setPoNumber(d.poNumber ?? '');
      setLines(
        d.lines.map((l) => ({
          description: l.description,
          qty: l.qty != null ? String(l.qty) : '',
          styleCode: '',
          categoryId: l.categoryId ?? '',
          gender: l.gender ?? 'women',
          hsn: l.hsn,
          rate: l.rate,
        })),
      );
    } catch (e) {
      setFileName(prevName);
      toast.show(apiErrorMessage(e) ?? (e instanceof Error ? e.message : "Couldn't read the PO."), 'error');
    } finally {
      setReading(false);
    }
  };

  // A Style ID may be a repeat, which needs no category; a new one is caught on save.
  const lineReady = (l: Line) =>
    l.description.trim() !== '' && Number(l.qty) > 0 && (l.categoryId !== '' || l.styleCode.trim() !== '');
  const ready = brandId != null && poNumber.trim() !== '' && lines.length > 0 && lines.every(lineReady);

  const save = async () => {
    if (!ready || brandId == null) return;
    setSaving(true);
    try {
      const resolved = await Promise.all(
        lines.map(async (l, i) => {
          const code = l.styleCode.trim().toUpperCase();
          // The lookup also accepts an internal number, so only an exact Style ID counts as a repeat.
          const s = code ? await getStyle(code).catch(() => null) : null;
          if (s && s.styleId?.toUpperCase() === code) return { styleId: s.id };
          if (l.categoryId === '') {
            throw new Error(t('po.categoryForNew', { defaultValue: 'Line {{n}}: pick a category for the new style.', n: i + 1 }));
          }
          return { categoryId: Number(l.categoryId), gender: l.gender, styleCode: code || undefined };
        }),
      );
      const po = await createPurchaseOrder({
        brandId,
        poNumber: poNumber.trim(),
        poDate: draft?.poDate ?? undefined,
        deliveryDate: draft?.deliveryDate ?? undefined,
        paymentTerms: draft?.paymentTerms ?? undefined,
        gstPercent: draft?.gstPercent ?? undefined,
        filePath: draft?.filePath,
        lines: lines.map((l, i) => ({
          description: l.description.trim(),
          qty: Number(l.qty),
          hsn: l.hsn ?? undefined,
          rate: l.rate ?? undefined,
          ...resolved[i],
        })),
      });
      toast.show(t('po.saved', { defaultValue: 'PO {{no}} saved.', no: po.poNumber }));
      navigate(`/purchase-orders/${po.id}`, { replace: true });
    } catch (e) {
      toast.show(apiErrorMessage(e) ?? (e instanceof Error ? e.message : "Couldn't save the PO."), 'error');
      setSaving(false);
    }
  };

  const cell = 'px-1.5 py-1.5 align-top';
  const head = 'whitespace-nowrap px-1.5 py-2';
  const small = 'h-9 text-[13px]';
  const brandOnPo = draft && draft.brandId == null && draft.brandName ? draft.brandName : null;

  return (
    <div className="space-y-5">
      <h1 className="font-serif text-3xl font-semibold tracking-tight">{t('po.new', { defaultValue: 'New PO' })}</h1>

      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,image/png,image/jpeg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void readFile(f);
        }}
      />
      <button
        type="button"
        disabled={reading || saving}
        onClick={() => fileInput.current?.click()}
        className="flex w-full items-center gap-3 rounded-[var(--radius-md)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-surface)] px-4 py-4 text-left transition-colors hover:border-[var(--color-primary)] disabled:opacity-70"
      >
        {reading ? (
          <Loader2 size={20} className="shrink-0 animate-spin text-[var(--color-primary)]" />
        ) : fileName ? (
          <FileText size={20} className="shrink-0 text-[var(--color-primary)]" />
        ) : (
          <Upload size={20} className="shrink-0 text-[var(--color-muted-foreground)]" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">
            {reading
              ? t('po.reading', { defaultValue: 'Reading {{name}}…', name: fileName })
              : fileName || t('po.upload', { defaultValue: 'Upload the PO (PDF or photo)' })}
          </span>
        </span>
        {fileName && !reading && (
          <span className="text-xs font-medium text-[var(--color-primary)]">{t('po.replace', { defaultValue: 'Replace' })}</span>
        )}
      </button>

      <section className="grid gap-x-4 gap-y-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:grid-cols-2">
        <div>
          <Label>{t('po.brand', { defaultValue: 'Brand' })} *</Label>
          <PartyPicker role="brand" value={brandId} onChange={setBrandId} />
          {brandOnPo && brandId == null && (
            <div className="mt-1 text-xs text-[var(--status-rework-ink)]">
              {t('po.brandOnPo', { defaultValue: 'On the PO: {{name}}', name: brandOnPo })}
            </div>
          )}
        </div>
        <div>
          <Label>{t('po.poNo', { defaultValue: 'PO no.' })} *</Label>
          <Input value={poNumber} onChange={(e) => setPoNumber(e.target.value)} />
        </div>
      </section>

      <section className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]">
        <table className="w-full min-w-[760px] text-[13px]">
          <thead className="bg-[var(--color-surface-2)] text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
            <tr>
              <th className={`${head} w-8 pl-3`}>#</th>
              <th className={head}>{t('po.description', { defaultValue: 'Description' })} *</th>
              <th className={head}>{t('po.qty', { defaultValue: 'Qty' })} *</th>
              <th className={head}>{t('po.category', { defaultValue: 'Category' })} *</th>
              <th className={head}>{t('po.gender', { defaultValue: 'Gender' })}</th>
              <th className={head}>{t('po.styleId', { defaultValue: 'Style ID' })}</th>
              <th className={`${head} pr-3`} />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              return (
                <tr key={i} className="border-t border-[var(--color-border)]">
                  <td className={`${cell} pl-3 pt-3.5 tabular-nums text-[var(--color-muted-foreground)]`}>{i + 1}</td>
                  <td className={cell}>
                    <Input className={small} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} />
                  </td>
                  <td className={`${cell} w-24`}>
                    <Input className={small} type="number" min={1} value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} />
                  </td>
                  <td className={`${cell} w-44`}>
                    <Select
                      className={small}
                      value={l.categoryId}
                      onChange={(e) => setLine(i, { categoryId: e.target.value ? Number(e.target.value) : '' })}
                    >
                      <option value="">—</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </Select>
                  </td>
                  <td className={`${cell} w-28`}>
                    <Select className={small} value={l.gender} onChange={(e) => setLine(i, { gender: e.target.value })}>
                      {GENDERS.map((g) => (
                        <option key={g} value={g}>
                          {t(`po.genders.${g}`, { defaultValue: g.charAt(0).toUpperCase() + g.slice(1) })}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td className={`${cell} w-32`}>
                    <Input
                      className={small}
                      placeholder={t('po.styleIdAuto', { defaultValue: 'Auto' })}
                      value={l.styleCode}
                      onChange={(e) => setLine(i, { styleCode: e.target.value })}
                    />
                  </td>
                  <td className={`${cell} w-10 pr-3`}>
                    {lines.length > 1 && (
                      <Button
                        size="xs"
                        variant="ghost"
                        className="h-9 w-9 px-0 text-[var(--color-muted-foreground)] hover:text-[var(--color-destructive)]"
                        aria-label={t('po.removeLine', { defaultValue: 'Remove line' })}
                        onClick={() => setLines((prev) => prev.filter((_, j) => j !== i))}
                      >
                        <Trash2 size={14} />
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] pt-4">
        <Button size="sm" variant="outline" onClick={() => setLines((prev) => [...prev, { ...EMPTY_LINE }])}>
          <Plus size={15} />
          {t('po.addLine', { defaultValue: 'Add line' })}
        </Button>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => navigate('/purchase-orders')} disabled={saving}>
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </Button>
          <Button onClick={() => void save()} disabled={!ready || saving || reading}>
            {saving ? t('common.saving', { defaultValue: 'Saving…' }) : t('po.save', { defaultValue: 'Save PO' })}
          </Button>
        </div>
      </div>
    </div>
  );
}
