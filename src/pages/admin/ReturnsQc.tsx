import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Inbox, Loader2, Minus, PauseCircle, Plus, Printer, XCircle } from 'lucide-react';
import { printReturnHandover } from '@/components/production/printChallan';
import { HoverThumbnail } from '@/components/dashboard/StylesInFlightTable';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { MoreMenu, type MoreMenuItem } from '@/components/ui/more-menu';
import { ScrollLoader } from '@/components/ui/scroll-loader';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useToast } from '@/components/ui/toast';
import { QueueTabs, StyleQueueTable, compactAge, type QueueColumn } from '@/components/styles/StyleQueueTable';
import ReasonDialog from '@/components/production/ReasonDialog';
import QcAlterationDialog from '@/components/alteration/QcAlterationDialog';
import CompleteAlterationDialog from '@/components/alteration/CompleteAlterationDialog';
import DispatchReturnDialog from '@/components/alteration/DispatchReturnDialog';
import { AgeCell, ReturnStatusBadge, ReturnStyleCell, SizeChips, SourceCell } from '@/components/alteration/ReturnCells';
import { useAuth } from '@/context/auth';
import { useDebounced } from '@/lib/useDebounced';
import { useAlterationLabels, useReturnList } from '@/lib/alteration';
import { hasAnyRole, RETURNS_QC_ROLES } from '@/lib/userRoles';
import { apiErrorMessage } from '@/api/apiClient';
import {
  acceptHandover,
  completeAlteration,
  dispatchReturn,
  getAlteration,
  holdAlteration,
  listAlteration,
  listHandovers,
  qcAlteration,
  resumeAlteration,
  type AlterationEntry,
  type AlterationStatus,
  type ReturnHandover,
} from '@/api/alteration';

const PAGE_SIZE = 50;
const STATUSES: AlterationStatus[] = ['awaiting_qc', 'in_alteration', 'on_hold', 'completed'];

type Kind = 'qc' | 'complete' | 'scrap' | 'dispatch' | 'hold' | 'resume' | 'accept';
type Pending = { kind: Kind; entry: AlterationEntry | null; handover?: ReturnHandover; family: AlterationEntry | null };

/** A sub-lot made at QC from passed pieces (vs. one sent to the tailor). */
const isPassed = (l: AlterationEntry) => (l.qtyGood ?? 0) > 0;

