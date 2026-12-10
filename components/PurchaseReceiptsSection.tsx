'use client';

import { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import {
  fetchPurchaseReceipts,
  createPurchaseReceipt,
  updatePurchaseReceipt,
  deletePurchaseReceipt,
  createPurchasePayment,
  updatePurchasePayment,
  deletePurchasePayment,
  type PurchaseReceipt,
  type PurchasePayment,
  type PurchaseReceiptsLinkage,
} from '@/lib/api';
import { ApiError } from '@/lib/apiClient';
import {
  QTY_RE, AMOUNT_RE, DATE_RE, TH, TD, MONO,
  fmtQty, fmtInr, fmtDate, fmtDateTime, byCreatedAt,
  errorMessage, mapFieldErrors, numericChange, today,
  PartHeader, TableBox, FormCard, FormField, RowActions, EmptyBox, SummaryCard,
} from './LedgerUi';

// ─── Section ──────────────────────────────────────────────────────────────────

type Mode =
  | null
  | { kind: 'receipt'; editing: PurchaseReceipt | null }
  | { kind: 'payment'; editing: PurchasePayment | null };

type Kind = 'receipt' | 'payment';

/** quantity = Part 1 only, payment = Part 2 only, both = full screen. */
export type ReceiptsPart = 'quantity' | 'payment' | 'both';

interface SectionProps {
  purchaseId: string;
  part?: ReceiptsPart;
  /** purchases canEdit — controls every add / edit / delete control. */
  canEdit: boolean;
  /** Fired after every successful write so the parent can refresh purchase fields. */
  onChanged?: () => void;
}

/** Shown in place of the section for POs that are not CONFIRMED. */
export function ReceiptsUnavailable({ message }: { message?: string }) {
  return (
    <div style={{
      padding: '18px', borderRadius: 10, border: '2px dashed var(--border)', color: 'var(--gray)',
      fontSize: 13, textAlign: 'center', lineHeight: 1.6,
    }}>
      <div style={{ fontSize: 24, marginBottom: 4 }}>🔒</div>
      Receipts &amp; payments are unavailable — the purchase order must be <strong>confirmed</strong> first.
      {message && message !== 'Purchase must be confirmed' && (
        <div style={{ fontSize: 12, marginTop: 4 }}>{message}</div>
      )}
    </div>
  );
}

export default function PurchaseReceiptsSection({ purchaseId, part = 'both', canEdit, onChanged }: SectionProps) {
  const showQty = part !== 'payment';
  const showPay = part !== 'quantity';
  const [data, setData] = useState<PurchaseReceiptsLinkage | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ kind: Kind; id: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const d = await fetchPurchaseReceipts(purchaseId);
      setData({ ...d, receipts: byCreatedAt(d.receipts), payments: byCreatedAt(d.payments) });
      setUnavailable(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // PO not confirmed (or cancelled) — not an error, just not available yet.
        setUnavailable(err.message || 'Purchase must be confirmed');
        setData(null);
      } else {
        setLoadError(errorMessage(err, 'view receipts and payments for this purchase'));
      }
    } finally {
      setLoading(false);
    }
  }, [purchaseId]);

  // Parents render this with key={purchaseId}, so a different PO gets fresh state.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    load();
  }, [load]);

  /** GET is the source of truth for both tables and the summary. */
  const afterWrite = async () => {
    await load();
    onChanged?.();
  };

  /** Shared handling for 404 / 409 on writes: both mean our view is stale. */
  const handleStale = async (err: unknown) => {
    if (err instanceof ApiError && (err.status === 404 || err.status === 409)) {
      setMode(null);
      await afterWrite();
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    const { kind, id } = confirmDelete;
    setDeleting(true);
    try {
      if (kind === 'receipt') await deletePurchaseReceipt(id);
      else await deletePurchasePayment(id);
      toast.success(kind === 'receipt' ? 'Quantity entry deleted' : 'Payment deleted');
      if (mode?.editing?.id === id) setMode(null);
      setConfirmDelete(null);
      await afterWrite();
    } catch (err) {
      toast.error(errorMessage(err, `delete ${kind === 'receipt' ? 'quantity entries' : 'payments'}`));
      setConfirmDelete(null);
      await handleStale(err);
    } finally {
      setDeleting(false);
    }
  };

  const openForm = (m: Exclude<Mode, null>) => {
    setConfirmDelete(null);
    setMode(m);
  };

  if (unavailable) return <ReceiptsUnavailable message={unavailable} />;

  if (loading && !data) {
    return <div style={{ textAlign: 'center', padding: '40px', color: 'var(--gray)' }}>Loading receipts & payments…</div>;
  }

  if (loadError && !data) {
    return (
      <div className="result err" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <span>✗ {loadError}</span>
        <button className="btn btn-ghost" onClick={load}>Retry</button>
      </div>
    );
  }

  if (!data) return null;
  const { receipts, payments, summary } = data;
  const busy = !!mode || deleting;

  return (
    <div>
      {/* ── Summary bar (backend values only) ── */}
      {summary && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: summary.overReceived ? 12 : 20 }}>
            {showQty && <>
              <SummaryCard label="Ordered Qty" value={`${fmtQty(summary.orderedQuantity)} MT`} />
              <SummaryCard label="Total Received Qty" value={`${fmtQty(summary.totalReceivedQuantity)} MT`} color="var(--blue)" />
              <SummaryCard label="Remaining Qty" value={`${fmtQty(summary.remainingQuantity)} MT`}
                color={summary.remainingQuantity < 0 ? '#f56565' : undefined} />
            </>}
            {showPay && <SummaryCard label="Total Paid (INR)" value={fmtInr(summary.totalAmountInr)} color="#48bb78" />}
          </div>
          {showQty && summary.overReceived && (
            <div style={{
              marginBottom: 20, padding: '10px 14px', borderRadius: 8, fontSize: 13, lineHeight: 1.5,
              background: 'rgba(237,137,54,0.1)', border: '1px solid rgba(237,137,54,0.35)', color: '#ed8936',
            }}>
              ⚠ Over-received: {fmtQty(summary.totalReceivedQuantity)} MT received against {fmtQty(summary.orderedQuantity)} MT
              ordered ({fmtQty(Math.abs(summary.remainingQuantity))} MT over). This is allowed — please verify the quantities.
            </div>
          )}
        </>
      )}

      {loadError && (
        <div className="result err" style={{ marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span>✗ {loadError}</span>
          <button className="btn btn-ghost" onClick={load}>Retry</button>
        </div>
      )}

      {/* ── Part 1: Quantity received ── */}
      {showQty && (<>
      <PartHeader
        title={`Quantity received (${receipts.length})`}
        refreshing={loading}
        action={canEdit && !mode ? (
          <button className="btn btn-red" onClick={() => openForm({ kind: 'receipt', editing: null })}>＋ Add quantity</button>
        ) : null}
      />
      {canEdit && mode?.kind === 'receipt' && (
        <QuantityForm
          key={mode.editing?.id ?? 'new'}
          purchaseId={purchaseId}
          editing={mode.editing}
          onCancel={() => setMode(null)}
          onSaved={async () => { setMode(null); await afterWrite(); }}
          onStale={handleStale}
        />
      )}
      {receipts.length === 0 ? (
        <EmptyBox icon="📦" text={`No quantity received yet.${canEdit ? ' Use “Add quantity” to record a bill / B/L.' : ''}`} />
      ) : (
        <TableBox minWidth={640}>
          <thead>
            <tr style={{ background: 'var(--navy-light)', borderBottom: '1px solid var(--border)' }}>
              <th style={TH}>Bill / B/L No</th>
              <th style={{ ...TH, textAlign: 'right' }}>Quantity (MT)</th>
              <th style={TH}>Received Date</th>
              <th style={TH}>Created</th>
              {canEdit && <th style={{ ...TH, textAlign: 'center' }}>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {receipts.map((r) => (
              <tr key={r.id} style={{
                borderBottom: '1px solid var(--border)',
                background: mode?.kind === 'receipt' && mode.editing?.id === r.id ? 'rgba(66,153,225,0.08)' : undefined,
              }}>
                <td style={{ ...TD, fontWeight: 600 }}>{r.receiptNo}</td>
                <td style={{ ...TD, ...MONO, textAlign: 'right' }}>{fmtQty(r.quantity)}</td>
                <td style={{ ...TD, ...MONO }}>{fmtDate(r.receivedDate)}</td>
                <td style={{ ...TD, ...MONO, color: 'var(--gray)', fontSize: 12 }}>{fmtDateTime(r.createdAt)}</td>
                {canEdit && (
                  <td style={{ ...TD, textAlign: 'center', whiteSpace: 'nowrap' }}>
                    <RowActions
                      confirming={confirmDelete?.kind === 'receipt' && confirmDelete.id === r.id}
                      deleting={deleting}
                      disabled={busy}
                      onEdit={() => openForm({ kind: 'receipt', editing: r })}
                      onAskDelete={() => setConfirmDelete({ kind: 'receipt', id: r.id })}
                      onConfirm={handleDelete}
                      onCancel={() => setConfirmDelete(null)}
                    />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </TableBox>
      )}

      </>)}

      {/* ── Part 2: Payments ── */}
      {showPay && (<>
      <PartHeader
        title={`Payments (${payments.length})`}
        action={canEdit && !mode ? (
          <button className="btn btn-ghost" style={{ borderColor: 'var(--blue)', color: 'var(--blue)' }}
            onClick={() => openForm({ kind: 'payment', editing: null })}>
            ＋ Add payment
          </button>
        ) : null}
      />
      {canEdit && mode?.kind === 'payment' && (
        <PaymentForm
          key={mode.editing?.id ?? 'new'}
          purchaseId={purchaseId}
          editing={mode.editing}
          onCancel={() => setMode(null)}
          onSaved={async () => { setMode(null); await afterWrite(); }}
          onStale={handleStale}
        />
      )}
      {payments.length === 0 ? (
        <EmptyBox icon="💳" text={`No payments recorded yet.${canEdit ? ' Use “Add payment” to record one.' : ''}`} />
      ) : (
        <TableBox minWidth={640}>
          <thead>
            <tr style={{ background: 'var(--navy-light)', borderBottom: '1px solid var(--border)' }}>
              <th style={{ ...TH, textAlign: 'right' }}>Amount (INR)</th>
              <th style={TH}>Received Date</th>
              <th style={TH}>Due Date</th>
              <th style={TH}>Created</th>
              {canEdit && <th style={{ ...TH, textAlign: 'center' }}>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id} style={{
                borderBottom: '1px solid var(--border)',
                background: mode?.kind === 'payment' && mode.editing?.id === p.id ? 'rgba(66,153,225,0.08)' : undefined,
              }}>
                <td style={{ ...TD, ...MONO, textAlign: 'right', fontWeight: 700 }}>{fmtInr(p.amountInr)}</td>
                <td style={{ ...TD, ...MONO }}>{fmtDate(p.paymentDate)}</td>
                <td style={{ ...TD, ...MONO }}>{fmtDate(p.payDueDate)}</td>
                <td style={{ ...TD, ...MONO, color: 'var(--gray)', fontSize: 12 }}>{fmtDateTime(p.createdAt)}</td>
                {canEdit && (
                  <td style={{ ...TD, textAlign: 'center', whiteSpace: 'nowrap' }}>
                    <RowActions
                      confirming={confirmDelete?.kind === 'payment' && confirmDelete.id === p.id}
                      deleting={deleting}
                      disabled={busy}
                      onEdit={() => openForm({ kind: 'payment', editing: p })}
                      onAskDelete={() => setConfirmDelete({ kind: 'payment', id: p.id })}
                      onConfirm={handleDelete}
                      onCancel={() => setConfirmDelete(null)}
                    />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </TableBox>
      )}
      </>)}
    </div>
  );
}

// ─── Form 1: quantity ────────────────────────────────────────────────────────

const QTY_FIELDS = ['quantity', 'receiptNo', 'receivedDate'] as const;
type QtyField = typeof QTY_FIELDS[number];

function QuantityForm({ purchaseId, editing, onCancel, onSaved, onStale }: {
  purchaseId: string;
  editing: PurchaseReceipt | null;
  onCancel: () => void;
  onSaved: () => void | Promise<void>;
  onStale: (err: unknown) => void | Promise<void>;
}) {
  const [f, setF] = useState<Record<QtyField, string>>(() => ({
    quantity: editing ? String(editing.quantity) : '',
    receiptNo: editing?.receiptNo ?? '',
    receivedDate: editing?.receivedDate?.slice(0, 10) ?? today(),
  }));
  const [errors, setErrors] = useState<Partial<Record<QtyField, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const upd = (k: QtyField) => (v: string) => {
    setF((s) => ({ ...s, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const validate = () => {
    const e: Partial<Record<QtyField, string>> = {};
    const q = f.quantity.trim();
    if (!q) e.quantity = 'Required';
    else if (!QTY_RE.test(q)) e.quantity = 'Max 3 decimal places';
    else if (Number(q) <= 0) e.quantity = 'Must be greater than 0';

    const rn = f.receiptNo.trim();
    if (!rn) e.receiptNo = 'Required';
    else if (rn.length > 100) e.receiptNo = 'At most 100 characters';

    if (!f.receivedDate) e.receivedDate = 'Required';
    else if (!DATE_RE.test(f.receivedDate)) e.receivedDate = 'Invalid date';
    return e;
  };

  const submit = async () => {
    if (saving) return;
    setFormError(null);
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return;

    const payload = {
      quantity: Number(f.quantity.trim()),
      receiptNo: f.receiptNo.trim(),
      receivedDate: f.receivedDate,
    };

    setSaving(true);
    try {
      if (editing) await updatePurchaseReceipt(editing.id, payload);
      else await createPurchaseReceipt(purchaseId, payload);
      toast.success(editing ? 'Quantity updated' : 'Quantity added');
      await onSaved();
    } catch (err) {
      const msg = errorMessage(err, editing ? 'edit quantity entries' : 'add quantity entries');
      if (err instanceof ApiError && err.status === 400) {
        const { errors: fe, rest } = mapFieldErrors(err.message, QTY_FIELDS);
        setErrors(fe);
        setFormError(rest || null);
        toast.error(msg);
      } else if (err instanceof ApiError && err.status === 409 && /receipt number|already exists/i.test(err.message)) {
        // Duplicate bill no — keep the form open and point at the field.
        setErrors({ receiptNo: err.message });
        toast.error(msg);
      } else {
        setFormError(msg);
        toast.error(msg);
        await onStale(err);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormCard title={editing ? `Edit quantity — ${editing.receiptNo}` : 'Add quantity'}>
      <div className="form-grid">
        <FormField label="Quantity (MT)" required error={errors.quantity}>
          <input className="fi" type="text" inputMode="decimal" autoComplete="off" placeholder="e.g. 500"
            value={f.quantity} onChange={numericChange(15, 3, upd('quantity'))} />
        </FormField>
        <FormField label="Bill / B/L / Receipt Tracking No" required error={errors.receiptNo}>
          <input className="fi" maxLength={100} placeholder="e.g. BL-2026-0042"
            value={f.receiptNo} onChange={(e) => upd('receiptNo')(e.target.value)} />
        </FormField>
        <FormField label="Received Date" required error={errors.receivedDate}>
          <input className="fi" type="date" value={f.receivedDate} onChange={(e) => upd('receivedDate')(e.target.value)} />
        </FormField>
      </div>

      {formError && <div className="result err" style={{ marginTop: 12 }}>✗ {formError}</div>}

      <div className="btn-row">
        <button className="btn btn-red" disabled={saving} onClick={submit}>
          {saving ? '⏳ Saving…' : editing ? '💾 Update Quantity' : '＋ Add Quantity'}
        </button>
        <button className="btn btn-ghost" disabled={saving} onClick={onCancel}>Cancel</button>
      </div>
    </FormCard>
  );
}

// ─── Form 2: payment ─────────────────────────────────────────────────────────

const PAY_FIELDS = ['amountInr', 'paymentDate', 'payDueDate'] as const;
type PayField = typeof PAY_FIELDS[number];

function PaymentForm({ purchaseId, editing, onCancel, onSaved, onStale }: {
  purchaseId: string;
  editing: PurchasePayment | null;
  onCancel: () => void;
  onSaved: () => void | Promise<void>;
  onStale: (err: unknown) => void | Promise<void>;
}) {
  const [f, setF] = useState<Record<PayField, string>>(() => ({
    amountInr: editing ? String(editing.amountInr) : '',
    paymentDate: editing?.paymentDate?.slice(0, 10) ?? today(),
    payDueDate: editing?.payDueDate?.slice(0, 10) ?? '',
  }));
  const [errors, setErrors] = useState<Partial<Record<PayField, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const upd = (k: PayField) => (v: string) => {
    setF((s) => ({ ...s, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const validate = () => {
    const e: Partial<Record<PayField, string>> = {};
    const a = f.amountInr.trim();
    if (!a) e.amountInr = 'Required';
    else if (!AMOUNT_RE.test(a)) e.amountInr = 'Max 2 decimal places';
    else if (Number(a) <= 0) e.amountInr = 'Must be greater than 0';

    if (!f.paymentDate) e.paymentDate = 'Required';
    else if (!DATE_RE.test(f.paymentDate)) e.paymentDate = 'Invalid date';

    if (!f.payDueDate) e.payDueDate = 'Required';
    else if (!DATE_RE.test(f.payDueDate)) e.payDueDate = 'Invalid date';
    return e;
  };

  const submit = async () => {
    if (saving) return;
    setFormError(null);
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return;

    const payload = {
      amountInr: Number(f.amountInr.trim()),
      paymentDate: f.paymentDate,
      payDueDate: f.payDueDate,
    };

    setSaving(true);
    try {
      if (editing) await updatePurchasePayment(editing.id, payload);
      else await createPurchasePayment(purchaseId, payload);
      toast.success(editing ? 'Payment updated' : 'Payment added');
      await onSaved();
    } catch (err) {
      const msg = errorMessage(err, editing ? 'edit payments' : 'add payments');
      toast.error(msg);
      if (err instanceof ApiError && err.status === 400) {
        const { errors: fe, rest } = mapFieldErrors(err.message, PAY_FIELDS);
        setErrors(fe);
        setFormError(rest || null);
      } else {
        setFormError(msg);
        await onStale(err);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormCard title={editing ? 'Edit payment' : 'Add payment'}>
      <div className="form-grid">
        <FormField label="Amount (INR)" required error={errors.amountInr}>
          <input className="fi" type="text" inputMode="decimal" autoComplete="off" placeholder="e.g. 1050000"
            value={f.amountInr} onChange={numericChange(16, 2, upd('amountInr'))} />
        </FormField>
        <FormField label="Received Date" required error={errors.paymentDate}>
          <input className="fi" type="date" value={f.paymentDate} onChange={(e) => upd('paymentDate')(e.target.value)} />
        </FormField>
        <FormField label="Due Date" required error={errors.payDueDate}>
          <input className="fi" type="date" value={f.payDueDate} onChange={(e) => upd('payDueDate')(e.target.value)} />
        </FormField>
      </div>

      {formError && <div className="result err" style={{ marginTop: 12 }}>✗ {formError}</div>}

      <div className="btn-row">
        <button className="btn btn-red" disabled={saving} onClick={submit}>
          {saving ? '⏳ Saving…' : editing ? '💾 Update Payment' : '＋ Add Payment'}
        </button>
        <button className="btn btn-ghost" disabled={saving} onClick={onCancel}>Cancel</button>
      </div>
    </FormCard>
  );
}
