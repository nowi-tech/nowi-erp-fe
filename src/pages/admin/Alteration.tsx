import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Send } from 'lucide-react';
import { QueueTabs, StyleQueueTable, type QueueColumn } from '@/components/styles/StyleQueueTable';
import { HoverThumbnail } from '@/components/dashboard/StylesInFlightTable';
import { FilterRail, RAIL_SELECT_CLASS } from '@/components/ui/filter-rail';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SearchInput } from '@/components/ui/search-input';
import { Select } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { MoreMenu } from '@/components/ui/more-menu';
import { ScrollLoader } from '@/components/ui/scroll-loader';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useToast } from '@/components/ui/toast';
import { useDebounced } from '@/lib/useDebounced';
import StartProductionIntakeDialog from '@/components/production/StartProductionIntakeDialog';
import ReasonDialog from '@/components/production/ReasonDialog';
import CreateHandoverDialog from '@/components/alteration/CreateHandoverDialog';
import { printReturnHandover } from '@/components/production/printChallan';
import { toast as sonnerToast } from 'sonner';
import { AgeCell, ReturnStatusBadge, ReturnStyleCell, SizeChips, SourceCell } from '@/components/alteration/ReturnCells';
import { useAuth } from '@/context/auth';
import { useAlterationLabels, useReturnList } from '@/lib/alteration';
import { hasAnyRole, ALTERATION_WRITE_ROLES } from '@/lib/userRoles';
import { apiErrorMessage } from '@/api/apiClient';
import type { CreateBatchBody } from '@/api/production';
import {
  ALTERATION_CHANNELS,
  ALTERATION_SOURCES,
  CHANNEL_SOURCES,
  cancelAlteration,
  cancelHandover,
  createAlteration,
  createHandover,
  holdAlteration,
  listAlteration,
  resumeAlteration,
  type AlterationChannel,
  type AlterationEntry,
  type AlterationSource,
  type AlterationStatus,
} from '@/api/alteration';

const PAGE_SIZE = 50;
/** Most returns one challan can carry (the API's limit). */
const MAX_CHALLAN = 500;
/** The warehouse's view of a return; a held one filters under where it was held from. */
const STATUSES: AlterationStatus[] = ['received', 'sent', 'awaiting_qc', 'split', 'cancelled'];

type Pending = {
  kind: 'hold' | 'resume' | 'cancel' | 'cancelHandover' | 'handover';
  entry: AlterationEntry | null;
};