/** Production's side of returns: accept handover challans, QC, alteration and dispatch. */
export default function ReturnsQc() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const canAct = hasAnyRole(user, RETURNS_QC_ROLES);
  const { statusLabel } = useAlterationLabels();

  const [searchParams, setSearchParams] = useSearchParams();
  const [statusFilter, setStatusFilter] = useState<AlterationStatus | ''>(() => {
    const s = searchParams.get('status') as AlterationStatus | null;
    return s && STATUSES.includes(s) ? s : '';
  });
  const [search, setSearch] = useState(() => searchParams.get('q') ?? '');
  const debouncedSearch = useDebounced(search, 300);
  useEffect(() => {
    const params = new URLSearchParams(searchParams);
    params.delete('q');
    if (statusFilter) params.set('status', statusFilter);
    else params.delete('status');
    if (params.toString() !== searchParams.toString()) setSearchParams(params, { replace: true });
  }, [statusFilter, searchParams, setSearchParams]);

  const fetchPage = useCallback(
    (skip: number) =>
      listAlteration({
        view: 'qc',
        status: statusFilter || undefined,
        search: debouncedSearch.trim() || undefined,
        skip,
        take: PAGE_SIZE,
      }),
    [statusFilter, debouncedSearch],
  );
  const list = useReturnList(fetchPage, PAGE_SIZE);

  // ── incoming handover challans ─────────────────────────────────
  const [incoming, setIncoming] = useState<ReturnHandover[]>([]);
  const [incomingFailed, setIncomingFailed] = useState(false);
  const loadIncoming = useCallback(() => {
    setIncomingFailed(false);
    listHandovers('sent')
      .then(setIncoming)
      .catch(() => setIncomingFailed(true));
  }, []);
  useEffect(loadIncoming, [loadIncoming]);

  // ── actions ────────────────────────────────────────────────────
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => setPending(null);
  const target = (k: Kind) => (pending?.kind === k ? pending.entry : null);

  /** Whether a return still belongs on the open tab: it, or one of its sub-lots, has that status. */
  // Read when the refresh lands: the user may have switched tabs meanwhile.
  const tabRef = useRef(statusFilter);
  useEffect(() => {
    tabRef.current = statusFilter;
  }, [statusFilter]);
  const fitsTab = (f: AlterationEntry) => {
    const tab = tabRef.current;
    return !tab || f.status === tab || f.subLots.some((l) => l.status === tab);
  };

  /** Runs the call, then refreshes only the return it touched and the tab counts. */
  const run = <T,>(p: Promise<T>, done: string | ((result: T) => string), family: AlterationEntry | null) => {
    setBusy(true);
    p.then((result) => {
      setPending(null);
      toast.show(typeof done === 'function' ? done(result) : done);
      if (family) {
        getAlteration(family.id)
          .then(({ entry }) => {
            list.update(entry, fitsTab(entry));
            list.refreshCounts();
          })
          .catch(() => list.load());
      } else {
        list.load();
      }
    })
      .catch((e) => {
        toast.show(apiErrorMessage(e) ?? t('admin.alteration.actionFailed', { defaultValue: "Couldn't update it." }), 'error');
        // An accept can fail because the warehouse just cancelled the challan; show the list as it is now.
        if (!family) loadIncoming();
      })
      .finally(() => setBusy(false));
  };

  const open = (kind: Kind, entry: AlterationEntry, family: AlterationEntry) => setPending({ kind, entry, family });

  const openEntry = (e: AlterationEntry) =>
    navigate(`/admin/returns/${e.id}`, { state: { from: `/admin/returns-qc?${searchParams}` } });

  /** Next step as one button, the rarer ones in ⋯. */
  const stepFor = (e: AlterationEntry, family: AlterationEntry): { main: ReactNode; more: MoreMenuItem[] } => {
    const hold = { label: t('admin.production.hold.cta', { defaultValue: 'Hold' }), onSelect: () => open('hold', e, family) };
    const btn = (kind: Kind, label: string, variant: 'default' | 'success' = 'default') => (
      <Button size="sm" variant={variant} disabled={busy} onClick={() => open(kind, e, family)}>
        {label}
      </Button>
    );
    switch (e.status) {
      case 'awaiting_qc':
        return { main: btn('qc', t('admin.alteration.qc', { defaultValue: 'QC' })), more: [hold] };
      case 'in_alteration':
        return {
          main: btn('complete', t('admin.alteration.complete', { defaultValue: 'Complete' }), 'success'),
          more: [
            hold,
            {
              label: t('admin.alteration.scrap', { defaultValue: 'Scrap' }),
              destructive: true,
              onSelect: () => open('scrap', e, family),
            },
          ],
        };
      case 'completed':
        return e.qtyToDispatch > 0
          ? { main: btn('dispatch', t('admin.production.dispatch.build.confirm', { defaultValue: 'Dispatch' })), more: [hold] }
          : { main: null, more: [] };
      case 'on_hold':
        return {
          main: (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => open('resume', e, family)}>
              {t('admin.production.resume.cta', { defaultValue: 'Resume' })}
            </Button>
          ),
          more: [],
        };
      default:
        return { main: null, more: [] };
    }
  };

  const actionsFor = (e: AlterationEntry, family: AlterationEntry) => {
    if (!canAct) return null;
    const { main, more } = stepFor(e, family);
    if (!main && more.length === 0) return null;
    return (
      <div className="flex shrink-0 items-center justify-end gap-1.5" onClick={(ev) => ev.stopPropagation()}>
        {main}
        <MoreMenu items={more.map((it) => ({ ...it, disabled: busy }))} />
      </div>
    );
  };

  const subLotIcon = (l: AlterationEntry) => {
    if (l.status === 'on_hold') return <PauseCircle size={18} className="text-amber-600" />;
    if (l.status === 'completed') return <CheckCircle2 size={18} className="text-[var(--status-ready-ink)]" />;
    return <Loader2 size={18} className="text-[var(--status-rework-ink)]" />;
  };

  /** When the sub-lot reached its current step. */
  const stepAt = (l: AlterationEntry) => (l.status === 'in_alteration' ? l.sentAt : l.status === 'on_hold' ? l.heldAt : l.completedAt);

  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const toggleGroup = (id: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** A return, then (while open) its sub-lots and its QC scrap, as flat table rows. */
  type QcRow =
    | { kind: 'return'; e: AlterationEntry }
    | { kind: 'sub'; e: AlterationEntry; family: AlterationEntry }
    | { kind: 'scrap'; family: AlterationEntry };
  const isGrouped = (f: AlterationEntry) => f.status === 'split' || f.status === 'completed';
  const scrapOf = (f: AlterationEntry) => f.sizes.filter((s) => (s.qtyScrapped ?? 0) > 0);
  const tableRows: QcRow[] = list.rows.flatMap((f) => [
    { kind: 'return' as const, e: f },
    ...(isGrouped(f) && !collapsed.has(f.id)
      ? [
          ...f.subLots.map((l) => ({ kind: 'sub' as const, e: l, family: f })),
          ...(scrapOf(f).length > 0 ? [{ kind: 'scrap' as const, family: f }] : []),
        ]
      : []),
  ]);
  const rowKey = (r: QcRow) => (r.kind === 'scrap' ? `scrap-${r.family.id}` : `${r.kind}-${r.e.id}`);
  const tailorOf = (l: AlterationEntry) =>
    l.tailorName
      ? t('admin.alteration.withTailor', { defaultValue: 'Alteration · {{name}}', name: l.tailorName })
      : t('admin.alteration.toAlteration', { defaultValue: 'Alteration' });
  const muted = 'text-[12px] text-[var(--color-muted-foreground)]';

  const columns: QueueColumn<QcRow>[] = [
    {
      key: 'toggle',
      width: '44px',
      header: '',
      cell: (r) => {
        if (r.kind === 'sub') return <span className="flex justify-center">{subLotIcon(r.e)}</span>;
        if (r.kind === 'scrap') {
          return (
            <span className="flex justify-center text-[var(--color-muted-foreground)]">
              <XCircle size={18} />
            </span>
          );
        }
        if (!isGrouped(r.e)) return null;
        const isOpen = !collapsed.has(r.e.id);
        return (
          <button
            type="button"
            onClick={(ev) => {
              ev.stopPropagation();
              toggleGroup(r.e.id);
            }}
            aria-expanded={isOpen}
            aria-label={r.e.entryNo}
            className="flex size-7 items-center justify-center rounded-md border border-[var(--color-border)] text-[var(--color-muted-foreground)] hover:bg-[var(--color-surface)]"
          >
            {isOpen ? <Minus size={14} /> : <Plus size={14} />}
          </button>
        );
      },
    },
    {
      key: 'img',
      width: '52px',
      header: t('admin.alteration.img', { defaultValue: 'Img' }),
      cell: (r) => (r.kind === 'return' ? <HoverThumbnail src={r.e.imageUrl} alt={r.e.styleRef ?? r.e.entryNo} size={36} /> : null),
    },
    {
      key: 'style',
      header: t('admin.alteration.style', { defaultValue: 'Style' }),
      cell: (r) =>
        r.kind === 'return' ? (
          <div className="min-w-0">
            <ReturnStyleCell e={r.e} onOpen={() => openEntry(r.e)} />
            {r.e.subLots.length > 0 && (
              <div className={muted}>
                {t('admin.alteration.subLotCount', {
                  defaultValue_one: '{{count}} sub-lot',
                  defaultValue: '{{count}} sub-lots',
                  count: r.e.subLots.length,
                })}
              </div>
            )}
          </div>
        ) : null,
    },
    {
      key: 'no',
      width: '130px',
      header: t('admin.alteration.entry', { defaultValue: 'Entry' }),
      cell: (r) => {
        if (r.kind === 'scrap') return <span className={muted}>—</span>;
        if (r.kind === 'sub') {
          return (
            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                openEntry(r.e);
              }}
              className="whitespace-nowrap font-mono text-xs text-[var(--color-primary)] hover:underline"
            >
              {r.e.entryNo}
            </button>
          );
        }
        return (
          <div>
            <div className="font-mono text-xs">{r.e.entryNo}</div>
            {r.e.handover && <div className="font-mono text-[11px] text-[var(--color-muted-foreground)]">{r.e.handover.handoverNo}</div>}
          </div>
        );
      },
    },
    {
      key: 'source',
      width: '150px',
      header: t('admin.alteration.sourceResult', { defaultValue: 'Source / result' }),
      cell: (r) => {
        if (r.kind === 'return') return <SourceCell e={r.e} />;
        if (r.kind === 'scrap') {
          return <span className="text-[13px] text-[var(--color-muted-foreground)]">{t('admin.alteration.scrappedAtQc', { defaultValue: 'Scrapped at QC' })}</span>;
        }
        return (
          <span className="block truncate text-[13px] font-medium">
            {isPassed(r.e) ? t('admin.alteration.passed', { defaultValue: 'Passed' }) : tailorOf(r.e)}
          </span>
        );
      },
    },
    {
      key: 'sizes',
      width: '180px',
      header: t('admin.alteration.sizes', { defaultValue: 'Sizes' }),
      cell: (r) => {
        if (r.kind === 'scrap') {
          return (
            <div className="text-[var(--color-muted-foreground)]">
              <SizeChips sizes={scrapOf(r.family)} qty={(s) => s.qtyScrapped ?? 0} />
              {r.family.closeReason && <div className="mt-1 text-[12px]">{r.family.closeReason}</div>}
            </div>
          );
        }
        const live = r.e.challans.filter((c) => c.status !== 'cancelled');
        return (
          <div>
            <SizeChips sizes={r.e.sizes} />
            {r.kind === 'sub' && live.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-[var(--color-muted-foreground)]">
                {live.map((c) => (
                  <span key={c.id} className="font-mono">
                    {c.challanNo} · {c.qty}
                  </span>
                ))}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'since',
      width: '100px',
      header: t('admin.alteration.since', { defaultValue: 'Since' }),
      cell: (r) => {
        if (r.kind === 'scrap') return null;
        if (r.kind === 'return') return <AgeCell iso={r.e.handover?.acceptedAt ?? r.e.receivedAt} open={r.e.status === 'awaiting_qc'} />;
        const l = r.e;
        return <AgeCell iso={stepAt(l)} open={l.status === 'in_alteration' || (l.status === 'completed' && l.qtyToDispatch > 0)} />;
      },
    },
    {
      key: 'status',
      width: '130px',
      header: t('admin.alteration.statusCol', { defaultValue: 'Status' }),
      cell: (r) => {
        if (r.kind === 'scrap') return null;
        const e = r.e;
        const dispatched =
          r.kind === 'sub' && e.status === 'completed' && e.qtyToDispatch === 0 && e.challans.some((c) => c.status !== 'cancelled');
        return (
          <div className="space-y-1">
            {dispatched ? (
              <span className="text-[12px] font-semibold text-[var(--status-ready-ink)]">
                {t('admin.alteration.dispatched', { defaultValue: 'Dispatched' })}
              </span>
            ) : (
              <ReturnStatusBadge status={e.status} />
            )}
            {e.status === 'on_hold' && e.holdReason && (
              <div title={e.holdReason} className="line-clamp-2 break-words text-[12px] font-semibold text-amber-700">
                {e.holdReason}
              </div>
            )}
          </div>
        );
      },
    },
  ];

  const confirming = pending && (pending.kind === 'resume' || pending.kind === 'accept') ? pending : null;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">{t('admin.alteration.qcTitlePage', { defaultValue: 'Returns QC' })}</h1>
      </header>

      {incomingFailed && (
        <div className="flex items-center gap-3 text-sm text-[var(--color-muted-foreground)]">
          {t('admin.alteration.incomingFailed', { defaultValue: "Couldn't load incoming challans." })}
          <Button size="xs" variant="outline" onClick={loadIncoming}>
            {t('common.retry', { defaultValue: 'Retry' })}
          </Button>
        </div>
      )}
      {incoming.length > 0 && (
        <section className="space-y-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Inbox size={16} />
            {t('admin.alteration.incoming', { defaultValue: 'Incoming challans' })}
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {incoming.map((h) => (
              <li
                key={h.id}
                className="flex items-center gap-3 rounded-[var(--radius-md,12px)] border border-[var(--status-transit-ink)]/30 bg-[var(--status-transit-bg)] px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-sm font-semibold">{h.handoverNo}</div>
                  <div className="text-[12px] text-[var(--color-muted-foreground)]">
                    {t('admin.alteration.handover.summary', {
                      defaultValue: '{{n}} returns · {{pcs}} pcs · {{by}} · {{age}}',
                      n: h.entries.length,
                      pcs: h.qty,
                      by: h.createdBy.name,
                      age: compactAge(h.createdAt),
                    })}
                  </div>
                  {h.notes && <div className="mt-0.5 truncate text-[12px]">{h.notes}</div>}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={t('common.print', { defaultValue: 'Print' })}
                  onClick={() => printReturnHandover(h)}
                >
                  <Printer size={14} />
                </Button>
                {canAct && (
                  <Button size="sm" disabled={busy} onClick={() => setPending({ kind: 'accept', entry: null, handover: h, family: null })}>
                    {t('admin.alteration.handover.accept', { defaultValue: 'Accept' })}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <QueueTabs<AlterationStatus | ''>
        tabs={[
          { key: '', label: t('admin.alteration.all', { defaultValue: 'All' }) },
          ...STATUSES.map((s) => ({ key: s, label: statusLabel(s), count: list.counts[s] })),
        ]}
        active={statusFilter}
        onSelect={setStatusFilter}
      />

      <SearchInput
        className="w-full max-w-sm"
        value={search}
        onChange={setSearch}
        placeholder={t('admin.alteration.qcSearchPlaceholder', { defaultValue: 'Search entry, style, SKU, tailor or challan…' })}
      />

      <StyleQueueTable<QcRow>
        columns={columns}
        rows={tableRows}
        getRowKey={rowKey}
        onRowClick={(r) => r.kind !== 'scrap' && openEntry(r.e)}
        rowClassName={(r) =>
          r.kind === 'return'
            ? undefined
            : 'bg-[var(--color-muted)]/50 [&>td:first-child]:border-l-[3px] [&>td:first-child]:border-l-[var(--color-foreground)]/70'
        }
        loading={list.loading && list.rows.length === 0}
        error={list.failed}
        loadingLabel={t('common.loading', { defaultValue: 'Loading…' })}
        errorLabel={t('admin.alteration.loadFailed', { defaultValue: "Couldn't load returns." })}
        emptyLabel={t('admin.alteration.qcEmpty', { defaultValue: 'Nothing here. Accepted challans show up here for QC.' })}
        actionsWidth="130px"
        minWidth={{ base: '1060px', lg: '1060px' }}
        renderActions={(r) => (r.kind === 'scrap' ? null : actionsFor(r.e, r.kind === 'sub' ? r.family : r.e))}
      />
      {(list.failed || list.refreshFailed) && (
        <div className="flex items-center justify-center gap-3 text-sm text-[var(--color-muted-foreground)]">
          {list.refreshFailed && t('admin.alteration.refreshFailed', { defaultValue: "Couldn't refresh. Showing the last loaded list." })}
          <Button size="xs" variant="outline" onClick={list.load}>
            {t('common.retry', { defaultValue: 'Retry' })}
          </Button>
        </div>
      )}
      <ScrollLoader hasMore={list.hasMore} loading={list.loadingMore} failed={list.moreFailed} onLoad={list.loadMore} />

      <QcAlterationDialog
        entry={target('qc')}
        busy={busy}
        onClose={close}
        onConfirm={(body) => {
          const e = target('qc');
          if (e) run(qcAlteration(e.id, body), t('admin.alteration.qcDone', { defaultValue: '{{no}} QC saved.', no: e.entryNo }), pending!.family);
        }}
      />

      <CompleteAlterationDialog
        entry={pending?.kind === 'complete' || pending?.kind === 'scrap' ? pending.entry : null}
        mode={pending?.kind === 'scrap' ? 'scrap' : 'complete'}
        busy={busy}
        onClose={close}
        onConfirm={(items, reason) => {
          const e = pending?.entry;
          if (e) {
            run(
              completeAlteration(e.id, items, reason),
              t('admin.alteration.completed', { defaultValue: '{{no}} completed.', no: e.entryNo }),
              pending!.family,
            );
          }
        }}
      />

      <DispatchReturnDialog
        entry={target('dispatch')}
        busy={busy}
        onClose={close}
        onConfirm={(body) => {
          const e = target('dispatch');
          if (e) {
            run(
              dispatchReturn(e.id, body),
              (c) => t('admin.alteration.dispatchedToast', { defaultValue: '{{no}} sent to the warehouse.', no: c.challanNo }),
              pending!.family,
            );
          }
        }}
      />

      <ReasonDialog
        open={pending?.kind === 'hold'}
        busy={busy}
        destructive={false}
        title={t('admin.alteration.holdTitle', { defaultValue: 'Put {{no}} on hold?', no: target('hold')?.entryNo ?? '' })}
        confirmLabel={t('admin.production.hold.cta', { defaultValue: 'Hold' })}
        cancelLabel={t('common.cancel', { defaultValue: 'Cancel' })}
        placeholder={t('admin.alteration.holdPlaceholder', { defaultValue: 'Why is this on hold?' })}
        maxLength={500}
        onClose={close}
        onConfirm={(reason) => {
          const e = target('hold');
          if (e) run(holdAlteration(e.id, reason), t('admin.alteration.held', { defaultValue: '{{no}} on hold.', no: e.entryNo }), pending!.family);
        }}
      />

      <ConfirmDialog
        open={confirming != null}
        title={
          confirming?.kind === 'accept'
            ? t('admin.alteration.handover.acceptTitle', { defaultValue: 'Accept {{no}}?', no: confirming.handover?.handoverNo ?? '' })
            : t('admin.alteration.resumeTitle', { defaultValue: 'Resume {{no}}?', no: confirming?.entry?.entryNo ?? '' })
        }
        message={
          confirming?.kind === 'accept'
            ? t('admin.alteration.handover.acceptMessage', {
                defaultValue: '{{n}} returns, {{pcs}} pieces. Accept only once the pieces are with you.',
                n: confirming.handover?.entries.length ?? 0,
                pcs: confirming.handover?.qty ?? 0,
              })
            : ''
        }
        confirmLabel={
          confirming?.kind === 'accept'
            ? t('admin.alteration.handover.accept', { defaultValue: 'Accept' })
            : t('admin.production.resume.cta', { defaultValue: 'Resume' })
        }
        cancelLabel={t('admin.alteration.keep', { defaultValue: 'Back' })}
        busy={busy}
        onCancel={close}
        onConfirm={() => {
          if (!confirming || busy) return;
          if (confirming.kind === 'accept' && confirming.handover) {
            const h = confirming.handover;
            run(
              acceptHandover(h.id).then(loadIncoming),
              t('admin.alteration.handover.accepted', { defaultValue: '{{no}} accepted.', no: h.handoverNo }),
              null,
            );
          } else if (confirming.entry) {
            run(
              resumeAlteration(confirming.entry.id),
              t('admin.alteration.resumed', { defaultValue: '{{no}} resumed.', no: confirming.entry.entryNo }),
              confirming.family,
            );
          }
        }}
      />
    </div>
  );
}
