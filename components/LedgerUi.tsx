'use client';

// Shared building blocks for the Purchase Receipts and Sale Liftings registers.

import { ApiError } from '@/lib/apiClient';

// ─── Shared helpers ───────────────────────────────────────────────────────────

export const QTY_RE = /^\d{1,15}(\.\d{1,3})?$/;    // ≤3 decimals
export const AMOUNT_RE = /^\d{1,16}(\.\d{1,2})?$/; // ≤2 decimals
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const TH: React.CSSProperties = {
  padding: '10px 14px', textAlign: 'left', fontSize: '11px',
  fontWeight: 700, color: 'var(--gray)', letterSpacing: '0.06em', textTransform: 'uppercase', whiteSpace: 'nowrap',
};
export const TD: React.CSSProperties = { padding: '12px 14px', fontSize: '13px', verticalAlign: 'middle' };
export const MONO: React.CSSProperties = { fontFamily: 'JetBrains Mono, monospace' };
export const SECTION_LABEL: React.CSSProperties = {
  fontSize: 12, fontWeight: 700, color: 'var(--gray)', letterSpacing: '0.06em', textTransform: 'uppercase',
};

export const fmtQty = (n: number | null | undefined) =>
  n == null ? '—' : n.toLocaleString('en-IN', { maximumFractionDigits: 3 });
export const fmtInr = (n: number | null | undefined) =>
  n == null ? '—' : '₹ ' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function fmtDate(s: string | null | undefined) {
  if (!s) return '—';
  const d = new Date(s);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function fmtDateTime(s: string | null | undefined) {
  if (!s) return '—';
  const d = new Date(s);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}

export const byCreatedAt = <T extends { createdAt: string }>(list: T[]) =>
  list.slice().sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));

/** Backend message when present, otherwise a status-specific fallback. */
export function errorMessage(err: unknown, action: string): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Your session has expired. Please log in again.';
    if (err.status >= 500) {
      return `Server error (HTTP ${err.status}) while trying to ${action}. This is a backend problem — please check the server logs. Details: ${err.message}`;
    }
    if (err.status === 403) return `Access denied — you do not have permission to ${action}, or you are not the owner of this record.`;
    if (err.message && err.message !== 'Request failed') return err.message;
    if (err.status === 404) return 'Not found — it may have been deleted by someone else.';
  }
  return err instanceof Error ? err.message : 'Something went wrong.';
}

/**
 * 400 messages list the invalid fields joined by ", ". Map each part to the form field
 * it names; anything that cannot be mapped is returned as a general message.
 */
export function mapFieldErrors<K extends string>(message: string, fields: readonly K[]) {
  const errors: Partial<Record<K, string>> = {};
  const rest: string[] = [];
  for (const part of message.split(', ').map((p) => p.trim()).filter(Boolean)) {
    const field = fields.find((f) => new RegExp(`\\b${f}\\b`).test(part));
    if (field) {
      const text = part.replace(new RegExp(`^\\s*${field}\\s*[:\\-]?\\s*`), '');
      errors[field] = errors[field] ? `${errors[field]}; ${text || part}` : (text || part);
    } else {
      rest.push(part);
    }
  }
  return { errors, rest: rest.join(', ') };
}

/** Numeric text input handler: digits + one dot, capped integer/decimal digits. */
export function numericChange(maxInt: number, maxDec: number, apply: (v: string) => void) {
  const re = new RegExp(`^\\d{0,${maxInt}}(\\.\\d{0,${maxDec}})?$`);
  return (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value.replace(/,/g, '');
    if (v === '' || re.test(v)) apply(v);
  };
}

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// ─── Small UI pieces ──────────────────────────────────────────────────────────

export function PartHeader({ title, action, refreshing }: { title: string; action?: React.ReactNode; refreshing?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, margin: '4px 0 10px', minHeight: 36 }}>
      <div style={{ ...SECTION_LABEL, display: 'flex', gap: 8 }}>
        {title}
        {refreshing && <span style={{ fontWeight: 500, textTransform: 'none', letterSpacing: 0 }}>· refreshing…</span>}
      </div>
      {action}
    </div>
  );
}

export function TableBox({ minWidth, children }: { minWidth: number; children: React.ReactNode }) {
  return (
    <div className="table-scroll" style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, marginBottom: 24 }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', minWidth }}>{children}</table>
    </div>
  );
}

export function FormCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '16px 18px', marginBottom: 16, background: 'var(--card)' }}>
      <div style={{ ...SECTION_LABEL, marginBottom: 12, color: 'var(--text)' }}>{title}</div>
      {children}
    </div>
  );
}

export function FormField({ label, required, error, children }: {
  label: string; required?: boolean; error?: string; children: React.ReactNode;
}) {
  return (
    <div className="fg">
      <label className="fl">{label} {required && <span className="req">*</span>}</label>
      <div style={error ? { borderRadius: 6, boxShadow: '0 0 0 1px #f56565' } : undefined}>{children}</div>
      {error && <div style={{ fontSize: 11, color: '#f56565' }}>{error}</div>}
    </div>
  );
}

export function RowActions({ confirming, deleting, disabled, onEdit, onAskDelete, onConfirm, onCancel }: {
  confirming: boolean; deleting: boolean; disabled: boolean;
  onEdit: () => void; onAskDelete: () => void; onConfirm: () => void; onCancel: () => void;
}) {
  if (confirming) {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <span style={{ fontSize: 12, color: 'var(--gray)' }}>Delete?</span>
        <RowButton color="#f56565" disabled={deleting} onClick={onConfirm}>{deleting ? 'Deleting…' : 'Yes'}</RowButton>
        <RowButton disabled={deleting} onClick={onCancel}>No</RowButton>
      </span>
    );
  }
  return (
    <span style={{ display: 'inline-flex', gap: 6 }}>
      <RowButton color="var(--blue)" disabled={disabled} onClick={onEdit}>Edit</RowButton>
      <RowButton color="#f56565" disabled={disabled} onClick={onAskDelete}>Delete</RowButton>
    </span>
  );
}

export function RowButton({ children, onClick, color, disabled }: {
  children: React.ReactNode; onClick: () => void; color?: string; disabled?: boolean;
}) {
  return (
    <button onClick={onClick} disabled={disabled} style={{
      background: 'transparent', border: '1px solid var(--border)', borderRadius: 6,
      color: color ?? 'var(--gray)', cursor: disabled ? 'not-allowed' : 'pointer',
      padding: '4px 10px', fontSize: 12, fontFamily: 'inherit', opacity: disabled ? 0.5 : 1,
    }}>
      {children}
    </button>
  );
}

export function EmptyBox({ icon, text }: { icon: string; text: string }) {
  return (
    <div style={{ textAlign: 'center', padding: '28px', color: 'var(--gray)', fontSize: 13, border: '2px dashed var(--border)', borderRadius: 10, marginBottom: 24 }}>
      <div style={{ fontSize: 26, marginBottom: 6 }}>{icon}</div>
      {text}
    </div>
  );
}

export function SummaryCard({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div style={{ padding: '12px 14px', background: 'var(--navy-light)', border: '1px solid var(--border)', borderRadius: 8 }}>
      <div style={{ fontSize: 10, color: 'var(--gray)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 700, ...MONO, color: color ?? 'var(--text)' }}>{value}</div>
    </div>
  );
}
