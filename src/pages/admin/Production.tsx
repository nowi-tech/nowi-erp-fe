import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronRight, Factory, Loader2, Minus, Pencil, Plus } from 'lucide-react';
import {
  QueueTabs,
  StyleQueueTable,
  type QueueColumn,
} from '@/components/styles/StyleQueueTable';
import { HoverThumbnail } from '@/components/dashboard/StylesInFlightTable';
import { TruncText } from '@/components/ui/trunc-text';
import { SummaryCard } from '@/components/ui/summary-card';
import { ALL_TIME_FROM_ISO, DateRangePicker } from '@/components/ui/DateRangePicker';
import {
  FilterChips,
  FilterRail,
  FilterRailDivider,
  RAIL_SELECT_CLASS,
} from '@/components/ui/filter-rail';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import RecordOutputDialog from '@/components/production/RecordOutputDialog';
import StageQtyDialog from '@/components/production/StageQtyDialog';
import FabricPlanDialog from '@/components/production/FabricPlanDialog';
import FabricCheckText from '@/components/production/FabricCheckText';
import DailyEntryDialog from '@/components/production/DailyEntryDialog';
import EditPlanDialog from '@/components/production/EditPlanDialog';
import StartProductionIntakeDialog from '@/components/production/StartProductionIntakeDialog';
import DispatchBuilderDialog from '@/components/production/DispatchBuilderDialog';
import CancelBatchDialog from '@/components/production/CancelBatchDialog';
import ReasonDialog from '@/components/production/ReasonDialog';
import SubLotFamily, { familySummary } from '@/components/production/SubLotFamily';
import { createDispatch, type CreateDispatchBody } from '@/api/productionDispatch';
import { getBrands, type Brand } from '@/api/brands';
import {
  cancelBatch,
  completeBatch,
  createBatch,
  getBatches,
  parkStyle,
  sendToProduction,
  setTrimsStatus,
  unparkStyle,
  updateLot,
  type TrimsStatus,
  type ProductionType,
  type BatchStatus,
  type CreateBatchBody,
  type ProductionBatch,
  type ProductionKpis,
  type SendExtra,
  type StageQtyItem,
} from '@/api/production';
import { getInventoryHealth, type InventoryStyle } from '@/api/inventoryHealth';
import {
  cleanName,
  coverTone,
  meaningfulName,
  IN_PRODUCTION_STATUSES,
  pendingAtCurrentStage,
  productionTypeLabel,
  statusLabel,
  suggestedStage,
} from '@/lib/production';
import { UrgencyPill } from '@/pages/admin/InventoryHealth';
import { useToast } from '@/components/ui/toast';
import { apiErrorMessage, apiErrorStatus } from '@/api/apiClient';
import { useAuth } from '@/context/auth';
import { useDebounced } from '@/lib/useDebounced';
import {
  hasAnyRole,
  FABRIC_STATUS_WRITE_ROLES,
  FABRIC_VIEW_ROLES,
  PRODUCTION_CANCEL_ROLES,
  PRODUCTION_CANCELLED_VIEW_ROLES,
  PRODUCTION_FLOOR_CANCEL_ROLES,
  PRODUCTION_WRITE_ROLES,
} from '@/lib/userRoles';
import { cn } from '@/lib/utils';
import { FACTORY_MODE } from '@/lib/instance';
import { Select } from '@/components/ui/select';

type Tab = 'to_start' | 'planning' | 'in_production' | 'completed';
// Suggested is driven by EasyEcom stock and sales, which a factory deployment doesn't have.
const TABS: Tab[] = FACTORY_MODE
  ? ['planning', 'in_production', 'completed']
  : ['to_start', 'planning', 'in_production', 'completed'];

/** The status chips a tab offers — none on tabs whose list isn't status-filterable. */
function statusOptions(tab: Tab, canSeeCancelled: boolean): BatchStatus[] {
  if (tab !== 'in_production' && tab !== 'completed') return [];
  return [
    ...(tab === 'completed'
      ? (['completed', 'dispatched'] as BatchStatus[])
      : IN_PRODUCTION_STATUSES),
    ...(canSeeCancelled ? ['cancelled' as BatchStatus] : []),
  ];
}

/** Fallback labels — the Production page runs on inline defaultValues, not locale files. */
const TRIMS_LABEL: Record<TrimsStatus, string> = {
  available: 'Available',
  not_available: 'Not available',
  ordered: 'Ordered',
};
const TRIMS_TONE: Record<TrimsStatus, string> = {
  available: 'text-emerald-700',
  not_available: 'text-red-700',
  ordered: 'text-amber-700',
};

const PAGE_SIZE = 50;

/** Units made but not yet shipped — what a challan can still draw from. */
function remainingToDispatch(b: ProductionBatch): number {
  return b.sizes.reduce((n, s) => n + Math.max(0, (s.qtyProduced ?? 0) - s.qtyDispatched), 0);
}

/** Selectable for dispatch only while something is left to ship. */
function hasRemaining(b: ProductionBatch): boolean {
  return remainingToDispatch(b) > 0;
}

/** Where Resume puts a lot: the stage it was held from, else wherever its figures say it is. */
function resumeTo(b: ProductionBatch): BatchStatus {
  return b.heldFromStatus ?? suggestedStage(b.sizes);
}

/** Amber past a week — a batch sitting in one stage is the thing to spot. */
function ageTone(days: number): string {
  return days >= 7 ? 'text-amber-600 font-semibold' : 'text-[var(--color-muted-foreground)]';
}

/** Local `YYYY-MM-DD` `n` days ago (never toISOString — that formats in UTC and
 *  shifts the day for an IST user in the small hours). */
