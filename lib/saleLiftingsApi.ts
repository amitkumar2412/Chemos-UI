/**
 * Sale Liftings & Payments — one row per lifting against a sale order:
 * lifting date, quantity, DO No (Sumairo platform), payment due date, amount due,
 * payment received date, amount received.
 *
 * Backend: SaleLiftingController (/api/v1/sales). sale.liftedQty is derived from these
 * rows by the backend; PATCH /sales/{id}/lifted-qty is retired (409).
 */
import { apiClient } from './apiClient';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface SaleLifting {
  id: string;
  saleId: string;
  liftingDate: string;                    // YYYY-MM-DD
  quantity: number;                       // MT, > 0, ≤ 3 decimals
  doNo: string | null;                    // Delivery Order No on the Sumairo platform — optional, unique per sale when given
  payDueDate: string | null;              // YYYY-MM-DD
  amountDueInr: number | null;            // ≥ 0, ≤ 2 decimals
  paymentReceivedDate: string | null;     // YYYY-MM-DD — together with amountReceivedInr, or neither
  amountReceivedInr: number | null;       // > 0, ≤ 2 decimals
  createdAt: string;
  updatedAt: string;
}

export interface SaleLiftingSummary {
  orderedQuantity: number;
  totalLiftedQuantity: number;
  remainingQuantity: number;              // may be negative
  overLifted: boolean;
  totalAmountDueInr: number;
  totalAmountReceivedInr: number;
  outstandingAmountInr: number;           // totalAmountDueInr − totalAmountReceivedInr, may be negative
}

export interface SaleLiftingPayload {
  liftingDate: string;
  quantity: number;
  doNo: string | null;
  payDueDate: string | null;
  amountDueInr: number | null;
  paymentReceivedDate: string | null;
  amountReceivedInr: number | null;
}

export interface SaleLiftingsResponse {
  liftings: SaleLifting[];
  summary: SaleLiftingSummary;
}

// ─── API ──────────────────────────────────────────────────────────────────────

const enc = encodeURIComponent;

/** Oldest first, with the backend summary. Empty list + zero totals when none. */
export async function fetchSaleLiftings(saleId: string): Promise<SaleLiftingsResponse> {
  const d = await apiClient.get<Partial<SaleLiftingsResponse>>(`/sales/${enc(saleId)}/liftings`);
  return { liftings: d.liftings ?? [], summary: d.summary as SaleLiftingSummary };
}

export async function createSaleLifting(
  saleId: string, payload: SaleLiftingPayload,
): Promise<{ lifting: SaleLifting; summary: SaleLiftingSummary }> {
  return apiClient.post(`/sales/${enc(saleId)}/liftings`, payload);
}

/** Full replace — send every field (null clears an optional one). */
export async function updateSaleLifting(
  liftingId: string, payload: SaleLiftingPayload,
): Promise<{ lifting: SaleLifting; summary: SaleLiftingSummary }> {
  return apiClient.put(`/sales/liftings/${enc(liftingId)}`, payload);
}

/** Returns the summary object directly. */
export async function deleteSaleLifting(liftingId: string): Promise<SaleLiftingSummary> {
  return apiClient.delete<SaleLiftingSummary>(`/sales/liftings/${enc(liftingId)}`);
}
