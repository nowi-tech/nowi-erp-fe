// Purchase orders (`/api/purchase-orders`) — a brand's PO to a factory deployment.
import { apiClient } from './apiClient';
import type { CreateBatchBody } from './production';

export type PoLineState = 'not_started' | 'in_pipeline' | 'in_production' | 'done';

export interface PurchaseOrderLine {
  id: number;
  lineNo: number;
  description: string;
  hsn: string | null;
  qty: number;
  rate: number | null;
  amount: number | null;
  style: { id: number; styleId: string | null; workingName: string | null; referenceImage: string | null; lifecycle: string };
  batches: { id: number; batchNo: string; status: string }[];
  progress: { planned: number; made: number; dispatched: number; state: PoLineState };
}

export interface PurchaseOrder {
  id: number;
  brand: { id: number; name: string };
  poNumber: string;
  poDate: string | null;
  deliveryDate: string | null;
  paymentTerms: string | null;
  gstPercent: number;
  filePath: string | null;
  /** Signed link to the uploaded PO; only on a single-PO read. */
  fileUrl?: string | null;
  status: 'open' | 'closed' | 'cancelled';
  notes: string | null;
  lines: PurchaseOrderLine[];
  totals: { pieces: number; amount: number; gst: number; total: number; dispatched: number };
}

export interface PurchaseOrderInput {
  brandId: number;
  poNumber: string;
  poDate?: string;
  deliveryDate?: string;
  paymentTerms?: string;
  gstPercent?: number;
  filePath?: string;
  lines: {
    description: string;
    hsn?: string;
    qty: number;
    rate?: number;
    styleId?: number;
    categoryId?: number;
    gender?: string;
    styleCode?: string;
  }[];
}

/** What the AI read off an uploaded PO; nothing is saved yet. */
export interface PurchaseOrderDraft {
  filePath: string;
  brandId: number | null;
  brandName: string | null;
  poNumber: string | null;
  poDate: string | null;
  deliveryDate: string | null;
  paymentTerms: string | null;
  gstPercent: number | null;
  lines: {
    description: string;
    hsn: string | null;
    qty: number | null;
    rate: number | null;
    categoryId: number | null;
    gender: string | null;
  }[];
}

export const readPurchaseOrder = (objectPath: string) =>
  apiClient.post<PurchaseOrderDraft>('/api/purchase-orders/read', { objectPath }).then((r) => r.data);

export const listPurchaseOrders = (params: { search?: string; skip?: number; take?: number }) =>
  apiClient
    .get<{ rows: PurchaseOrder[]; total: number }>('/api/purchase-orders', { params })
    .then((r) => r.data);

export const getPurchaseOrder = (id: number) =>
  apiClient.get<PurchaseOrder>(`/api/purchase-orders/${id}`).then((r) => r.data);

export const createPurchaseOrder = (body: PurchaseOrderInput) =>
  apiClient.post<PurchaseOrder>('/api/purchase-orders', body).then((r) => r.data);

/** One entry per lot; all are created or none. */
export const startPoLine = (lineId: number, batches: CreateBatchBody[]) =>
  apiClient
    .post<PurchaseOrder>(`/api/purchase-orders/lines/${lineId}/batches`, { batches })
    .then((r) => r.data);

export const inr = (n: number) =>
  `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
