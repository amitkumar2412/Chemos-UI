/**
 * Sale Flow — three sequential post-confirmation registers on a sales order:
 *   1) Delivery Orders  2) Liftings  3) Payment Receipts
 *
 * Backend: /api/v1/sales. All endpoints require the sale to be CONFIRMED (409 otherwise).
 * sale.liftedQty / remaining qty are derived from liftings by the backend;
 * PATCH /sales/{id}/lifted-qty is retired (409) and must not be called.
 */
import { apiClient } from './apiClient';

// ─── Summary (returned by every list and every mutation) ─────────────────────

export interface SaleFlowSummary {
  orderedQuantity: number;
  totalDeliveryOrderQuantity: number;
  totalLiftedQuantity: number;
  remainingQuantity: number;        // may be negative
  overLifted: boolean;
  totalAmountDueInr: number;
  totalAmountReceivedInr: number;
  outstandingAmountInr: number;     // may be negative
}

// ─── Step 1: Delivery Orders ─────────────────────────────────────────────────

export interface DeliveryOrder {
  id: string;
  saleId: string;
  doNo: string;
  quantity: number;
  doDate: string;                   // YYYY-MM-DD
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryOrderPayload {
  doNo: string;
  quantity: number;
  doDate: string;
}

// ─── Step 2: Liftings ────────────────────────────────────────────────────────

export interface Lifting {
  id: string;
  saleId: string;
  deliveryOrderId: string | null;
  doNo: string | null;
  liftingDate: string | null;
  quantity: number | null;
  payDueDate: string | null;
  amountDueInr: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface LiftingPayload {
  deliveryOrderId: string | null;
  liftingDate: string | null;
  quantity: number | null;
  payDueDate: string | null;
  amountDueInr: number | null;
}

// ─── Step 3: Payment Receipts ────────────────────────────────────────────────

export interface PaymentReceipt {
  id: string;
  saleId: string;
  amountReceivedInr: number | null;
  receivedDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentReceiptPayload {
  amountReceivedInr: number | null;
  receivedDate: string | null;
}

// ─── API ─────────────────────────────────────────────────────────────────────

const enc = encodeURIComponent;

export async function fetchDeliveryOrders(saleId: string) {
  const d = await apiClient.get<{ deliveryOrders?: DeliveryOrder[]; summary: SaleFlowSummary }>(
    `/sales/${enc(saleId)}/delivery-orders`);
  return { items: d.deliveryOrders ?? [], summary: d.summary };
}
export const createDeliveryOrder = (saleId: string, body: DeliveryOrderPayload) =>
  apiClient.post<{ deliveryOrder: DeliveryOrder; summary: SaleFlowSummary }>(`/sales/${enc(saleId)}/delivery-orders`, body);
export const updateDeliveryOrder = (id: string, body: DeliveryOrderPayload) =>
  apiClient.put<{ deliveryOrder: DeliveryOrder; summary: SaleFlowSummary }>(`/sales/delivery-orders/${enc(id)}`, body);
export const deleteDeliveryOrder = (id: string) =>
  apiClient.delete<SaleFlowSummary>(`/sales/delivery-orders/${enc(id)}`);

export async function fetchLiftings(saleId: string) {
  const d = await apiClient.get<{ liftings?: Lifting[]; summary: SaleFlowSummary }>(`/sales/${enc(saleId)}/liftings`);
  return { items: d.liftings ?? [], summary: d.summary };
}
export const createLifting = (saleId: string, body: LiftingPayload) =>
  apiClient.post<{ lifting: Lifting; summary: SaleFlowSummary }>(`/sales/${enc(saleId)}/liftings`, body);
/** Full replace — null clears a field. */
export const updateLifting = (id: string, body: LiftingPayload) =>
  apiClient.put<{ lifting: Lifting; summary: SaleFlowSummary }>(`/sales/liftings/${enc(id)}`, body);
export const deleteLifting = (id: string) =>
  apiClient.delete<SaleFlowSummary>(`/sales/liftings/${enc(id)}`);

export async function fetchPaymentReceipts(saleId: string) {
  const d = await apiClient.get<{ paymentReceipts?: PaymentReceipt[]; summary: SaleFlowSummary }>(
    `/sales/${enc(saleId)}/payment-receipts`);
  return { items: d.paymentReceipts ?? [], summary: d.summary };
}
export const createPaymentReceipt = (saleId: string, body: PaymentReceiptPayload) =>
  apiClient.post<{ paymentReceipt: PaymentReceipt; summary: SaleFlowSummary }>(`/sales/${enc(saleId)}/payment-receipts`, body);
export const updatePaymentReceipt = (id: string, body: PaymentReceiptPayload) =>
  apiClient.put<{ paymentReceipt: PaymentReceipt; summary: SaleFlowSummary }>(`/sales/payment-receipts/${enc(id)}`, body);
export const deletePaymentReceipt = (id: string) =>
  apiClient.delete<SaleFlowSummary>(`/sales/payment-receipts/${enc(id)}`);
