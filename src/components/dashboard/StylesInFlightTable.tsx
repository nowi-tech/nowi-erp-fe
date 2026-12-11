import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ExternalLink, ImageOff, Pencil } from 'lucide-react';
import { ScrollLoader } from '@/components/ui/scroll-loader';
import { Badge } from '@/components/ui/badge';
import { cn, isHttpUrl } from '@/lib/utils';
import { SearchInput } from '@/components/ui/search-input';
import { FloatingPill, TruncText } from '@/components/ui/trunc-text';
import { FilterChips } from '@/components/ui/filter-rail';
import { useToast } from '@/components/ui/toast';
import ParkDialog from '@/components/styles/ParkDialog';
import {
  StyleQueueTable,
  QueueTabs,
  StyleRefLink,
  ColourCell,
  ActionButton,
  RowChevron,
  type QueueColumn,
} from '@/components/styles/StyleQueueTable';
import {
  getDashboardStyles,
  type DashboardStyleRow,
  type DashboardStyleTab,
  DASHBOARD_FLOW_FILTERS,
  type DashboardFlowFilter,
  type DashboardStatusFilter,
} from '@/api/dashboard';
import {
  parkStyle,
  patchStyle,
  setEasyecomDone,
  setMarketplaceListing,
  sampleApproveStyle,
  startCataloguing,
  startDraft,
  type SamplingStatus,
  type GoLiveChannel,
  type SampleApproveStyleBody,
} from '@/api/styles';
import type { StyleChannelListing } from '@/api/types';
import GoLiveDialog from '@/components/styles/GoLiveDialog';
import SampleApproveDialog from '@/components/styles/SampleApproveDialog';
import { useAuth } from '@/context/auth';
import {
  hasAnyRole,
  PD_WRITE_ROLES,
  APPROVER_ROLES,
  ADMIN_ROLES,
  CATALOGUER_WRITE_ROLES,
  STYLE_HOLD_AFTER_SAMPLING_ROLES,
} from '@/lib/userRoles';
import { useDebounced } from '@/lib/useDebounced';
import { formatStyleRef } from '@/lib/styleRef';
import { HIDDEN_STYLE_TABS, FACTORY_MODE } from '@/lib/instance';
import { sourceKind, sourceLabel, type SourceKind } from '@/lib/styleSource';
import { lifecycleKey } from '@/lib/styleLifecycle';

/**
 * Self-contained Home content surface — the per-style "Styles in flight"
 * table. Owns its own tab + (debounced) search state and fetches its own
 * data via `getDashboardStyles`. Renders the shared `StyleQueueTable` so
 * the dashboard and the Sampling registry share one table design; PD
 * styles carry no lots, so STAGE is a coarse lifecycle/sampling/production
 * pill — never a unit-level X/Y (see docs/DASHBOARD_REDESIGN.md).
 */

interface Props {
  /** Seed the starting tab — Home passes it from a `?tab=` query param. */
  initialTab?: DashboardStyleTab;
  /** Activity window (YYYY-MM-DD) from the shared dashboard date control. */
  from?: string;
  to?: string;
  /**
   * Called after a successful inline approve/park (in addition to the
   * table's own refetch) so the Home can refresh its summary cards.
   */
  onActionDone?: () => void;
  /**
   * "View all" — reset the shared activity window so every product shows,
   * regardless of last-touched date. Rendered as a bottom-bar button on
   * every tab; omit to hide it.
   */
  onViewAll?: () => void;
}

// `my_work` is the FIRST chip — a ROLE-AWARE union of the caller's actionable
// queue (approver → pending approvals; sampling author → their own in-progress
// sampling; cataloguer → the cataloguing queue), the default tab + the target
// of the "My work" summary card.
const ALL_TABS: DashboardStyleTab[] = [
  'my_work',
  'all',
  'sampling',
  'cataloguing',
  'live',
  // Paused designs (lifecycle = parked). A standing bucket like live —
  // no STATUS_OPTIONS_BY_TAB entry, so its status-filter control auto-hides.
  'parked',
];
// Source chips read exactly like the Type column.
const FLOW_SOURCE = {
  new: 'sampling',
  bought_in: 'third_party_manufactured',
  for_brand: 'for_brand',
} as const satisfies Partial<Record<DashboardFlowFilter, SourceKind>>;

const TABS = ALL_TABS.filter((tk) => !HIDDEN_STYLE_TABS.includes(tk));

// Multi-select status filter options per tab — only the statuses REACHABLE in
// that tab, so the filter narrows without offering dead choices. Tabs with one
// (or zero) reachable status (live) omit the control entirely. The two
// cataloguing sub-states mirror the Status column ("Ready to publish" once a
// channel is prepared, else "Listings pending"). The BE AND's these with the
// tab, so the filter always scopes the current bucket.
const STATUS_OPTIONS_BY_TAB: Partial<
  Record<DashboardStyleTab, DashboardStatusFilter[]>
> = {
  all: FACTORY_MODE
    ? ['in_sampling', 'sample_approved']
    : ['in_sampling', 'sample_approved', 'ready_to_publish', 'listings_pending', 'live'],
  sampling: ['in_sampling', 'sample_approved'],
  cataloguing: ['ready_to_publish', 'listings_pending'],
  my_work: ['in_sampling', 'ready_to_publish', 'listings_pending'],
};

// Rows fetched per scroll step. The BE caps `take` at 200.
const PAGE_SIZE = 50;
const MAX_TAKE = 200;

// Roles allowed to inline-edit the sampling Stage. NOT STYLE_EDIT_ROLES:
// `cataloguer` was widened into that set to edit a design's SPECS, but moving a
// style through the sampling pipeline is workflow, and the BE rejects it from a
// style edit — showing the dropdown here would just 403 on click.
const INLINE_WRITE_ROLES = PD_WRITE_ROLES;

// Cost is pricing data, not a design detail — it stays on the PD editor
// set. `cataloguer` edits a style's specs, never what it costs to make.
const MONEY_WRITE_ROLES = PD_WRITE_ROLES;

// Sampling-status options for the inline Stage editor — the in-progress
// WORKING steps only. The terminal outcomes (sign-off / corrections) are NOT
// here: those go through the Approve-sample dialog (the single sign-off path),
// not a silent dropdown set. Labels render via `admin.styles.samplingSteps.*`.
const SAMPLING_STATUS_OPTIONS: SamplingStatus[] = [
  'in_progress_pattern_dev',
  'in_progress_fabric_sourcing',
  'in_progress_cutting',
  'ready_for_inspection',
];

// Per-channel brand chip: a small coloured square with the channel's initial
// (Myntra red, Amazon amber, …). Keeps the marketplace cell scannable.
const CHANNEL_BRAND: Record<string, { bg: string; fg: string; ch: string }> = {
  myntra: { bg: '#ef4444', fg: '#ffffff', ch: 'M' },
  nykaa: { bg: '#e91e8c', fg: '#ffffff', ch: 'N' },
  amazon: { bg: '#ff9900', fg: '#1a1a1a', ch: 'A' },
  nowi_shopify: { bg: '#22c55e', fg: '#ffffff', ch: 'S' },
  other: { bg: '#64748b', fg: '#ffffff', ch: '•' },
};

