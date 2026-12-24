import { apiClient } from './apiClient';

// Types co-located with the caller.

export type SalesBucket = 'sales' | 'fulfilment';
export type SalesFormat = 'currency' | 'number' | 'percent';
/** `snapshot` metrics (e.g. Total Design Live) show a single current value. */
export type SalesKind = 'flow' | 'ratio' | 'snapshot';

/** One metric row, measured over the picked range. `null` is "N/A" — distinct from a real 0. */
export interface SalesMetric {
  key: string;
  label: string;
  /** Plain-English "exactly what this means" — shown in the card's ⓘ tooltip. */
  description?: string;
  bucket: SalesBucket;
  format: SalesFormat;
  kind: SalesKind;
  /** False = no data source wired yet — the FE hides the card and lists it below. */
  available: boolean;
  value: number | null;
  /** Same number of days just before the range. */
  previous: number | null;
  /** Per-day values for the 7 days ending on the last uploaded day within the range, oldest → newest. */
  spark: number[];
  /** ISO date (YYYY-MM-DD) for each spark point, 1:1 with `spark`. */
  sparkDates: string[];
  /** Signed % change of `value` vs `previous`; null when there is nothing to compare. */
  trendPct: number | null;
  /** `value` as a % of the base named in `shareOf`. */
  sharePct?: number | null;
  shareOf?: string;
  /** Parts of `value`, shown on a line under it. */
  breakdown?: { label: string; value: number }[];
  /** Days the value actually covers, when narrower than the range asked for. */
  fromDay?: string;
  toDay?: string;
  /** ISO time of the EasyEcom pull the value reads, when the range reaches today. */
  asOf?: string;
}

export interface SalesBucketInfo {
  key: SalesBucket;
  label: string;
}

export interface SalesKpisResponse {
  buckets: SalesBucketInfo[];
  metrics: SalesMetric[];
  generatedAt: string;
  /** Range actually measured (YYYY-MM-DD, IST); `from` is pulled up to the first day with data. */
  from: string;
  to: string;
  /** True when the range holds imported sales data. */
  isLive: boolean;
  /** ISO timestamp of the upload that last rebuilt these days. */
  lastSyncedAt?: string | null;
  /** Last uploaded order day. */
  dataThrough?: string | null;
  /** True when an upload looks missed. */
  stale?: boolean;
  /** Earliest day (YYYY-MM-DD) that has Real/Virtual data. Older history is
   *  whole-account only, so a scoped view starts its range no earlier than this. */
  splitFrom?: string | null;
}

/** Real = shipped from the India warehouse, virtual = from China; an order with items from both counts in each. */
export type SalesInventoryView = 'all' | 'real' | 'virtual';

/** One marketplace, or all of them. */
export type SalesChannel = 'all' | 'myntra' | 'shopify' | 'snapmint' | 'wishlink' | 'flipkart';
export const SALES_CHANNELS: SalesChannel[] = ['all', 'myntra', 'shopify', 'snapmint', 'wishlink', 'flipkart'];

/** Display name; `all` reads "All channels". */
export function channelName(c: string): string {
  return c === 'all' ? 'All channels' : c[0].toUpperCase() + c.slice(1);
}

function rangeParams(
  from: string,
  to: string,
  inventory: SalesInventoryView = 'all',
  channel: SalesChannel = 'all',
): Record<string, string> {
  return {
    from,
    to,
    ...(inventory === 'all' ? {} : { inventory }),
    ...(channel === 'all' ? {} : { channel }),
  };
}

/** GET /api/sales-kpis — the bucketed dashboard metrics over [from, to]. */
export function getSalesKpis(
  from: string,
  to: string,
  inventory: SalesInventoryView = 'all',
  channel: SalesChannel = 'all',
): Promise<SalesKpisResponse> {
  return apiClient
    .get<SalesKpisResponse>('/api/sales-kpis', { params: rangeParams(from, to, inventory, channel) })
    .then((res) => res.data);
}

/** Who a cancellation blames. */
export type CancellationFault = 'ours' | 'customer' | 'platform' | 'unknown';

export interface CancellationSection {
  from: string;
  to: string;
  /** Orders with a line cancelled before dispatch. */
  cancelled: number;
  ours: number;
  notOurs: number;
  /** Cancelled because we did not pack or hand over in time; absent from an older API. */
  failedHandover?: { orders: number; notPacked: number; packed: number };
  slices: { key: string; label: string; fault: CancellationFault; orders: number }[];
  /** Per-reason counts can sum past `cancelled` — one order can be cancelled for two reasons. */
  reasons: { reason: string; fault: CancellationFault; orders: number }[];
}

/** GET /api/sales-kpis/cancellations — cancellations before dispatch of orders placed in [from, to]. */
export function getCancellations(
  from: string,
  to: string,
  inventory: SalesInventoryView = 'all',
  channel: SalesChannel = 'all',
): Promise<CancellationSection> {
  return apiClient
    .get<CancellationSection>('/api/sales-kpis/cancellations', { params: rangeParams(from, to, inventory, channel) })
    .then((res) => res.data);
}

