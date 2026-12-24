import { apiClient } from './apiClient';
import type { StyleLifecycle } from './types';

// Types co-located with the caller (same convention as inventoryHealth.ts).

/** Why the batch exists. Decides whether `suggestedQty` means anything, and
 *  whether the batch reconciles against the forecast at all. */
export type BatchOrigin = 'forecast' | 'style' | 'external';
export type ProductionType = 'low_moq' | 'bulk';

/**
 * Ordered production pipeline. A batch opens at `planning` (pre-floor staging)
 * and moves to `cutting` via `sendToProduction`. `completed` is reachable ONLY
 * through `completeBatch` (the sole place per-size produced quantities are
 * captured), and `cancelled` only through `cancelBatch`. Everything else is a
 * free move in either direction.
 */
export type BatchStatus =
  | 'planning'
  | 'cutting'
  | 'stitching'
  | 'finishing'
  | 'alteration'
  | 'on_hold'
  | 'completed'
  | 'dispatched'
  | 'cancelled';

/** One lot of a split family on the board. */
export interface FamilyLot {
  id: number;
  batchNo: string;
  status: BatchStatus;
  pieces: number;
  tailorName: string | null;
  isRoot: boolean;
}

/** Stepper order for display. `cancelled` is an off-ramp, not a step. */
export const BATCH_STAGE_ORDER: BatchStatus[] = [
  'cutting',
  'stitching',
  'finishing',
  'completed',
  'dispatched',
];

export interface BatchSizeLine {
  sku: string;
  size: string;
  qtyPlanned: number;
  /** Units recorded into each floor stage (the sum of that stage's entries).
   *  0 also means "nothing recorded" — lots that ran before the lot journey
   *  shipped have no history to show. */
  qtyCut: number;
  qtyStitched: number;
  /** Pieces CURRENTLY out for alteration — a signed balance the server keeps:
   *  +n when pieces are sent back, -n when they return or are scrapped. */
  qtyAltered: number;
  qtyFinished: number;
  /** Written off at alteration; these never reach finishing. */
  qtyScrapped: number;
  /** null = no forecast existed (style-origin), NOT "forecast said zero". */
  suggestedQty: number | null;
  qtyProduced: number | null;
  /** Units already shipped on challans; `qtyProduced - qtyDispatched` is what
   *  remains to dispatch. Always a number (0 when nothing shipped). */
  qtyDispatched: number;
}

/** Trims are set by hand on the Pipeline; null = nobody has said yet. */
export type TrimsStatus = 'available' | 'not_available' | 'ordered';

export interface ProductionBatch {
  id: number;
  batchNo: string;
  origin: BatchOrigin;
  status: BatchStatus;
  styleKey: string | null;
  styleId: number | null;
  /** Brand for an external batch; null = Nowi's own production. */
  brandId: number | null;
  brandName: string | null;
  externalSku: string | null;
  /** Colour master for an external batch; null on style/forecast batches. */
  colourId: number | null;
  trimsStatus: TrimsStatus | null;
  productionType: ProductionType;
  /** Relabel job: only finishing is ever recorded. */
  isRelabel: boolean;
  colourName: string | null;
  colourHex: string | null;
  /** Tailor the lot went to the floor with; their code is inside `batchNo`. */
  tailorId: number | null;
  tailorName: string | null;
  /** ERP Style # when linked, external SKU for an external batch, else the key. */
  styleRef: string | null;
  name: string | null;
  imageUrl: string | null;
  sizes: BatchSizeLine[];
  qtyPlanned: number;
  /** null on style/external batches — render "—", never 0. */
  qtySuggested: number | null;
  qtyProduced: number | null;
  statusChangedAt: string;
  /** Whole days sat in the current status — amber past 7. */
  daysInStatus: number;
  /** Entered Planning — the "Planning" timeline stamp. */
  startedAt: string;
  /** Entered the floor — null while still in Planning. */
  productionStartedAt: string | null;
  completedAt: string | null;
  dispatchedAt: string | null;
  createdBy: { id: number; name: string } | null;
  notes: string | null;
  shortfallReason: string | null;
  cancelReason: string | null;
  holdReason: string | null;
  heldAt: string | null;
  /** Where Resume puts a held lot back. */
  heldFromStatus: BatchStatus | null;
  /** "Stitched 0 → 20 · Stage Cutting → Stitching" — the last Update. */
  lastUpdateSummary: string | null;
  lastUpdatedAt: string | null;
  lastUpdatedBy: { id: number; name: string } | null;
  /** The lot this one was split from, when it is a sub-lot. */
  parentBatch: { id: number; batchNo: string } | null;
  /** Sub-lots split from this one (only a root lot has them). */
  subLots: { id: number; batchNo: string; status: BatchStatus }[];
  /** The whole split family, root first then sub-lots, this lot included; empty when never split. */
  family: FamilyLot[];
  /** Fabric this lot is cut from; null until a fabric plan is set. */
  fabric: BatchFabric | null;
}

