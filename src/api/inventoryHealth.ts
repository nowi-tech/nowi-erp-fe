import { apiClient } from './apiClient';
import type { SalesChannel } from './salesKpis';

// Types co-located with the caller (same convention as salesKpis.ts).

/** 4 tiers only. `needsAction` = styles that are out OR critical (never a sum:
 *  one style with both an out and a critical size would be counted twice). */
export type Urgency = 'out' | 'critical' | 'watch' | 'healthy';

/** Sales-recency lens (NOW-anchored): `dead` = stocked but no sale in 60d;
 *  `slow` = stocked, idle 30d but sold within 60d; `active` = sold within 30d. */
export type Aging = 'active' | 'slow' | 'dead';

/** Every list lens the server accepts: urgency tiers + aging + new arrivals.
 *  `out` = every size gone; `cut` = only some (a broken size ladder). */
export type FilterKey =
  | 'all' | 'out' | 'cut' | 'critical' | 'watch' | 'slow' | 'dead' | 'new' | 'disabled' | 'paused' | 'best';

/** One channel's units and revenue over the window, and units over the same-length window before it. */
export interface ChannelSales {
  units: number;
  revenue: number;
  prevUnits: number;
}

/** One size row (per SKU). */
export interface InventorySize {
  size: string;
  sku: string;
  urgency: Urgency;
  /** Sales-recency lens — drives the slow/dead tabs + pill. */
  aging: Aging;
  /** Days of cover left at the current DRR; null when DRR is 0/unknown. */
  coverDays: number | null;
  /** Daily run rate — units sold per day. */
  drr: number;
  /** 'low' = too little sales history to trust the DRR/cover. */
  confidence: 'high' | 'low';
  currentStock: number;
  /** Units already committed to open production batches (planning + on the floor)
   *  for this size. Folded into `available` server-side, so cover/make already
   *  account for it. */
  pipelineQty: number;
  /** Suggested units to make to restore healthy cover. */
  makeQty: number;
  /** Unmet demand per day once below target cover (units/day) — "stock at risk
   *  per day". No rupees. */
  atRiskUnitsPerDay: number;
  /** Raw daily units over the response window (aligned to response `trendDates`).
   *  Drives the per-size interactive trend sparkline. */
  trend: number[];
  returns?: ReturnCounts;
}

/** Myntra delivered vs customer-returned units over the window; null rate = nothing delivered. */
export interface ReturnCounts {
  delivered: number;
  returned: number;
  returnRate: number | null;
}

export interface StyleRemark {
  id: number;
  body: string;
  author: string;
  createdAt: string;
}

/** Production's Suggested list only. */
export interface StyleFabric {
  fabricColourId: number;
  fabricName: string;
  colourName: string;
  unit: string | null;
  /** Metres; null when no past lot shows a rate. */
  perPiece: number | null;
  /** Metres for the whole suggested run. */
  estimate: number | null;
  /** Pieces of the run the free fabric is enough for. */
  covers: number | null;
  /** Null when the need isn't known. */
  check: {
    state: 'enough' | 'low' | 'short';
    needed: number;
    stock: number;
    free: number;
    onOrder: number;
    nextExpectedDate: string | null;
  } | null;
}