/** Saves the Delayed card's orders at the end of `to` as a CSV. */
export async function downloadDelayedCsv(
  to: string,
  inventory: SalesInventoryView = 'all',
  channel: SalesChannel = 'all',
): Promise<void> {
  const res = await apiClient.get<Blob>('/api/sales-kpis/delayed.csv', {
    params: rangeParams(to, to, inventory, channel),
    responseType: 'blob',
  });
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = `delayed-${to}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** GET /api/sales-kpis/delayed — the Delayed card: orders not yet dispatched that missed their deadline at the end of `to`. */
export function getDelayed(
  from: string,
  to: string,
  inventory: SalesInventoryView = 'all',
  channel: SalesChannel = 'all',
): Promise<SalesMetric> {
  return apiClient
    .get<SalesMetric>('/api/sales-kpis/delayed', { params: rangeParams(from, to, inventory, channel) })
    .then((res) => res.data);
}

export interface TopStyle {
  styleKey: string;
  styleName: string | null;
  colour: string | null;
  units: number;
  revenue: number;
  /** GCS path or absolute URL; resolve with useSignedUrls. */
  imageUrl: string | null;
  myntraUrl: string | null;
  /** The style has a row on the Inventory Health page. */
  inInventoryHealth: boolean;
  /** Every size at zero stock = `out`, only some = `cut`. */
  stockout: 'out' | 'cut' | null;
}

/** One design: an ERP colour family, or a lone style. */
export interface TopItem {
  key: string;
  name: string | null;
  units: number;
  revenue: number;
  /** Colours that sold in the range, best first. */
  styles: TopStyle[];
}

export interface TopItems {
  from: string;
  to: string;
  items: TopItem[];
}

/** GET /api/sales-kpis/top-items — top 10 designs by revenue over [from, to]. */
export function getTopItems(
  from: string,
  to: string,
  inventory: SalesInventoryView = 'all',
  channel: SalesChannel = 'all',
): Promise<TopItems> {
  return apiClient
    .get<TopItems>('/api/sales-kpis/top-items', { params: rangeParams(from, to, inventory, channel) })
    .then((res) => res.data);
}

export interface SalesUploadResult {
  linesImported: number;
  /** Lines left as they were because an earlier upload came from a newer report. */
  linesKeptNewer: number;
  rowsSkipped: number;
  fromDay: string;
  toDay: string;
  daysRebuilt: number;
  /** Lines from a warehouse not mapped to Real or Virtual; they count under All only. */
  unmappedLines: number;
  unmappedWarehouses: string[];
}

/** POST /api/sales-kpis/upload — the dashboard is rebuilt before this resolves. */
export function uploadSalesCsv(csv: string): Promise<SalesUploadResult> {
  return apiClient
    .post<SalesUploadResult>('/api/sales-kpis/upload', csv, {
      headers: { 'Content-Type': 'text/csv' },
    })
    .then((res) => res.data);
}

/** POST /api/sales-kpis/refresh-all — refreshes Inventory Health from EasyEcom in the background. */
export function refreshAllEasyEcom(): Promise<{ syncing: boolean }> {
  return apiClient
    .post<{ syncing: boolean }>('/api/sales-kpis/refresh-all', {})
    .then((res) => res.data);
}

export interface ReturnsUploadResult {
  returnsImported: number;
  /** RTO rows and incomplete rows. */
  rowsSkipped: number;
  fromDay: string;
  toDay: string;
}

/** POST /api/sales-kpis/returns-upload — stores each Myntra customer return and its reason. */
export function uploadReturnsCsv(csv: string): Promise<ReturnsUploadResult> {
  return apiClient
    .post<ReturnsUploadResult>('/api/sales-kpis/returns-upload', csv, {
      headers: { 'Content-Type': 'text/csv' },
    })
    .then((res) => res.data);
}

/** Units by how they ended on Zilo: delivered, returned, or sent back before delivery (RTO). */
export interface OrrCounts {
  units: number;
  delivered: number;
  returned: number;
  rto: number;
}
export interface OrrRow extends OrrCounts {
  name: string;
}
export interface OrrSummary extends OrrCounts {
  configured: boolean;
  sheetUrl: string | null;
  /** When our copy was last refreshed from the sheet; null = never. */
  syncedAt: string | null;
  /** Why the last copy failed; null = it worked. */
  copyError: string | null;
  /** Units with a blank or unknown status. */
  noStatus: number;
  /** The order-date range shown. */
  from: string | null;
  to: string | null;
  /** Last order date in the copy. */
  dataThrough: string | null;
  orders: number;
  grossValue: number;
  deliveredValue: number;
  lostValue: number;
  daily: (OrrCounts & { date: string })[];
  /** The cards, in Sales KPIs' shape. */
  metrics: SalesMetric[];
  byArticleType: OrrRow[];
  byDarkstore: OrrRow[];
  topReturned: OrrRow[];
}

/** Copies Zilo's sheet now; resolves once the copy is saved. */
export function refreshOrr(): Promise<void> {
  return apiClient.post('/api/sales-kpis/orr/refresh').then(() => undefined);
}

/** Zilo's sales by order date, from the server's daily copy. No range = the last day with orders. */
export function getOrr(from?: string, to?: string): Promise<OrrSummary> {
  return apiClient
    .get<OrrSummary>('/api/sales-kpis/orr', { params: from && to ? { from, to } : {} })
    .then((res) => res.data);
}