/** Warehouse intake: record returns, then send them to production on a handover challan. */
export default function Alteration() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const canWrite = hasAnyRole(user, ALTERATION_WRITE_ROLES);
  const { statusLabel, sourceLabel, channelLabel } = useAlterationLabels();

  // ── filters, mirrored into the URL ───────────────────────────────
  const [searchParams, setSearchParams] = useSearchParams();
  const [statusFilter, setStatusFilter] = useState<AlterationStatus | ''>(() => {
    const s = searchParams.get('status') as AlterationStatus | null;
    return s && STATUSES.includes(s) ? s : '';
  });
  const [search, setSearch] = useState(() => searchParams.get('q') ?? '');
  const debouncedSearch = useDebounced(search, 300);
  const [sourceFilter, setSourceFilter] = useState<AlterationSource | ''>(() => {
    const s = searchParams.get('source') as AlterationSource | null;
    return s && ALTERATION_SOURCES.includes(s) ? s : '';
  });
  const [channelFilter, setChannelFilter] = useState<AlterationChannel | ''>(() => {
    const c = searchParams.get('channel') as AlterationChannel | null;
    return c && ALTERATION_CHANNELS.includes(c) ? c : '';
  });

  // ?q= only seeds the search on arrival; a stray ?tab= is dropped.
  useEffect(() => {
    const params = new URLSearchParams(searchParams);
    params.delete('q');
    params.delete('tab');
    const mirrored = { status: statusFilter, source: sourceFilter, channel: channelFilter };
    for (const [k, v] of Object.entries(mirrored)) {
      if (v) params.set(k, v);
      else params.delete(k);
    }
    if (params.toString() !== searchParams.toString()) setSearchParams(params, { replace: true });
  }, [statusFilter, sourceFilter, channelFilter, searchParams, setSearchParams]);

  const fetchPage = useCallback(
    (skip: number) =>
      listAlteration({
        status: statusFilter || undefined,
        search: debouncedSearch.trim() || undefined,
        source: sourceFilter || undefined,
        channel: channelFilter || undefined,
        skip,
        take: PAGE_SIZE,
      }),
    [statusFilter, debouncedSearch, sourceFilter, channelFilter],
  );
  const list = useReturnList(fetchPage, PAGE_SIZE);
  const { rows } = list;

  // ── picked for the handover challan, kept by id so select-all can reach rows not loaded yet ─
  const [picked, setPicked] = useState<Map<number, AlterationEntry>>(new Map());
  const [pickingAll, setPickingAll] = useState(false);
  // How many select-all picked; it can reach past the rows loaded so far. 0 = not used.
  const [pickedAll, setPickedAll] = useState(0);
  const pickable = canWrite ? rows.filter((r) => r.status === 'received') : [];
  // Bumped on every filter change, so a select-all still loading for the old filters is dropped.
  const pickGen = useRef(0);
  useEffect(() => {
    pickGen.current++;
    setPicked(new Map());
    setPickedAll(0);
  }, [fetchPage]);
  // A reload can show a picked return already sent or changed: let it go.
  useEffect(() => {
    setPicked((prev) => {
      const gone = rows.filter((r) => r.status !== 'received' && prev.has(r.id));
      if (gone.length === 0) return prev;
      const next = new Map(prev);
      for (const r of gone) next.delete(r.id);
      return next;
    });
  }, [rows]);
  const toggle = (e: AlterationEntry) => {
    setPickedAll(0);
    setPicked((prev) => {
      const next = new Map(prev);
      if (next.has(e.id)) next.delete(e.id);
      else next.set(e.id, e);
      return next;
    });
  };
  const allPicked = (pickedAll > 0 && picked.size === pickedAll) || (!list.hasMore && pickable.length > 0 && pickable.every((r) => picked.has(r.id)));
  /** Every received return under the current search and filters, up to one challan's 500. */
  const pickAll = async () => {
    if (allPicked) {
      setPickedAll(0);
      return setPicked(new Map());
    }
    setPickingAll(true);
    const gen = pickGen.current;
    try {
      const all: AlterationEntry[] = [];
      // Held returns are dropped below; read on until a full challan or the end.
      for (let skip = 0; all.length < MAX_CHALLAN; skip += 200) {
        const page = await listAlteration({
          status: 'received',
          search: debouncedSearch.trim() || undefined,
          source: sourceFilter || undefined,
          channel: channelFilter || undefined,
          skip,
          take: 200,
        });
        // The received filter also lists returns held at the warehouse; those can't go on a challan.
        all.push(...page.rows.filter((e) => e.status === 'received'));
        if (page.rows.length < 200) break;
      }
      if (gen !== pickGen.current) return;
      const picks = new Map(all.slice(0, MAX_CHALLAN).map((e) => [e.id, e]));
      setPicked(picks);
      setPickedAll(picks.size);
      if (all.length >= MAX_CHALLAN)
        toast.show(
          t('admin.alteration.pickCapped', { defaultValue: 'Picked the first {{n}}. One challan holds {{n}} returns.', n: MAX_CHALLAN }),
          'info',
        );
    } catch (e) {
      fail(e);
    } finally {
      setPickingAll(false);
    }
  };

  // ── add return ───────────────────────────────────────────────────
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [source, setSource] = useState<AlterationSource | ''>('');
  const [channel, setChannel] = useState<AlterationChannel | ''>('');
  const [sourceRef, setSourceRef] = useState('');
  const hasChannel = source !== '' && CHANNEL_SOURCES.includes(source);
  const sourceValid = source !== '' && (source !== 'other' || sourceRef.trim().length > 0);

  const openIntake = () => {
    setSource('');
    setChannel('');
    setSourceRef('');
    setIntakeOpen(true);
  };

  const fail = (e: unknown) =>
    toast.show(apiErrorMessage(e) ?? t('admin.alteration.actionFailed', { defaultValue: "Couldn't update it." }), 'error');

  const onCreate = (body: CreateBatchBody) => {
    if (source === '') return;
    setBusy(true);
    createAlteration(body, {
      source,
      channel: hasChannel && channel ? channel : undefined,
      sourceRef: sourceRef.trim() || undefined,
    })
      .then((e) => {
        setIntakeOpen(false);
        toast.show(t('admin.alteration.created', { defaultValue: '{{no}} received.', no: e.entryNo }));
        list.load();
      })
      .catch(fail)
      .finally(() => setBusy(false));
  };

  // ── row actions ──────────────────────────────────────────────────
  const [pending, setPending] = useState<Pending | null>(null);
  const close = () => setPending(null);

  /** The tab a return counts under: held ones under the status they were held from, fully scrapped under QC done. */
  const tabOf = (e: AlterationEntry): AlterationStatus =>
    e.status === 'on_hold' && e.heldFromStatus ? e.heldFromStatus : e.status === 'completed' ? 'split' : e.status;

  /** An action on one return swaps that row in place; a challan touches several, so it reloads. */
  const run = (p: Promise<AlterationEntry | unknown>, done: string, one = true) => {
    setBusy(true);
    p.then((after) => {
      setPending(null);
      toast.show(done);
      if (one) {
        const e = after as AlterationEntry;
        if (e.status !== 'received' && picked.has(e.id)) {
          const next = new Map(picked);
          next.delete(e.id);
          setPicked(next);
        }
        list.update(e, !statusFilter || tabOf(e) === statusFilter);
        list.refreshCounts();
      } else {
        list.load();
      }
    })
      .catch(fail)
      .finally(() => setBusy(false));
  };

  const openEntry = (e: AlterationEntry) =>
    navigate(`/admin/returns/${e.id}`, { state: { from: `/admin/returns?${searchParams}` } });

  const columns: QueueColumn<AlterationEntry>[] = [
    ...(pickable.length > 0
      ? [
          {
            key: 'pick',
            width: '44px',
            header: (
              <input
                type="checkbox"
                className="size-4 accent-[var(--color-primary)]"
                aria-label={t('admin.alteration.pickAll', { defaultValue: 'Pick every received return' })}
                checked={allPicked}
                disabled={pickingAll}
                onChange={() => void pickAll()}
              />
            ),
            cell: (e: AlterationEntry) =>
              e.status === 'received' ? (
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--color-primary)]"
                  aria-label={e.entryNo}
                  checked={picked.has(e.id)}
                  onClick={(ev) => ev.stopPropagation()}
                  onChange={() => toggle(e)}
                />
              ) : null,
          },
        ]
      : []),
    {
      key: 'img',
      width: '56px',
      header: t('admin.production.img', { defaultValue: 'Img' }),
      cell: (e) => <HoverThumbnail src={e.imageUrl} alt={e.styleRef ?? e.entryNo} size={40} />,
    },
    {
      key: 'style',
      header: t('admin.production.style', { defaultValue: 'Style' }),
      cell: (e) => <ReturnStyleCell e={e} onOpen={() => openEntry(e)} />,
    },
    {
      key: 'no',
      width: '130px',
      header: t('admin.alteration.entryNo', { defaultValue: 'Entry' }),
      cell: (e) => (
        <div>
          <div className="font-mono text-xs">{e.entryNo}</div>
          {e.handover && (
            <div className="font-mono text-[11px] text-[var(--color-muted-foreground)]">{e.handover.handoverNo}</div>
          )}
        </div>
      ),
    },
    {
      key: 'source',
      width: '150px',
      header: t('admin.alteration.sourceLabel', { defaultValue: 'Source' }),
      cell: (e) => <SourceCell e={e} />,
    },
    {
      key: 'sizes',
      width: '200px',
      header: t('admin.alteration.sizes', { defaultValue: 'Sizes' }),
      cell: (e) => <SizeChips sizes={e.sizes} />,
    },
    {
      key: 'received',
      width: '110px',
      header: t('admin.alteration.receivedCol', { defaultValue: 'Received' }),
      cell: (e) => <AgeCell iso={e.receivedAt} open={e.status === 'received'} />,
    },
    {
      key: 'status',
      width: '170px',
      header: t('admin.alteration.statusCol', { defaultValue: 'Status' }),
      // The hold reason (amber) or why pieces were scrapped sits under the status.
      cell: (e) => {
        const held = e.status === 'on_hold' ? e.holdReason : null;
        const note = held ?? e.closeReason;
        return (
          <div className="space-y-1">
            <ReturnStatusBadge status={e.status} />
            {note && (
              <div
                title={note}
                className={`line-clamp-2 break-words text-[12px] ${held ? 'font-semibold text-amber-700' : 'text-[var(--color-muted-foreground)]'}`}
              >
                {note}
              </div>
            )}
          </div>
        );
      },
    },
  ];

  const actions = (e: AlterationEntry) => {
    const heldHere = e.status === 'on_hold' && e.heldFromStatus === 'received';
    const menu =
      e.status === 'received'
        ? [
            { label: t('admin.production.hold.cta', { defaultValue: 'Hold' }), onSelect: () => setPending({ kind: 'hold', entry: e }) },
            {
              label: t('admin.alteration.cancelEntry', { defaultValue: 'Cancel entry' }),
              destructive: true,
              onSelect: () => setPending({ kind: 'cancel', entry: e }),
            },
          ]
        : e.status === 'sent' && e.handover
          ? [
              {
                label: t('admin.alteration.handover.cancel', { defaultValue: 'Cancel challan {{no}}', no: e.handover.handoverNo }),
                destructive: true,
                onSelect: () => setPending({ kind: 'cancelHandover', entry: e }),
              },
            ]
          : [];
    if (!heldHere && menu.length === 0) return null;
    return (
      <div className="flex justify-end gap-1.5" onClick={(ev) => ev.stopPropagation()}>
        {heldHere && (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => setPending({ kind: 'resume', entry: e })}>
            {t('admin.production.resume.cta', { defaultValue: 'Resume' })}
          </Button>
        )}
        <MoreMenu items={menu.map((it) => ({ ...it, disabled: busy }))} />
      </div>
    );
  };

  const confirming = pending && pending.kind !== 'hold' && pending.kind !== 'handover' ? pending : null;
  const ce = confirming?.entry ?? null;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">{t('admin.alteration.title', { defaultValue: 'Returns' })}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <FilterRail>
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as AlterationSource | '')}
              className={RAIL_SELECT_CLASS}
              aria-label={t('admin.alteration.sourceLabel', { defaultValue: 'Source' })}
            >
              <option value="">{t('admin.alteration.sourceAll', { defaultValue: 'Source: All' })}</option>
              {ALTERATION_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {sourceLabel(s)}
                </option>
              ))}
            </select>
            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value as AlterationChannel | '')}
              className={RAIL_SELECT_CLASS}
              aria-label={t('admin.alteration.channel', { defaultValue: 'Channel' })}
            >
              <option value="">{t('admin.alteration.channelAll', { defaultValue: 'Channel: All' })}</option>
              {ALTERATION_CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {channelLabel(c)}
                </option>
              ))}
            </select>
          </FilterRail>
          {picked.size > 0 && (
            <Button size="sm" disabled={pickingAll} onClick={() => setPending({ kind: 'handover', entry: null })}>
              <Send size={14} />
              <span className="ml-1">
                {t('admin.alteration.handover.cta', { defaultValue: 'Create challan ({{n}})', n: picked.size })}
              </span>
            </Button>
          )}
          {canWrite && (
            <Button size="sm" variant={picked.size > 0 ? 'outline' : 'default'} onClick={openIntake}>
              <Plus size={14} />
              <span className="ml-1">{t('admin.alteration.addReturn', { defaultValue: 'Add return' })}</span>
            </Button>
          )}
        </div>
      </header>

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
        placeholder={t('admin.alteration.searchPlaceholder', { defaultValue: 'Search entry, style, SKU, reference or challan…' })}
      />

      <div>
        <StyleQueueTable<AlterationEntry>
          columns={columns}
          rows={rows}
          getRowKey={(e) => e.id}
          onRowClick={openEntry}
          loading={list.loading && rows.length === 0}
          error={list.failed}
          loadingLabel={t('common.loading', { defaultValue: 'Loading…' })}
          errorLabel={t('admin.alteration.loadFailed', { defaultValue: "Couldn't load returns." })}
          emptyLabel={t('admin.alteration.empty', { defaultValue: 'No returns here.' })}
          actionsWidth="90px"
          minWidth={{ base: '1060px', lg: '1060px' }}
          renderActions={canWrite ? actions : undefined}
        />
        {(list.failed || list.refreshFailed) && (
          <div className="mt-2 flex items-center justify-center gap-3 text-sm text-[var(--color-muted-foreground)]">
            {list.refreshFailed && t('admin.alteration.refreshFailed', { defaultValue: "Couldn't refresh. Showing the last loaded list." })}
            <Button size="xs" variant="outline" onClick={list.load}>
              {t('common.retry', { defaultValue: 'Retry' })}
            </Button>
          </div>
        )}
        <ScrollLoader hasMore={list.hasMore} loading={list.loadingMore} failed={list.moreFailed} onLoad={list.loadMore} />
      </div>

      <StartProductionIntakeDialog
        purpose="alteration"
        title={t('admin.alteration.addReturn', { defaultValue: 'Add return' })}
        renderFooter={({ canSubmit, confirm }) => (
          <>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setIntakeOpen(false)}>
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button size="sm" disabled={busy || !canSubmit} onClick={confirm}>
              {t('admin.alteration.receive', { defaultValue: 'Receive' })}
            </Button>
          </>
        )}
        open={intakeOpen}
        busy={busy}
        onClose={() => setIntakeOpen(false)}
        onConfirm={onCreate}
        extraValid={sourceValid}
      >
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <div>
            <Label required>{t('admin.alteration.sourceLabel', { defaultValue: 'Source' })}</Label>
            <Select value={source} onChange={(e) => setSource(e.target.value as AlterationSource | '')}>
              <option value="">{t('admin.alteration.pickSource', { defaultValue: 'Choose…' })}</option>
              {ALTERATION_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {sourceLabel(s)}
                </option>
              ))}
            </Select>
          </div>
          {hasChannel && (
            <div>
              <Label>{t('admin.alteration.channel', { defaultValue: 'Channel' })}</Label>
              <Select value={channel} onChange={(e) => setChannel(e.target.value as AlterationChannel | '')}>
                <option value="">—</option>
                {ALTERATION_CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {channelLabel(c)}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div>
            <Label required={source === 'other'}>{t('admin.alteration.sourceRef', { defaultValue: 'Reference' })}</Label>
            <Input
              value={sourceRef}
              onChange={(e) => setSourceRef(e.target.value)}
              placeholder={t('admin.alteration.sourceRefPlaceholder', { defaultValue: 'Order / AWB / lot no.' })}
            />
          </div>
        </div>
      </StartProductionIntakeDialog>

      <CreateHandoverDialog
        entries={pending?.kind === 'handover' ? [...picked.values()] : null}
        busy={busy}
        onClose={close}
        onConfirm={(notes) => {
          setBusy(true);
          createHandover({ entryIds: [...picked.keys()], notes: notes || undefined })
            .then((h) => {
              setPending(null);
              setPicked(new Map());
              setPickedAll(0);
              list.load();
              // A Print button on the toast, so the challan can go out with the pieces.
              sonnerToast.success(t('admin.alteration.handover.createdNo', { defaultValue: '{{no}} created.', no: h.handoverNo }), {
                duration: 15000,
                action: { label: t('common.print', { defaultValue: 'Print' }), onClick: () => printReturnHandover(h) },
              });
            })
            .catch(fail)
            .finally(() => setBusy(false));
        }}
      />

      <ReasonDialog
        open={pending?.kind === 'hold'}
        busy={busy}
        destructive={false}
        title={t('admin.alteration.holdTitle', { defaultValue: 'Put {{no}} on hold?', no: pending?.entry?.entryNo ?? '' })}
        confirmLabel={t('admin.production.hold.cta', { defaultValue: 'Hold' })}
        cancelLabel={t('common.cancel', { defaultValue: 'Cancel' })}
        placeholder={t('admin.alteration.holdPlaceholder', { defaultValue: 'Why is this on hold?' })}
        maxLength={500}
        onClose={close}
        onConfirm={(reason) => {
          const e = pending?.entry;
          if (e) run(holdAlteration(e.id, reason), t('admin.alteration.held', { defaultValue: '{{no}} on hold.', no: e.entryNo }));
        }}
      />

      <ConfirmDialog
        open={ce != null}
        title={
          confirming?.kind === 'resume'
            ? t('admin.alteration.resumeTitle', { defaultValue: 'Resume {{no}}?', no: ce?.entryNo ?? '' })
            : confirming?.kind === 'cancelHandover'
              ? t('admin.alteration.handover.cancelTitle', { defaultValue: 'Cancel challan {{no}}?', no: ce?.handover?.handoverNo ?? '' })
              : t('admin.alteration.cancelTitle', { defaultValue: 'Cancel {{no}}?', no: ce?.entryNo ?? '' })
        }
        message={
          confirming?.kind === 'cancelHandover'
            ? t('admin.alteration.handover.cancelMessage', { defaultValue: 'Every return on it goes back to Received.' })
            : t('admin.alteration.confirmMessage', { defaultValue: '{{style}} · {{n}} pieces', style: ce?.styleRef ?? '', n: ce?.qtyIn ?? 0 })
        }
        confirmLabel={
          confirming?.kind === 'resume'
            ? t('admin.production.resume.cta', { defaultValue: 'Resume' })
            : confirming?.kind === 'cancelHandover'
              ? t('admin.alteration.handover.cancelCta', { defaultValue: 'Cancel challan' })
              : t('admin.alteration.cancelEntry', { defaultValue: 'Cancel entry' })
        }
        cancelLabel={t('admin.alteration.keep', { defaultValue: 'Back' })}
        destructive={confirming?.kind !== 'resume'}
        busy={busy}
        onCancel={close}
        onConfirm={() => {
          if (!confirming || !ce || busy) return;
          if (confirming.kind === 'resume') {
            run(resumeAlteration(ce.id), t('admin.alteration.resumed', { defaultValue: '{{no}} resumed.', no: ce.entryNo }));
          } else if (confirming.kind === 'cancelHandover' && ce.handover) {
            run(
              cancelHandover(ce.handover.id),
              t('admin.alteration.handover.cancelled', { defaultValue: '{{no}} cancelled.', no: ce.handover.handoverNo }),
              false,
            );
          } else {
            run(cancelAlteration(ce.id), t('admin.alteration.cancelled', { defaultValue: '{{no}} cancelled.', no: ce.entryNo }));
          }
        }}
      />
    </div>
  );
}