/** A style group — an expandable parent row (summary) over its at-risk `sizes`. */
export interface InventoryStyle {
  /** The card's identity: the base code, or an older version's own code (`X(0)` for the original). */
  styleKey: string;
  /** The code of the version on show — `NOWIWTP1178(1)` under base `NOWIWTP1178`. */
  displayKey: string;
  name: string | null;
  /** EasyEcom's category text for the listing. */
  category: string | null;
  /** Signed URL or GCS object path or null (shown on each size child row). */
  imageUrl: string | null;
  linkedStyleId: number | null;
  /** Canonical ERP Style # (NOWI-…) when linked to the catalog, else null.
   *  The human identity shown in Sampling — prefer it over the EasyEcom key. */
  erpStyleId: string | null;
  /** Real ERP listing URLs — one clickable channel chip each (usually empty). */
  marketplaceLinks: { channel: string; url: string }[];
  /** Most-urgent tier across its sizes. */
  worstUrgency: Urgency;
  /** How the STYLE is short: every size gone = `out`, only some = `cut`, none =
   *  null. The parent pill reads THIS — one empty size used to make a
   *  still-sellable style announce "Out of stock". */
  stockout: 'out' | 'cut' | null;
  /** Units in open production across the style's sizes — a fact about the STYLE,
   *  so it does not move when a lens trims which size rows are listed. */
  pipelineTotal: number;
  /** A lot for this style is in Planning — the "Added to pipeline" chip. */
  inPlanning: boolean;
  /** Suggested units to make across its sizes. */
  makeTotal: number;
  /** Ordered money over the active window (the date picker's range, else the
   *  trailing 30 days) — from the Myntra upload + EasyEcom channel lines.
   *  Cancelled lines earn no revenue but still count toward `cancelRate`. */
  revenue: number;
  soldItems: number;
  cancelledItems: number;
  /** Cancelled share of everything ordered, 1dp. Null when nothing was ordered
   *  in the window — not the same as a clean 0%. */
  cancelRate: number | null;
  /** Manually marked discontinued — still shown, but forced to the bottom. */
  discontinued: boolean;
  /** An admin paused tracking it: off every tab but Paused and out of every count. */
  paused: boolean;
  /** An older version of a style that has a newer one. Search-only, counted nowhere. */
  superseded: boolean;
  /** Linked ERP style went live within the last 7 days — drives the new-arrivals
   *  tab + badge. False when the style isn't linked to the ERP catalog. */
  isNew: boolean;
  sizes: InventorySize[];
  returns?: ReturnCounts;
  /** Suggested only: null = no fabric on record for the style. */
  fabric?: StyleFabric | null;
  latestRemark?: StyleRemark | null;
  /** Units and revenue per channel; cancelled lines left out. */
  channels?: Record<string, ChannelSales>;
  /** The chosen channel's sales (every channel summed under All). */
  sales?: ChannelSales;
  /** Place on the chosen channel's bestseller list; null = not on it. */
  bestsellerRank?: number | null;
  /** Place on each channel's bestseller list. */
  bestsellerRanks?: Record<string, number>;
}

export interface InventoryKpis {
  unitsToMake: number;
  needsAction: number;
  /** Every size gone — nothing of the style is sellable. */
  outOfStock: number;
  /** Some sizes gone, some still sellable. */
  cutSize: number;
  critical: number;
  watch: number;
  healthy: number;
  /** Aging-lens counts (per-SKU, like the urgency chips). */
  slow: number;
  dead: number;
  /** Recently-live styles (per-style). */
  newArrivals: number;
  /** Manually disabled styles. Off every other tab including All styles, so the
   *  Disabled tab is the only way back to one. */
  disabled: number;
  /** Styles an admin paused tracking for. */
  paused: number;
  totalStyles: number;
  totalSkus: number;
  /** The chosen channel's units over the window and the window before it. */
  unitsSold?: number;
  prevUnitsSold?: number;
  /** Styles on the chosen channel's bestseller list(s). */
  bestsellers?: number;
}

export interface InventoryHealthResponse {
  /** ISO timestamp of the last sync, or null if never synced. */
  syncedAt: string | null;
  /** True while a background refresh is still running. Poll until false. */
  syncing: boolean;
  /** True when the last successful sync is older than a nightly cycle (~26h). */
  stale: boolean;
  kpis: InventoryKpis;
  /** Style count AFTER filter+search, BEFORE the page slice (drives scroll). */
  total: number;
  /** Day keys (YYYY-MM-DD) the per-size `trend` arrays align to. */
  trendDates: string[];
  /** Distinct style categories across the full set (sorted) — drives the category dropdown. */
  categories: string[];
  /** One page of style groups (server-side filtered/trimmed/sorted/sliced). */
  styles: InventoryStyle[];
  /** Bestseller sheet codes that match no style card. */
  bestsellerUnmatched?: string[];
}

/** Real/virtual inventory view: virtual = has China-warehouse stock. */
export type InventoryView = 'all' | 'real' | 'virtual';