/** Planning check: red (short) / yellow (low) / green (enough). */
export interface FabricPlanCheck {
  state: 'enough' | 'low' | 'short';
  needed: number;
  stock: number;
  /** Stock less what other planning lots hold. */
  free: number;
  onOrder: number;
  nextExpectedDate: string | null;
}

export interface BatchFabric {
  fabricColourId: number;
  fabricId: number;
  fabricName: string;
  fabricCode: string | null;
  colourName: string;
  colourHex: string | null;
  unit: string | null;
  needed: number;
  /** Estimated fabric for the whole lot, in the fabric's unit; null = not given. */
  fabricEstimate: number | null;
  /** Issued to the lot, net of returns (includes what cutting deducted). */
  issued: number;
  /** Confirmed as used at cutting. */
  used: number;
  check: FabricPlanCheck | null;
}

export interface StageKpi {
  units: number;
  lots: number;
  styles: number;
}

export interface ProductionKpis {
  /** Open lots by where they are now; a held lot counts under the stage it paused from. */
  pipeline: StageKpi;
  /** Cutting, stitching and alteration. */
  sewing: StageKpi;
  finishing: StageKpi;
  /** Distinct styles among the lots the Production tab lists; less than sewing + finishing when a style is in both. */
  styles: number;
  /** Planning lots whose fabric check says short. */
  fabricShortLots: number;
  /** Net pieces entered per stage, and lots touched, on work dates inside the date window. */
  entries: {
    cutting: number;
    stitching: number;
    finishing: number;
    lots: number;
    dispatched: number;
    finishedLots: number;
    finishedStyles: number;
    dispatchedLots: number;
    dispatchedStyles: number;
  };
  /** Row count per board tab — the chips on the tab strip. */
  tabCounts: {
    planning: number;
    in_production: number;
    completed: number;
    parked: number;
  };
}

export interface ListBatchesResponse {
  rows: ProductionBatch[];
  total: number;
  /** First page only (`skip` 0). */
  kpis?: ProductionKpis;
}

/** Board tabs. `to_start` (Suggested) is served by GET /inventory-health — no
 *  batch rows yet. `dispatched` has no tab (that system ships later). */
export type ProductionTab = 'planning' | 'in_production' | 'completed';

export interface ListBatchesParams {
  tab?: ProductionTab;
  status?: BatchStatus;
  productionType?: ProductionType;
  /** `own` = Nowi's own batches (no brand) · a brand id as a string = that label. */
  brand?: string;
  search?: string;
  /** With `search` on the in_production tab, also match completed lots. */
  includeCompleted?: boolean;
  /** Inclusive `startedAt` window, local `YYYY-MM-DD` (interpreted IST server-side). */
  from?: string;
  to?: string;
  skip?: number;
  take?: number;
}