/**
 * Row thumbnail (80px) that pops a large preview on hover. The preview is
 * portalled to <body> so the table's `overflow-x-auto` can't clip it, and
 * positioned to the right of the cell (flipping left near the viewport edge).
 */
export function HoverThumbnail({
  src,
  alt,
  size = 80,
  radius = 'var(--radius-sm)',
}: {
  src: string | null;
  alt: string;
  /** Thumbnail edge in px (default 80). Hover preview stays 240px. */
  size?: number;
  radius?: string;
}) {
  const [broken, setBroken] = useState(false);
  const [hover, setHover] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const SIZE = 240;
    const M = 8; // viewport margin
    // Prefer the right of the cell; flip to the left if it would overflow.
    const left =
      r.right + 12 + SIZE < window.innerWidth
        ? r.right + 12
        : r.left - 12 - SIZE;
    // Center on the row, then clamp so the preview never runs off the top or
    // bottom of the viewport (fixes the last-rows-clipped case).
    const rawTop = r.top + r.height / 2 - SIZE / 2;
    const top = Math.max(M, Math.min(rawTop, window.innerHeight - SIZE - M));
    setPos({ top, left });
    setHover(true);
  };
  const hide = () => setHover(false);

  const hasImg = !!src && !broken;
  return (
    <div
      ref={ref}
      onMouseEnter={hasImg ? show : undefined}
      onMouseLeave={hide}
      className="inline-block"
    >
      {hasImg ? (
        <img
          src={src}
          alt={alt}
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          onError={() => setBroken(true)}
          style={{ width: size, height: size, borderRadius: radius }}
          className="shrink-0 cursor-zoom-in border border-[var(--color-border)] object-cover transition-transform"
        />
      ) : (
        <span
          aria-hidden
          style={{ width: size, height: size, borderRadius: radius }}
          className="flex shrink-0 items-center justify-center border border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-muted-foreground)]"
        >
          <ImageOff size={Math.round(size * 0.33)} />
        </span>
      )}
      {hover &&
        hasImg &&
        pos &&
        createPortal(
          <div
            style={{ position: 'fixed', top: pos.top, left: pos.left }}
            className="z-[60] overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-pop)]"
          >
            <img src={src} alt={alt} className="h-60 w-60 object-cover" />
          </div>,
          document.body,
        )}
    </div>
  );
}

function ChannelLogo({ channel }: { channel: string }) {
  const b = CHANNEL_BRAND[channel] ?? CHANNEL_BRAND.other;
  return (
    <span
      aria-hidden
      className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] font-bold"
      style={{ background: b.bg, color: b.fg }}
    >
      {b.ch}
    </span>
  );
}

/**
 * Status pill with a leading dot — e.g. "• LIVE". `tone` maps to the app's
 * semantic tokens so it reads consistently with the rest of the UI.
 */
function DotStatusPill({
  label,
  tone,
}: {
  label: string;
  tone: 'live' | 'pending' | 'neutral';
}) {
  // Bordered pill (matches the Style-Tracking mock): a subtle tone-tinted
  // border + pale fill + a brighter accent dot than the label text.
  const cfg: Record<typeof tone, { box: string; dot: string }> = {
    live: {
      box: 'border-[var(--color-success)]/30 bg-[var(--color-success-bg)] text-[var(--status-ready-ink)]',
      dot: 'bg-[var(--color-success)]',
    },
    pending: {
      box: 'border-[var(--color-warning)]/40 bg-[var(--color-warning-bg)] text-[var(--status-rework-ink)]',
      dot: 'bg-[var(--color-warning)]',
    },
    neutral: {
      box: 'border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-muted-foreground)]',
      dot: 'bg-[var(--color-muted-foreground)]',
    },
  };
  const c = cfg[tone];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
        c.box,
      )}
    >
      <span aria-hidden className={cn('h-1.5 w-1.5 rounded-full', c.dot)} />
      {label}
    </span>
  );
}

/**
 * Lightweight hover tooltip — wraps a trigger and, on hover/focus, shows a
 * styled detail pill centred above it. Zero-dependency (the house pattern,
 * mirroring HoverThumbnail / RailTooltip). Renders nothing when `content` is
 * empty, so callers can wrap unconditionally.
 */
