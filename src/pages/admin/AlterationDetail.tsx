import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { useToast } from '@/components/ui/toast';
import { apiErrorMessage } from '@/api/apiClient';
import { openPrintWindow, printReturnHandover } from '@/components/production/printChallan';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { ReturnStatusBadge, SizeChips, returnSubtitle } from '@/components/alteration/ReturnCells';
import { Button } from '@/components/ui/button';
import { HoverThumbnail } from '@/components/dashboard/StylesInFlightTable';
import { useAlterationLabels } from '@/lib/alteration';
import { is404 } from '@/api/_errors';
import {
  getAlteration,
  getHandover,
  type AlterationEntry,
  type AlterationTimelineEntry,
} from '@/api/alteration';

function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** One alteration entry: what came in, who has it, and every step it took. */
export default function AlterationDetail() {
  const { t } = useTranslation();
  const toast = useToast();
  const [printing, setPrinting] = useState(false);
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  // The list as the user left it; a deep link has no state.
  const backTo = (location.state as { from?: string } | null)?.from ?? '/admin/returns';
  const { statusLabel, sourceLabel, channelLabel } = useAlterationLabels();
  const [data, setData] = useState<{ entry: AlterationEntry; timeline: AlterationTimelineEntry[] } | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setData(null);
    setFailed(false);
    getAlteration(Number(id))
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled && !is404(err)) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);

  const back = (
    <Button variant="outline" size="sm" onClick={() => navigate(backTo)}>
      <ArrowLeft size={14} />
      <span className="ml-1">{t('common.back', { defaultValue: 'Back' })}</span>
    </Button>
  );

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-6 w-1/3" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-3">
        {back}
        <div className="flex items-center gap-3 text-sm text-[var(--color-muted-foreground)]">
          {failed
            ? t('admin.alteration.loadFailed', { defaultValue: "Couldn't load it." })
            : t('admin.alteration.notFound', { defaultValue: "That entry doesn't exist." })}
          {failed && (
            <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
              {t('common.retry', { defaultValue: 'Retry' })}
            </Button>
          )}
        </div>
      </div>
    );
  }

  const { entry: e, timeline } = data;
  const tailorName = e.tailorName ?? e.subLots.find((l) => l.tailorName)?.tailorName ?? null;
  const tailor = tailorName ?? t('admin.alteration.tailor', { defaultValue: 'Tailor' });
  // Once split, good / altered / dispatched live on the sub-lots.
  const split = e.subLots.length > 0;

  const stepLabel = (s: AlterationTimelineEntry) => {
    if (s.from == null) {
      return s.parentEntryNo
        ? t('admin.alteration.step.madeAtQc', { defaultValue: 'Made at QC from {{no}}', no: s.parentEntryNo })
        : t('admin.alteration.step.received', { defaultValue: 'Received' });
    }
    if (s.to === 'sent') {
      return t('admin.alteration.step.handedOver', { defaultValue: 'On challan {{no}} to production', no: s.handoverNo ?? '' });
    }
    if (s.from === 'sent') {
      return s.to === 'awaiting_qc'
        ? t('admin.alteration.step.accepted', { defaultValue: 'Production accepted {{no}}', no: s.handoverNo ?? '' })
        : t('admin.alteration.step.handoverCancelled', { defaultValue: 'Challan {{no}} cancelled', no: s.handoverNo ?? '' });
    }
    if (s.qtyGood != null) {
      return s.qtyAlteration
        ? t('admin.alteration.step.qcAltered', {
            defaultValue: 'QC · {{good}} good, {{alt}} to {{tailor}}, {{scr}} scrapped',
            good: s.qtyGood,
            alt: s.qtyAlteration,
            scr: s.qtyScrapped ?? 0,
            tailor,
          })
        : t('admin.alteration.step.qc', {
            defaultValue: 'QC · {{good}} good, {{scr}} scrapped',
            good: s.qtyGood,
            scr: s.qtyScrapped ?? 0,
          });
    }
    if (s.to === 'in_alteration' && s.from === 'received') {
      return t('admin.alteration.step.sent', {
        defaultValue: 'Sent to {{tailor}}',
        tailor,
      });
    }
    if (s.to === 'on_hold') return t('admin.alteration.step.held', { defaultValue: 'On hold' });
    if (s.from === 'on_hold') return t('admin.alteration.step.resumed', { defaultValue: 'Resumed' });
    if (s.to === 'completed') {
      return s.qtyScrapped
        ? t('admin.alteration.step.completedScrapped', {
            defaultValue: 'Completed · {{n}} altered, {{scr}} scrapped of {{of}}',
            n: s.qtyOut ?? 0,
            scr: s.qtyScrapped,
            of: (s.qtyOut ?? 0) + s.qtyScrapped,
          })
        : t('admin.alteration.step.completed', {
            defaultValue: 'Completed · {{n}} altered',
            n: s.qtyOut ?? 0,
          });
    }
    return statusLabel(s.to);
  };

  const printHandover = (id: number) => {
    const w = openPrintWindow();
    if (!w) {
      toast.show(t('admin.alteration.popupBlocked', { defaultValue: 'Allow pop-ups for this site to print.' }), 'error');
      return;
    }
    setPrinting(true);
    getHandover(id)
      .then((h) => printReturnHandover(h, w))
      .catch((err) => {
        w.close();
        toast.show(apiErrorMessage(err) ?? t('admin.alteration.printFailed', { defaultValue: "Couldn't load the challan." }), 'error');
      })
      .finally(() => setPrinting(false));
  };

  const facts: [string, ReactNode][] = [
    [t('admin.alteration.sourceLabel', { defaultValue: 'Source' }), sourceLabel(e.source)],
    [t('admin.alteration.channel', { defaultValue: 'Channel' }), e.channel ? channelLabel(e.channel) : null],
    [t('admin.alteration.sourceRef', { defaultValue: 'Reference' }), e.sourceRef],
    [
      t('admin.alteration.handover.label', { defaultValue: 'Challan to production' }),
      e.handover ? (
        <span className="inline-flex items-center gap-1.5">
          {e.handover.handoverNo}
          <Button
            size="xs"
            variant="outline"
            disabled={printing}
            aria-label={t('admin.alteration.handover.print', { defaultValue: 'Print challan {{no}}', no: e.handover.handoverNo })}
            onClick={() => e.handover && printHandover(e.handover.id)}
          >
            <Printer size={14} />
          </Button>
        </span>
      ) : null,
    ],
    [t('admin.alteration.tailor', { defaultValue: 'Tailor' }), tailorName],
    [t('admin.alteration.createdBy', { defaultValue: 'Received by' }), e.createdBy?.name ?? null],
  ];

  return (
    <div className="space-y-6">
      {back}

      <header className="flex flex-wrap items-center gap-4">
        <HoverThumbnail src={e.imageUrl} alt={e.styleRef ?? e.entryNo} size={64} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{e.entryNo}</h1>
            <ReturnStatusBadge status={e.status} />
            {e.parent && (
              <Link to={`/admin/returns/${e.parent.id}`} state={{ from: backTo }} className="font-mono text-xs text-[var(--color-primary)] hover:underline">
                {t('admin.alteration.subLotOf', { defaultValue: 'Sub-lot of {{no}}', no: e.parent.entryNo })}
              </Link>
            )}
          </div>
          <div className="text-sm font-semibold">{e.styleRef ?? '—'}</div>
          <div className="text-xs text-[var(--color-muted-foreground)]">
            {returnSubtitle(e)}
          </div>
        </div>
      </header>

      {e.status === 'on_hold' && e.holdReason && (
        <div className="rounded-[var(--radius-sm)] border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">
          {e.holdReason}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t('admin.alteration.details', { defaultValue: 'Details' })}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
              {facts.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-[var(--color-muted-foreground)]">{label}</dt>
                  <dd>{value ?? '—'}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('admin.alteration.sizes', { defaultValue: 'Sizes' })}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="max-w-full overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--color-border)] text-[10.5px] uppercase tracking-wider text-[var(--color-muted-foreground)]">
                    <th className="py-2 pr-3 text-left font-semibold">
                      {t('admin.production.size', { defaultValue: 'Size' })}
                    </th>
                    <th className="py-2 pr-3 text-left font-semibold">
                      {t('admin.alteration.sku', { defaultValue: 'SKU' })}
                    </th>
                    <th className="py-2 pr-3 text-right font-semibold">
                      {t('admin.alteration.in', { defaultValue: 'In' })}
                    </th>
                    {!split && (
                      <>
                        <th className="py-2 pr-3 text-right font-semibold">
                          {t('admin.alteration.good', { defaultValue: 'Good' })}
                        </th>
                        <th className="py-2 pr-3 text-right font-semibold">
                          {t('admin.alteration.altered', { defaultValue: 'Altered' })}
                        </th>
                      </>
                    )}
                    <th className="py-2 pr-3 text-right font-semibold">
                      {t('admin.alteration.scrapped', { defaultValue: 'Scrapped' })}
                    </th>
                    {!split && (
                      <th className="py-2 text-right font-semibold">
                        {t('admin.alteration.dispatchedCol', { defaultValue: 'Dispatched' })}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {e.sizes.map((s) => (
                    <tr key={s.sku} className="border-b border-[var(--color-border)]/60 last:border-b-0">
                      <td className="py-2 pr-3 font-semibold">{s.size}</td>
                      <td className="py-2 pr-3 font-mono text-xs text-[var(--color-muted-foreground)]">{s.sku}</td>
                      <td className="py-2 pr-3 text-right">{s.qtyIn}</td>
                      {!split && (
                        <>
                          <td className="py-2 pr-3 text-right">{s.qtyGood ?? '—'}</td>
                          <td className="py-2 pr-3 text-right">{s.qtyOut ?? '—'}</td>
                        </>
                      )}
                      <td className="py-2 pr-3 text-right">{s.qtyScrapped ?? '—'}</td>
                      {!split && <td className="py-2 text-right">{s.qtyDispatched || '—'}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>

      {e.subLots.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('admin.alteration.subLots', { defaultValue: 'Sub-lots' })}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              {e.subLots.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center gap-3">
                  <Link to={`/admin/returns/${l.id}`} state={{ from: backTo }} className="w-36 font-mono text-xs text-[var(--color-primary)] hover:underline">
                    {l.entryNo}
                  </Link>
                  <span className="w-44 truncate">
                    {(l.qtyGood ?? 0) > 0
                      ? t('admin.alteration.passed', { defaultValue: 'Passed' })
                      : l.tailorName ?? t('admin.alteration.toAlteration', { defaultValue: 'Alteration' })}
                  </span>
                  <SizeChips sizes={l.sizes} />
                  <ReturnStatusBadge status={l.status} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {e.challans.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('admin.alteration.challans', { defaultValue: 'Challans' })}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              {e.challans.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/admin/dispatches?q=${encodeURIComponent(c.challanNo)}`}
                    className="font-mono text-[var(--color-primary)] hover:underline"
                  >
                    {c.challanNo}
                  </Link>
                  <Badge variant="outline">
                    {c.status === 'sent'
                      ? t('admin.production.dispatch.status.sent', { defaultValue: 'Awaiting' })
                      : c.status === 'received'
                        ? t('admin.production.dispatch.status.received', { defaultValue: 'Received' })
                        : t('admin.production.dispatch.status.cancelled', { defaultValue: 'Cancelled' })}
                  </Badge>
                  <span className="text-[var(--color-muted-foreground)]">
                    {t('admin.alteration.pieces', { defaultValue: '{{n}} pieces', n: c.qty })}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t('admin.alteration.history', { defaultValue: 'History' })}</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2">
            {[...timeline].reverse().map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border)]/60 pb-2 text-sm last:border-b-0 last:pb-0"
              >
                <span className="font-semibold">{stepLabel(s)}</span>
                {s.holdReason && <span className="font-semibold text-amber-700">· {s.holdReason}</span>}
                {s.reason && <span>· {s.reason}</span>}
                <span className="text-[var(--color-muted-foreground)]">· {fmtDateTime(s.at)}</span>
                {s.by && <span className="text-[var(--color-muted-foreground)]">· {s.by}</span>}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