export function getBatches(params: ListBatchesParams = {}): Promise<ListBatchesResponse> {
  const q: Record<string, string> = {};
  if (params.tab) q.tab = params.tab;
  if (params.status) q.status = params.status;
  if (params.productionType) q.productionType = params.productionType;
  if (params.brand) q.brand = params.brand;
  if (params.search) q.search = params.search;
  if (params.includeCompleted) q.includeCompleted = '1';
  if (params.from) q.from = params.from;
  if (params.to) q.to = params.to;
  if (params.skip != null) q.skip = String(params.skip);
  if (params.take != null) q.take = String(params.take);
  return apiClient.get<ListBatchesResponse>('/api/production/batches', { params: q }).then((r) => r.data);
}

/**
 * One selectable style in the production picker, sourced from the EasyEcom
 * catalog rather than the ERP styles table — anything Nowi sells is producible.
 * `linkedStyleId` is null for the many styles that were listed and sold without
 * ever passing through the ERP design pipeline.
 */
export interface CatalogStyle {
  /** Base EasyEcom style key — versions `(N)` already collapsed by the BE. */
  styleKey: string;
  name: string | null;
  imageUrl: string | null;
  sizes: { sku: string; size: string; inFlightQty: number }[];
  linkedStyleId: number | null;
  erpStyleId: string | null;
  lifecycle: StyleLifecycle | null;
  alreadyInProduction: boolean;
}

/** Server-side search over the EasyEcom catalog. Replaces the old
 *  load-one-page-and-filter-in-the-browser picker — the catalog is past that. */
export function searchCatalog(q: string, take = 30): Promise<{ rows: CatalogStyle[]; total: number }> {
  return apiClient
    .get<{ rows: CatalogStyle[]; total: number }>('/api/production/catalog', {
      params: { q: q || undefined, take },
    })
    .then((r) => r.data);
}

export interface StyleSizes {
  styleId: number;
  styleRef: string | null;
  name: string | null;
  imageUrl: string | null;
  /** `inFlightQty` = units already committed for this size across the style's
   *  open batches — drives the "already in production" confirm on intake. */
  sizes: { sku: string; size: string; inFlightQty: number }[];
  /** True when any size is already in flight — show the confirm dialog. */
  alreadyInProduction: boolean;
}

/** Seeds the start dialog when production is started for an existing Nowi style
 *  (dashboard live tab / intake search). Also reports what's already in flight. */
export function getStyleSizes(styleId: number): Promise<StyleSizes> {
  return apiClient.get<StyleSizes>(`/api/production/style-sizes/${styleId}`).then((r) => r.data);
}

export interface CreateBatchItem {
  sku: string;
  size: string;
  qtyPlanned: number;
  /** OMIT on a style/external batch — absent means "no forecast existed". */
  suggestedQty?: number;
}

export interface CreateBatchBody {
  origin: BatchOrigin;
  styleKey?: string;
  styleId?: number;
  /** Required on an external batch; omitted for Nowi's own. */
  brandId?: number;
  /** Required on an external batch (free-text SKU, no Sku row). */
  externalSku?: string;
  /** Colour master FK — REQUIRED on an external (brand) batch. */
  colourId?: number;
  /** Uploaded image (GCS object path) — required on an external batch. */
  imagePath?: string;
  /** Asked when starting from a Nowi style; BE stores `bulk` when absent. */
  productionType?: ProductionType;
  /** Skip Planning and open on the floor (cutting); stamps both timestamps. */
  directToProduction?: boolean;
  /** With directToProduction: opens straight into finishing as a relabel lot — no tailor, no fabric. */
  relabel?: boolean;
  /** Tailor for a lot opening straight on the floor — their short code becomes
   *  the lot number suffix. Ignored when the lot lands in Planning. */
  tailorId?: number;
  /** Fabric colour the lot is cut from — required to send straight to the floor. */
  fabricColourId?: number;
  /** Fabric used for a lot opening on the floor; comes off stock. */
  fabricUsed?: number;
  notes?: string;
  items: CreateBatchItem[];
}