export function HoverTip({
  content,
  children,
}: {
  content: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const show = () => {
    if (ref.current) setRect(ref.current.getBoundingClientRect());
  };
  const hide = () => setRect(null);
  return (
    <>
      <span
        ref={ref}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        className="inline-flex"
      >
        {children}
      </span>
      {rect && content && <FloatingPill rect={rect}>{content}</FloatingPill>}
    </>
  );
}

/** ₹ with Indian-grouping, no decimals when whole (₹1,200 / ₹1,200.50). */
function formatInr(value: number): string {
  return `₹${value.toLocaleString('en-IN', {
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Inline-editable cost-price cell. Writers click to edit (Enter/blur
 * saves, Escape cancels); an empty cell shows an "Add" affordance. Interactions
 * stop row-click propagation so editing never navigates into the style.
 */
function PriceCell({
  value,
  canEdit,
  editTitle,
  addLabel,
  onSave,
}: {
  value: number | null;
  canEdit: boolean;
  editTitle: string;
  addLabel: string;
  onSave: (next: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const start = (e: MouseEvent) => {
    e.stopPropagation();
    setDraft(value != null ? String(value) : '');
    setEditing(true);
  };
  const commit = () => {
    const n = draft.trim() ? Number(draft) : NaN;
    setEditing(false);
    if (Number.isFinite(n) && n >= 0 && n !== value) onSave(n);
  };

  if (editing) {
    return (
      <div className="relative w-24" onClick={(e) => e.stopPropagation()}>
        <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[12px] text-[var(--color-muted-foreground)]">
          ₹
        </span>
        <input
          autoFocus
          type="number"
          min={0}
          step="0.01"
          inputMode="decimal"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape') {
              setEditing(false);
            }
          }}
          onBlur={commit}
          className="h-8 w-full rounded-md border border-[var(--color-input)] bg-[var(--color-surface)] pl-5 pr-2 text-[12px] tabular-nums text-[var(--color-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]"
        />
      </div>
    );
  }

  if (!canEdit) {
    return (
      <span className="tabular-nums text-[var(--color-foreground)]">
        {value != null ? (
          formatInr(value)
        ) : (
          <span className="text-[var(--color-muted-foreground)]">—</span>
        )}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={start}
      className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[13px] tabular-nums transition-colors hover:bg-[var(--color-surface-2)]"
      title={editTitle}
    >
      {value != null ? (
        <span className="text-[var(--color-foreground)]">
          {formatInr(value)}
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 text-[var(--color-primary)]">
          <Pencil size={12} aria-hidden />
          {addLabel}
        </span>
      )}
    </button>
  );
}


export default function StylesInFlightTable({
  initialTab = 'all',
  from,
  to,
  onActionDone,
  onViewAll,
}: Props) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [tab, setTab] = useState<DashboardStyleTab>(initialTab);
  const [searchText, setSearchText] = useState(
    () => searchParams.get('q') ?? '',
  );
  const debouncedSearch = useDebounced(searchText, 300);

  // ?q= seeds the search once on arrival; drop it so Back doesn't restore it.
  useEffect(() => {
    if (!searchParams.has('q')) return;
    const params = new URLSearchParams(searchParams);
    params.delete('q');
    setSearchParams(params, { replace: true });
  }, [searchParams, setSearchParams]);
  // Multi-select status filter, scoped to the active tab. Cleared on any tab
  // switch (a previous tab's statuses wouldn't apply to the new bucket).
  const [statuses, setStatuses] = useState<DashboardStatusFilter[]>([]);
  const statusOptions = STATUS_OPTIONS_BY_TAB[tab] ?? [];
  // Flow chips — Live only.
  const [flows, setFlows] = useState<DashboardFlowFilter[]>([]);

  const [rows, setRows] = useState<DashboardStyleRow[]>([]);
  const [tabCounts, setTabCounts] = useState<Partial<Record<DashboardStyleTab, number>>>({});
  /** Monotonic request id — only the newest fetch may write state. */
  const reqRef = useRef(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  // `rows` grows PAGE_SIZE at a time on scroll until it reaches `total`.
  const [total, setTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  // Rows the server has sent: the next batch starts here, duplicates or not.
  const [offset, setOffset] = useState(0);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Inline action targets — opening either dialog stashes the row.
  const [parkTarget, setParkTarget] = useState<DashboardStyleRow | null>(null);
  const [parkBusy, setParkBusy] = useState(false);
  // Sample sign-off (Approval #2) — opens the shared verdict dialog.
  const [sampleApproveTarget, setSampleApproveTarget] =
    useState<DashboardStyleRow | null>(null);
  const [sampleApproveBusy, setSampleApproveBusy] = useState(false);

  // Add-listings — opens the SHARED channel+link dialog (same one the workspace
  // uses) and records each pick as a prepared listing. Going live happens when
  // EasyEcom is marked done, not here.
  const [listTarget, setListTarget] = useState<DashboardStyleRow | null>(null);
  const [listBusy, setListBusy] = useState(false);

  // If Home re-seeds the tab from a fresh `?tab=` deep link, follow it.
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const fetchRows = useCallback(
    (skip: number, take: number) =>
      getDashboardStyles({
        tab,
        search: debouncedSearch.trim() || undefined,
        statuses: statuses.length ? statuses : undefined,
        flows: tab === 'live' && flows.length ? flows : undefined,
        from,
        to,
        skip,
        take,
      }),
    [tab, debouncedSearch, statuses, flows, from, to],
  );

  // `silent` re-reads `count` rows after an action: no skeleton, old rows kept on failure.
  const load = useCallback(
    async (count = PAGE_SIZE, silent = false) => {
      // Only the newest request may write state; a slower older one is dropped.
      const my = ++reqRef.current;
      if (silent) setRefreshing(true);
      else {
        setLoading(true);
        setError(false);
      }
      setMoreFailed(false);
      try {
        const got: DashboardStyleRow[] = [];
        let skip = 0;
        let take: number;
        let res: Awaited<ReturnType<typeof fetchRows>>;
        // The BE caps one request at MAX_TAKE rows.
        do {
          take = Math.min(MAX_TAKE, count - skip);
          res = await fetchRows(skip, take);
          if (reqRef.current !== my) return;
          skip += res.rows.length;
          const seen = new Set(got.map((r) => r.id));
          got.push(...res.rows.filter((r) => !seen.has(r.id)));
        } while (res.rows.length === take && skip < count);
        setRows(got);
        setOffset(skip);
        setReachedEnd(res.rows.length < take);
        setTotal(res.page.total);
        setTabCounts(res.tabCounts);
      } catch {
        if (reqRef.current !== my || silent) return;
        setRows([]);
        setTotal(0);
        setTabCounts({});
        setError(true);
      } finally {
        if (reqRef.current === my) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [fetchRows],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const loadMore = () => {
    const my = reqRef.current;
    setLoadingMore(true);
    setMoreFailed(false);
    fetchRows(offset, PAGE_SIZE)
      .then((res) => {
        if (reqRef.current !== my) return;
        // A row that changed bucket meanwhile shifts the offset; skip ones already shown.
        const seen = new Set(rows.map((r) => r.id));
        const fresh = res.rows.filter((r) => !seen.has(r.id));
        setRows((prev) => [...prev, ...fresh]);
        setOffset((n) => n + res.rows.length);
        setReachedEnd(res.rows.length < PAGE_SIZE);
        setTotal(res.page.total);
        setTabCounts(res.tabCounts);
      })
      .catch(() => {
        if (reqRef.current === my) setMoreFailed(true);
      })
      .finally(() => setLoadingMore(false));
  };

  // Clear the status filter on any tab switch — the previous tab's statuses
  // aren't reachable in the new bucket (and the control's options change).
  // Functional updater keeps the SAME reference when already empty so we don't
  // invalidate `load` and trigger a redundant second fetch on every tab switch.
  useEffect(() => {
    setStatuses((prev) => (prev.length ? [] : prev));
    setFlows((prev) => (prev.length ? [] : prev));
  }, [tab]);

  // Refetch the table AND let the Home refresh its cards.
  const afterAction = () => {
    void load(Math.max(offset, PAGE_SIZE), true);
    onActionDone?.();
  };

  // The Style detail route. Stash the active tab + search as `from` so the
  // workspace back button returns to this exact bucket AND search, not the
  // dashboard default.
  const openStyle = (row: DashboardStyleRow) => {
    const q = debouncedSearch.trim();
    const from = `/?tab=${tab}${q ? `&q=${encodeURIComponent(q)}` : ''}`;
    navigate(`/styles/${row.styleId ?? row.id}`, { state: { from } });
  };

  // Mirror the active tab into ?tab= so a refresh or shared link reopens
  // the selected bucket (not the stale deep-linked one) — matches the
  // Sampling registry's behaviour.
  const selectTab = (next: DashboardStyleTab) => {
    setTab(next);
    // Switching tabs clears the (global) search so the new bucket shows its own
    // contents, not carried-over search results. Same for the status chips: the
    // new tab offers its own statuses, so a carried-over one would filter with
    // no chip lit to explain the empty list.
    setSearchText('');
    setStatuses([]);
    const params = new URLSearchParams(searchParams);
    params.set('tab', next);
    setSearchParams(params, { replace: true });
  };

  // Park gate (mirrors the BE): admin / cataloguer may park any style that isn't
  // live; an approver (sampling_lead) may park during the sampling phase
  // (draft or in_sampling).
  const canPark = (row: DashboardStyleRow) =>
    row.lifecycle !== 'parked' &&
    row.lifecycle !== 'archived' &&
    row.lifecycle !== 'live' &&
    row.liveListings.length === 0 &&
    (hasAnyRole(user, STYLE_HOLD_AFTER_SAMPLING_ROLES) ||
      ((row.lifecycle === 'draft' || row.lifecycle === 'in_sampling') &&
        hasAnyRole(user, APPROVER_ROLES)));

  const stageLabel = (row: DashboardStyleRow): string => {
    if (row.lifecycle === 'in_sampling' && row.samplingStatus) {
      return t(`admin.styles.samplingSteps.${row.samplingStatus}` as const, {
        defaultValue: row.samplingStatus.replace(/_/g, ' '),
      });
    }
    if (row.lifecycle === 'in_pd' && row.productionStatus) {
      return t(
        `dashboard.table.productionStatus.${row.productionStatus}` as const,
        {
          defaultValue: row.productionStatus.replace(/_/g, ' '),
        },
      );
    }
    // Past the granular working steps (e.g. sample_approved → ready for
    // cataloguing) there's no sub-status — fall back to the lifecycle label so
    // the Stage cell reads "Sample approved" instead of a bare "—".
    return t(lifecycleKey(row.lifecycle, row.sampleApprovedAt != null), {
      defaultValue: row.lifecycle.replace(/_/g, ' '),
    });
  };

  // Inline sampling-status edits are gated on the PD write set.
  // Non-writers see read-only cells.
  const canWriteInline = hasAnyRole(user, INLINE_WRITE_ROLES);
  const canEditMoney = hasAnyRole(user, MONEY_WRITE_ROLES);
  // The cataloguing write (Mark EasyEcom done) admits the narrow `cataloguer`
  // too — its whole remit. A superset of PD writers; NOT the sampling dropdown.
  const canCataloguingWrite = hasAnyRole(user, CATALOGUER_WRITE_ROLES);

  // Cataloguing → live is now cataloguer work: add listings (channel
  // + link), then mark EasyEcom done — the latter auto-promotes the prepared
  // listings to live. Both are CATALOGUER_WRITE; no approver gate on going live.
  //   • "Add listings"   — list channels + links (cataloguing or live row)
  //   • "Mark EasyEcom done" — the go-live trigger (requires a listed channel)
  // At least one prepared/live channel exists — the BE's precondition for
  // marking EasyEcom done (else it 400s). Mirror it so the button only appears
  // once it'll succeed, and "Add listings" stays the primary CTA until then.
  const hasListedChannel = (row: DashboardStyleRow) =>
    row.preparedListings.length > 0 || row.liveListings.length > 0;
  const canMarkEasyecom = (row: DashboardStyleRow) =>
    row.lifecycle === 'cataloguing' &&
    !row.easyecomDone &&
    canCataloguingWrite &&
    hasListedChannel(row);
  const canAddListings = (row: DashboardStyleRow) =>
    (row.lifecycle === 'cataloguing' || row.lifecycle === 'live') &&
    canCataloguingWrite;

  // Mark the EasyEcom checkpoint done — the go-live trigger (cataloguer).
  // The BE auto-promotes the listed channels to live, so the row
  // leaves the Cataloguing tab on the next load. Optimistic; revert on error
  // (e.g. the BE 400 when no channel is listed yet).
  const markEasyecomDone = (row: DashboardStyleRow) => {
    setRows((prev) =>
      prev.map((r) => (r.id === row.id ? { ...r, easyecomDone: true } : r)),
    );
    setEasyecomDone(row.id, true)
      .then(() => {
        toast.show(
          t('dashboard.table.toast.easyecomDone', {
            defaultValue: 'EasyEcom marked done.',
          }),
          'success',
        );
      })
      .catch(() => {
        setRows((prev) =>
          prev.map((r) =>
            r.id === row.id ? { ...r, easyecomDone: false } : r,
          ),
        );
        toast.show(
          t('dashboard.table.toast.checkpointError', {
            defaultValue: 'Could not update checkpoint.',
          }),
          'error',
        );
      });
  };

  // Open the shared channel+link dialog to add listings (no precondition —
  // listing is independent of EasyEcom; the BE enforces order at the EasyEcom
  // step). Taking a channel offline lives in the Style workspace (captures a
  // reason).
  const openListings = (row: DashboardStyleRow) => setListTarget(row);

  // Record each pick as a prepared listing (channel + link). Promotion to live
  // happens when EasyEcom is marked done; on a style that's already live the BE
  // lists the new channel live straight away. Refetch so the rows + cards sync.
  const confirmListings = (channels: GoLiveChannel[]) => {
    if (!listTarget) return;
    const row = listTarget;
    setListBusy(true);
    Promise.allSettled(
      channels.map((ch) =>
        setMarketplaceListing(row.id, {
          channel: ch.channel,
          listed: true,
          listingUrl: ch.listingUrl,
        }),
      ),
    )
      .then((results) => {
        afterAction(); // the ones that saved must show even if another was refused
        const refused = results.find((r) => r.status === 'rejected');
        if (refused) throw refused.reason;
        setListTarget(null);
        toast.show(
          t('dashboard.table.toast.listingsSaved', {
            defaultValue: 'Listings saved.',
          }),
          'success',
        );
      })
      .catch((e: unknown) => {
        const m =
          (e as { response?: { data?: { message?: string | string[] } } })
            ?.response?.data?.message ??
          t('dashboard.table.toast.listingsError', {
            defaultValue: 'Could not save listings.',
          });
        toast.show(Array.isArray(m) ? m.join(', ') : String(m), 'error');
      })
      .finally(() => setListBusy(false));
  };

  // Inline sampling-status change (working steps only) — optimistic, persisted
  // via PATCH /styles/:id. Quiet success toast on save; revert on error.
  const changeSamplingStatus = (
    row: DashboardStyleRow,
    next: SamplingStatus,
  ) => {
    const prevStatus = row.samplingStatus;
    setRows((prev) =>
      prev.map((r) => (r.id === row.id ? { ...r, samplingStatus: next } : r)),
    );
    patchStyle(row.id, { samplingStatus: next })
      .then(() => {
        toast.show(
          t('dashboard.table.toast.statusSaved', {
            defaultValue: 'Stage updated.',
          }),
          'success',
        );
      })
      .catch(() => {
        setRows((prev) =>
          prev.map((r) =>
            r.id === row.id ? { ...r, samplingStatus: prevStatus } : r,
          ),
        );
        toast.show(
          t('dashboard.table.toast.statusError', {
            defaultValue: 'Could not update status.',
          }),
          'error',
        );
      });
  };

  // Inline cost-price edit (Sampling + Live Cost column) — optimistic PATCH,
  // the same pattern as the sampling-status dropdown. Doubles as the backfill
  // path for styles approved before pricing existed.
  const changeCostPrice = (row: DashboardStyleRow, next: number) => {
    const prev = row.costPrice;
    setRows((rs) =>
      rs.map((r) => (r.id === row.id ? { ...r, costPrice: next } : r)),
    );
    patchStyle(row.id, { costPrice: next })
      .then(() => {
        toast.show(
          t('dashboard.table.toast.costSaved', {
            defaultValue: 'Cost price saved.',
          }),
          'success',
        );
      })
      .catch(() => {
        setRows((rs) =>
          rs.map((r) => (r.id === row.id ? { ...r, costPrice: prev } : r)),
        );
        toast.show(
          t('dashboard.table.toast.costError', {
            defaultValue: 'Could not save cost price.',
          }),
          'error',
        );
      });
  };

  // Sample sign-off (Approval #2) — approver-only, opens the shared verdict
  // dialog (same as the workspace). Only in_sampling, non-china-import rows.
  const canSampleApprove = (row: DashboardStyleRow) =>
    row.lifecycle === 'in_sampling' &&
    row.source !== 'china_import' &&
    hasAnyRole(user, APPROVER_ROLES);

  const confirmSampleApprove = (body: SampleApproveStyleBody) => {
    if (!sampleApproveTarget) return;
    const row = sampleApproveTarget;
    setSampleApproveBusy(true);
    sampleApproveStyle(row.id, body)
      .then(() => {
        setSampleApproveTarget(null);
        toast.show(
          t('dashboard.table.toast.sampleApproved', {
            defaultValue: 'Sample verdict recorded.',
          }),
          'success',
        );
        afterAction();
      })
      .catch((e: unknown) => {
        const m =
          (e as { response?: { data?: { message?: string | string[] } } })
            ?.response?.data?.message ??
          t('dashboard.table.toast.sampleApproveError', {
            defaultValue: 'Could not record the verdict.',
          });
        toast.show(Array.isArray(m) ? m.join(', ') : String(m), 'error');
      })
      .finally(() => setSampleApproveBusy(false));
  };

  // Start cataloguing — cataloguing-phase write (pulls a signed-off sample into
  // the cataloguer's queue), so it's CATALOGUER_WRITE-gated, not approver-only.
  // Plain action (no dialog), mirroring the workspace button + the BE @Roles.
  const canStartCataloguing = (row: DashboardStyleRow) =>
    !FACTORY_MODE &&
    row.lifecycle === 'sample_approved' &&
    row.source !== 'china_import' &&
    hasAnyRole(user, CATALOGUER_WRITE_ROLES);

  // Drafts only exist from before styles were minted on submit; the endpoint is admin-only.
  const canStartDraft = (row: DashboardStyleRow) =>
    row.lifecycle === 'draft' && hasAnyRole(user, ADMIN_ROLES);

  const startingDrafts = useRef(new Set<number>());
  const doStartDraft = (row: DashboardStyleRow) => {
    if (startingDrafts.current.has(row.id)) return; // a double-click would be refused as already started
    startingDrafts.current.add(row.id);
    startDraft(row.id)
      .then(() => {
        toast.show(t('dashboard.table.toast.draftStarted', { defaultValue: 'Style # assigned.' }), 'success');
        afterAction();
      })
      .catch((e: unknown) => {
        const m =
          (e as { response?: { data?: { message?: string | string[] } } })
            ?.response?.data?.message ??
          t('dashboard.table.toast.actionError', {
            defaultValue: 'Could not complete the action.',
          });
        toast.show(Array.isArray(m) ? m.join(', ') : String(m), 'error');
      })
      .finally(() => startingDrafts.current.delete(row.id));
  };

  const doStartCataloguing = (row: DashboardStyleRow) => {
    startCataloguing(row.id)
      .then(() => {
        toast.show(
          t('dashboard.table.toast.cataloguingStarted', {
            defaultValue: 'Cataloguing started.',
          }),
          'success',
        );
        afterAction();
      })
      .catch((e: unknown) => {
        const m =
          (e as { response?: { data?: { message?: string | string[] } } })
            ?.response?.data?.message ??
          t('dashboard.table.toast.actionError', {
            defaultValue: 'Could not complete the action.',
          });
        toast.show(Array.isArray(m) ? m.join(', ') : String(m), 'error');
      });
  };

  // Row action cluster — the "next step" for the row's lifecycle (Park rides
  // alongside). Rendered as the last COLUMN (see actionsColumn), which pins
  // itself to the visible edge on the wider tabs.
  const renderRowActions = (row: DashboardStyleRow): ReactNode => {
    const park = canPark(row);
    const sampleApprove = canSampleApprove(row);
    const startDraftRow = canStartDraft(row);
    const startCat = canStartCataloguing(row);
    const markEasyecom = canMarkEasyecom(row);
    const addListings = canAddListings(row);
    // Live rows get a "Channel" affordance (manage channels in the
    // workspace) for those who can't add listings inline.
    const channel = row.lifecycle === 'live';
    if (
      !park &&
      !sampleApprove &&
      !startDraftRow &&
      !startCat &&
      !markEasyecom &&
      !addListings &&
      !channel
    ) {
      return <RowChevron />;
    }
    return (
      <>
        {park && (
          <ActionButton action="hold" onClick={() => setParkTarget(row)}>
            {t('dashboard.table.actions.park')}
          </ActionButton>
        )}
        {startDraftRow && (
          <ActionButton action="start" onClick={() => doStartDraft(row)}>
            {t('dashboard.table.actions.startDraft', { defaultValue: 'Start' })}
          </ActionButton>
        )}
        {startCat && (
          <ActionButton action="startCataloguing" onClick={() => doStartCataloguing(row)}>
            {t('dashboard.table.actions.startCataloguing', {
              defaultValue: 'Start cataloguing',
            })}
          </ActionButton>
        )}
        {sampleApprove && (
          <ActionButton action="approveSample" onClick={() => setSampleApproveTarget(row)}>
            {t('dashboard.table.actions.approveSample', {
              defaultValue: 'Approve sample',
            })}
          </ActionButton>
        )}
        {/* Cataloguing → live: list channels first, then EasyEcom-done
            auto-promotes them live. */}
        {addListings && (
          <ActionButton action="listings" onClick={() => openListings(row)}>
            {t('dashboard.table.actions.addListings', {
              defaultValue: 'Add listings',
            })}
          </ActionButton>
        )}
        {markEasyecom && (
          <ActionButton action="easyecom" onClick={() => markEasyecomDone(row)}>
            {t('dashboard.table.actions.markEasyecom', {
              defaultValue: 'EE done',
            })}
          </ActionButton>
        )}
        {channel && !addListings && (
          <ActionButton action="listings" onClick={() => openStyle(row)}>
            {t('dashboard.table.actions.channel', {
              defaultValue: 'Channel',
            })}
          </ActionButton>
        )}
      </>
    );
  };

  const actionsColumn: QueueColumn<DashboardStyleRow> = {
    key: 'actions',
    header: '',
    // Pinned to the visible edge so a narrow screen never cuts the buttons off.
    className:
      'md:sticky md:right-0 bg-[var(--row-bg,var(--color-surface))] group-hover:bg-[var(--color-muted)] group-focus-within:bg-[var(--color-muted)]',
    headerClassName: 'md:sticky md:right-0 bg-[var(--color-surface-2)]',
    cell: (row) => (
      <div className="flex flex-wrap items-center gap-1.5">
        {renderRowActions(row)}
      </div>
    ),
  };

  // ── Shared grammar: IMG · Style/Name · [context] · Status ──
  // A thumbnail in its own narrow column (split out of the Style cell).
  const imgColumn: QueueColumn<DashboardStyleRow> = {
    key: 'img',
    header: t('dashboard.table.columns.img', { defaultValue: 'Img' }),
    // 80px image + the cell's horizontal padding needs ~116px of column.
    width: '116px',
    cell: (row) => (
      <HoverThumbnail
        src={row.thumbnail}
        alt={row.workingName ?? formatStyleRef(row, t('admin.styles.draft'))}
      />
    ),
  };

  // Style # / draft link + working name (no thumbnail — IMG owns that now).
  const styleNameColumn: QueueColumn<DashboardStyleRow> = {
    key: 'styleName',
    header: t('dashboard.table.columns.styleName', {
      defaultValue: 'Style ID / Name',
    }),
    width: '160px',
    cell: (row) => (
      // Cap the name block at a fixed width so a long working name truncates
      // instead of stretching the column on wide screens.
      <div className="flex max-w-[128px] min-w-0 flex-col">
        <StyleRefLink style={row} onClick={() => openStyle(row)} />
        {row.workingName && (
          <TruncText
            text={row.workingName}
            className="text-[var(--color-foreground)]"
          />
        )}
      </div>
    ),
  };

  // Status pill — one consistent at-a-glance state across EVERY non-sampling
  // tab, expressed as a single go-to-market ladder:
  //   Listings pending → Ready to publish (EasyEcom gate) → Live.
  // EasyEcom is no longer its own column; it's the "Ready to publish" rung
  // here (it's the gate between "prepared" and "live", not a marketplace).
  // Pre-cataloguing rows (draft / sample_approved / parked …) show their
  // lifecycle label. A hover detail-pill expands the one-word status into the
  // full picture (which channels, what's pending).
  const statusColumn: QueueColumn<DashboardStyleRow> = {
    key: 'status',
    header: t('dashboard.table.columns.status', { defaultValue: 'Status' }),
    width: '128px',
    cell: (row) => {
      const channelName = (c: string) =>
        t(`dashboard.table.channels.${c}` as const, { defaultValue: c });
      let label: string;
      let tone: 'live' | 'pending' | 'neutral';
      let detail: ReactNode = null;

      if (row.lifecycle === 'live') {
        label = t('dashboard.table.statusLive', { defaultValue: 'LIVE' });
        tone = 'live';
        const names = row.liveListings.map((l) => channelName(l.channel));
        detail = names.length
          ? t('dashboard.table.statusDetail.live', {
              channels: names.join(', '),
              defaultValue: `Live on ${names.join(', ')}`,
            })
          : null;
      } else if (row.lifecycle === 'cataloguing') {
        const prepared = [...row.preparedListings, ...row.liveListings];
        if (prepared.length > 0) {
          label = t('dashboard.table.status.readyToPublish', {
            defaultValue: 'Ready to publish',
          });
          tone = 'pending';
          const names = prepared.map((l) => channelName(l.channel)).join(', ');
          detail = t('dashboard.table.statusDetail.readyToPublish', {
            count: prepared.length,
            channels: names,
            defaultValue: `${prepared.length} channel(s) prepared: ${names}. EasyEcom catalog pending.`,
          });
        } else {
          label = t('dashboard.table.status.listingsPending', {
            defaultValue: 'Listings pending',
          });
          tone = 'neutral';
          detail = t('dashboard.table.statusDetail.listingsPending', {
            defaultValue: 'No channels prepared yet — add listings to begin.',
          });
        }
      } else {
        label = t(lifecycleKey(row.lifecycle, row.sampleApprovedAt != null), {
          defaultValue: row.lifecycle.replace(/_/g, ' '),
        });
        tone = row.lifecycle === 'sample_approved' ? 'live' : 'neutral';
        // Every pre-cataloguing lifecycle gets a hover detail too, so the
        // tooltip is consistent on every row (incl. the draft + in_sampling
        // rows that fill the Needs-attention tab). Unknown lifecycles fall
        // back to the label itself, so HoverTip always has content.
        const byLifecycle: Partial<Record<DashboardStyleRow['lifecycle'], string>> =
          {
            sample_approved: t('dashboard.table.statusDetail.sampleApproved', {
              defaultValue: 'Sample signed off — ready to start cataloguing.',
            }),
            draft: t('dashboard.table.statusDetail.draft', {
              defaultValue: 'Awaiting intake approval.',
            }),
            in_sampling: t('dashboard.table.statusDetail.inSampling', {
              defaultValue: 'In sampling — sample in progress.',
            }),
            parked: t('dashboard.table.statusDetail.parked', {
              defaultValue: 'On hold — can be revived.',
            }),
          };
        detail = byLifecycle[row.lifecycle] ?? label;
      }

      // Out of stock — a restock-pending style sits in cataloguing (it was
      // demoted from live). Note it in the hover detail regardless of branch.
      if (row.outOfStock) {
        const oos = t('dashboard.table.statusDetail.outOfStock', {
          defaultValue: 'Out of stock — re-publish (EasyEcom) to restock.',
        });
        detail = detail ? (
          <>
            {detail}
            <br />
            {oos}
          </>
        ) : (
          oos
        );
      }

      // Live rows show their listing link under the pill — but only on tabs
      // that lack the Marketplace column (which already carries the links).
      const tabHasMarketplace = tab === 'live';
      const liveUrl = row.liveListings.find((l) => isHttpUrl(l.url))?.url ?? null;

      return (
        <div className="flex flex-col gap-0.5">
          <HoverTip content={detail}>
            <div className="flex items-center gap-1">
              <DotStatusPill label={label} tone={tone} />
              {row.outOfStock && (
                <Badge variant="destructive" className="text-[9px] uppercase">
                  {t('dashboard.table.outOfStockBadge', { defaultValue: 'OOS' })}
                </Badge>
              )}
            </div>
          </HoverTip>
          {row.lifecycle === 'live' && !tabHasMarketplace && liveUrl && (
            <a
              href={liveUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1 text-[11px] text-[var(--color-primary)] hover:underline"
            >
              <ExternalLink size={11} aria-hidden />
              {t('dashboard.table.viewNow', { defaultValue: 'View now' })}
            </a>
          )}
        </div>
      );
    },
  };

  // Stage column — for the Sampling tab. The inline-editable sampling-status
  // dropdown for in_sampling rows (PD writers); a read-only stage badge else.
  const stageColumn: QueueColumn<DashboardStyleRow> = {
    key: 'stage',
    header: t('dashboard.table.columns.stage', { defaultValue: 'Stage' }),
    width: '190px',
    cell: (row) => {
      if (row.lifecycle === 'in_sampling' && canWriteInline) {
        return (
          <select
            value={row.samplingStatus ?? ''}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
              e.stopPropagation();
              changeSamplingStatus(row, e.target.value as SamplingStatus);
            }}
            className="h-8 w-full rounded-md border border-[var(--color-input)] bg-[var(--color-surface)] px-2 text-[12px] text-[var(--color-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]"
          >
            {!row.samplingStatus && (
              <option value="" disabled>
                {t('dashboard.table.setStatus', {
                  defaultValue: 'Set status…',
                })}
              </option>
            )}
            {SAMPLING_STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {t(`admin.styles.samplingSteps.${s}` as const, {
                  defaultValue: s.replace(/_/g, ' '),
                })}
              </option>
            ))}
          </select>
        );
      }
      const stage = stageLabel(row);
      return stage ? (
        <Badge variant="stitch" className="text-[10px]">
          {stage}
        </Badge>
      ) : (
        <span className="text-[var(--color-muted-foreground)]">—</span>
      );
    },
  };

  // Cost price — inline-editable for PD writers (also the backfill path for
  // older styles). Shown on the Sampling + Live tabs per the pricing spec.
  const costColumn: QueueColumn<DashboardStyleRow> = {
    key: 'cost',
    header: t('dashboard.table.columns.cost', { defaultValue: 'Cost' }),
    width: '92px',
    cell: (row) => (
      <PriceCell
        value={row.costPrice}
        canEdit={canEditMoney}
        editTitle={t('dashboard.table.editCost', {
          defaultValue: 'Edit cost price',
        })}
        addLabel={t('dashboard.table.addCost', { defaultValue: 'Add' })}
        onSave={(n) => changeCostPrice(row, n)}
      />
    ),
  };

  // Colour swatch + name — context column for the draft / all views.
  const colourColumn: QueueColumn<DashboardStyleRow> = {
    key: 'colour',
    header: t('dashboard.table.columns.colour', { defaultValue: 'Colour' }),
    width: '110px',
    className: 'hidden sm:table-cell',
    headerClassName: 'hidden sm:table-cell',
    cell: (row) => <ColourCell name={row.primaryColour} />,
  };

  // Collection — the seasonal/thematic grouping. Shared across tabs; hidden
  // on narrower screens so it never crowds the curated mobile layout.
  const collectionColumn: QueueColumn<DashboardStyleRow> = {
    key: 'collection',
    header: t('dashboard.table.columns.collection', {
      defaultValue: 'Collection',
    }),
    width: '130px',
    className: 'hidden lg:table-cell',
    headerClassName: 'hidden lg:table-cell',
    cell: (row) =>
      row.collection?.name ? (
        <TruncText
          text={row.collection.name}
          className="text-[var(--color-muted-foreground)]"
        />
      ) : (
        <span className="text-[var(--color-muted-foreground)]">—</span>
      ),
  };

  // Where the style came from; anything but our own sampling is highlighted.
  const typeColumn: QueueColumn<DashboardStyleRow> = {
    key: 'type',
    header: t('dashboard.table.columns.type', { defaultValue: 'Type' }),
    width: '128px',
    cell: (row) => {
      const kind = sourceKind({ source: row.source, brandId: row.brand?.id });
      return (
        <Badge
          variant={kind === 'sampling' ? 'secondary' : 'stitch'}
          className="text-[10px]"
          title={row.brand?.name}
        >
          {sourceLabel(t, kind)}
        </Badge>
      );
    },
  };

  // Default grammar (All · Needs attention · Draft): IMG · Style/Name · Type ·
  // Collection · Colour · Status — same shared cells as every other tab.
  const defaultColumns: QueueColumn<DashboardStyleRow>[] = [
    imgColumn,
    styleNameColumn,
    typeColumn,
    collectionColumn,
    colourColumn,
    statusColumn,
    costColumn,
    actionsColumn,
  ];

  // Marketplace — pure per-channel STATUS. Each LIVE channel shows a "View now"
  // link to its public listing (or a plain Live badge if no URL). The go-live
  // ACTION is not here — it's the progressive row-action button. Taking a
  // channel offline lives in the Style workspace (captures a reason).
  const marketplaceColumn: QueueColumn<DashboardStyleRow> = {
    key: 'marketplace',
    header: t('dashboard.table.columns.marketplace', {
      defaultValue: 'Marketplace',
    }),
    width: '190px',
    cell: (row) => {
      // Each live channel as a brand chip (logo + name), with an external-link
      // icon when a public listing URL exists.
      const channelLabel = (channel: string) =>
        t(`dashboard.table.channels.${channel}` as const, {
          defaultValue: channel,
        });
      if (row.liveListings.length === 0) {
        return <span className="text-[var(--color-muted-foreground)]">—</span>;
      }
      return (
        <div className="flex flex-wrap items-center gap-2">
          {row.liveListings.map((listing) => {
            const label = channelLabel(listing.channel);
            const inner = (
              <>
                <ChannelLogo channel={listing.channel} />
                <span className="font-medium text-[var(--color-foreground)]">
                  {label}
                </span>
                {isHttpUrl(listing.url) && (
                  <ExternalLink
                    size={13}
                    className="text-[var(--color-primary)]"
                    aria-hidden
                  />
                )}
              </>
            );
            return isHttpUrl(listing.url) ? (
              <a
                key={listing.channel}
                href={listing.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1.5 text-[13px] hover:opacity-80"
                title={t('dashboard.table.viewNow', {
                  defaultValue: 'View now',
                })}
              >
                {inner}
              </a>
            ) : (
              <span
                key={listing.channel}
                className="inline-flex items-center gap-1.5 text-[13px]"
              >
                {inner}
              </span>
            );
          })}
        </div>
      );
    },
  };

  // Sampling tab — IMG · Style/Name · Collection · Colour · Stage (inline
  // editor) · Cost. Stage IS the status here (every row is
  // mid-sampling, so a lifecycle pill would say the same thing on every row);
  // the editable sub-stage is what matters, so no separate Status column.
  const samplingColumns: QueueColumn<DashboardStyleRow>[] = [
    imgColumn,
    styleNameColumn,
    typeColumn,
    collectionColumn,
    colourColumn,
    stageColumn,
    costColumn,
    actionsColumn,
  ];

  // Cataloguing tab — IMG · Style/Name · Type · Collection · Colour · Status ·
  // Cost. Status is the go-live ladder (Listings pending → Ready to publish).
  const cataloguingColumns: QueueColumn<DashboardStyleRow>[] = [
    imgColumn,
    styleNameColumn,
    typeColumn,
    collectionColumn,
    colourColumn,
    statusColumn,
    costColumn,
    actionsColumn,
  ];

  // Live tab — cataloguing's columns plus Marketplace, which lists the
  // live channels with their "View now" links.
  const liveColumns: QueueColumn<DashboardStyleRow>[] = [
    imgColumn,
    styleNameColumn,
    typeColumn,
    collectionColumn,
    colourColumn,
    statusColumn,
    marketplaceColumn,
    costColumn,
    actionsColumn,
  ];

  const reasonColumn: QueueColumn<DashboardStyleRow> = {
    key: 'reason',
    header: t('dashboard.table.columns.reason', { defaultValue: 'Reason' }),
    width: '220px',
    cell: (row) =>
      row.parkedReason ? (
        <TruncText text={row.parkedReason} />
      ) : (
        <span className="text-[var(--color-muted-foreground)]">—</span>
      ),
  };

  // On hold tab — Reason takes Status's place, which would read "On hold" on every row.
  const parkedColumns: QueueColumn<DashboardStyleRow>[] = [
    imgColumn,
    styleNameColumn,
    typeColumn,
    collectionColumn,
    colourColumn,
    reasonColumn,
    costColumn,
    actionsColumn,
  ];

  const columns =
    tab === 'cataloguing'
      ? cataloguingColumns
      : tab === 'live'
        ? liveColumns
        : tab === 'sampling'
          ? samplingColumns
          : tab === 'parked'
            ? parkedColumns
            : defaultColumns;
  const sumWidths = (cols: QueueColumn<DashboardStyleRow>[]) =>
    `calc(${cols.map((c) => c.width ?? '205px').join(' + ')})`;

  return (
    <div className="space-y-3">
      {/* One unified panel: tabs · search · table all share a
          single bordered card (the "Style tracking" treatment). */}
      <section className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-sm">
        {/* Tabs row — the QueueTabs' own bottom border is the divider. */}
        <div className="px-4 pt-3">
          <QueueTabs
            tabs={TABS.map((tk) => ({
              key: tk,
              label: t(`dashboard.table.tabs.${tk}` as const),
              count: tabCounts[tk],
            }))}
            active={tab}
            onSelect={selectTab}
          />
        </div>

        {/* Search · status filter row. */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <SearchInput
              className="w-full max-w-sm"
              value={searchText}
              onChange={setSearchText}
              placeholder={t('dashboard.table.searchPlaceholder')}
            />

            {/* Status chips sit beside the search box. Their options depend on
                the active tab, which is why the filter lives here and not in
                the page header's rail. */}
            {statusOptions.length > 1 && (
              <FilterChips
                ariaLabel={t('dashboard.table.columns.status', { defaultValue: 'Status' })}
                options={statusOptions.map((s2) => ({
                  value: s2,
                  label: t(`dashboard.table.statusFilter.${s2}` as const),
                }))}
                value={statuses}
                onToggle={(s2) =>
                  setStatuses(
                    statuses.includes(s2)
                      ? statuses.filter((x) => x !== s2)
                      : [...statuses, s2],
                  )
                }
                onClear={() => setStatuses([])}
                clearLabel={t('dashboard.table.statusFilter.clear', { defaultValue: 'Clear' })}
              />
            )}
            {tab === 'live' && (
              <FilterChips
                ariaLabel={t('dashboard.table.columns.type', { defaultValue: 'Type' })}
                options={DASHBOARD_FLOW_FILTERS.map((f) => ({
                  value: f,
                  label:
                    f === 'colour' || f === 'relive'
                      ? t(`dashboard.table.flowFilter.${f}` as const)
                      : sourceLabel(t, FLOW_SOURCE[f]),
                }))}
                value={flows}
                onToggle={(f) => setFlows(flows.includes(f) ? flows.filter((x) => x !== f) : [...flows, f])}
                onClear={() => setFlows([])}
                clearLabel={t('dashboard.table.statusFilter.clear', { defaultValue: 'Clear' })}
              />
            )}
          </div>
        </div>

        <StyleQueueTable<DashboardStyleRow>
          bare
          // The action column takes what's left, never less than 205px.
          minWidth={{
            base: sumWidths(columns.filter((c) => !c.className?.includes('lg:table-cell'))),
            lg: sumWidths(columns),
          }}
          columns={columns}
          rows={rows}
          getRowKey={(row) => row.id}
          loading={loading}
          error={error}
          loadingLabel={t('dashboard.table.loading')}
          emptyLabel={t('dashboard.table.empty')}
          errorLabel={t('dashboard.table.error')}
          onRowClick={openStyle}
          rowAccent={(row) => row.lifecycle === 'draft'}
        />

        <ScrollLoader
          hasMore={!loading && !refreshing && !error && !reachedEnd && offset < total}
          loading={loadingMore}
          failed={moreFailed}
          onLoad={loadMore}
        />

        {/* "View all" resets the date window to show every product. */}
        {onViewAll && (
          <div className="border-t border-[var(--color-border)] px-4 py-3">
            <button
              type="button"
              onClick={onViewAll}
              className="text-[13px] font-medium text-[var(--color-primary)] transition-colors hover:underline"
            >
              {t('dashboard.table.viewAll', { defaultValue: 'View all' })}
            </button>
          </div>
        )}
      </section>

      {/* Park — captures a reason for the audit log. */}
      <ParkDialog
        open={parkTarget !== null}
        busy={parkBusy}
        styleLabel={
          parkTarget ? formatStyleRef(parkTarget, t('admin.styles.draft')) : null
        }
        approved={parkTarget ? !['draft', 'in_sampling'].includes(parkTarget.lifecycle) : false}
        onClose={() => setParkTarget(null)}
        onConfirm={async (reason) => {
          if (!parkTarget) return;
          setParkBusy(true);
          try {
            await parkStyle(parkTarget.id, { reason });
            toast.show(t('dashboard.table.toast.parked'), 'success');
            setParkTarget(null);
            afterAction();
          } catch (e: unknown) {
            const m =
              (e as { response?: { data?: { message?: string | string[] } } })
                ?.response?.data?.message ??
              t('dashboard.table.toast.parkError');
            toast.show(Array.isArray(m) ? m.join(', ') : String(m), 'error');
          } finally {
            setParkBusy(false);
          }
        }}
      />

      {/* Add listings — the SAME channel+link dialog the workspace uses. Picks
          channels + URLs and records them as prepared listings (auto-live on
          EasyEcom done). */}
      <GoLiveDialog
        open={listTarget !== null}
        busy={listBusy}
        existing={
          [
            ...(listTarget?.liveListings ?? []),
            ...(listTarget?.preparedListings ?? []),
          ].map((l) => ({
            channel: l.channel,
            listingUrl: l.url,
          })) as StyleChannelListing[]
        }
        onClose={() => (listBusy ? undefined : setListTarget(null))}
        onConfirm={confirmListings}
      />

      {/* Approve sample (Approval #2) — the SAME verdict dialog the workspace
          uses. Records the verdict; only "approved" advances the lifecycle. */}
      <SampleApproveDialog
        open={sampleApproveTarget !== null}
        busy={sampleApproveBusy}
        costPrice={sampleApproveTarget?.costPrice ?? null}
        styleId={sampleApproveTarget?.id ?? null}
        image={sampleApproveTarget?.thumbnail ?? null}
        onClose={() =>
          sampleApproveBusy ? undefined : setSampleApproveTarget(null)
        }
        onConfirm={confirmSampleApprove}
      />
    </div>
  );
}