function daysAgoISO(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The board opens on ALL TIME, not a trailing window. It is an operational
 *  queue — a lot started 45 days ago and still on the floor is exactly the one
 *  you must not hide. Narrowing is an explicit choice via the picker.
 *
 *  All time sends no window: the server's entry filter would otherwise drop lots with no entries yet. */
function entryWindow(from: string, to: string): { from?: string; to?: string } {
  return from === ALL_TIME_FROM_ISO ? {} : { from, to };
}

export default function Production() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const openLot = (id: number) =>
    navigate(`/admin/production/lots/${id}`, {
      state: { from: `/admin/production?${searchParams}` },
    });
  const canWrite = hasAnyRole(user, PRODUCTION_WRITE_ROLES);
  const canCancel = hasAnyRole(user, PRODUCTION_CANCEL_ROLES);
  const canCancelOnFloor = hasAnyRole(user, PRODUCTION_FLOOR_CANCEL_ROLES);
  const canSeeCancelled = hasAnyRole(user, PRODUCTION_CANCELLED_VIEW_ROLES);
  const canSetFabric = hasAnyRole(user, FABRIC_STATUS_WRITE_ROLES);
  const canOpenFabric = hasAnyRole(user, FABRIC_VIEW_ROLES);

  // Opens on the floor by default ("what's running right now?"), but honours
  // ?tab= so other pages can deep-link here — e.g. starting a batch elsewhere
  // lands on the Planning tab, its new home.
  const initialTab = searchParams.get('tab');
  const [tab, setTab] = useState<Tab>(
    // Old links to the Parked tab open Suggested with Parked on.
    initialTab === 'parked' && !FACTORY_MODE
      ? 'to_start'
      : (TABS.find((x) => x === initialTab) ?? 'in_production'),
  );
  // Suggested only: list the dropped styles instead of the suggestions.
  const [showParked, setShowParked] = useState(
    initialTab === 'parked' || (initialTab === 'to_start' && searchParams.get('parked') === '1'),
  );
  const [search, setSearch] = useState(() => searchParams.get('q') ?? '');
  // Every keystroke would otherwise fire a request, and slow responses can land
  // out of order and render a stale result set.
  const debouncedSearch = useDebounced(search, 300);

  const [statusFilter, setStatusFilter] = useState<BatchStatus | ''>(() => {
    const s = searchParams.get('status') as BatchStatus | null;
    return s && statusOptions(tab, canSeeCancelled).includes(s) ? s : '';
  });
  const [typeFilter, setTypeFilter] = useState<ProductionType | ''>(() => {
    const v = searchParams.get('type');
    return !FACTORY_MODE && (v === 'low_moq' || v === 'bulk') ? v : '';
  });
  // Brand: '' = all · 'own' = Nowi's own goods (no brand) · a brand id as a string.
  const [brandFilter, setBrandFilter] = useState(() => {
    const b = searchParams.get('brand') ?? '';
    return b === 'own' || /^\d+$/.test(b) ? b : '';
  });

  // Mirror the tab and filters into the URL so back-navigation restores them.
  // ?q= only seeds the search on arrival, so drop it.
  useEffect(() => {
    const params = new URLSearchParams(searchParams);
    params.delete('q');
    // Origin is no longer a filter; an old link's value must not linger in the URL.
    params.delete('origin');
    const mirrored = {
      tab,
      parked: showParked ? '1' : '',
      status: statusFilter,
      type: typeFilter,
      brand: brandFilter,
    };
    for (const [key, value] of Object.entries(mirrored)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    if (params.toString() !== searchParams.toString()) {
      setSearchParams(params, { replace: true });
    }
  }, [
    tab,
    showParked,
    statusFilter,
    typeFilter,
    brandFilter,
    searchParams,
    setSearchParams,
  ]);
  const [batches, setBatches] = useState<ProductionBatch[]>([]);
  const batchesRef = useRef(batches);
  batchesRef.current = batches;
  const [suggestions, setSuggestions] = useState<InventoryStyle[]>([]);
  const [kpis, setKpis] = useState<ProductionKpis | null>(null);
  // Cards and tab chips both follow the board's filters; the chips keep their own state.
  const [tabCounts, setTabCounts] = useState<ProductionKpis['tabCounts'] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [total, setTotal] = useState(0);
  /** RAW rows fetched (pre client-side trim) — what the "more pages?" test uses. */
  const [loaded, setLoaded] = useState(0);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [brands, setBrands] = useState<Brand[]>([]);
  // Every tab change goes through here: each tab offers its own statuses, so a
  // carried-over one would filter with no chip lit to explain the empty list.
  const selectTab = (next: Tab) => {
    setTab(next);
    setShowParked(false);
    setStatusFilter('');
  };
  // Entry-date window, defaulting to the last 30 days (the picker's preset).
  const [dateFrom, setDateFrom] = useState<string>(() => daysAgoISO(29));
  const [dateTo, setDateTo] = useState<string>(() => daysAgoISO(0));
  // Suggested-tab styles still expand; batch rows don't — the lot page is their
  // detail view.
  const [expandedStyles, setExpandedStyles] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);

  const [intakeOpen, setIntakeOpen] = useState(false);
  const [outputTarget, setOutputTarget] = useState<ProductionBatch | null>(null);
  const [sendTarget, setSendTarget] = useState<ProductionBatch | null>(null);
  const [fabricTarget, setFabricTarget] = useState<ProductionBatch | null>(null);
  const [editTarget, setEditTarget] = useState<ProductionBatch | null>(null);
  const [updateTarget, setUpdateTarget] = useState<ProductionBatch | null>(null);
  const [holdTarget, setHoldTarget] = useState<ProductionBatch | null>(null);
  const [resumeTarget, setResumeTarget] = useState<ProductionBatch | null>(null);
  const [cancelTarget, setCancelTarget] = useState<ProductionBatch | null>(null);
  const [dropTarget, setDropTarget] = useState<InventoryStyle | null>(null);
  // Completed-tab multi-select → the one place a challan is built. Keyed
  // per-size (`${batchId}:${sku}`) so a challan can ship a subset of a batch's
  // sizes.
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [builderOpen, setBuilderOpen] = useState(false);

  // Current filters, held in a ref so `loadKpis` can read them while keeping a
  // STABLE identity — it sits in an effect's dep list, so recreating it on every
  // filter change would fire a second request alongside the list's own reload.
  const filtersRef = useRef({
    tab,
    statusFilter,
    typeFilter,
    brandFilter,
    search: debouncedSearch,
    from: dateFrom,
    to: dateTo,
  });
  filtersRef.current = {
    tab,
    statusFilter,
    typeFilter,
    brandFilter,
    search: debouncedSearch,
    from: dateFrom,
    to: dateTo,
  };

  const kpiReqRef = useRef(0);
  const loadKpis = useCallback(async () => {
    // Board-level figures live on the batches endpoint; `take: 1` because we
    // only want the KPI block, not another page of rows.
    //
    // The active filters go with it so the cards and tab counts come back scoped
    // to what the board is showing, so one call serves both. Mutations
    // refresh through here without reloading the list (which would blink it),
    // and before this carried the filters they left the chips on pre-mutation
    // numbers.
    const f = filtersRef.current;
    const my = ++kpiReqRef.current;
    // Suggested hides the filter rail, so there the cards follow only the date range.
    const res = await getBatches(
      f.tab === 'to_start'
        ? { take: 1, ...entryWindow(f.from, f.to) }
        : {
            take: 1,
            tab: f.tab,
            status: f.statusFilter || undefined,
            productionType: f.typeFilter || undefined,
            brand: f.brandFilter || undefined,
            search: f.search || undefined,
            includeCompleted: true,
            ...entryWindow(f.from, f.to),
          },
    );
    if (kpiReqRef.current !== my || !res.kpis) return; // a newer count request was sent since
    setKpis(res.kpis);
    setTabCounts(res.kpis.tabCounts);
  }, []);

  const fetchPage = useCallback(
    async (skip: number) => {
      if (tab === 'to_start') {
        const res = await getInventoryHealth({
          skip,
          limit: PAGE_SIZE,
          search: debouncedSearch || undefined,
          filter: showParked ? 'parked' : undefined,
          // Suggested drops any style already in Planning/Production (dedup).
          excludeInProduction: !showParked,
        });
        const styles =
          showParked
            ? res.styles
            : res.styles.filter((x) => !x.discontinued && x.sizes.some((z) => z.makeQty > 0));
        return {
          styles,
          batches: [] as ProductionBatch[],
          raw: res.styles.length,
          total: res.total,
          kpis: null,
        };
      }
      const res = await getBatches({
        tab,
        status: statusFilter || undefined,
        productionType: typeFilter || undefined,
        brand: brandFilter || undefined,
        search: debouncedSearch || undefined,
        includeCompleted: true,
        ...entryWindow(dateFrom, dateTo),
        skip,
        take: PAGE_SIZE,
      });
      return {
        styles: [] as InventoryStyle[],
        batches: res.rows,
        raw: res.rows.length,
        total: res.total,
        kpis: res.kpis,
      };
    },
    [tab, showParked, debouncedSearch, statusFilter, typeFilter, brandFilter, dateFrom, dateTo],
  );

  const reqRef = useRef(0);
  const loadingMoreRef = useRef(false);
  // Bumped when rows change in place, so a page fetched around that is dropped.
  const editRef = useRef(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    setLoadMoreError(false);
    const my = ++reqRef.current;
    // Numbered when sent, so a later count refresh wins; Suggested's list carries no counts.
    const kpiTicket = tab === 'to_start' ? kpiReqRef.current : ++kpiReqRef.current;
    try {
      const d = await fetchPage(0);
      if (reqRef.current !== my) return;
      setSuggestions(d.styles);
      setBatches(d.batches);
      setLoaded(d.raw);
      setTotal(d.total);
      if (d.kpis && kpiReqRef.current === kpiTicket) {
        setKpis(d.kpis);
        setTabCounts(d.kpis.tabCounts);
      }
    } catch {
      if (reqRef.current === my) setError(true);
    } finally {
      if (reqRef.current === my) setLoading(false);
    }
  }, [fetchPage, tab]);

  // Append the next page when the sentinel scrolls into view.
  const loadMoreRef = useRef<() => void>(() => {});
  const loadMore = useCallback(() => {
    // Synchronous ref guard: two observer fires in one commit read the same
    // stale state, so gate on a ref that flips immediately.
    if (loading || loadingMoreRef.current || loaded >= total) return;
    loadingMoreRef.current = true;
    const my = reqRef.current;
    const edit = editRef.current;
    let kept = false;
    setLoadMoreError(false);
    fetchPage(loaded)
      .then((d) => {
        if (reqRef.current !== my || editRef.current !== edit) return; // list changed mid-flight
        kept = true;
        editRef.current++; // drops a refresh that counted fewer pages
        setSuggestions((prev) => [...prev, ...d.styles]);
        setBatches((prev) => [...prev, ...d.batches]);
        setLoaded((prev) => prev + d.raw);
        setTotal(d.total);
      })
      .catch(() => {
        // The sentinel stays intersecting, so the observer won't auto-retry —
        // surface a Retry instead of stalling silently.
        if (reqRef.current === my) setLoadMoreError(true);
      })
      .finally(() => {
        loadingMoreRef.current = false;
        // Dropped above: the sentinel won't fire again on its own.
        if (!kept && reqRef.current === my && editRef.current !== edit) loadMoreRef.current();
      });
  }, [fetchPage, loading, loaded, total]);

  useEffect(() => {
    loadMoreRef.current = loadMore;
  }, [loadMore]);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const sentinelRef = useCallback((node: HTMLDivElement | null) => {
    observerRef.current?.disconnect();
    if (!node) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMoreRef.current();
      },
      { rootMargin: '400px' },
    );
    io.observe(node);
    observerRef.current = io;
  }, []);


  // For a save that outlives the list it started on: always the newest `load`.
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
    void load();
  }, [load]);

  // Brand master for the filter — Nowi also produces for other labels.
  useEffect(() => {
    void getBrands().then(setBrands).catch(() => undefined);
  }, []);

  // Suggested's own response has no counts; every other tab's list carries them.
  useEffect(() => {
    if (tab === 'to_start') void loadKpis().catch(() => undefined);
  }, [tab, debouncedSearch, loadKpis]);

  // Re-read the rows on screen without the skeleton; a failure keeps what's shown.
  const refresh = async () => {
    if (loading || error || busy || builderOpen || loadingMoreRef.current) return;
    await reread();
  };
  const reread = async () => {
    const my = reqRef.current;
    const edit = editRef.current;
    const pages = Math.max(1, Math.ceil(loaded / PAGE_SIZE));
    const got = await Promise.all(
      Array.from({ length: pages }, (_, i) => fetchPage(i * PAGE_SIZE)),
    );
    if (reqRef.current !== my || editRef.current !== edit || loadingMoreRef.current) return;
    editRef.current++;
    setSuggestions(got.flatMap((d) => d.styles));
    setBatches(got.flatMap((d) => d.batches));
    setLoaded(got.reduce((n, d) => n + d.raw, 0));
    setTotal(got[got.length - 1].total);
  };
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  });

  // Someone else may have moved lots while this window was in the background.
  useEffect(() => {
    const onFocus = () => {
      void loadKpis().catch(() => undefined);
      void refreshRef.current().catch(() => undefined);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadKpis]);

  // Patch ONE batch into the visible list without a full reload — so a stage
  // change repaints just that row instead of blinking the whole table. If the
  // update takes the batch out of the current tab (completed leaves Planning,
  // cancelled leaves both) it's removed; otherwise replaced in place.
  const applyBatch = useCallback(
    (updated: ProductionBatch) => {
      editRef.current++;
      const inTab =
        tab === 'planning'
          ? updated.status === 'planning'
          : tab === 'completed'
            ? updated.status === 'completed'
            : IN_PRODUCTION_STATUSES.includes(updated.status) ||
              (!!debouncedSearch && updated.status === 'completed'); // a search lists completed lots here too
      const removed = !inTab && batchesRef.current.some((b) => b.id === updated.id);
      setBatches((prev) => {
        // Every lot of a family carries the same family list, so its relatives' rows take the new one.
        const synced = updated.family?.length
          ? prev.map((b) => (b.family?.some((f) => f.id === updated.id) ? { ...b, family: updated.family } : b))
          : prev;
        if (!inTab) return synced.filter((b) => b.id !== updated.id);
        return synced.some((b) => b.id === updated.id)
          ? synced.map((b) => (b.id === updated.id ? updated : b))
          : [updated, ...synced];
      });
      // The row left the current tab — shrink the infinite-scroll offset with the
      // (now smaller) server result set, or the next page fetch skips one row.
      if (removed) {
        setLoaded((l) => Math.max(0, l - 1));
        setTotal((t) => Math.max(0, t - 1));
      }
      void loadKpis(); // KPI cards are separate state — updating them can't blink the list
    },
    [tab, debouncedSearch, loadKpis],
  );

  // A batch mutation that returns the updated batch; patch it in place.
  const runAction = async (fn: () => Promise<ProductionBatch>) => {
    setBusy(true);
    try {
      applyBatch(await fn());
    } catch (e: unknown) {
      // A refusal on stale figures means this board is behind — re-read it.
      if (apiErrorStatus(e) === 409) void load();
      // The server explains refusals ("lot is dispatched — this action needs
      // …"); show that rather than burying it under the generic line.
      toast.show(
        apiErrorMessage(e) ||
          t('admin.production.actionFailed', {
            defaultValue: "That didn't go through. Refresh and try again.",
          }),
        'error',
      );
    } finally {
      setBusy(false);
    }
  };

  const onStart = (body: CreateBatchBody) => {
    setBusy(true);
    // Direct-to-production opens on the floor; otherwise it lands in Planning.
    const dest: Tab = body.directToProduction ? 'in_production' : 'planning';
    createBatch(body)
      .then(() => {
        setIntakeOpen(false);
        toast.show(
          body.directToProduction
            ? t('admin.production.started', { defaultValue: 'Sent to production.' })
            : t('admin.production.plannedToast', { defaultValue: 'Added to pipeline.' }),
        );
        void loadKpis(); // KPI cards are separate state — refresh after a create.
        selectTab(dest);
        // Switching tabs refetches on its own, and so does clearing the status
        // filter; already being on `dest` with no filter set does neither, so
        // the new batch would be missing until a manual reload.
        if (tab === dest && !statusFilter) void load();
      })
      .catch(() =>
        toast.show(
          t('admin.production.startFailed', { defaultValue: "Couldn't start production." }),
          'error',
        ),
      )
      .finally(() => setBusy(false));
  };

  // Suggested → Planning: no quantity prompt. Create a planning batch straight
  // from the forecast, seeding qtyPlanned from the make-qty per size.
  const onAddToPlanning = (style: InventoryStyle) => {
    const needing = style.sizes.filter((z) => z.makeQty > 0);
    if (needing.length === 0) return;
    setBusy(true);
    createBatch({
      origin: 'forecast',
      styleKey: style.styleKey,
      styleId: style.linkedStyleId ?? undefined,
      fabricColourId: style.fabric?.fabricColourId,
      fabricEstimate: style.fabric?.estimate ?? undefined,
      items: needing.map((z) => ({
        sku: z.sku,
        size: z.size,
        qtyPlanned: z.makeQty,
        suggestedQty: z.makeQty,
      })),
    })
      .then(() => {
        // Drop it from Suggested in place, then reveal the Planning tab.
        setSuggestions((prev) => prev.filter((x) => x.styleKey !== style.styleKey));
        toast.show(t('admin.production.plannedToast', { defaultValue: 'Added to pipeline.' }));
        void loadKpis();
        selectTab('planning');
      })
      .catch(() =>
        toast.show(
          t('admin.production.startFailed', { defaultValue: "Couldn't add to pipeline." }),
          'error',
        ),
      )
      .finally(() => setBusy(false));
  };

  const onRecordOutput = (
    items: { sku: string; qtyProduced: number; qtyToSubLot?: number }[],
    reason?: string,
  ) => {
    const target = outputTarget;
    if (!target) return;
    return runAction(async () => {
      const updated = await completeBatch(target.id, items, reason);
      setOutputTarget(null);
      // A new sub-lot hangs off the root lot, so re-read whenever this lot is part of a split.
      if (updated.parentBatch || updated.subLots.length > 0) void load();
      return updated;
    });
  };

  const onSend = (items: StageQtyItem[], extra?: SendExtra) => {
    const target = sendTarget;
    if (!target) return;
    return runAction(async () => {
      const updated = await sendToProduction(target.id, items, extra);
      setSendTarget(null);
      // The batch just left Pipeline for the floor — follow it to the tab it's
      // now on (the send button only exists on Pipeline, so this always moves).
      selectTab('in_production');
      return updated;
    });
  };

  // Several lots ship on one challan, so this is a multi-select. Sizes and
  // quantities are then picked inside the builder.
  const selectedBatches = useMemo(
    () => batches.filter((b) => selected.has(b.id)),
    [batches, selected],
  );
  // Count the lots actually on screen, not the raw id set — a lot that was
  // fully dispatched has left the tab, and the CTA must not offer to ship it.
  const selectedCount = selectedBatches.length;

  const toggleLot = (id: number) =>
    setSelected((p) => {
      const next = new Set(p);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Header checkbox: every lot on screen that still has something to ship.
  const dispatchable = useMemo(() => batches.filter(hasRemaining), [batches]);
  const allSelected =
    dispatchable.length > 0 && dispatchable.every((b) => selected.has(b.id));
  const toggleAllLots = (on: boolean) =>
    setSelected(on ? new Set(dispatchable.map((b) => b.id)) : new Set());

  // Completed tab → challan. The one creation path; clears selection, refreshes
  // the board, and jumps to the Dispatches page where the challan now lives.
  const onCreateDispatch = (body: CreateDispatchBody) => {
    setBusy(true);
    createDispatch(body)
      .then(() => {
        setBuilderOpen(false);
        setSelected(new Set());
        toast.show(t('admin.production.dispatch.created', { defaultValue: 'Challan created.' }));
        void load(); // a fully-dispatched batch leaves the Completed tab
        void loadKpis();
        navigate('/admin/dispatches?tab=challans');
      })
      .catch(() =>
        toast.show(
          t('admin.production.dispatch.createFailed', { defaultValue: "Couldn't create the challan." }),
          'error',
        ),
      )
      .finally(() => setBusy(false));
  };

  // Park (Drop) or un-park (Restore) a style, removing the row in place.
  const setParked = async (styleKey: string, parked: boolean) => {
    setBusy(true);
    const my = reqRef.current;
    editRef.current++; // a refresh already out may or may not see this save
    try {
      await (parked ? parkStyle(styleKey) : unparkStyle(styleKey));
      editRef.current++;
      if (reqRef.current === my) {
        setSuggestions((prev) => prev.filter((x) => x.styleKey !== styleKey));
        // One row fewer on the server too, so the next page doesn't skip one.
        setLoaded((l) => Math.max(0, l - 1));
        setTotal((n) => Math.max(0, n - 1));
        // The dropped style's fabric goes to the ones below it.
        if (parked) void reread().catch(() => undefined);
      } else {
        void loadRef.current(); // the list changed mid-save and may predate it
      }
      void loadKpis().catch(() => undefined);
    } catch {
      toast.show(
        t('admin.production.parkFailed', { defaultValue: "Couldn't update this style." }),
        'error',
      );
    } finally {
      setBusy(false);
    }
  };
  const onDrop = (styleKey: string) => setParked(styleKey, true);

  // Counts come off the board KPIs, which derive them from the same status
  // groups the tabs list — so a chip can't disagree with its tab. `to_start` is
  // served by /inventory-health and has no count.
  const tabs = useMemo(
    () => [
      {
        key: 'to_start' as const,
        label: t('admin.production.tabs.toStart', { defaultValue: 'Suggested' }),
      },
      {
        key: 'planning' as const,
        label: t('admin.production.tabs.planning', { defaultValue: 'Pipeline' }),
        count: tabCounts?.planning,
      },
      {
        key: 'in_production' as const,
        label: t('admin.production.tabs.inProduction', { defaultValue: 'Production' }),
        count: tabCounts?.in_production,
      },
      {
        key: 'completed' as const,
        label: t('admin.production.tabs.completed', { defaultValue: 'Completed' }),
        count: tabCounts?.completed,
      },
    ].filter((x) => TABS.includes(x.key)),
    [t, tabCounts],
  );

  return (
    <div className="space-y-6">
      {/* Page header — title (left); filter rail + primary action (right),
          the same arrangement the sampling dashboard uses. */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">
          {t('admin.production.title', { defaultValue: 'Production pipeline' })}
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          {/* Type, brand + entry-date filter BATCHES (status does too, but its chips
              sit beside the search box). Suggested is served by /inventory-health
              instead, so the rail would be inert there. */}
          {tab !== 'to_start' && (
            <FilterRail>
            {!FACTORY_MODE && (
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as ProductionType | '')}
              className={RAIL_SELECT_CLASS}
              aria-label={t('admin.production.type.label', { defaultValue: 'Run type' })}
            >
              <option value="">
                {t('admin.production.type.all', { defaultValue: 'Type: All' })}
              </option>
              <option value="low_moq">{productionTypeLabel(t, 'low_moq')}</option>
              <option value="bulk">{productionTypeLabel(t, 'bulk')}</option>
            </select>
            )}
            <select
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className={`${RAIL_SELECT_CLASS} max-w-[11rem]`}
              aria-label={t('admin.production.filterBrand', { defaultValue: 'Brand' })}
            >
              <option value="">
                {t('admin.production.brandAll', { defaultValue: 'Brand: All' })}
              </option>
              <option value="own">
                {t('admin.production.brandOwn', { defaultValue: '{{app}} (own)' })}
              </option>
              {brands.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.name}
                </option>
              ))}
            </select>
            <FilterRailDivider />
            {/* Entry-date window — the same shared picker the dashboard and
                Inventory Health use, so the presets and behaviour match. */}
            <DateRangePicker
              from={dateFrom}
              to={dateTo}
              maxDate={daysAgoISO(0)}
              label={t('admin.production.entriesWindow', { defaultValue: 'Entries' })}
              onApply={(f, tt) => {
                setDateFrom(f);
                setDateTo(tt);
              }}
            />
            </FilterRail>
          )}
          {canWrite && (
            <Button size="sm" onClick={() => setIntakeOpen(true)}>
              <Factory size={14} />
              <span className="ml-1">
                {t('admin.production.startCta', { defaultValue: 'Start production' })}
              </span>
            </Button>
          )}
        </div>
      </header>

      <KpiRow kpis={kpis} onTab={selectTab} />

      <QueueTabs tabs={tabs} active={tab} onSelect={selectTab} />

      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          className="w-full max-w-sm"
          value={search}
          onChange={setSearch}
          placeholder={t('admin.production.searchPlaceholder', {
            defaultValue: 'Search styles, batches, or SKUs…',
          })}
        />
        {tab === 'to_start' && (
          <FilterChips
            ariaLabel={t('admin.production.tabs.parked', { defaultValue: 'Parked' })}
            options={[
              {
                value: 'parked',
                label: t('admin.production.tabs.parked', { defaultValue: 'Parked' }),
              },
            ]}
            value={showParked ? ['parked'] : []}
            onToggle={() => setShowParked((on) => !on)}
            onClear={() => setShowParked(false)}
            clearLabel={t('common.clear', { defaultValue: 'Clear' })}
          />
        )}
        {/* Not on Planning: every batch there is `planning`, and the BE gives an
            explicit status precedence over the tab — so a chip would replace the
            list with floor batches while the Planning tab stayed lit. */}
        {tab !== 'to_start' && tab !== 'planning' && (
          <FilterChips
            ariaLabel={t('admin.production.filterStatus', { defaultValue: 'Status' })}
            options={statusOptions(tab, canSeeCancelled).map((x) => ({
              value: x,
              label: statusLabel(t, x),
            }))}
            value={statusFilter ? [statusFilter] : []}
            onToggle={(x) => setStatusFilter(statusFilter === x ? '' : x)}
            onClear={() => setStatusFilter('')}
            clearLabel={t('common.clear', { defaultValue: 'Clear' })}
          />
        )}
        {canWrite && tab === 'completed' && (
          <Button
            size="sm"
            className="ml-auto"
            disabled={busy || selectedCount === 0}
            onClick={() => setBuilderOpen(true)}
          >
            {t('admin.production.dispatch.dispatchN', {
              defaultValue: 'Dispatch ({{n}})',
              n: selectedCount,
            })}
          </Button>
        )}
      </div>

      {/* The batch table draws its own shimmer rows, shaped like its columns, so
          it takes `loading` rather than being swapped for a skeleton block. */}
      {error ? (
        <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] p-8 text-sm text-[var(--color-destructive)]">
          {t('admin.production.loadError', { defaultValue: "Couldn't load production data." })}
        </div>
      ) : tab === 'to_start' ? (
        loading ? (
          <BoardSkeleton />
        ) : (
        <ToStartTable
          styles={suggestions}
          canWrite={canWrite}
          busy={busy}
          parked={showParked}
          expanded={expandedStyles}
          onToggle={(k) => setExpandedStyles((p) => ({ ...p, [k]: !p[k] }))}
          onAddToPlanning={onAddToPlanning}
          onDrop={(style) => setDropTarget(style)}
          onRestore={(k) => void setParked(k, false)}
        />
        )
      ) : (
        <BatchTable
          loading={loading}
          rows={batches}
          tab={tab}
          canWrite={canWrite}
          canSetFabric={canSetFabric}
          canOpenFabric={canOpenFabric}
          canCancel={canCancel}
          canCancelOnFloor={canCancelOnFloor}
          busy={busy}
          selectable={canWrite && tab === 'completed'}
          selected={selected}
          allSelected={allSelected}
          onToggleLot={toggleLot}
          onToggleAll={toggleAllLots}
          onEdit={(b) => setEditTarget(b)}
          onUpdate={(b) => setUpdateTarget(b)}
          onHold={(b) => setHoldTarget(b)}
          onResume={(b) => setResumeTarget(b)}
          onComplete={(b) => setOutputTarget(b)}
          onOpen={(b) => openLot(b.id)}
          onOpenLot={openLot}
          onSend={(b) => setSendTarget(b)}
          onTrimsStatus={(b, next) =>
            void runAction(() => setTrimsStatus(b.id, next))
          }
          onFabricPlan={(b) => setFabricTarget(b)}
          onCancel={(b) => setCancelTarget(b)}
        />
      )}

      {!loading && !error && loaded < total && (
        <div ref={sentinelRef} className="py-4 text-center text-sm text-[var(--color-muted-foreground)]">
          {loadMoreError ? (
            <Button variant="outline" size="sm" onClick={() => loadMoreRef.current()}>
              {t('admin.production.retry', { defaultValue: 'Retry' })}
            </Button>
          ) : (
            <span className="inline-flex items-center gap-2">
              <Loader2 size={14} className="animate-spin" />
              {t('admin.production.loadingMore', { defaultValue: 'Loading more…' })}
            </span>
          )}
        </div>
      )}

      <RecordOutputDialog
        open={outputTarget !== null}
        busy={busy}
        batch={outputTarget}
        onClose={() => setOutputTarget(null)}
        onConfirm={onRecordOutput}
      />
      {/* Pipeline → floor: records what went into cutting AND names the tailor,
          which is what gives the lot number its suffix. */}
      <FabricPlanDialog
        lot={fabricTarget}
        onClose={() => setFabricTarget(null)}
        onSaved={(updated) => {
          setFabricTarget(null);
          applyBatch(updated);
        }}
      />
      <StageQtyDialog
        open={sendTarget !== null}
        busy={busy}
        batch={sendTarget}
        onClose={() => setSendTarget(null)}
        onConfirm={onSend}
      />
      <EditPlanDialog
        open={editTarget !== null}
        lot={editTarget}
        onClose={() => setEditTarget(null)}
        onSaved={(updated) => {
          setEditTarget(null);
          applyBatch(updated);
        }}
        onStale={() => void load()}
      />
      <DailyEntryDialog
        open={updateTarget !== null}
        lot={updateTarget}
        onClose={() => setUpdateTarget(null)}
        onSaved={(updated) => {
          setUpdateTarget(null);
          applyBatch(updated);
        }}
        onStale={() => void load()}
      />
      <ReasonDialog
        open={holdTarget !== null}
        busy={busy}
        destructive={false}
        title={t('admin.production.hold.title', {
          defaultValue: 'Put lot {{no}} on hold?',
          no: holdTarget?.batchNo ?? '',
        })}
        confirmLabel={t('admin.production.hold.cta', { defaultValue: 'Hold' })}
        cancelLabel={t('common.cancel', { defaultValue: 'Cancel' })}
        placeholder={t('admin.production.hold.reasonPlaceholder', {
          defaultValue: 'Why is this lot on hold?',
        })}
        maxLength={500}
        onClose={() => setHoldTarget(null)}
        onConfirm={(holdReason) => {
          const target = holdTarget;
          setHoldTarget(null);
          if (target) {
            void runAction(() =>
              updateLot(target.id, { status: 'on_hold', holdReason, expectedStatus: target.status }),
            );
          }
        }}
      />
      <ConfirmDialog
        open={resumeTarget !== null}
        title={t('admin.production.resume.title', {
          defaultValue: 'Resume lot {{no}}?',
          no: resumeTarget?.batchNo ?? '',
        })}
        message={t('admin.production.resume.message', {
          defaultValue: 'It goes back to {{to}}.',
          to: resumeTarget ? statusLabel(t, resumeTo(resumeTarget)) : '',
        })}
        confirmLabel={t('admin.production.resume.cta', { defaultValue: 'Resume' })}
        cancelLabel={t('common.cancel', { defaultValue: 'Cancel' })}
        onCancel={() => setResumeTarget(null)}
        onConfirm={() => {
          const target = resumeTarget;
          setResumeTarget(null);
          if (target) {
            void runAction(() =>
              updateLot(target.id, { status: resumeTo(target), expectedStatus: 'on_hold' }),
            );
          }
        }}
      />
      <StartProductionIntakeDialog
        open={intakeOpen}
        busy={busy}
        onClose={() => setIntakeOpen(false)}
        onConfirm={onStart}
      />
      <DispatchBuilderDialog
        open={builderOpen}
        busy={busy}
        batches={selectedBatches}
        onClose={() => setBuilderOpen(false)}
        onConfirm={onCreateDispatch}
      />
      <CancelBatchDialog
        open={cancelTarget !== null}
        busy={busy}
        batch={cancelTarget}
        onClose={() => setCancelTarget(null)}
        onConfirm={(reason) => {
          const target = cancelTarget;
          setCancelTarget(null);
          if (target) void runAction(() => cancelBatch(target.id, reason));
        }}
      />
      <ConfirmDialog
        open={dropTarget !== null}
        title={t('admin.production.drop.title', { defaultValue: 'Drop this style?' })}
        message={t('admin.production.drop.message', {
          defaultValue:
            '{{name}} will be parked and removed from the suggested queue. Turn on Parked in Suggested to restore it.',
          name: dropTarget?.erpStyleId ?? dropTarget?.styleKey ?? '',
        })}
        confirmLabel={t('admin.production.drop.confirm', { defaultValue: 'Drop' })}
        cancelLabel={t('common.cancel', { defaultValue: 'Cancel' })}
        destructive
        onCancel={() => setDropTarget(null)}
        onConfirm={() => {
          const k = dropTarget?.styleKey;
          setDropTarget(null);
          if (k) void onDrop(k);
        }}
      />
    </div>
  );
}