export function createBatch(body: CreateBatchBody): Promise<ProductionBatch> {
  return apiClient.post<ProductionBatch>('/api/production/batches', body).then((r) => r.data);
}

/** Edit a lot's plan and remark. `items` replaces the size lines wholesale. */
export function updateBatch(
  id: number,
  body: {
    items?: CreateBatchItem[];
    notes?: string;
    /** Brand-lot identity — Pipeline brand lots only. */
    brandId?: number;
    colourId?: number;
    externalSku?: string;
    imagePath?: string;
    /** The stage and plan the dialog opened with; a mismatch is refused (409). */
    expectedStatus?: BatchStatus;
    expected?: { sku: string; qtyPlanned: number }[];
  },
): Promise<ProductionBatch> {
  return apiClient.patch<ProductionBatch>(`/api/production/batches/${id}`, body).then((r) => r.data);
}

/** Per-size line for a stage move: how many pieces reached that stage. It does
 *  NOT touch the plan — planned is fixed when the lot is created. */
export interface StageQtyItem {
  sku: string;
  qty: number;
}

/** Start options beyond the quantities. A relabel start takes no tailor and no fabric. */
export type SendExtra = { tailorId?: number; fabricUsed?: number; relabel?: boolean };

/** Planning → floor. Records what went into cutting and names the tailor, whose
 *  short code turns lot `1001` into `1001-RAJ`; a relabel goes straight into finishing. */
export function sendToProduction(
  id: number,
  items: StageQtyItem[],
  extra?: SendExtra,
): Promise<ProductionBatch> {
  return apiClient
    .post<ProductionBatch>(`/api/production/batches/${id}/actions/send-to-production`, {
      items,
      ...(extra?.tailorId != null ? { tailorId: extra.tailorId } : {}),
      ...(extra?.fabricUsed != null ? { fabricUsed: extra.fabricUsed } : {}),
      ...(extra?.relabel ? { relabel: true } : {}),
    })
    .then((r) => r.data);
}

/** Set (or clear, with null) whether a lot's trims are in. Pipeline only. */
export function setTrimsStatus(id: number, trimsStatus: TrimsStatus | null): Promise<ProductionBatch> {
  return apiClient
    .patch<ProductionBatch>(`/api/production/batches/${id}/trims-status`, { trimsStatus })
    .then((r) => r.data);
}

/** Set a lot's fabric colour and whole-lot fabric estimate. */
export function setFabricPlan(
  id: number,
  body: {
    fabricColourId?: number | null;
    fabricEstimate?: number | null;
  },
): Promise<ProductionBatch> {
  return apiClient
    .patch<ProductionBatch>(`/api/production/batches/${id}/fabric-plan`, body)
    .then((r) => r.data);
}

/** Prefill for a lot's fabric plan — the last lot of the same style. */
export function getFabricDefaults(params: {
  styleId?: number | null;
  styleKey?: string | null;
}): Promise<{ fabricColourId: number | null; fabricPerPiece: number | null }> {
  const q: Record<string, string> = {};
  if (params.styleId) q.styleId = String(params.styleId);
  if (params.styleKey) q.styleKey = params.styleKey;
  return apiClient.get('/api/production/fabric-defaults', { params: q }).then((r) => r.data);
}

/** Sets a Sales & Stock product's fabric by hand; a lot that records fabric still takes over. */
export function setFabricMap(body: { styleKey: string; fabricColourId: number; perPiece: number }): Promise<{ ok: boolean }> {
  return apiClient.put<{ ok: boolean }>('/api/production/fabric-map', body).then((r) => r.data);
}

/** Switch a Nowi-style lot between Low MOQ and Bulk. */
export function setProductionType(id: number, productionType: ProductionType): Promise<ProductionBatch> {
  return apiClient
    .patch<ProductionBatch>(`/api/production/batches/${id}/production-type`, { productionType })
    .then((r) => r.data);
}

