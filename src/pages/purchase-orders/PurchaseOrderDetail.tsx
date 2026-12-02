import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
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
const STATE_VARIANT: Record<PoLineState, BadgeProps['variant']> = {
  not_started: 'secondary',
  in_pipeline: 'transit',
  in_production: 'rework',
  done: 'ready',
};
const PO_STATUS_VARIANT = { open: 'transit', closed: 'ready', cancelled: 'secondary' } as const;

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
        toast.show(
          batches[0]?.directToProduction
            ? t('po.start.doneDirect', { defaultValue: '{{n}} lot(s) sent to production.', n: batches.length })
            : t('po.start.done', { defaultValue: '{{n}} lot(s) added to the pipeline.', n: batches.length }),
        );
      })
      .catch((e) => toast.show(apiErrorMessage(e) ?? "Couldn't start the line.", 'error'))
      .finally(() => setBusy(false));
  };

  if (failed && !po) {
    return (
      <div className="flex items-center gap-3 text-[13px] text-[var(--color-destructive)]">
        {t('po.loadOneFailed', { defaultValue: "Couldn't load this PO." })}
        <Button size="xs" variant="outline" onClick={load}>
          {t('common.retry', { defaultValue: 'Retry' })}
        </Button>
      </div>
    );
  }
  if (!po) return <Skeleton className="h-40 w-full rounded-[var(--radius-md)]" />;

  const open = po.status === 'open';
  return (
    <div className="space-y-5">
      <header>
        <Link
          to="/purchase-orders"
          className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--color-muted-foreground)] transition-colors hover:text-[var(--color-primary)]"
        >
          <ArrowLeft size={14} />
          {t('po.title', { defaultValue: 'Purchase orders' })}
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="font-serif text-3xl font-semibold tracking-tight">
            {po.poNumber}
            <span className="text-[var(--color-muted-foreground)]"> · {po.brand.name}</span>
          </h1>
          <Badge variant={PO_STATUS_VARIANT[po.status]} className="capitalize">
            {po.status}
          </Badge>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
          <span>
            <span className="text-[var(--color-muted-foreground)]">{t('po.poDate', { defaultValue: 'PO date' })}</span>{' '}
            <span className="tabular-nums">{fullDayLabel(po.poDate)}</span>
          </span>
          {po.deliveryDate && (
            <span>
              <span className="text-[var(--color-muted-foreground)]">{t('po.delivery', { defaultValue: 'Delivery' })}</span>{' '}
              <span className="tabular-nums">{fullDayLabel(po.deliveryDate)}</span>
            </span>
          )}
          {po.paymentTerms && <span className="text-[var(--color-muted-foreground)]">{po.paymentTerms}</span>}
        </div>
      </header>

      <section className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]">
        <table className="w-full min-w-[900px] text-[13px]">
          <thead className="bg-[var(--color-surface-2)] text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
            <tr>
              <th className="w-10 px-3 py-2">#</th>
              <th className="whitespace-nowrap px-3 py-2">{t('po.style', { defaultValue: 'Style' })}</th>
              <th className="whitespace-nowrap px-3 py-2">{t('po.description', { defaultValue: 'Description' })}</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">{t('po.qty', { defaultValue: 'Qty' })}</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">{t('po.rate', { defaultValue: 'Rate' })}</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">{t('po.amount', { defaultValue: 'Amount' })}</th>
              <th className="whitespace-nowrap px-3 py-2">{t('po.progress', { defaultValue: 'Planned · made · dispatched' })}</th>
              <th className="whitespace-nowrap px-3 py-2">{t('po.lots', { defaultValue: 'Lots' })}</th>
              <th className="whitespace-nowrap px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {po.lines.map((l) => (
              <tr key={l.id} className="border-t border-[var(--color-border)] align-top">
                <td className="px-3 py-2.5 tabular-nums text-[var(--color-muted-foreground)]">{l.lineNo}</td>
                <td className="whitespace-nowrap px-3 py-2.5 font-semibold">
                  <Link to={`/styles/${l.style.styleId ?? l.style.id}`} className="text-[var(--color-primary)] hover:underline">
                    {l.style.styleId ?? '—'}
                  </Link>
                </td>
                <td className="px-3 py-2.5">
                  <div className="font-medium">{l.description}</div>
                  {l.hsn && <div className="text-xs text-[var(--color-muted-foreground)]">HSN {l.hsn}</div>}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">{l.qty}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{inr(l.rate)}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{inr(l.amount)}</td>
                <td className="px-3 py-2.5">
                  <Badge variant={STATE_VARIANT[l.progress.state]} dot>
                    {t(`po.state.${l.progress.state}`, { defaultValue: STATE_LABEL[l.progress.state] })}
                  </Badge>
                  <div className="mt-1.5 text-xs tabular-nums text-[var(--color-muted-foreground)]">
                    {l.progress.planned} · {l.progress.made} · {l.progress.dispatched}
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {l.batches.map((b) => (
                      <Link
                        key={b.id}
                        to={`/admin/production/lots/${b.id}`}
                        className="rounded-[var(--radius-sm)] border border-[var(--color-border)] px-1.5 py-0.5 text-xs font-semibold tabular-nums text-[var(--color-primary)] transition-colors hover:border-[var(--color-primary)]"
                      >
                        {b.batchNo}
                      </Link>
                    ))}
                  </div>
                </td>
                <td className="px-3 py-2.5 text-right">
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
      </section>

      <div className="ml-auto w-full max-w-xs space-y-1.5 px-3 text-[13px]">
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
    <div className={`flex justify-between ${strong ? 'border-t border-[var(--color-border)] pt-2 text-sm font-semibold' : ''}`}>
      <span className={strong ? '' : 'text-[var(--color-muted-foreground)]'}>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