/** Placeholder rows that mirror the table layout while a tab loads. */
function BoardSkeleton() {
  return (
    <div className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]">
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-3 border-b border-[var(--color-border)] px-4 py-3 last:border-b-0"
        >
          <Skeleton className="h-4 w-4 shrink-0 rounded" />
          <Skeleton className="h-10 w-10 shrink-0 rounded-[var(--radius-sm)]" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-40" />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-6 w-16 rounded-full" />
          <Skeleton className="h-4 w-10" />
        </div>
      ))}
    </div>
  );
}

function KpiRow({
  kpis,
  onTab,
}: {
  kpis: ProductionKpis | null;
  onTab: (tab: Tab) => void;
}) {
  const { t } = useTranslation();
  const dash = '\u2014';
  const lotsLine = (n: number) => ({
    label: t('admin.production.kpi.lots', { defaultValue: 'Lots' }),
    value: n.toLocaleString(),
  });
  // Guarded: an API deploy that lags the front end leaves the style counts out.
  const stylesLine = (n: number | undefined) => ({
    label: t('admin.production.kpi.stylesLine', { defaultValue: 'Styles' }),
    value: n == null ? dash : n.toLocaleString(),
  });
  const pieces = (n: number) => (
    <>
      {n.toLocaleString()}{' '}
      <span className="text-[13px] font-medium text-[var(--color-muted-foreground)]">
        {t('admin.production.kpi.piecesUnit', { defaultValue: 'pcs' })}
      </span>
    </>
  );

  return (
    // Left to right is a lot's path: planned, on the floor, sewn, finished, shipped.
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
      <SummaryCard
        label={t('admin.production.kpi.pipeline', { defaultValue: 'In pipeline' })}
        value={kpis ? pieces(kpis.pipeline.units) : dash}
        breakdown={
          kpis
            ? [
                stylesLine(kpis.pipeline.styles),
                lotsLine(kpis.pipeline.lots),
                ...(kpis.fabricShortLots > 0
                  ? [
                      {
                        label: t('admin.production.kpi.fabricShort', { defaultValue: 'Short on fabric' }),
                        value: kpis.fabricShortLots,
                        tone: 'danger' as const,
                      },
                    ]
                  : []),
              ]
            : undefined
        }
        onClick={() => onTab('planning')}
      />
      <SummaryCard
        label={t('admin.production.kpi.styles', { defaultValue: 'Styles in production' })}
        value={kpis?.styles != null ? kpis.styles.toLocaleString() : dash}
        onClick={() => onTab('in_production')}
      />
      <SummaryCard
        label={t('admin.production.kpi.sewing', { defaultValue: 'In sewing' })}
        value={kpis ? pieces(kpis.sewing.units) : dash}
        breakdown={kpis ? [stylesLine(kpis.sewing.styles), lotsLine(kpis.sewing.lots)] : undefined}
        onClick={() => onTab('in_production')}
      />
      <SummaryCard
        label={t('admin.production.kpi.finishing', { defaultValue: 'In finishing' })}
        value={kpis ? pieces(kpis.finishing.units) : dash}
        breakdown={kpis ? [stylesLine(kpis.finishing.styles), lotsLine(kpis.finishing.lots)] : undefined}
        onClick={() => onTab('in_production')}
      />
      <SummaryCard
        label={t('admin.production.kpi.finished', { defaultValue: 'Finished' })}
        // Pieces finished in the window, whichever tab their lot sits in now.
        value={kpis ? pieces(kpis.entries.finishing) : dash}
        breakdown={
          kpis ? [stylesLine(kpis.entries.finishedStyles), lotsLine(kpis.entries.finishedLots ?? 0)] : undefined
        }
        hideView
      />
      <SummaryCard
        label={t('admin.production.kpi.dispatched', { defaultValue: 'Dispatched' })}
        value={kpis ? pieces(kpis.entries.dispatched) : dash}
        breakdown={
          kpis ? [stylesLine(kpis.entries.dispatchedStyles), lotsLine(kpis.entries.dispatchedLots ?? 0)] : undefined
        }
        hideView
      />
    </div>
  );
}

