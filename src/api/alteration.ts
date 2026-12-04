import { apiClient } from './apiClient';
import type { CreateBatchBody } from './production';
import type { DispatchStatus, ProductionDispatch } from './productionDispatch';

export type AlterationStatus =
  | 'received'
  | 'sent'
  | 'awaiting_qc'
  | 'split'
  | 'in_alteration'
  | 'on_hold'
  | 'completed'
  | 'cancelled';
export type HandoverStatus = 'sent' | 'accepted' | 'cancelled';
export type AlterationSource = 'customer_return' | 'rto' | 'warehouse' | 'production' | 'other';
export type AlterationChannel = 'myntra' | 'flipkart' | 'shopify' | 'wishlink';

export const ALTERATION_SOURCES: AlterationSource[] = [
  'customer_return',
  'rto',
  'warehouse',
  'production',
  'other',
];
export const ALTERATION_CHANNELS: AlterationChannel[] = ['myntra', 'flipkart', 'shopify', 'wishlink'];
/** Sources that come back through a marketplace — the only ones offered a channel. */
export const CHANNEL_SOURCES: AlterationSource[] = ['customer_return', 'rto'];

export interface AlterationEntry {
  id: number;
  entryNo: string;
  status: AlterationStatus;
  /** Set on a sub-lot. */
  parent: { id: number; entryNo: string } | null;
  handover: { id: number; handoverNo: string; status: HandoverStatus; acceptedAt: string | null } | null;
  /** Every sub-lot, finished ones included; empty until QC. */
  subLots: AlterationEntry[];
  source: AlterationSource;
  channel: AlterationChannel | null;
  sourceRef: string | null;
  styleKey: string | null;
  styleId: number | null;
  brandName: string | null;
  externalSku: string | null;
  colourName: string | null;
  colourHex: string | null;
  styleRef: string | null;
  name: string | null;
  imageUrl: string | null;
  sizes: {
    sku: string;
    size: string;
    qtyIn: number;
    /** null until QC. */
    qtyGood: number | null;
    /** With the tailor; null before QC and once completed. */
    qtyToTailor: number | null;
    qtyOut: number | null;
    qtyScrapped: number | null;
    qtyDispatched: number;
    qtyToDispatch: number;
  }[];
  qtyIn: number;
  qtyGood: number | null;
  qtyOut: number | null;
  qtyScrapped: number | null;
  qtyToDispatch: number;
  challans: { id: number; challanNo: string; status: DispatchStatus; qty: number }[];
  /** Why pieces were scrapped or missing at completion. */
  closeReason: string | null;
  receivedAt: string;
  sentAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createdBy: { id: number; name: string } | null;
  tailorId: number | null;
  tailorName: string | null;
  holdReason: string | null;
  heldAt: string | null;
  /** Where Resume puts it back; set only while on hold. */
  heldFromStatus: AlterationStatus | null;
}

export interface ListAlterationResponse {
  rows: AlterationEntry[];
  total: number;
  counts: Record<AlterationStatus, number>;
}

export interface AlterationSourceFields {
  source: AlterationSource;
  channel?: AlterationChannel;
  sourceRef?: string;
}

export function listAlteration(params: {
  /** qc: only returns production accepted, each with its sub-lots. */
  view?: 'intake' | 'qc';
  status?: AlterationStatus;
  source?: AlterationSource;
  channel?: AlterationChannel;
  search?: string;
  skip?: number;
  take?: number;
}): Promise<ListAlterationResponse> {
  return apiClient.get<ListAlterationResponse>('/api/alteration', { params }).then((r) => r.data);
}

/** Takes the production intake's body as-is: same identity fields, qtyPlanned → qtyIn. */
export function createAlteration(
  intake: CreateBatchBody,
  source: AlterationSourceFields,
): Promise<AlterationEntry> {
  return apiClient
    .post<AlterationEntry>('/api/alteration', {
      ...source,
      styleKey: intake.styleKey,
      styleId: intake.styleId,
      brandId: intake.brandId,
      externalSku: intake.externalSku,
      colourId: intake.colourId,
      items: intake.items.map((i) => ({ sku: i.sku, size: i.size, qtyIn: i.qtyPlanned })),
    })
    .then((r) => r.data);
}

