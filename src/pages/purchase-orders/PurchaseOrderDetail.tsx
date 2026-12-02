import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { useAuth } from '@/context/auth';
import { hasAnyRole, PRODUCTION_WRITE_ROLES } from '@/lib/userRoles';
import { fullDayLabel } from '@/lib/date';
import { apiErrorMessage } from '@/api/apiClient';
import type { CreateBatchBody } from '@/api/production';
import {
  getPurchaseOrder,
  inr,
  startPoLine,
  type PoLineState,
  type PurchaseOrder,
  type PurchaseOrderLine,
} from '@/api/purchaseOrders';
import StartLineDialog from './StartLineDialog';

const STATE_LABEL: Record<PoLineState, string> = {
  not_started: 'Not started',
  in_pipeline: 'In pipeline',
  in_production: 'In production',
  done: 'Done',
};
const STATE_TONE: Record<PoLineState, string> = {
  not_started: 'bg-[var(--color-muted)] text-[var(--color-muted-foreground)]',
  in_pipeline: 'bg-sky-50 text-sky-800',
  in_production: 'bg-amber-50 text-amber-800',
  done: 'bg-emerald-50 text-emerald-800',
};

/** One PO: its lines, how far each has got, and Start to send a line's lots to the pipeline. */
export default function PurchaseOrderDetail() {
  const { t } = useTranslation();
  const toast = useToast();
  const { id } = useParams();
  const { user } = useAuth();
  const canEdit = hasAnyRole(user, PRODUCTION_WRITE_ROLES);
  const [po, setPo] = useState<PurchaseOrder | null>(null);
  const [failed, setFailed] = useState(false);
  const [starting, setStarting] = useState<PurchaseOrderLine | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    getPurchaseOrder(Number(id))
      .then(setPo)
      .catch(() => setFailed(true));
  }, [id]);
  useEffect(load, [load]);

  const start = (batches: CreateBatchBody[]) => {
    if (!starting) return;
    setBusy(true);
    startPoLine(starting.id, batches)
      .then((next) => {
        setPo(next);
        setStarting(null);
        toast.show(t('po.start.done', { defaultValue: '{{n}} lot(s) added to the pipeline.', n: batches.length }));
      })
      .catch((e) => toast.show(apiErrorMessage(e) ?? "Couldn't start the line.", 'error'))
      .finally(() => setBusy(false));
  };

  if (failed && !po) {
    return (
      <div className="flex items-center gap-3 p-6 text-sm text-[var(--color-destructive)]">
        {t('po.loadOneFailed', { defaultValue: "Couldn't load this PO." })}
        <Button size="xs" variant="outline" onClick={load}>
          {t('common.retry', { defaultValue: 'Retry' })}
        </Button>
      </div>
    );
  }
  if (!po) return <div className="m-6 h-40 animate-pulse rounded-[var(--radius)] bg-[var(--color-muted)]" />;

  const open = po.status === 'open';
  return (
    <div className="space-y-5 p-4 md:p-6">
      <div>
        <Link to="/purchase-orders" className="text-xs text-[var(--color-primary)] hover:underline">
          ← {t('po.title', { defaultValue: 'Purchase orders' })}
        </Link>
        <h1 className="mt-1 text-xl font-semibold">
          {po.poNumber} · {po.brand.name}
        </h1>
        <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-sm text-[var(--color-muted-foreground)]">
          <span>{t('po.poDate', { defaultValue: 'PO date' })}: {fullDayLabel(po.poDate)}</span>
          {po.deliveryDate && <span>{t('po.delivery', { defaultValue: 'Delivery' })}: {fullDayLabel(po.deliveryDate)}</span>}
          {po.paymentTerms && <span>{po.paymentTerms}</span>}
          <span className="capitalize">{po.status}</span>
        </div>
      </div>

      <div className="overflow-x-auto rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)]">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="text-left text-xs text-[var(--color-muted-foreground)]">
            <tr>
              <th className="px-3 py-2">#</th>
              <th className="px-3 py-2">{t('po.style', { defaultValue: 'Style' })}</th>
              <th className="px-3 py-2">{t('po.description', { defaultValue: 'Description' })}</th>
              <th className="px-3 py-2 text-right">{t('po.qty', { defaultValue: 'Qty' })}</th>
              <th className="px-3 py-2 text-right">{t('po.rate', { defaultValue: 'Rate' })}</th>
              <th className="px-3 py-2 text-right">{t('po.amount', { defaultValue: 'Amount' })}</th>
              <th className="px-3 py-2">{t('po.progress', { defaultValue: 'Planned · made · dispatched' })}</th>
              <th className="px-3 py-2">{t('po.lots', { defaultValue: 'Lots' })}</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {po.lines.map((l) => (
              <tr key={l.id} className="border-t border-[var(--color-border)] align-top">
                <td className="px-3 py-2 text-[var(--color-muted-foreground)]">{l.lineNo}</td>
                <td className="px-3 py-2 font-medium">
                  <Link to={`/styles/${l.style.styleId ?? l.style.id}`} className="text-[var(--color-primary)] hover:underline">
                    {l.style.styleId ?? '—'}
                  </Link>
                </td>
                <td className="px-3 py-2">
                  {l.description}
                  {l.hsn && <div className="text-xs text-[var(--color-muted-foreground)]">HSN {l.hsn}</div>}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{l.qty}</td>
                <td className="px-3 py-2 text-right tabular-nums">{inr(l.rate)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{inr(l.amount)}</td>
                <td className="px-3 py-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATE_TONE[l.progress.state]}`}>
                    {t(`po.state.${l.progress.state}`, { defaultValue: STATE_LABEL[l.progress.state] })}
                  </span>
                  <div className="mt-1 text-xs tabular-nums text-[var(--color-muted-foreground)]">
                    {l.progress.planned} · {l.progress.made} · {l.progress.dispatched}
                  </div>
                </td>
                <td className="px-3 py-2">
                  {l.batches.map((b) => (
                    <Link
                      key={b.id}
                      to={`/admin/production/lots/${b.id}`}
                      className="mr-2 text-[var(--color-primary)] hover:underline"
                    >
                      {b.batchNo}
                    </Link>
                  ))}
                </td>
                <td className="px-3 py-2 text-right">
                  {canEdit && open && (
                    <Button size="xs" variant={l.batches.length ? 'outline' : 'default'} onClick={() => setStarting(l)}>
                      {t('po.start.button', { defaultValue: 'Start' })}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="ml-auto w-full max-w-xs space-y-1 text-sm">
        <Total label={t('po.pieces', { defaultValue: 'Pieces' })} value={String(po.totals.pieces)} />
        <Total label={t('po.amount', { defaultValue: 'Amount' })} value={inr(po.totals.amount)} />
        <Total label={t('po.gstAmount', { defaultValue: 'GST ({{p}}%)', p: po.gstPercent })} value={inr(po.totals.gst)} />
        <Total strong label={t('po.total', { defaultValue: 'Total' })} value={inr(po.totals.total)} />
      </div>

      <StartLineDialog line={starting} busy={busy} onClose={() => setStarting(null)} onConfirm={start} />
    </div>
  );
}

function Total({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between ${strong ? 'border-t border-[var(--color-border)] pt-1 font-semibold' : ''}`}>
      <span className="text-[var(--color-muted-foreground)]">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