export interface InventoryHealthParams {
  /** LOCAL YYYY-MM-DD window; both or neither. Omit for the precomputed view. */
  from?: string;
  to?: string;
  skip?: number;
  limit?: number;
  filter?: string;
  inventory?: InventoryView;
  search?: string;
  /** Exact style category (from the response `categories` list). Omit = all. */
  category?: string;
  sortKey?: string | null;
  sortDir?: 'asc' | 'desc';
  /** Production Suggested tab: hide styles that already have an open batch. */
  excludeInProduction?: boolean;
  /** A search also matches older versions, paused and disabled styles (within the lens). */
  includeHidden?: boolean;
  channel?: SalesChannel;
  /** A stock card narrowing the tab: out | cut | critical. */
  card?: string | null;
}

/** GET /api/inventory-health — one page of the per-size stockout forecast.
 *  The server filters/searches/sorts the full set and returns a page + total. */
export function getInventoryHealth(params: InventoryHealthParams = {}): Promise<InventoryHealthResponse> {
  const q: Record<string, string> = {};
  if (params.from) q.from = params.from;
  if (params.to) q.to = params.to;
  if (params.skip != null) q.skip = String(params.skip);
  if (params.limit != null) q.limit = String(params.limit);
  if (params.filter && params.filter !== 'all') q.filter = params.filter;
  if (params.card) q.card = params.card;
  if (params.inventory && params.inventory !== 'all') q.inventory = params.inventory;
  if (params.search) q.search = params.search;
  if (params.category) q.category = params.category;
  if (params.sortKey) q.sortKey = params.sortKey;
  if (params.sortDir) q.sortDir = params.sortDir;
  if (params.excludeInProduction) q.excludeInProduction = '1';
  if (params.includeHidden) q.includeHidden = '1';
  if (params.channel && params.channel !== 'all') q.channel = params.channel;
  return apiClient.get<InventoryHealthResponse>('/api/inventory-health', { params: q }).then((r) => r.data);
}

/** Mark / unmark products (by styleKey) discontinued — sinks them to the bottom. All or none. */
export function setStylesDiscontinued(styleKeys: string[], discontinued: boolean): Promise<void> {
  return apiClient.post('/api/inventory-health/discontinued/bulk', { styleKeys, discontinued }).then(() => undefined);
}

/** Pause / resume tracking products (by styleKey). All or none. */
export function setStylesPaused(styleKeys: string[], paused: boolean): Promise<void> {
  return apiClient.post('/api/inventory-health/paused/bulk', { styleKeys, paused }).then(() => undefined);
}

export interface StyleDetails {
  from: string;
  to: string;
  remarks: StyleRemark[];
  sizes: { size: string; ordered: number; cancelled: number; rto: number; delivered: number; returned: number; returnRate: number | null }[];
  reasons: { reason: string; group: 'fit' | 'looks' | 'quality' | 'other'; count: number }[];
  /** Returns in the uploaded Returns report for this style; reasons cover only these. */
  returnsReported: number;
  /** The linked ERP style; null when the card isn't linked. */
  erp: {
    id: number;
    styleId: string | null;
    costPrice: number | null;
    fabricName: string | null;
    primaryColour: string | null;
    sampleApprovedAt: string | null;
    wentLiveAt: string | null;
    family: { id: number; styleId: string | null; primaryColour: string | null; lifecycle: string }[];
  } | null;
}

/** GET /api/inventory-health/style-details — the side panel. */
export function getStyleDetails(
  styleKey: string,
  from: string,
  to: string,
  inventory: InventoryView,
  channel: SalesChannel = 'all',
): Promise<StyleDetails> {
  return apiClient
    .get<StyleDetails>('/api/inventory-health/style-details', {
      params: { styleKey, from: from || undefined, to: to || undefined, inventory, channel: channel === 'all' ? undefined : channel },
    })
    .then((r) => r.data);
}

/** POST /api/inventory-health/remarks — append-only. */
export function addStyleRemark(styleKey: string, body: string): Promise<StyleRemark> {
  return apiClient.post<StyleRemark>('/api/inventory-health/remarks', { styleKey, body }).then((r) => r.data);
}