/** Replace a brand (external) lot's own image. */
export function setBatchImage(id: number, imagePath: string): Promise<ProductionBatch> {
  return apiClient
    .patch<ProductionBatch>(`/api/production/batches/${id}/image`, { imagePath })
    .then((r) => r.data);
}

/** A corrected TOTAL per stage for one size. Omit a stage to leave it alone. */
export interface CorrectStageQtyItem {
  sku: string;
  cutting?: number;
  stitching?: number;
  finishing?: number;
  /** Pieces OUT for alteration. A balance, not a running total — returns and
   *  scraps have already netted themselves off it. */
  alteration?: number;
  scrapped?: number;
}

/** Everything the Update dialog changes. Omit a field to leave it alone. */
export interface UpdateLotBody {
  /** Full set of size lines — replaces the plan. */
  items?: CreateBatchItem[];
  /** TOTAL each stage should read, for the sizes that changed. */
  stages?: CorrectStageQtyItem[];
  /** A stage, or `on_hold`. Leaving `on_hold` resumes the lot. */
  status?: BatchStatus;
  holdReason?: string;
  /** Remark; empty string clears it. */
  notes?: string;
  /** `YYYY-MM-DD` the stage entries count on; the server defaults to today. */
  workDate?: string;
  /** The figures and stage the dialog opened with; a mismatch is refused (409). */
  expected?: (CorrectStageQtyItem & { qtyPlanned?: number })[];
  expectedStatus?: BatchStatus;
  /** Fabric confirmed as used for the pieces this save adds to cutting. */
  fabricUsed?: number;
}

/** One save for the whole dialog — the server applies it all or none of it. */
export function updateLot(id: number, body: UpdateLotBody): Promise<ProductionBatch> {
  return apiClient
    .post<ProductionBatch>(`/api/production/batches/${id}/actions/update`, body)
    .then((r) => r.data);
}

export function completeBatch(
  id: number,
  /** `qtyToSubLot`: unfinished pieces moving to the sub-lot; the rest are written off. */
  items: { sku: string; qtyProduced: number; qtyToSubLot?: number }[],
  shortfallReason?: string,
): Promise<ProductionBatch> {
  return apiClient
    .post<ProductionBatch>(`/api/production/batches/${id}/actions/complete`, { items, shortfallReason })
    .then((r) => r.data);
}

/** One recording on a lot's timeline — "300 M cut on Tuesday by Asha". */
export interface LotTimelineEntry {
  id: number;
  sku: string;
  size: string;
  stage: 'cutting' | 'stitching' | 'alteration' | 'finishing' | 'scrapped';
  qty: number;
  note: string | null;
  recordedAt: string;
  /** `YYYY-MM-DD` the pieces were made; can differ from the day it was typed. */
  workDate: string;
  recordedBy: { id: number; name: string } | null;
}

export interface LotDetail extends ProductionBatch {
  timeline: LotTimelineEntry[];
}

/** The lot page's payload: the batch plus every stage entry, oldest first. */
export function getLot(id: number): Promise<LotDetail> {
  return apiClient.get<LotDetail>(`/api/production/lots/${id}`).then((r) => r.data);
}

/** Drop a style from the production queue (Parked tab). */
export function parkStyle(styleKey: string): Promise<void> {
  return apiClient.post(`/api/production/parked/${encodeURIComponent(styleKey)}`).then(() => undefined);
}

/** Restore a parked style to the queue. */
export function unparkStyle(styleKey: string): Promise<void> {
  return apiClient.delete(`/api/production/parked/${encodeURIComponent(styleKey)}`).then(() => undefined);
}

export function cancelBatch(id: number, reason: string): Promise<ProductionBatch> {
  return apiClient
    .post<ProductionBatch>(`/api/production/batches/${id}/actions/cancel`, { reason })
    .then((r) => r.data);
}
