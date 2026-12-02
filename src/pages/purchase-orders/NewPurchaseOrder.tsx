import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { DatePicker } from '@/components/ui/DatePicker';
import { PartyPicker } from '@/components/shared/PartyPicker';
import { useToast } from '@/components/ui/toast';
import { todayISO } from '@/lib/date';
import { apiErrorMessage } from '@/api/apiClient';
import { listCategories } from '@/api/categories';
import { getStyle } from '@/api/styles';
import { createPurchaseOrder, inr } from '@/api/purchaseOrders';
import type { CategoryWithStyleCode } from '@/api/types';

const GENDERS = ['women', 'men', 'girls', 'boys', 'unisex'] as const;

interface Line {
  description: string;
  hsn: string;
  qty: string;
  rate: string;
  /** Existing Style # for a repeat order; blank = a new style. */
  styleCode: string;
  categoryId: number | '';
  gender: string;
}
const EMPTY_LINE: Line = { description: '', hsn: '', qty: '', rate: '', styleCode: '', categoryId: '', gender: 'women' };

/** Type a brand's PO in; saving creates a style for each new line, ready for production. */
export default function NewPurchaseOrder() {
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const [categories, setCategories] = useState<CategoryWithStyleCode[]>([]);
  const [brandId, setBrandId] = useState<number | null>(null);
  const [poNumber, setPoNumber] = useState('');
  const [poDate, setPoDate] = useState(todayISO());
  const [deliveryDate, setDeliveryDate] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [gst, setGst] = useState('5');
  const [lines, setLines] = useState<Line[]>([{ ...EMPTY_LINE }]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void listCategories()
      .then((c) => setCategories(c.filter((x) => x.isActive)))
      .catch(() => toast.show(t('po.categoriesFailed', { defaultValue: "Couldn't load categories." }), 'error'));
  }, []);

  const setLine = (i: number, patch: Partial<Line>) =>
    setLines((prev) => prev.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const amount = (l: Line) => (Number(l.qty) || 0) * (Number(l.rate) || 0);
  const subtotal = lines.reduce((a, l) => a + amount(l), 0);
  const gstAmount = Math.round(subtotal * (Number(gst) || 0)) / 100;
  const pieces = lines.reduce((a, l) => a + (Number(l.qty) || 0), 0);

  const lineReady = (l: Line) =>
    l.description.trim() !== '' &&
    Number(l.qty) > 0 &&
    l.rate !== '' &&
    Number(l.rate) >= 0 &&
    (l.styleCode.trim() !== '' || l.categoryId !== '');
  const ready = brandId != null && poNumber.trim() !== '' && poDate !== '' && lines.every(lineReady);

  const save = async () => {
    if (!ready || brandId == null) return;
    setSaving(true);
    try {
      const resolved = await Promise.all(
        lines.map(async (l) => {
          const code = l.styleCode.trim().toUpperCase();
          if (!code) return { categoryId: Number(l.categoryId), gender: l.gender };
          const s = await getStyle(code).catch(() => null);
          if (!s) throw new Error(t('po.styleNotFound', { defaultValue: 'Style {{code}} not found.', code }));
          return { styleId: s.id };
        }),
      );
      const po = await createPurchaseOrder({
        brandId,
        poNumber: poNumber.trim(),
        poDate,
        deliveryDate: deliveryDate || undefined,
        paymentTerms: paymentTerms.trim() || undefined,
        gstPercent: Number(gst) || 0,
        lines: lines.map((l, i) => ({
          description: l.description.trim(),
          hsn: l.hsn.trim() || undefined,
          qty: Number(l.qty),
          rate: Number(l.rate),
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
  // Matches the brand picker's h-12 trigger so the header row lines up.
  const dateTrigger = 'h-12 w-full rounded-[10px] text-[15px] [&>span]:flex-1 [&>span]:text-left';

  return (
    <div className="space-y-5">
      <h1 className="font-serif text-3xl font-semibold tracking-tight">{t('po.new', { defaultValue: 'New PO' })}</h1>

      <section className="grid gap-x-4 gap-y-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <Label>{t('po.brand', { defaultValue: 'Brand' })} *</Label>
          <PartyPicker role="brand" value={brandId} onChange={setBrandId} />
        </div>
        <div>
          <Label>{t('po.poNo', { defaultValue: 'PO no.' })} *</Label>
          <Input value={poNumber} onChange={(e) => setPoNumber(e.target.value)} placeholder="NANOX/26-27/11" />
        </div>
        <div>
          <Label>{t('po.poDate', { defaultValue: 'PO date' })} *</Label>
          <DatePicker className="block" triggerClassName={dateTrigger} value={poDate} onChange={setPoDate} />
        </div>
        <div>
          <Label>{t('po.delivery', { defaultValue: 'Delivery' })}</Label>
          <DatePicker className="block" triggerClassName={dateTrigger} value={deliveryDate} onChange={setDeliveryDate} />
        </div>
        <div>
          <Label>{t('po.paymentTerms', { defaultValue: 'Payment terms' })}</Label>
          <Input value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} />
        </div>
        <div>
          <Label>{t('po.gst', { defaultValue: 'GST %' })}</Label>
          <Input type="number" min={0} max={100} value={gst} onChange={(e) => setGst(e.target.value)} />
        </div>
      </section>

      <section className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]">
        <table className="w-full min-w-[900px] text-[13px]">
          <thead className="bg-[var(--color-surface-2)] text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
            <tr>
              <th className={`${head} w-8 pl-3`}>#</th>
              <th className={head}>{t('po.description', { defaultValue: 'Description' })} *</th>
              <th className={head}>{t('po.hsn', { defaultValue: 'HSN' })}</th>
              <th className={head}>{t('po.qty', { defaultValue: 'Qty' })} *</th>
              <th className={head}>{t('po.rate', { defaultValue: 'Rate' })} *</th>
              <th className={head}>{t('po.repeatStyle', { defaultValue: 'Existing Style #' })}</th>
              <th className={head}>{t('po.category', { defaultValue: 'Category' })}</th>
              <th className={head}>{t('po.gender', { defaultValue: 'Gender' })}</th>
              <th className={`${head} text-right`}>{t('po.amount', { defaultValue: 'Amount' })}</th>
              <th className={`${head} pr-3`} />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              const repeat = l.styleCode.trim() !== '';
              return (
                <tr key={i} className="border-t border-[var(--color-border)]">
                  <td className={`${cell} pl-3 pt-3.5 tabular-nums text-[var(--color-muted-foreground)]`}>{i + 1}</td>
                  <td className={cell}>
                    <Input className={small} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} />
                  </td>
                  <td className={`${cell} w-28`}>
                    <Input className={small} value={l.hsn} onChange={(e) => setLine(i, { hsn: e.target.value })} />
                  </td>
                  <td className={`${cell} w-20`}>
                    <Input className={small} type="number" min={1} value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} />
                  </td>
                  <td className={`${cell} w-24`}>
                    <Input className={small} type="number" min={0} value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} />
                  </td>
                  <td className={`${cell} w-32`}>
                    <Input className={small} value={l.styleCode} onChange={(e) => setLine(i, { styleCode: e.target.value })} />
                  </td>
                  <td className={`${cell} w-40`}>
                    <Select
                      className={small}
                      disabled={repeat}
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
                    <Select className={small} disabled={repeat} value={l.gender} onChange={(e) => setLine(i, { gender: e.target.value })}>
                      {GENDERS.map((g) => (
                        <option key={g} value={g}>
                          {t(`po.genders.${g}`, { defaultValue: g.charAt(0).toUpperCase() + g.slice(1) })}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td className={`${cell} whitespace-nowrap pt-3.5 text-right font-medium tabular-nums`}>{inr(amount(l))}</td>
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

      <div className="flex flex-wrap items-start justify-between gap-4">
        <Button size="sm" variant="outline" onClick={() => setLines((prev) => [...prev, { ...EMPTY_LINE }])}>
          <Plus size={15} />
          {t('po.addLine', { defaultValue: 'Add line' })}
        </Button>

        <div className="w-full max-w-xs space-y-1.5 px-3 text-[13px]">
          <Row label={t('po.pieces', { defaultValue: 'Pieces' })} value={String(pieces)} />
          <Row label={t('po.amount', { defaultValue: 'Amount' })} value={inr(subtotal)} />
          <Row label={t('po.gstAmount', { defaultValue: 'GST ({{p}}%)', p: Number(gst) || 0 })} value={inr(gstAmount)} />
          <Row strong label={t('po.total', { defaultValue: 'Total' })} value={inr(subtotal + gstAmount)} />
        </div>
      </div>

      <div className="flex justify-end gap-2 border-t border-[var(--color-border)] pt-4">
        <Button variant="outline" onClick={() => navigate('/purchase-orders')} disabled={saving}>
          {t('common.cancel', { defaultValue: 'Cancel' })}
        </Button>
        <Button onClick={() => void save()} disabled={!ready || saving}>
          {saving ? t('common.saving', { defaultValue: 'Saving…' }) : t('po.save', { defaultValue: 'Save PO' })}
        </Button>
      </div>
    </div>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between ${strong ? 'border-t border-[var(--color-border)] pt-2 text-sm font-semibold' : ''}`}>
      <span className={strong ? '' : 'text-[var(--color-muted-foreground)]'}>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
