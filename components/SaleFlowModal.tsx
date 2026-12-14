'use client';

import { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import Modal from './Modal';
import { ApiError } from '@/lib/apiClient';
import {
  fetchDeliveryOrders, createDeliveryOrder, updateDeliveryOrder, deleteDeliveryOrder,
  fetchLiftings, createLifting, updateLifting, deleteLifting,
  fetchPaymentReceipts, createPaymentReceipt, updatePaymentReceipt, deletePaymentReceipt,
  type SaleFlowSummary, type DeliveryOrder, type Lifting, type PaymentReceipt,
} from '@/lib/saleFlowApi';
import {
  QTY_RE, AMOUNT_RE, DATE_RE, TH, TD, MONO,
  fmtQty, fmtInr, fmtDate, byCreatedAt, numericChange, today,
  PartHeader, TableBox, FormField, RowActions, EmptyBox, SummaryCard,
} from './LedgerUi';

// ─── Steps ───────────────────────────────────────────────────────────────────

export type SaleFlowStep = 'do' | 'lifting' | 'receipt';

export const SALE_FLOW_STEPS: { id: SaleFlowStep; label: string; lockedHint: string }[] = [
  { id: 'do', label: 'Delivery Orders', lockedHint: '' },
  { id: 'lifting', label: 'Liftings', lockedHint: 'Add a delivery order first' },
  { id: 'receipt', label: 'Payment Receipts', lockedHint: 'Add a lifting first' },
];

interface Props {
  saleId: string | null;
  /** Step to open on. */
  step: SaleFlowStep;
  /** SALE_EDIT — controls add / edit / delete. */
  canEdit: boolean;
  onClose: () => void;
  /** Called after every successful write so the parent can refresh the sales list (liftedQty). */
  onSaved: () => void;
}

export default function SaleFlowModal({ saleId, step, canEdit, onClose, onSaved }: Props) {
  if (!saleId) return null;
  return (
    <Modal isOpen={true} onClose={onClose} title={`Sale Flow — ${saleId}`} size="xlarge">
      <div className="card">
        <div className="card-body">
          <SaleFlow key={saleId} saleId={saleId} initialStep={step} canEdit={canEdit} onChanged={onSaved} />
          <div className="btn-row">
            <button className="btn btn-ghost" onClick={onClose}>Close</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ─── Error helpers ───────────────────────────────────────────────────────────

const status = (err: unknown) => (err instanceof ApiError ? err.status : 0);

/** User-facing message per the shared error contract. */
function describeError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Session expired. Please log in again.'; // apiClient redirects to /login
    if (err.status === 403) return "You don't have permission to do this.";
    if (err.status >= 500) return 'Something went wrong, try again.';
    return err.message || 'Something went wrong, try again.';
  }
  return 'Something went wrong, try again.';
}

/** 400 message = "field: text, field: text" → per-field errors + anything unmapped. */
function parseFieldErrors(message: string, keys: readonly string[]) {
  const errors: Record<string, string> = {};
  const rest: string[] = [];
  for (const part of message.split(', ').map((p) => p.trim()).filter(Boolean)) {
    const i = part.indexOf(':');
    const name = i > 0 ? part.slice(0, i).trim() : '';
    if (name && keys.includes(name)) {
      const text = part.slice(i + 1).trim();
      errors[name] = errors[name] ? `${errors[name]}; ${text}` : text;
    } else {
      rest.push(part);
    }
  }
  return { errors, rest: rest.join(', ') };
}

// ─── Flow container ──────────────────────────────────────────────────────────

type Editing<T> = { step: SaleFlowStep; item: T | null } | null; // item null = new

function SaleFlow({ saleId, initialStep, canEdit, onChanged }: {
  saleId: string; initialStep: SaleFlowStep; canEdit: boolean; onChanged: () => void;
}) {
  const [step, setStep] = useState<SaleFlowStep>(initialStep);
  const [dos, setDos] = useState<DeliveryOrder[]>([]);
  const [liftings, setLiftings] = useState<Lifting[]>([]);
  const [receipts, setReceipts] = useState<PaymentReceipt[]>([]);
  const [summary, setSummary] = useState<SaleFlowSummary | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing<DeliveryOrder | Lifting | PaymentReceipt>>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleLoadError = useCallback((err: unknown) => {
    if (status(err) === 409) setUnavailable(describeError(err)); // not confirmed / ordered qty missing
    else setLoadError(describeError(err));
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [d, l, r] = await Promise.all([
        fetchDeliveryOrders(saleId), fetchLiftings(saleId), fetchPaymentReceipts(saleId),
      ]);
      setDos(byCreatedAt(d.items));
      setLiftings(byCreatedAt(l.items));
      setReceipts(byCreatedAt(r.items));
      setSummary(r.summary ?? l.summary ?? d.summary);
      setUnavailable(null);
      setLoaded(true);
    } catch (err) {
      handleLoadError(err);
    } finally {
      setLoading(false);
    }
  }, [saleId, handleLoadError]);

  /** Refetch one register (after a 404 / stale dropdown). */
  const refetch = useCallback(async (s: SaleFlowStep) => {
    try {
      if (s === 'do') {
        const d = await fetchDeliveryOrders(saleId);
        setDos(byCreatedAt(d.items)); setSummary(d.summary);
      } else if (s === 'lifting') {
        const l = await fetchLiftings(saleId);
        setLiftings(byCreatedAt(l.items)); setSummary(l.summary);
      } else {
        const r = await fetchPaymentReceipts(saleId);
        setReceipts(byCreatedAt(r.items)); setSummary(r.summary);
      }
    } catch (err) {
      handleLoadError(err);
    }
  }, [saleId, handleLoadError]);

  // Rendered with key={saleId}, so a different sale gets fresh state.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    loadAll();
  }, [loadAll]);

  // ── Sequence rule (UI only). A step that already has rows stays reachable. ──
  const enabled: Record<SaleFlowStep, boolean> = {
    do: true,
    lifting: dos.length > 0 || liftings.length > 0,
    receipt: liftings.length > 0 || receipts.length > 0,
  };

  // ── Local list updates from mutation responses ──
  const upsert = <T extends { id: string; createdAt: string }>(list: T[], item: T) =>
    byCreatedAt(list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]);

  const applyWrite = (s: SaleFlowStep, item: DeliveryOrder | Lifting | PaymentReceipt, newSummary: SaleFlowSummary) => {
    setSummary(newSummary);
    if (s === 'do') {
      const d = item as DeliveryOrder;
      setDos((l) => upsert(l, d));
      // DO No shown on liftings may have changed.
      setLiftings((l) => l.map((x) => (x.deliveryOrderId === d.id ? { ...x, doNo: d.doNo } : x)));
    } else if (s === 'lifting') {
      setLiftings((l) => upsert(l, item as Lifting));
    } else {
      setReceipts((l) => upsert(l, item as PaymentReceipt));
    }
    onChanged();
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    const id = confirmDelete;
    setDeleting(true);
    try {
      const del = step === 'do' ? deleteDeliveryOrder : step === 'lifting' ? deleteLifting : deletePaymentReceipt;
      const newSummary = await del(id);
      setSummary(newSummary);
      if (step === 'do') setDos((l) => l.filter((x) => x.id !== id));
      else if (step === 'lifting') setLiftings((l) => l.filter((x) => x.id !== id));
      else setReceipts((l) => l.filter((x) => x.id !== id));
      toast.success(`${step === 'do' ? 'Delivery order' : step === 'lifting' ? 'Lifting' : 'Payment receipt'} deleted`);
      onChanged();
    } catch (err) {
      toast.error(describeError(err));
      if (status(err) === 404) await refetch(step);
      else if (status(err) === 409 && !/delivery order is used/i.test((err as Error).message)) await loadAll();
    } finally {
      setConfirmDelete(null);
      setDeleting(false);
    }
  };

  // ── Render ──

  if (unavailable) {
    return (
      <div style={{
        padding: 18, borderRadius: 10, border: '2px dashed var(--border)', color: 'var(--gray)',
        fontSize: 13, textAlign: 'center', lineHeight: 1.6,
      }}>
        <div style={{ fontSize: 24, marginBottom: 4 }}>🔒</div>
        {/must be confirmed/i.test(unavailable)
          ? <>Sale flow is unavailable — the sale order must be <strong>confirmed</strong> first.</>
          : <>{unavailable}{/ordered quantity/i.test(unavailable) && '. Set the order quantity on the sale (Edit) and try again.'}</>}
      </div>
    );
  }
  if (!loaded) {
    if (loadError) {
      return (
        <div className="result err" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span>✗ {loadError}</span>
          <button className="btn btn-ghost" onClick={loadAll}>Retry</button>
        </div>
      );
    }
    return <div style={{ textAlign: 'center', padding: 40, color: 'var(--gray)' }}>Loading sale flow…</div>;
  }

  const stepIdx = SALE_FLOW_STEPS.findIndex((s) => s.id === step);
  const current = SALE_FLOW_STEPS[stepIdx];
  const locked = !enabled[step];
  const busy = editing !== null || deleting;
  const actions = (id: string, onEdit: () => void) => (
    <td style={{ ...TD, textAlign: 'center', whiteSpace: 'nowrap' }}>
      <RowActions
        confirming={confirmDelete === id}
        deleting={deleting}
        disabled={busy}
        onEdit={() => { setConfirmDelete(null); onEdit(); }}
        onAskDelete={() => setConfirmDelete(id)}
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </td>
  );
  const headRow = { background: 'var(--navy-light)', borderBottom: '1px solid var(--border)' };
  const bodyRow = { borderBottom: '1px solid var(--border)' };
  const dash = <span style={{ color: 'var(--gray)' }}>—</span>;

  return (
    <div>
      {summary && <SummaryStrip summary={summary} />}

      {loadError && (
        <div className="result err" style={{ marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span>✗ {loadError}</span>
          <button className="btn btn-ghost" onClick={loadAll}>Retry</button>
        </div>
      )}

      {/* ── Step tabs ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 18 }}>
        {SALE_FLOW_STEPS.map((s, i) => {
          const active = s.id === step;
          const isLocked = !enabled[s.id];
          const count = s.id === 'do' ? dos.length : s.id === 'lifting' ? liftings.length : receipts.length;
          return (
            <button
              key={s.id}
              disabled={busy}
              title={isLocked ? s.lockedHint : undefined}
              onClick={() => { setConfirmDelete(null); setStep(s.id); }}
              style={{
                textAlign: 'left', padding: '10px 14px', borderRadius: 10, fontFamily: 'inherit',
                cursor: busy ? 'not-allowed' : 'pointer',
                border: `1px solid ${active ? 'var(--blue)' : 'var(--border)'}`,
                background: active ? 'rgba(66,153,225,0.10)' : 'var(--card)',
                opacity: isLocked && !active ? 0.55 : 1,
                color: 'var(--text)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{
                  width: 24, height: 24, borderRadius: 999, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 12, fontWeight: 700, flexShrink: 0,
                  background: isLocked ? 'var(--navy-light)' : active ? 'var(--blue)' : 'rgba(72,187,120,0.2)',
                  color: isLocked ? 'var(--gray)' : active ? '#fff' : '#48bb78',
                }}>
                  {isLocked ? '🔒' : i + 1}
                </span>
                <span style={{ fontWeight: 700, fontSize: 14 }}>{s.label}</span>
                {!isLocked && <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--gray)' }}>{count}</span>}
              </div>
              {isLocked && <div style={{ fontSize: 11, color: 'var(--gray)', marginTop: 4, marginLeft: 34 }}>{s.lockedHint}</div>}
            </button>
          );
        })}
      </div>

      {locked ? (
        <div style={{
          padding: 24, borderRadius: 10, border: '2px dashed var(--border)', color: 'var(--gray)',
          fontSize: 13, textAlign: 'center', marginBottom: 24,
        }}>
          <div style={{ fontSize: 24, marginBottom: 6 }}>🔒</div>
          {current.lockedHint} — {current.label} unlock after step {stepIdx}.
          <div style={{ marginTop: 12 }}>
            <button className="btn btn-ghost" onClick={() => setStep(SALE_FLOW_STEPS[stepIdx - 1].id)}>
              Go to {SALE_FLOW_STEPS[stepIdx - 1].label}
            </button>
          </div>
        </div>
      ) : (
        <>
          <PartHeader
            title={`${current.label} (${step === 'do' ? dos.length : step === 'lifting' ? liftings.length : receipts.length})`}
            refreshing={loading}
            action={canEdit ? (
              <button className="btn btn-red" disabled={busy} onClick={() => { setConfirmDelete(null); setEditing({ step, item: null }); }}>
                ＋ Add {step === 'do' ? 'delivery order' : step === 'lifting' ? 'lifting' : 'payment receipt'}
              </button>
            ) : null}
          />

          {step === 'do' && (dos.length === 0 ? (
            <EmptyBox icon="📄" text={`No delivery orders yet.${canEdit ? ' Add the first one to unlock Liftings.' : ''}`} />
          ) : (
            <TableBox minWidth={640}>
              <thead><tr style={headRow}>
                <th style={TH}>DO No</th>
                <th style={{ ...TH, textAlign: 'right' }}>Quantity (MT)</th>
                <th style={TH}>DO Date</th>
                {canEdit && <th style={{ ...TH, textAlign: 'center' }}>Actions</th>}
              </tr></thead>
              <tbody>
                {dos.map((d) => (
                  <tr key={d.id} style={bodyRow}>
                    <td style={{ ...TD, fontWeight: 600 }}>{d.doNo}</td>
                    <td style={{ ...TD, ...MONO, textAlign: 'right' }}>{fmtQty(d.quantity)}</td>
                    <td style={{ ...TD, ...MONO }}>{fmtDate(d.doDate)}</td>
                    {canEdit && actions(d.id, () => setEditing({ step: 'do', item: d }))}
                  </tr>
                ))}
              </tbody>
            </TableBox>
          ))}

          {step === 'lifting' && (liftings.length === 0 ? (
            <EmptyBox icon="🚚" text={`No liftings yet.${canEdit ? ' Add the first one to unlock Payment Receipts.' : ''}`} />
          ) : (
            <TableBox minWidth={860}>
              <thead><tr style={headRow}>
                <th style={TH}>DO No</th>
                <th style={TH}>Lifting Date</th>
                <th style={{ ...TH, textAlign: 'right' }}>Quantity (MT)</th>
                <th style={TH}>Pay Due Date</th>
                <th style={{ ...TH, textAlign: 'right' }}>Amount Due</th>
                {canEdit && <th style={{ ...TH, textAlign: 'center' }}>Actions</th>}
              </tr></thead>
              <tbody>
                {liftings.map((l) => (
                  <tr key={l.id} style={bodyRow}>
                    <td style={{ ...TD, fontWeight: 600 }}>{l.doNo || dash}</td>
                    <td style={{ ...TD, ...MONO }}>{fmtDate(l.liftingDate)}</td>
                    <td style={{ ...TD, ...MONO, textAlign: 'right' }}>{fmtQty(l.quantity)}</td>
                    <td style={{ ...TD, ...MONO }}>{fmtDate(l.payDueDate)}</td>
                    <td style={{ ...TD, ...MONO, textAlign: 'right' }}>{fmtInr(l.amountDueInr)}</td>
                    {canEdit && actions(l.id, () => setEditing({ step: 'lifting', item: l }))}
                  </tr>
                ))}
              </tbody>
            </TableBox>
          ))}

          {step === 'receipt' && (receipts.length === 0 ? (
            <EmptyBox icon="💰" text={`No payment receipts yet.${canEdit ? ' Use “Add payment receipt” to record one.' : ''}`} />
          ) : (
            <TableBox minWidth={560}>
              <thead><tr style={headRow}>
                <th style={TH}>Date Received</th>
                <th style={{ ...TH, textAlign: 'right' }}>Amount Received</th>
                {canEdit && <th style={{ ...TH, textAlign: 'center' }}>Actions</th>}
              </tr></thead>
              <tbody>
                {receipts.map((r) => (
                  <tr key={r.id} style={bodyRow}>
                    <td style={{ ...TD, ...MONO }}>{fmtDate(r.receivedDate)}</td>
                    <td style={{ ...TD, ...MONO, textAlign: 'right', fontWeight: 700 }}>{fmtInr(r.amountReceivedInr)}</td>
                    {canEdit && actions(r.id, () => setEditing({ step: 'receipt', item: r }))}
                  </tr>
                ))}
              </tbody>
            </TableBox>
          ))}
        </>
      )}

      {canEdit && editing && (
        <EntryDialog
          key={`${editing.step}-${editing.item?.id ?? 'new'}`}
          saleId={saleId}
          editing={editing}
          dos={dos}
          onClose={() => setEditing(null)}
          onSaved={(item, s) => { applyWrite(editing.step, item, s); setEditing(null); }}
          onStale={async (s) => { await refetch(s); }}
        />
      )}
    </div>
  );
}

// ─── Summary strip ───────────────────────────────────────────────────────────

function SummaryStrip({ summary: s }: { summary: SaleFlowSummary }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
        <SummaryCard label="Ordered Qty" value={`${fmtQty(s.orderedQuantity)} MT`} />
        <SummaryCard label="DO Qty" value={`${fmtQty(s.totalDeliveryOrderQuantity)} MT`} />
        <SummaryCard label="Lifted Qty" value={`${fmtQty(s.totalLiftedQuantity)} MT`} color="var(--blue)" />
        <SummaryCard label="Remaining Qty" value={`${fmtQty(s.remainingQuantity)} MT`}
          color={s.remainingQuantity < 0 ? '#f56565' : undefined} />
        <SummaryCard label="Amount Due" value={fmtInr(s.totalAmountDueInr)} />
        <SummaryCard label="Received" value={fmtInr(s.totalAmountReceivedInr)} color="#48bb78" />
        <SummaryCard label="Outstanding" value={fmtInr(s.outstandingAmountInr)}
          color={s.outstandingAmountInr > 0 ? '#ed8936' : s.outstandingAmountInr < 0 ? '#f56565' : undefined} />
      </div>
      {s.overLifted && (
        <div style={{
          marginTop: 10, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 12px', borderRadius: 999,
          fontSize: 12, fontWeight: 700, background: 'rgba(237,137,54,0.12)', border: '1px solid rgba(237,137,54,0.4)', color: '#ed8936',
        }}>
          ⚠ Over-lifted by {fmtQty(Math.abs(s.remainingQuantity))} MT (allowed — please verify)
        </div>
      )}
    </div>
  );
}

// ─── Add / edit dialog ───────────────────────────────────────────────────────

type Kind = 'text' | 'qty' | 'amount' | 'date' | 'select';
interface FieldDef {
  key: string; label: string; kind: Kind; required?: boolean;
  /** For amounts: strictly greater than zero (otherwise ≥ 0). */
  positive?: boolean; placeholder?: string;
}

const FIELDS: Record<SaleFlowStep, FieldDef[]> = {
  do: [
    { key: 'doNo', label: 'DO No', kind: 'text', required: true, placeholder: 'e.g. DO-1' },
    { key: 'quantity', label: 'Quantity (MT)', kind: 'qty', required: true, placeholder: 'e.g. 20' },
    { key: 'doDate', label: 'Date', kind: 'date', required: true },
  ],
  lifting: [
    { key: 'deliveryOrderId', label: 'DO No', kind: 'select' },
    { key: 'liftingDate', label: 'Date of Lifting', kind: 'date' },
    { key: 'quantity', label: 'Quantity (MT)', kind: 'qty', placeholder: 'e.g. 10' },
    { key: 'payDueDate', label: 'Pay Due Date', kind: 'date' },
    { key: 'amountDueInr', label: 'Amount Due (INR)', kind: 'amount', placeholder: 'e.g. 1000000' },
  ],
  receipt: [
    { key: 'amountReceivedInr', label: 'Amount Received (INR)', kind: 'amount', positive: true, placeholder: 'e.g. 500000' },
    { key: 'receivedDate', label: 'Date Received', kind: 'date' },
  ],
};

const NOUN: Record<SaleFlowStep, string> = { do: 'Delivery Order', lifting: 'Lifting', receipt: 'Payment Receipt' };

function initialValues(step: SaleFlowStep, item: DeliveryOrder | Lifting | PaymentReceipt | null): Record<string, string> {
  const rec = (item ?? {}) as unknown as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const f of FIELDS[step]) {
    const v = rec[f.key];
    out[f.key] = v == null ? '' : f.kind === 'date' ? String(v).slice(0, 10) : String(v);
  }
  if (step === 'do' && !item) out.doDate = today();
  return out;
}

function validate(fields: FieldDef[], v: Record<string, string>) {
  const e: Record<string, string> = {};
  for (const f of fields) {
    const val = (v[f.key] ?? '').trim();
    if (!val) { if (f.required) e[f.key] = 'Required'; continue; }
    if (f.kind === 'text' && val.length > 100) e[f.key] = 'At most 100 characters';
    if (f.kind === 'date' && !DATE_RE.test(val)) e[f.key] = 'Invalid date';
    if (f.kind === 'qty') {
      if (!QTY_RE.test(val)) e[f.key] = 'Max 3 decimal places';
      else if (Number(val) <= 0) e[f.key] = 'Must be greater than 0';
    }
    if (f.kind === 'amount') {
      if (!AMOUNT_RE.test(val)) e[f.key] = 'Max 2 decimal places';
      else if (f.positive && Number(val) <= 0) e[f.key] = 'Must be greater than 0';
    }
  }
  return e;
}

/** Empty optional fields → null; numbers → JSON numbers. */
function toPayload(fields: FieldDef[], v: Record<string, string>) {
  const out: Record<string, string | number | null> = {};
  for (const f of fields) {
    const val = (v[f.key] ?? '').trim();
    out[f.key] = !val ? null : f.kind === 'qty' || f.kind === 'amount' ? Number(val) : val;
  }
  return out;
}

function EntryDialog({ saleId, editing, dos, onClose, onSaved, onStale }: {
  saleId: string;
  editing: NonNullable<Editing<DeliveryOrder | Lifting | PaymentReceipt>>;
  dos: DeliveryOrder[];
  onClose: () => void;
  onSaved: (item: DeliveryOrder | Lifting | PaymentReceipt, summary: SaleFlowSummary) => void;
  onStale: (step: SaleFlowStep) => Promise<void>;
}) {
  const { step, item } = editing;
  const fields = FIELDS[step];
  const [values, setValues] = useState(() => initialValues(step, item));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = (k: string) => (val: string) => {
    setValues((s) => ({ ...s, [k]: val }));
    setErrors((e) => { const n = { ...e }; delete n[k]; return n; });
  };

  /** Choosing a DO in the lifting form also takes that DO's quantity (still editable). */
  const pickDo = (id: string) => {
    const d = dos.find((x) => x.id === id);
    setValues((s) => ({ ...s, deliveryOrderId: id, ...(d ? { quantity: String(d.quantity) } : {}) }));
    setErrors((e) => { const n = { ...e }; delete n.deliveryOrderId; if (d) delete n.quantity; return n; });
  };

  const submit = async () => {
    if (saving) return;
    setFormError(null);
    const e = validate(fields, values);
    setErrors(e);
    if (Object.keys(e).length) return;

    const body = toPayload(fields, values);
    setSaving(true);
    try {
      let res: { summary: SaleFlowSummary; item: DeliveryOrder | Lifting | PaymentReceipt };
      if (step === 'do') {
        const p = body as unknown as Parameters<typeof createDeliveryOrder>[1];
        const r = item ? await updateDeliveryOrder(item.id, p) : await createDeliveryOrder(saleId, p);
        res = { summary: r.summary, item: r.deliveryOrder };
      } else if (step === 'lifting') {
        const p = body as unknown as Parameters<typeof createLifting>[1];
        const r = item ? await updateLifting(item.id, p) : await createLifting(saleId, p);
        res = { summary: r.summary, item: r.lifting };
      } else {
        const p = body as unknown as Parameters<typeof createPaymentReceipt>[1];
        const r = item ? await updatePaymentReceipt(item.id, p) : await createPaymentReceipt(saleId, p);
        res = { summary: r.summary, item: r.paymentReceipt };
      }
      toast.success(`${NOUN[step]} ${item ? 'updated' : 'added'}`);
      onSaved(res.item, res.summary);
    } catch (err) {
      const code = status(err);
      const msg = describeError(err);
      if (code === 400 && err instanceof ApiError) {
        const { errors: fe, rest } = parseFieldErrors(err.message, fields.map((f) => f.key));
        setErrors(fe);
        if (rest) setFormError(rest);
        if (fe.deliveryOrderId) await onStale('do'); // dropdown is stale
      } else if (code === 409 && /DO number already exists/i.test(msg)) {
        setErrors({ doNo: msg });
      } else if (code === 404) {
        toast.error(msg);
        await onStale(step);
        onClose();
      } else {
        setFormError(msg);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(0,0,0,0.6)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
      }}
    >
      <div style={{
        width: '100%', maxWidth: 560, maxHeight: '90vh', overflow: 'auto', borderRadius: 12,
        background: 'var(--navy-mid, #142240)', border: '1px solid var(--border)', boxShadow: '0 20px 60px rgba(0,0,0,0.7)',
      }}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', fontWeight: 700, fontSize: 17 }}>
          {item ? `Edit ${NOUN[step]}` : `Add ${NOUN[step]}`}
        </div>
        <form
          style={{ padding: 20 }}
          onSubmit={(ev) => { ev.preventDefault(); submit(); }}
        >
          <div className="form-grid">
            {fields.map((f) => (
              <FormField key={f.key} label={f.label} required={f.required} error={errors[f.key]}>
                {f.kind === 'select' ? (
                  <select className="fi" value={values[f.key]} onChange={(e) => pickDo(e.target.value)}>
                    <option value="">— No DO —</option>
                    {dos.map((d) => <option key={d.id} value={d.id}>{d.doNo}</option>)}
                  </select>
                ) : f.kind === 'date' ? (
                  <input className="fi" type="date" value={values[f.key]} onChange={(e) => set(f.key)(e.target.value)} />
                ) : f.kind === 'text' ? (
                  <input className="fi" maxLength={100} placeholder={f.placeholder} autoComplete="off"
                    value={values[f.key]} onChange={(e) => set(f.key)(e.target.value)} />
                ) : (
                  <input className="fi" type="text" inputMode="decimal" autoComplete="off" placeholder={f.placeholder}
                    value={values[f.key]}
                    onChange={f.kind === 'qty' ? numericChange(15, 3, set(f.key)) : numericChange(16, 2, set(f.key))} />
                )}
              </FormField>
            ))}
          </div>
          {step !== 'do' && (
            <div style={{ fontSize: 11, color: 'var(--gray)', marginTop: 8 }}>
              All fields are optional — fill in the rest later with Edit.
              {step === 'lifting' && ' Selecting a DO No fills its quantity; you can change it.'}
            </div>
          )}

          {formError && <div className="result err" style={{ marginTop: 12 }}>✗ {formError}</div>}

          <div className="btn-row">
            <button type="submit" className="btn btn-red" disabled={saving}>
              {saving ? '⏳ Saving…' : item ? '💾 Update' : '＋ Add'}
            </button>
            <button type="button" className="btn btn-ghost" disabled={saving} onClick={onClose}>Cancel</button>
          </div>
        </form>
      </div>
    </div>
  );
}