function ToStartTable({
  styles,
  canWrite,
  busy,
  parked,
  expanded,
  onToggle,
  onAddToPlanning,
  onDrop,
  onRestore,
}: {
  styles: InventoryStyle[];
  canWrite: boolean;
  busy: boolean;
  parked?: boolean;
  expanded: Record<string, boolean>;
  onToggle: (styleKey: string) => void;
  onAddToPlanning: (style: InventoryStyle) => void;
  onDrop: (style: InventoryStyle) => void;
  onRestore?: (styleKey: string) => void;
}) {
  const { t } = useTranslation();
  const head =
    'text-[10.5px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]';
  // Even data columns (equal fr) with a bounded Style column; the action column
  // is content-sized. gap-6 before nothing extra — actions get their own left
  // padding so the red Cover isn't crowding the button.
  const ROW =
    'grid grid-cols-[22px_40px_minmax(220px,1.6fr)_1fr_1fr_1fr_1fr_1fr_minmax(130px,1.2fr)_264px] items-center gap-5 px-4 min-w-[1230px]';

  if (styles.length === 0) {
    return (
      <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] p-8 text-center text-sm text-[var(--color-muted-foreground)]">
        {parked
          ? t('admin.production.parkedEmpty', { defaultValue: 'No parked styles.' })
          : t('admin.production.toStartEmpty', {
              defaultValue: 'Nothing needs making \u2014 every size has enough cover.',
            })}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]">
      {/* Header row \u2014 names every column below. */}
      <div className={`${ROW} border-b border-[var(--color-border)] bg-[var(--color-surface-2)] py-2.5`}>
        <span />
        <span />
        <span className={head}>{t('admin.production.style', { defaultValue: 'Style' })}</span>
        <span className={head}>{t('admin.production.sizes', { defaultValue: 'Sizes' })}</span>
        <span className={`text-right ${head}`}>{t('admin.production.stock', { defaultValue: 'Stock' })}</span>
        <span className={`text-right ${head}`}>{t('admin.production.drr', { defaultValue: 'DRR/d' })}</span>
        <span className={`text-right ${head}`}>{t('admin.production.toMake', { defaultValue: 'To make' })}</span>
        <span className={`text-right ${head}`}>{t('admin.production.cover', { defaultValue: 'Cover' })}</span>
        <span className={head}>{t('admin.production.fabric', { defaultValue: 'Fabric' })}</span>
        <span />
      </div>

      {styles.map((s) => {
        const needing = s.sizes.filter((z) => z.makeQty > 0);
        const covers = s.sizes.map((z) => z.coverDays).filter((c): c is number => c != null);
        const totalStock = s.sizes.reduce((a, z) => a + z.currentStock, 0);
        const totalDrr = s.sizes.reduce((a, z) => a + z.drr, 0);
        const isOpen = !!expanded[s.styleKey];
        return (
          <div key={s.styleKey} className="border-b border-[var(--color-border)] last:border-b-0">
            {/* Whole row toggles the breakdown; the CTA stops propagation. */}
            <div
              role="button"
              tabIndex={0}
              aria-expanded={isOpen}
              onClick={() => onToggle(s.styleKey)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onToggle(s.styleKey);
                }
              }}
              className={`${ROW} cursor-pointer py-3 hover:bg-[var(--color-surface-2)]/50`}
            >
              <ChevronRight
                size={16}
                className={`w-4 shrink-0 text-[var(--color-muted-foreground)] transition-transform ${isOpen ? 'rotate-90' : ''}`}
              />
              <HoverThumbnail src={s.imageUrl} alt={s.name ?? s.styleKey} size={40} />
              <div className="min-w-0">
                <div className="mb-0.5">
                  <UrgencyPill urgency={s.worstUrgency} stockout={s.stockout} />
                </div>
                <TruncText text={s.displayKey !== s.styleKey ? s.displayKey : (s.erpStyleId ?? s.styleKey)} className="text-sm font-semibold" />
                {meaningfulName(s) && (
                  <TruncText
                    text={meaningfulName(s)!}
                    className="font-mono text-[11px] text-[var(--color-muted-foreground)]"
                  />
                )}
              </div>
              <div className="text-xs text-[var(--color-muted-foreground)]">
                {t('admin.production.sizesNeeding', {
                  defaultValue: '{{n}} of {{total}} sizes',
                  n: needing.length,
                  total: s.sizes.length,
                })}
              </div>
              <div className="text-right text-sm">{totalStock}</div>
              <div className="text-right text-sm text-[var(--color-muted-foreground)]">
                {totalDrr.toFixed(1)}
              </div>
              <div className="text-right text-base font-bold">{s.makeTotal}</div>
              <div
                className={`text-right text-sm font-semibold ${coverTone(covers.length > 0 ? Math.min(...covers) : null)}`}
              >
                {covers.length > 0 ? `${Math.min(...covers).toFixed(1)}d` : '\u2014'}
              </div>
              <div className="min-w-0 text-xs">
                {s.fabric ? (
                  <>
                    <TruncText text={s.fabric.fabricName} />
                    <TruncText text={s.fabric.colourName} className="text-[var(--color-muted-foreground)]" />
                    {s.fabric.check && <FabricCheckText check={s.fabric.check} unit={s.fabric.unit} compact />}
                    {s.fabric.check?.state === 'short' && (
                      <div className="text-[var(--color-muted-foreground)]">
                        {t('admin.production.fabricCovers', {
                          defaultValue: 'covers {{n}} of {{total}}',
                          n: s.fabric.covers ?? 0,
                          total: s.makeTotal,
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  <span className="text-[var(--color-muted-foreground)]">{'\u2014'}</span>
                )}
              </div>
              <div className="flex items-center justify-end gap-2 pl-2">
                {canWrite && parked && (
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRestore?.(s.styleKey);
                    }}
                  >
                    {t('admin.production.restore', { defaultValue: 'Restore' })}
                  </Button>
                )}
                {canWrite && !parked && (
                  <>
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddToPlanning(s);
                      }}
                    >
                      {t('admin.production.addToPlanning', {
                        defaultValue: 'Add to pipeline',
                      })}
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDrop(s);
                      }}
                    >
                      {t('admin.production.drop', { defaultValue: 'Drop' })}
                    </Button>
                  </>
                )}
              </div>
            </div>

            {isOpen && (
              <div className="border-t border-[var(--color-border)] bg-[var(--color-surface-2)]/40 px-4 py-3 pl-14">
                {s.fabric?.check && (
                  <div className="mb-2">
                    <FabricCheckText check={s.fabric.check} unit={s.fabric.unit} />
                  </div>
                )}
                <div className="max-w-full overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead>
                      <tr className={head}>
                        <th className="py-1.5 text-left">{t('admin.production.size', { defaultValue: 'Size' })}</th>
                        <th className="py-1.5 text-left">SKU</th>
                        <th className="py-1.5 text-right">{t('admin.production.suggested', { defaultValue: 'Suggested' })}</th>
                        <th className="py-1.5 text-right">{t('admin.production.cover', { defaultValue: 'Cover' })}</th>
                        <th className="py-1.5 text-right">{t('admin.production.stock', { defaultValue: 'Stock' })}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {/* Only the sizes that need making \u2014 not every SKU on the style. */}
                      {needing.map((z) => (
                        <tr key={z.sku} className="border-t border-[var(--color-border)]/50">
                          <td className="py-1.5 font-semibold">{z.size}</td>
                          <td className="py-1.5 font-mono text-xs text-[var(--color-muted-foreground)]">{z.sku}</td>
                          <td className="py-1.5 text-right font-semibold">{z.makeQty}</td>
                          <td className={`py-1.5 text-right font-semibold ${coverTone(z.coverDays)}`}>
                            {z.coverDays != null ? `${z.coverDays.toFixed(1)}d` : '\u2014'}
                          </td>
                          <td className="py-1.5 text-right text-[var(--color-muted-foreground)]">{z.currentStock}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}


/** Stop a click on an interactive cell from also opening the lot page. */
const stopRowClick = (e: React.MouseEvent) => e.stopPropagation();

/**
 * The production board, on the shared queue-table chrome the Sampling registry
 * uses — same card, sticky header, dense rows and action cluster, so the two
 * surfaces read as one app.
 *
 * Flat by design: the lot page is the detail view, and dispatch sizes are
 * chosen in the challan builder, so no row expands here.
 */
function BatchTable({
  rows,
  tab,
  canWrite,
  canSetFabric,
  canOpenFabric,
  canCancel,
  canCancelOnFloor,
  busy,
  loading,
  selectable = false,
  selected,
  allSelected = false,
  onToggleLot,
  onToggleAll,
  onEdit,
  onUpdate,
  onHold,
  onResume,
  onSend,
  onTrimsStatus,
  onFabricPlan,
  onCancel,
  onComplete,
  onOpen,
  onOpenLot,
}: {
  rows: ProductionBatch[];
  tab: Tab;
  canWrite: boolean;
  /** Fabric status is its own gate — the fabric desk may set it without
   *  gaining any other batch edit. */
  canSetFabric: boolean;
  canOpenFabric: boolean;
  canCancel: boolean;
  canCancelOnFloor: boolean;
  busy: boolean;
  loading?: boolean;
  /** Completed tab only: per-LOT checkboxes picking what goes on a challan. */
  selectable?: boolean;
  selected?: Set<number>;
  allSelected?: boolean;
  onToggleLot?: (id: number) => void;
  onToggleAll?: (on: boolean) => void;
  /** Opens the Update dialog — plan, stage totals, stage, remark, hold. */
  onEdit: (batch: ProductionBatch) => void;
  onUpdate: (batch: ProductionBatch) => void;
  /** Asks why, then puts the lot on hold. */
  onHold: (batch: ProductionBatch) => void;
  /** Returns a held lot to the stage it was held from. */
  onResume: (batch: ProductionBatch) => void;
  onSend: (batch: ProductionBatch) => void;
  onTrimsStatus: (batch: ProductionBatch, next: TrimsStatus | null) => void;
  /** Opens the lot's fabric plan — fabric colour and per-size estimate. */
  onFabricPlan: (batch: ProductionBatch) => void;
  onCancel: (batch: ProductionBatch) => void;
  /** Closes the lot: records produced-per-size and asks why if it's short. */
  onComplete?: (batch: ProductionBatch) => void;
  /** Opens the lot's own page. */
  onOpen?: (batch: ProductionBatch) => void;
  /** Opens a lot's page by id — for sub-lots listed under a row. */
  onOpenLot: (id: number) => void;
}) {
  const { t } = useTranslation();
  // Rows whose sub-lot family is open under them.
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());
  // A family needs another visible lot besides this one to be worth opening.
  const hasFamily = (b: ProductionBatch) => (b.family?.length ?? 0) > 1;
  const anySplit = rows.some(hasFamily);
  const toggleExpanded = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const columns = useMemo<QueueColumn<ProductionBatch>[]>(() => {
    const cols: QueueColumn<ProductionBatch>[] = [];

    if (selectable) {
      cols.push({
        key: 'pick',
        width: '40px',
        header: (
          <input
            type="checkbox"
            className="h-4 w-4 accent-[var(--color-primary)]"
            checked={allSelected}
            disabled={busy}
            onChange={() => onToggleAll?.(!allSelected)}
            aria-label={t('admin.production.dispatch.selectAll', {
              defaultValue: 'Select all lots',
            })}
          />
        ),
        cell: (b) =>
          // A fully-shipped lot has nothing left to put on a challan.
          remainingToDispatch(b) > 0 ? (
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--color-primary)]"
              checked={selected?.has(b.id) ?? false}
              disabled={busy}
              onClick={stopRowClick}
              onChange={() => onToggleLot?.(b.id)}
              aria-label={t('admin.production.dispatch.selectLot', {
                defaultValue: 'Select lot {{lot}} for dispatch',
                lot: b.batchNo,
              })}
            />
          ) : null,
      });
    }

    // −/+ like a tree row: opens the lot's split family under it.
    if (anySplit) cols.push({
      key: 'family',
      width: '56px',
      header: '',
      cell: (b) =>
        hasFamily(b) ? (
          <button
            type="button"
            onClick={(e) => {
              stopRowClick(e);
              toggleExpanded(b.id);
            }}
            aria-expanded={expanded.has(b.id)}
            aria-label={t('admin.production.family.toggle', {
              defaultValue: 'Show the other lots of {{lot}}',
              lot: b.batchNo,
            })}
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-muted)]"
          >
            {expanded.has(b.id) ? <Minus size={14} /> : <Plus size={14} />}
          </button>
        ) : null,
    });

    // Own column at the sampling table's footprint (80px thumb + cell padding),
    // so a production row reads at the same rhythm as a sampling row.
    cols.push({
      key: 'img',
      width: '116px',
      header: t('admin.production.img', { defaultValue: 'Img' }),
      cell: (b) => (
        <HoverThumbnail
          src={b.imageUrl}
          alt={
            b.styleRef ??
            b.styleKey ??
            t('admin.production.untitled', { defaultValue: 'Untitled style' })
          }
        />
      ),
    });

    cols.push({
      key: 'style',
      width: '210px',
      header: t('admin.production.style', { defaultValue: 'Style' }),
      cell: (b) => {
        const nm = cleanName(
          b.name,
          b.styleKey,
          b.sizes.map((z) => z.sku),
        );
        const label =
          b.styleRef ??
          b.styleKey ??
          t('admin.production.untitled', { defaultValue: 'Untitled style' });
        return (
          // No thumbnail — the IMG column owns that, as in the sampling table.
          <div className="min-w-0">
            {/* Primary-coloured like the sampling table's style link, so the
                row reads as leading somewhere. */}
            <button
              type="button"
              title={label}
              onClick={(e) => {
                e.stopPropagation();
                onOpen?.(b);
              }}
              // Same type as the sampling table's StyleRefLink — mono 13px
              // primary. A batch has no Style row, so the classes are matched
              // rather than the component reused.
              className="block max-w-full truncate text-left font-mono text-[13px] text-[var(--color-primary)] hover:underline"
            >
              {label}
            </button>
            {nm && <TruncText text={nm} className="text-[var(--color-foreground)]" />}
            {b.colourName && (
              <span className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--color-muted-foreground)]">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full border border-[var(--color-border)]"
                  style={{ background: b.colourHex ?? b.colourName.toLowerCase() }}
                />
                {b.colourName}
              </span>
            )}
            {/* Bulk is the default, so only the exception is tagged. */}
            {b.productionType === 'low_moq' && (
              <Badge variant="outline" className="mt-1 text-[10px]">
                {productionTypeLabel(t, 'low_moq')}
              </Badge>
            )}
          </div>
        );
      },
    });

    cols.push({
      key: 'lot',
      width: '130px',
      header: t('admin.production.lot', { defaultValue: 'Lot' }),
      cell: (b) => {
        const family = familySummary(t, b);
        return (
          <div className="min-w-0">
            <div className="truncate font-mono text-[12px]">{b.batchNo}</div>
            {b.tailorName && (
              <div className="truncate text-[11px] text-[var(--color-muted-foreground)]">
                {b.tailorName}
              </div>
            )}
            {family && (
              <div className="truncate text-[11px] font-medium text-[var(--color-primary)]">
                {family}
              </div>
            )}
          </div>
        );
      },
    });

    // Pipeline only: once the lot is on the floor the cloth is demonstrably
    // there, and the BE refuses the edit anyway.
    if (tab === 'planning') {
      cols.push({
        key: 'fabric',
        width: '230px',
        header: t('admin.production.fabricOnly', { defaultValue: 'Fabric' }),
        cell: (b) => (
          <div className="space-y-1" onClick={stopRowClick}>
            {b.fabric ? (
              <>
                {/* The name opens the fabric's page; ✎ changes the plan. */}
                <div className="flex items-center gap-1">
                  {canOpenFabric ? (
                    <a
                      href={`/fabric-library/${b.fabric.fabricId}`}
                      target="_blank"
                      rel="noreferrer"
                      className="truncate text-xs font-medium text-[var(--color-primary)] hover:underline"
                    >
                      {b.fabric.fabricName} · {b.fabric.colourName}
                    </a>
                  ) : (
                    <span className="truncate text-xs font-medium">
                      {b.fabric.fabricName} · {b.fabric.colourName}
                    </span>
                  )}
                  {canSetFabric && (
                    <button
                      type="button"
                      onClick={() => onFabricPlan(b)}
                      aria-label={t('admin.production.fabricPlan.title', { defaultValue: 'Fabric' })}
                      className="shrink-0 rounded p-0.5 text-[var(--color-muted-foreground)] hover:bg-[var(--color-muted)] hover:text-[var(--color-foreground)]"
                    >
                      <Pencil size={12} />
                    </button>
                  )}
                </div>
                {b.fabric.check ? (
                  <FabricCheckText check={b.fabric.check} unit={b.fabric.unit} compact />
                ) : (
                  canSetFabric && (
                    <button
                      type="button"
                      className="text-xs text-[var(--color-muted-foreground)] hover:underline"
                      onClick={() => onFabricPlan(b)}
                    >
                      {t('admin.production.fabricPlan.addEstimate', { defaultValue: 'Add fabric per piece' })}
                    </button>
                  )
                )}
              </>
            ) : canSetFabric ? (
              <button
                type="button"
                className="text-xs font-medium text-[var(--color-primary)] hover:underline"
                onClick={() => onFabricPlan(b)}
              >
                {t('admin.production.fabricPlan.set', { defaultValue: 'Set fabric' })}
              </button>
            ) : (
              <span className="text-[var(--color-muted-foreground)]">—</span>
            )}
          </div>
        ),
      });
      // Set by hand — the system doesn't track trims. Shown only; never blocks sending.
      cols.push({
        key: 'trims',
        width: '160px',
        header: t('admin.production.trims', { defaultValue: 'Trims' }),
        cell: (b) => (
          <span onClick={stopRowClick}>
            <Select
              className={cn('h-8 w-36 rounded-md px-2 text-xs', b.trimsStatus && TRIMS_TONE[b.trimsStatus])}
              value={b.trimsStatus ?? ''}
              disabled={!canSetFabric || busy}
              onChange={(e) => onTrimsStatus(b, (e.target.value || null) as TrimsStatus | null)}
            >
              <option value="">{t('admin.production.trimsUnset', { defaultValue: '— Not set' })}</option>
              {(Object.keys(TRIMS_LABEL) as TrimsStatus[]).map((v) => (
                <option key={v} value={v}>
                  {t(`admin.production.trimsStatus.${v}`, { defaultValue: TRIMS_LABEL[v] })}
                </option>
              ))}
            </Select>
          </span>
        ),
      });
    }

    // Pipeline lots are uncut, so Planned is the only figure they have.
    const showCut = tab !== 'planning';
    cols.push({
      key: 'qty',
      // Wider than a bare count: the pending line sits under it. Matches the
      // Produced column beside it.
      width: '96px',
      align: 'right',
      header: showCut
        ? t('admin.production.cut', { defaultValue: 'Cut' })
        : t('admin.production.planned', { defaultValue: 'Planned' }),
      // The work still owed AT THE LOT'S CURRENT STAGE sits beneath — the same
      // figure the lot page shows per stage, from the same helper. Off the
      // floor there is no stage, so nothing is shown.
      cell: (b) => {
        const owed = pendingAtCurrentStage(b);
        return (
          <>
            <div className="font-semibold">
              {showCut
                ? b.isRelabel
                  ? '—'
                  : b.sizes.reduce((n, s) => n + s.qtyCut, 0)
                : b.qtyPlanned}
            </div>
            {owed != null && owed > 0 && (
              <div className="text-[11px] font-semibold text-amber-700">
                {t('admin.production.lot.pendingNow', { defaultValue: '{{n}} pending', n: owed })}
              </div>
            )}
          </>
        );
      },
    });

    // Produced only, and only where it means something. The stage figure this
    // column used to carry is cumulative — "how much has ever passed through" —
    // which is not what anyone reads a board for. What is actually AT each stage
    // now lives on the lot page, where there is room to show it per stage.
    if (tab === 'completed') {
      cols.push({
        key: 'produced',
        width: '96px',
        align: 'right',
        header: t('admin.production.produced', { defaultValue: 'Produced' }),
        cell: (b) => b.qtyProduced ?? '—',
      });
    }

    // The current status and how long the lot has sat in it — amber past a week.
    cols.push({
      key: 'status',
      width: '170px',
      header: t('admin.production.inStatus', { defaultValue: 'In status' }),
      cell: (b) => (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge variant={b.status === 'on_hold' ? 'rework' : 'outline'}>
            {statusLabel(t, b.status)}
          </Badge>
          {b.isRelabel && (
            <Badge variant="secondary">{t('admin.production.relabel', { defaultValue: 'Relabeling' })}</Badge>
          )}
          <span className={ageTone(b.daysInStatus)}>{b.daysInStatus}d</span>
        </span>
      ),
    });

    // By status, not tab: the Cancelled filter lists lots here with nothing to act on.
    const onFloor = (b: ProductionBatch) => IN_PRODUCTION_STATUSES.includes(b.status);

    // An ordinary column so Remark can sit after it; left out where nobody can act.
    const hasActions =
      (canWrite && (tab === 'planning' || tab === 'in_production')) ||
      (canCancel && tab === 'planning') ||
      (canCancelOnFloor && tab === 'in_production');
    if (hasActions) cols.push({
      key: 'actions',
      width: '340px',
      header: '',
      cell: (b) => (
            <span className="flex items-center gap-2" onClick={stopRowClick}>
              {canWrite && tab === 'planning' && (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => onSend(b)}
                >
                  {t('admin.production.sendToProduction', { defaultValue: 'Send to production' })}
                </Button>
              )}
              {canWrite && tab === 'planning' && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => onEdit(b)}>
                  {t('common.edit', { defaultValue: 'Edit' })}
                </Button>
              )}
              {canWrite && onFloor(b) && (
                <Button size="sm" disabled={busy} onClick={() => onUpdate(b)}>
                  {t('admin.production.update.cta', { defaultValue: 'Update' })}
                </Button>
              )}
              {canWrite && onFloor(b) && (
                b.status === 'on_hold' ? (
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => onResume(b)}>
                    {t('admin.production.resume.cta', { defaultValue: 'Resume' })}
                  </Button>
                ) : (
                  <Button size="sm" variant="warning" disabled={busy} onClick={() => onHold(b)}>
                    {t('admin.production.hold.cta', { defaultValue: 'Hold' })}
                  </Button>
                )
              )}
              {/* Closing the lot is a deliberate click, never a side effect of
                  reaching finishing — 10 of 14 made keeps the lot open. A held lot
                  is resumed first. */}
              {canWrite && onFloor(b) && b.status !== 'on_hold' && (
                <Button size="sm" variant="success" disabled={busy} onClick={() => onComplete?.(b)}>
                  {t('admin.production.completeCta', { defaultValue: 'Complete' })}
                </Button>
              )}
              {/* Completed, dispatched or already cancelled — nothing left to cancel. */}
              {((canCancelOnFloor && onFloor(b)) || (canCancel && b.status === 'planning')) && (
                <Button variant="destructive" size="sm" disabled={busy} onClick={() => onCancel(b)}>
                  {t('admin.production.cancelCta', { defaultValue: 'Cancel' })}
                </Button>
              )}
            </span>
      ),
    });

    // Why it is held while it is held; otherwise the lot's own remark.
    cols.push({
      key: 'remark',
      width: '180px',
      header: t('admin.production.remark', { defaultValue: 'Remark' }),
      cell: (b) => {
        const text = (b.status === 'on_hold' && b.holdReason) || b.notes;
        if (!text) return <span className="text-[var(--color-muted-foreground)]">—</span>;
        return (
          <div
            title={text}
            className={`line-clamp-3 whitespace-pre-line break-words text-[13px] ${
              b.status === 'on_hold' ? 'font-semibold text-amber-700' : ''
            }`}
          >
            {text}
          </div>
        );
      },
    });

    return cols;
  }, [
    t,
    tab,
    canWrite,
    canSetFabric,
    canOpenFabric,
    onTrimsStatus,
    onFabricPlan,
    busy,
    selectable,
    selected,
    allSelected,
    onToggleLot,
    onToggleAll,
    onEdit,
    onUpdate,
    onHold,
    onResume,
    onSend,
    onComplete,
    onCancel,
    canCancel,
    canCancelOnFloor,
    onOpen,
    expanded,
    anySplit,
  ]);

  return (
    <StyleQueueTable<ProductionBatch>
      columns={columns}
      rows={rows}
      getRowKey={(b) => b.id}
      loading={loading}
      loadingLabel={t('common.loading', { defaultValue: 'Loading…' })}
      emptyLabel={t('admin.production.empty', { defaultValue: 'No batches here yet.' })}
      onRowClick={onOpen}
      rowAccent={(b) => expanded.has(b.id)}
      renderExpanded={(b) =>
        expanded.has(b.id) && hasFamily(b) ? <SubLotFamily lot={b} onOpen={onOpenLot} /> : null
      }
    />
  );
}
