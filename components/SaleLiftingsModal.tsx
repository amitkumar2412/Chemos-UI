'use client';

import { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import Modal from './Modal';
import {
  fetchSaleLiftings,
  createSaleLifting,
  updateSaleLifting,
  deleteSaleLifting,
  type SaleLifting,
  type SaleLiftingPayload,
  type SaleLiftingsResponse,
} from '@/lib/saleLiftingsApi';
import { ApiError } from '@/lib/apiClient';
import {
  QTY_RE, AMOUNT_RE, DATE_RE, TH, TD, MONO, SECTION_LABEL,
  fmtQty, fmtInr, fmtDate, byCreatedAt,
  errorMessage, mapFieldErrors, numericChange, today,
  PartHeader, TableBox, FormCard, FormField, RowActions, EmptyBox, SummaryCard,
} from './LedgerUi';

interface Props {
  saleId: string | null;
  /** sales canEdit — controls add / edit / delete. */
  canEdit: boolean;
  onClose: () => void;
  /** Called after every successful write so the parent can refresh the sales list. */
  onSaved: () => void;
}

export default function SaleLiftingsModal({ saleId, canEdit, onClose, onSaved }: Props) {
  if (!saleId) return null;
  return (
    <Modal isOpen={true} onClose={onClose} title={`Liftings & Payments — ${saleId}`} size="xlarge">
      <div className="card">
        <div className="card-body">
          <SaleLiftingsSection key={saleId} saleId={saleId} canEdit={canEdit} onChanged={onSaved} />
          <div className="btn-row">
            <button className="btn btn-ghost" onClick={onClose}>Close</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ─── Payment status (display only) ───────────────────────────────────────────

const paise = (n: number | null | undefined) => Math.round((n ?? 0) * 100);

function paymentStatus(l: SaleLifting): { label: string; color: string } | null {
  const due = paise(l.amountDueInr);
  const recv = paise(l.amountReceivedInr);
  const overdue = !!l.payDueDate && l.payDueDate < today();
  if (l.amountDueInr == null && l.amountReceivedInr == null) return null;
  if (due > 0 && recv >= due) return { label: recv > due ? 'Paid (excess)' : 'Paid', color: '#48bb78' };
  if (l.amountDueInr == null && recv > 0) return { label: 'Received', color: '#48bb78' };
  if (recv > 0) return { label: overdue ? 'Partly paid · Overdue' : 'Partly paid', color: overdue ? '#f56565' : '#ed8936' };
  return overdue ? { label: 'Overdue', color: '#f56565' } : { label: 'Pending', color: 'var(--blue)' };
}

function StatusPill({ l }: { l: SaleLifting }) {
  const s = paymentStatus(l);
  if (!s) return <span style={{ color: 'var(--gray)' }}>—</span>;
  return (
    <span style={{
      display: 'inline-block', padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700,
      color: s.color, border: `1px solid ${s.color}`, whiteSpace: 'nowrap',
    }}>
      {s.label}
    </span>
  );
}

// ─── Section ─────────────────────────────────────────────────────────────────

function SaleLiftingsSection({ saleId, canEdit, onChanged }: { saleId: string; canEdit: boolean; onChanged?: () => void }) {
  const [data, setData] = useState<SaleLiftingsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [editing, setEditing] = useState<SaleLifting | null | undefined>(undefined); // undefined = form closed, null = new
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const d = await fetchSaleLiftings(saleId);
      setData({ ...d, liftings: byCreatedAt(d.liftings) });
      setUnavailable(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // "Sale must be confirmed" / "Sale ordered quantity is missing" — not a crash.
        setUnavailable(err.message);
        setData(null);
      } else {
        setLoadError(errorMessage(err, 'view liftings for this sale'));
      }
    } finally {
      setLoading(false);
    }
  }, [saleId]);

  // Rendered with key={saleId}, so a different sale gets fresh state.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    load();
  }, [load]);

  const afterWrite = async () => {
    await load();
    onChanged?.();
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await deleteSaleLifting(confirmDelete);
      toast.success('Lifting deleted');
      if (editing?.id === confirmDelete) setEditing(undefined);
      await afterWrite();
    } catch (err) {
      toast.error(errorMessage(err, 'delete liftings'));
      if (err instanceof ApiError && (err.status === 404 || err.status === 409)) await afterWrite();
    } finally {
      setConfirmDelete(null);
      setDeleting(false);
    }
  };

  if (unavailable) {
    const notConfirmed = /must be confirmed/i.test(unavailable);
    return (
      <div style={{
        padding: '18px', borderRadius: 10, border: '2px dashed var(--border)', color: 'var(--gray)',
        fontSize: 13, textAlign: 'center', lineHeight: 1.6,
      }}>
        <div style={{ fontSize: 24, marginBottom: 4 }}>🔒</div>
        {notConfirmed
          ? <>Liftings are unavailable — the sale order must be <strong>confirmed</strong> first.</>
          : <>Liftings are unavailable: {unavailable}. Set the order quantity on the sale (Edit) and try again.</>}
      </div>
    );
  }

  if (loading && !data) {
    return <div style={{ textAlign: 'center', padding: '40px', color: 'var(--gray)' }}>Loading liftings…</div>;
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

  const { liftings, summary } = data;
  const formOpen = editing !== undefined;

  return (
    <div>
      {/* ── Summary ── */}
      {summary && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12, marginBottom: summary.overLifted ? 12 : 20 }}>
            <SummaryCard label="Ordered Qty" value={`${fmtQty(summary.orderedQuantity)} MT`} />
            <SummaryCard label="Total Lifted" value={`${fmtQty(summary.totalLiftedQuantity)} MT`} color="var(--blue)" />
            <SummaryCard label="Remaining Qty" value={`${fmtQty(summary.remainingQuantity)} MT`}
              color={summary.remainingQuantity < 0 ? '#f56565' : undefined} />
            <SummaryCard label="Amount Due" value={fmtInr(summary.totalAmountDueInr)} />
            <SummaryCard label="Amount Received" value={fmtInr(summary.totalAmountReceivedInr)} color="#48bb78" />
            <SummaryCard label="Outstanding" value={fmtInr(summary.outstandingAmountInr)}
              color={summary.outstandingAmountInr > 0 ? '#ed8936' : undefined} />
          </div>
          {summary.overLifted && (
            <div style={{
              marginBottom: 20, padding: '10px 14px', borderRadius: 8, fontSize: 13,
              background: 'rgba(237,137,54,0.1)', border: '1px solid rgba(237,137,54,0.35)', color: '#ed8936',
            }}>
              ⚠ Over-lifted: {fmtQty(summary.totalLiftedQuantity)} MT lifted against {fmtQty(summary.orderedQuantity)} MT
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

      <PartHeader
        title={`Lifting register (${liftings.length})`}
        refreshing={loading}
        action={canEdit && !formOpen ? (
          <button className="btn btn-red" onClick={() => { setConfirmDelete(null); setEditing(null); }}>＋ Add lifting</button>
        ) : null}
      />

      {canEdit && formOpen && (
        <LiftingForm
          key={editing?.id ?? 'new'}
          saleId={saleId}
          editing={editing ?? null}
          onCancel={() => setEditing(undefined)}
          onSaved={async () => { setEditing(undefined); await afterWrite(); }}
          onStale={async () => { setEditing(undefined); await afterWrite(); }}
        />
      )}

      {liftings.length === 0 ? (
        <EmptyBox icon="🚚" text={`No liftings recorded yet.${canEdit ? ' Use “Add lifting” to record the first one.' : ''}`} />
      ) : (
        <TableBox minWidth={1100}>
          <thead>
            <tr style={{ background: 'var(--navy-light)', borderBottom: '1px solid var(--border)' }}>
              <th style={TH}>Lifting Date</th>
              <th style={{ ...TH, textAlign: 'right' }}>Qty (MT)</th>
              <th style={TH}>DO No</th>
              <th style={TH}>Pay Due Date</th>
              <th style={{ ...TH, textAlign: 'right' }}>Amount Due</th>
              <th style={TH}>Received Date</th>
              <th style={{ ...TH, textAlign: 'right' }}>Amount Received</th>
              <th style={{ ...TH, textAlign: 'center' }}>Status</th>
              {canEdit && <th style={{ ...TH, textAlign: 'center' }}>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {liftings.map((l) => (
              <tr key={l.id} style={{
                borderBottom: '1px solid var(--border)',
                background: editing?.id === l.id ? 'rgba(66,153,225,0.08)' : undefined,
              }}>
                <td style={{ ...TD, ...MONO }}>{fmtDate(l.liftingDate)}</td>
                <td style={{ ...TD, ...MONO, textAlign: 'right' }}>{fmtQty(l.quantity)}</td>
                <td style={{ ...TD, fontWeight: 600 }}>{l.doNo || <span style={{ color: 'var(--gray)', fontWeight: 400 }}>—</span>}</td>
                <td style={{ ...TD, ...MONO }}>{fmtDate(l.payDueDate)}</td>
                <td style={{ ...TD, ...MONO, textAlign: 'right' }}>{fmtInr(l.amountDueInr)}</td>
                <td style={{ ...TD, ...MONO }}>{fmtDate(l.paymentReceivedDate)}</td>
                <td style={{ ...TD, ...MONO, textAlign: 'right', fontWeight: 700 }}>{fmtInr(l.amountReceivedInr)}</td>
                <td style={{ ...TD, textAlign: 'center' }}><StatusPill l={l} /></td>
                {canEdit && (
                  <td style={{ ...TD, textAlign: 'center', whiteSpace: 'nowrap' }}>
                    <RowActions
                      confirming={confirmDelete === l.id}
                      deleting={deleting}
                      disabled={formOpen || deleting}
                      onEdit={() => { setConfirmDelete(null); setEditing(l); }}
                      onAskDelete={() => setConfirmDelete(l.id)}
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
    </div>
  );
}

// ─── Form ────────────────────────────────────────────────────────────────────

const FIELDS = [
  'liftingDate', 'quantity', 'doNo', 'payDueDate', 'amountDueInr', 'paymentReceivedDate', 'amountReceivedInr',
] as const;
type Field = typeof FIELDS[number];
type Errors = Partial<Record<Field, string>>;

function LiftingForm({ saleId, editing, onCancel, onSaved, onStale }: {
  saleId: string;
  editing: SaleLifting | null;
  onCancel: () => void;
  onSaved: () => void | Promise<void>;
  onStale: () => void | Promise<void>;
}) {
  const [f, setF] = useState<Record<Field, string>>(() => ({
    liftingDate: editing?.liftingDate?.slice(0, 10) ?? today(),
    quantity: editing ? String(editing.quantity) : '',
    doNo: editing?.doNo ?? '',
    payDueDate: editing?.payDueDate?.slice(0, 10) ?? '',
    amountDueInr: editing?.amountDueInr != null ? String(editing.amountDueInr) : '',
    paymentReceivedDate: editing?.paymentReceivedDate?.slice(0, 10) ?? '',
    amountReceivedInr: editing?.amountReceivedInr != null ? String(editing.amountReceivedInr) : '',
  }));
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const upd = (k: Field) => (v: string) => {
    setF((s) => ({ ...s, [k]: v }));
    setErrors((e) => {
      const next = { ...e, [k]: undefined };
      if (k === 'paymentReceivedDate' || k === 'amountReceivedInr') {
        next.paymentReceivedDate = undefined;
        next.amountReceivedInr = undefined;
      }
      return next;
    });
  };

  const validate = (): Errors => {
    const e: Errors = {};
    if (!f.liftingDate) e.liftingDate = 'Required';
    else if (!DATE_RE.test(f.liftingDate)) e.liftingDate = 'Invalid date';

    const q = f.quantity.trim();
    if (!q) e.quantity = 'Required';
    else if (!QTY_RE.test(q)) e.quantity = 'Max 3 decimal places';
    else if (Number(q) <= 0) e.quantity = 'Must be greater than 0';

    if (f.doNo.trim().length > 100) e.doNo = 'At most 100 characters';

    if (f.payDueDate && !DATE_RE.test(f.payDueDate)) e.payDueDate = 'Invalid date';

    const due = f.amountDueInr.trim();
    if (due && !AMOUNT_RE.test(due)) e.amountDueInr = 'Max 2 decimal places';

    const rd = f.paymentReceivedDate;
    const ra = f.amountReceivedInr.trim();
    if (!!rd !== !!ra) {
      if (!rd) e.paymentReceivedDate = 'Required when an amount received is entered';
      else e.amountReceivedInr = 'Required when a received date is entered';
    }
    if (rd && !DATE_RE.test(rd)) e.paymentReceivedDate = 'Invalid date';
    if (ra) {
      if (!AMOUNT_RE.test(ra)) e.amountReceivedInr = 'Max 2 decimal places';
      else if (Number(ra) <= 0) e.amountReceivedInr = 'Must be greater than 0';
    }
    return e;
  };

  const submit = async () => {
    if (saving) return;
    setFormError(null);
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return;

    const due = f.amountDueInr.trim();
    const ra = f.amountReceivedInr.trim();
    const payload: SaleLiftingPayload = {
      liftingDate: f.liftingDate,
      quantity: Number(f.quantity.trim()),
      doNo: f.doNo.trim() || null,
      payDueDate: f.payDueDate || null,
      amountDueInr: due ? Number(due) : null,
      paymentReceivedDate: ra ? f.paymentReceivedDate : null,
      amountReceivedInr: ra ? Number(ra) : null,
    };

    setSaving(true);
    try {
      if (editing) await updateSaleLifting(editing.id, payload);
      else await createSaleLifting(saleId, payload);
      toast.success(editing ? 'Lifting updated' : 'Lifting added');
      await onSaved();
    } catch (err) {
      const msg = errorMessage(err, editing ? 'edit liftings' : 'add liftings');
      toast.error(msg);
      if (err instanceof ApiError && err.status === 400) {
        const { errors: fe, rest } = mapFieldErrors(err.message, FIELDS);
        setErrors(fe);
        setFormError(rest || null);
      } else if (err instanceof ApiError && err.status === 409 && /DO number|already exists/i.test(err.message)) {
        setErrors({ doNo: err.message });
      } else {
        setFormError(msg);
        if (err instanceof ApiError && (err.status === 404 || err.status === 409)) await onStale();
      }
    } finally {
      setSaving(false);
    }
  };

  const sub: React.CSSProperties = { ...SECTION_LABEL, fontSize: 11, margin: '4px 0 8px' };

  return (
    <FormCard title={editing ? `Edit lifting — ${editing.doNo ? `DO ${editing.doNo}` : fmtDate(editing.liftingDate)}` : 'Add lifting'}>
      <div style={sub}>Lifting</div>
      <div className="form-grid">
        <FormField label="Date of Lifting" required error={errors.liftingDate}>
          <input className="fi" type="date" value={f.liftingDate} onChange={(e) => upd('liftingDate')(e.target.value)} />
        </FormField>
        <FormField label="Quantity (MT)" required error={errors.quantity}>
          <input className="fi" type="text" inputMode="decimal" autoComplete="off" placeholder="e.g. 25"
            value={f.quantity} onChange={numericChange(15, 3, upd('quantity'))} />
        </FormField>
        <FormField label="DO No (Sumairo platform)" error={errors.doNo}>
          <input className="fi" maxLength={100} placeholder="e.g. DO-2026-0118"
            value={f.doNo} onChange={(e) => upd('doNo')(e.target.value)} />
        </FormField>
      </div>

      <div style={{ ...sub, marginTop: 16 }}>Payment</div>
      <div className="form-grid">
        <FormField label="Payment Due Date" error={errors.payDueDate}>
          <input className="fi" type="date" value={f.payDueDate} onChange={(e) => upd('payDueDate')(e.target.value)} />
        </FormField>
        <FormField label="Amount Due (INR)" error={errors.amountDueInr}>
          <input className="fi" type="text" inputMode="decimal" autoComplete="off" placeholder="e.g. 2500000"
            value={f.amountDueInr} onChange={numericChange(16, 2, upd('amountDueInr'))} />
        </FormField>
        <FormField label="Payment Received Date" error={errors.paymentReceivedDate}>
          <input className="fi" type="date" value={f.paymentReceivedDate} onChange={(e) => upd('paymentReceivedDate')(e.target.value)} />
        </FormField>
        <FormField label="Amount Received (INR)" error={errors.amountReceivedInr}>
          <input className="fi" type="text" inputMode="decimal" autoComplete="off" placeholder="e.g. 2500000"
            value={f.amountReceivedInr} onChange={numericChange(16, 2, upd('amountReceivedInr'))} />
        </FormField>
      </div>
      <div style={{ fontSize: 11, color: 'var(--gray)', marginTop: 8 }}>
        DO No and payment fields are optional — fill them in later with Edit when the payment comes in.
        Received date and amount received must be entered together.
      </div>

      {formError && <div className="result err" style={{ marginTop: 12 }}>✗ {formError}</div>}

      <div className="btn-row">
        <button className="btn btn-red" disabled={saving} onClick={submit}>
          {saving ? '⏳ Saving…' : editing ? '💾 Update Lifting' : '＋ Add Lifting'}
        </button>
        <button className="btn btn-ghost" disabled={saving} onClick={onCancel}>Cancel</button>
      </div>
    </FormCard>
  );
}