export interface QcLine {
  sku: string;
  qtyGood: number;
  qtyAlteration: number;
  qtyScrapped: number;
}

export function qcAlteration(
  id: number,
  body: { items: QcLine[]; tailorId?: number; reason?: string },
): Promise<AlterationEntry> {
  return apiClient.post<AlterationEntry>(`/api/alteration/${id}/qc`, body).then((r) => r.data);
}

export function dispatchReturn(
  id: number,
  body: { destWarehouseId: number; items: { sku: string; qty: number }[]; notes?: string },
): Promise<ProductionDispatch> {
  return apiClient.post<ProductionDispatch>(`/api/alteration/${id}/dispatch`, body).then((r) => r.data);
}

export function holdAlteration(id: number, holdReason: string): Promise<AlterationEntry> {
  return apiClient
    .post<AlterationEntry>(`/api/alteration/${id}/hold`, { holdReason })
    .then((r) => r.data);
}

export function resumeAlteration(id: number): Promise<AlterationEntry> {
  return apiClient.post<AlterationEntry>(`/api/alteration/${id}/resume`).then((r) => r.data);
}

export function completeAlteration(
  id: number,
  items: { sku: string; qtyOut: number; qtyScrapped: number }[],
  reason?: string,
): Promise<AlterationEntry> {
  return apiClient
    .post<AlterationEntry>(`/api/alteration/${id}/complete`, { items, reason })
    .then((r) => r.data);
}

export function cancelAlteration(id: number): Promise<AlterationEntry> {
  return apiClient.post<AlterationEntry>(`/api/alteration/${id}/cancel`).then((r) => r.data);
}

export interface ReturnHandover {
  id: number;
  handoverNo: string;
  status: HandoverStatus;
  notes: string | null;
  createdAt: string;
  createdBy: { id: number; name: string };
  acceptedAt: string | null;
  acceptedBy: { id: number; name: string } | null;
  entries: {
    id: number;
    entryNo: string;
    styleRef: string | null;
    brandName: string | null;
    qty: number;
    sizes: { sku: string; size: string; qty: number }[];
  }[];
  qty: number;
}

export function listHandovers(status?: HandoverStatus): Promise<ReturnHandover[]> {
  return apiClient.get<ReturnHandover[]>('/api/alteration/handovers', { params: { status } }).then((r) => r.data);
}

export function getHandover(id: number): Promise<ReturnHandover> {
  return apiClient.get<ReturnHandover>(`/api/alteration/handovers/${id}`).then((r) => r.data);
}

export function createHandover(body: { entryIds: number[]; notes?: string }): Promise<ReturnHandover> {
  return apiClient.post<ReturnHandover>('/api/alteration/handovers', body).then((r) => r.data);
}

export function acceptHandover(id: number): Promise<ReturnHandover> {
  return apiClient.post<ReturnHandover>(`/api/alteration/handovers/${id}/accept`).then((r) => r.data);
}

export function cancelHandover(id: number): Promise<ReturnHandover> {
  return apiClient.post<ReturnHandover>(`/api/alteration/handovers/${id}/cancel`).then((r) => r.data);
}

export interface AlterationTimelineEntry {
  id: number;
  at: string;
  by: string | null;
  /** null on the create step. */
  from: AlterationStatus | null;
  to: AlterationStatus;
  holdReason: string | null;
  qtyGood: number | null;
  qtyAlteration: number | null;
  qtyOut: number | null;
  qtyScrapped: number | null;
  reason: string | null;
  /** On the handover steps. */
  handoverNo: string | null;
  /** On a sub-lot's first step: the return QC split it from. */
  parentEntryNo: string | null;
}

export function getAlteration(
  id: number,
): Promise<{ entry: AlterationEntry; timeline: AlterationTimelineEntry[] }> {
  return apiClient.get(`/api/alteration/${id}`).then((r) => r.data);
}
