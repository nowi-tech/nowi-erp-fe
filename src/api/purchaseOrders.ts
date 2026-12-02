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
  rate: number;
  amount: number;
  style: { id: number; styleId: string | null; workingName: string | null; referenceImage: string | null; lifecycle: string };
  batches: { id: number; batchNo: string; status: string }[];
  progress: { planned: number; made: number; dispatched: number; state: PoLineState };
}

export interface PurchaseOrder {
  id: number;
  brand: { id: number; name: string };
  poNumber: string;
  poDate: string;
  deliveryDate: string | null;
  paymentTerms: string | null;
  gstPercent: number;
  status: 'open' | 'closed' | 'cancelled';
  notes: string | null;
  lines: PurchaseOrderLine[];
  totals: { pieces: number; amount: number; gst: number; total: number; dispatched: number };
}

export interface PurchaseOrderInput {
  brandId: number;
  poNumber: string;
  poDate: string;
  deliveryDate?: string;
  paymentTerms?: string;
  gstPercent: number;
  lines: {
    description: string;
    hsn?: string;
    qty: number;
    rate: number;
    styleId?: number;
    categoryId?: number;
    gender?: string;
  }[];
}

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
