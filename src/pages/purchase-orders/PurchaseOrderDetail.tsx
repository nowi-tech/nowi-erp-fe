import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ChevronDown, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { useAuth } from '@/context/auth';
import { hasAnyRole, PRODUCTION_WRITE_ROLES, STYLE_VIEW_ROLES } from '@/lib/userRoles';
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
  const canOpenStyle = hasAnyRole(user, STYLE_VIEW_ROLES);
  const [po, setPo] = useState<PurchaseOrder | null>(null);
  const [failed, setFailed] = useState(false);
  const [starting, setStarting] = useState<PurchaseOrderLine | null>(null);
  const [busy, setBusy] = useState(false);
  const [showDetails, setShowDetails] = useState(false);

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
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="font-serif text-3xl font-semibold tracking-tight">
            {po.poNumber}
            <span className="text-[var(--color-muted-foreground)]"> · {po.brand.name}</span>
          </h1>
          {po.status !== 'open' && (
            <Badge variant={PO_STATUS_VARIANT[po.status]} className="capitalize">
              {po.status}
            </Badge>
          )}
          <div className="ml-auto flex items-center gap-2">
            {po.fileUrl && (
              <Button size="sm" variant="outline" onClick={() => window.open(po.fileUrl!, '_blank', 'noopener')}>
                <FileText size={15} />
                {t('po.viewFile', { defaultValue: 'View PO file' })}
              </Button>
            )}
            <Button size="sm" variant="outline" aria-expanded={showDetails} onClick={() => setShowDetails((v) => !v)}>
              {t('po.details', { defaultValue: 'PO details' })}
              <ChevronDown size={15} className={showDetails ? 'rotate-180 transition-transform' : 'transition-transform'} />
            </Button>
          </div>
        </div>
      </header>

      {showDetails && <PoDetails po={po} />}

      <section className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]">
        <table className="w-full min-w-[760px] text-[13px]">
          <thead className="bg-[var(--color-surface-2)] text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
            <tr>
              <th className="w-10 px-3 py-2">#</th>
              <th className="whitespace-nowrap px-3 py-2">{t('po.style', { defaultValue: 'Style' })}</th>
              <th className="whitespace-nowrap px-3 py-2">{t('po.description', { defaultValue: 'Description' })}</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">{t('po.qty', { defaultValue: 'Qty' })}</th>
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
                  {canOpenStyle ? (
                    <Link to={`/styles/${l.style.styleId ?? l.style.id}`} className="text-[var(--color-primary)] hover:underline">
                      {l.style.styleId ?? '—'}
                    </Link>
                  ) : (
                    (l.style.styleId ?? '—')
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <div className="font-medium">{l.description}</div>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">{l.qty}</td>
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

      <StartLineDialog line={starting} busy={busy} onClose={() => setStarting(null)} onConfirm={start} />
    </div>
  );
}

/** What the file said: dates, terms and the money, out of the way of production. */
function PoDetails({ po }: { po: PurchaseOrder }) {
  const { t } = useTranslation();
  const kv = (label: string, value: string | null) =>
    value ? (
      <div>
        <div className="text-xs text-[var(--color-muted-foreground)]">{label}</div>
        <div className="tabular-nums">{value}</div>
      </div>
    ) : null;
  return (
    <section className="space-y-4 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-[13px]">
      <div className="flex flex-wrap gap-x-8 gap-y-3">
        {kv(t('po.poDate', { defaultValue: 'PO date' }), po.poDate ? fullDayLabel(po.poDate) : null)}
        {kv(t('po.delivery', { defaultValue: 'Delivery' }), po.deliveryDate ? fullDayLabel(po.deliveryDate) : null)}
        {kv(t('po.paymentTerms', { defaultValue: 'Payment terms' }), po.paymentTerms)}
        {kv(t('po.gst', { defaultValue: 'GST %' }), `${po.gstPercent}%`)}
      </div>
      <div className="flex flex-wrap items-start gap-6">
        <div className="max-w-full overflow-x-auto">
          <table className="text-[13px]">
            <thead className="text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
              <tr>
                <th className="py-1.5 pr-4">#</th>
                <th className="py-1.5 pr-4">{t('po.hsn', { defaultValue: 'HSN' })}</th>
                <th className="py-1.5 pr-4 text-right">{t('po.qty', { defaultValue: 'Qty' })}</th>
                <th className="py-1.5 pr-4 text-right">{t('po.rate', { defaultValue: 'Rate' })}</th>
                <th className="py-1.5 text-right">{t('po.amount', { defaultValue: 'Amount' })}</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {po.lines.map((l) => (
                <tr key={l.id} className="border-t border-[var(--color-border)]">
                  <td className="py-1.5 pr-4 text-[var(--color-muted-foreground)]">{l.lineNo}</td>
                  <td className="py-1.5 pr-4">{l.hsn ?? '—'}</td>
                  <td className="py-1.5 pr-4 text-right">{l.qty}</td>
                  <td className="py-1.5 pr-4 text-right">{l.rate != null ? inr(l.rate) : '—'}</td>
                  <td className="py-1.5 text-right">{l.amount != null ? inr(l.amount) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="ml-auto w-full max-w-xs space-y-1.5 self-end">
          <Total label={t('po.pieces', { defaultValue: 'Pieces' })} value={String(po.totals.pieces)} />
          <Total label={t('po.amount', { defaultValue: 'Amount' })} value={inr(po.totals.amount)} />
          <Total label={t('po.gstAmount', { defaultValue: 'GST ({{p}}%)', p: po.gstPercent })} value={inr(po.totals.gst)} />
          <Total strong label={t('po.total', { defaultValue: 'Total' })} value={inr(po.totals.total)} />
        </div>
      </div>
    </section>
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
