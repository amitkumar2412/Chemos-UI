'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  fetchAllPurchases,
  fetchAllSalesComplete,
  searchPurchases,
  searchSales,
  confirmPurchase,
  unconfirmPurchase,
  cancelPurchase,
  confirmSale,
  unconfirmSale,
  cancelSale,
  fetchFeedOptions,
  getPortName,
  getProductName,
  getStatusName,
  getStatusId,
  type PurchaseOrder,
  type StatusValue,
} from '@/lib/api';
import type { SaleEntry, FeedOptions } from '@/lib/types';
import { useAppSelector } from '@/lib/redux/hooks';
import { ApiError } from '@/lib/apiClient';
import PurchaseDetailModal from '@/components/PurchaseDetailModal';
import PurchaseEditModal from '@/components/PurchaseEditModal';
import PurchaseReceiptModal from '@/components/PurchaseReceiptModal';
import type { ReceiptsPart } from '@/components/PurchaseReceiptsSection';
import SaleDetailModal from '@/components/SaleDetailModal';
import SaleEditModal from '@/components/SaleEditModal';
import SaleFlowModal, { SALE_FLOW_STEPS, type SaleFlowStep } from '@/components/SaleFlowModal';
import ActionMenu from '@/components/ActionMenu';
import SearchBox from '@/components/SearchBox';
import Toast from '@/components/Toast';
import { usePermissions } from '@/lib/permissions/usePermissions';

const EMPTY_OPTIONS: FeedOptions = {
  products: [], ports: [], companies: [], makes: [], packagings: [], origins: [], payments: [], shipments: [],
};

type FilterType = 'purchase' | 'sale';
type OrderAction = 'confirm' | 'unconfirm' | 'cancel';

const PAGE_SIZE = 15;
const SEARCH_LIMIT = 1000;

const ACTION_VERB: Record<OrderAction, string> = {
  confirm: 'confirmed',
  unconfirm: 'unconfirmed',
  cancel: 'cancelled',
};

const TH: React.CSSProperties = {
  padding: '16px',
  textAlign: 'left',
  fontSize: '12px',
  fontWeight: '600',
  color: 'var(--gray)',
};

export default function AdminPage() {
  const { can } = usePermissions();
  const router = useRouter();
  const { user, isAuthenticated } = useAppSelector((state) => state.auth);
  const [filter, setFilter] = useState<FilterType>('purchase');
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [saleOrders, setSaleOrders] = useState<SaleEntry[]>([]);
  const [purchasePage, setPurchasePage] = useState(0);
  const [salePage, setSalePage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  // null = no active search (show the full list)
  const [purchaseResults, setPurchaseResults] = useState<PurchaseOrder[] | null>(null);
  const [saleResults, setSaleResults] = useState<SaleEntry[] | null>(null);
  const [feedOptions, setFeedOptions] = useState<FeedOptions>(EMPTY_OPTIONS);
  const [actioning, setActioning] = useState<{ id: string; action: OrderAction } | null>(null);
  const [viewingPurchaseId, setViewingPurchaseId] = useState<string | null>(null);
  const [viewingSaleId, setViewingSaleId] = useState<string | null>(null);
  const [editingPurchaseId, setEditingPurchaseId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [receiptTarget, setReceiptTarget] = useState<{ id: string; part: ReceiptsPart } | null>(null);
  const [saleFlowTarget, setSaleFlowTarget] = useState<{ id: string; step: SaleFlowStep } | null>(null);
  const [toast, setToast] = useState<{ message: string; ok: boolean; visible: boolean }>({
    message: '', ok: true, visible: false,
  });

  const showToast = (message: string, ok: boolean) => {
    setToast({ message, ok, visible: true });
    setTimeout(() => setToast((t) => ({ ...t, visible: false })), 3000);
  };

  const canViewPurchases = can('purchases');
  const canViewSales = can('sales');

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const [purchases, sales] = await Promise.all([
        canViewPurchases ? fetchAllPurchases() : Promise.resolve([]),
        canViewSales ? fetchAllSalesComplete() : Promise.resolve([]),
      ]);
      setPurchaseOrders(purchases);
      setSaleOrders(sales);
    } catch (error) {
      console.error('Failed to load orders:', error);
    } finally {
      setLoading(false);
      setReloadTick((t) => t + 1);
    }
  }, [canViewPurchases, canViewSales]);

  // Server-side search: purchase search on the Purchase tab, sales search on the Sales tab
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setPurchaseResults(null);
      setSaleResults(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    // SearchBox already debounces typing, so search immediately here
    const timer = setTimeout(async () => {
      try {
        if (filter === 'purchase') {
          const res = await searchPurchases(q, 0, SEARCH_LIMIT);
          if (!cancelled) { setPurchaseResults(res.content ?? []); setPurchasePage(0); }
        } else {
          const res = await searchSales(q, 0, SEARCH_LIMIT);
          if (!cancelled) { setSaleResults(res.content ?? []); setSalePage(0); }
        }
      } catch (error) {
        console.error('Search failed:', error);
        if (!cancelled) {
          if (filter === 'purchase') setPurchaseResults([]);
          else setSaleResults([]);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [searchQuery, filter, reloadTick]);

  useEffect(() => {
    if (!canViewPurchases && canViewSales) setFilter('sale');
    else if (canViewPurchases) setFilter('purchase');
  }, [canViewPurchases, canViewSales]);

  useEffect(() => {
    if (filter === 'purchase') setPurchasePage(0);
    else setSalePage(0);
  }, [filter]);

  useEffect(() => {
    if (isAuthenticated) loadOrders();
    fetchFeedOptions().then(setFeedOptions).catch(() => {});
  }, [isAuthenticated, loadOrders]);

  const PURCHASE_ACTIONS: Record<OrderAction, (id: string) => Promise<PurchaseOrder>> = {
    confirm: confirmPurchase,
    unconfirm: unconfirmPurchase,
    cancel: cancelPurchase,
  };

  const SALE_ACTIONS: Record<OrderAction, (id: string) => Promise<SaleEntry>> = {
    confirm: confirmSale,
    unconfirm: unconfirmSale,
    cancel: cancelSale,
  };

  const handlePurchaseAction = async (id: string, action: OrderAction) => {
    setActioning({ id, action });
    try {
      const updated = await PURCHASE_ACTIONS[action](id);
      setPurchaseOrders((prev) => prev.map((o) => (o.id === id ? updated : o)));
      setPurchaseResults((prev) => prev && prev.map((o) => (o.id === id ? updated : o)));
      showToast(`Purchase order ${id} has been ${ACTION_VERB[action]}.`, true);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409) showToast(`This purchase order is already ${ACTION_VERB[action]}.`, false);
        else if (err.status === 403) showToast(`You do not have permission to ${action} purchase orders.`, false);
        else if (err.status === 404) showToast('Purchase order not found.', false);
        else showToast(`Error: ${err.message}`, false);
      }
    } finally {
      setActioning(null);
    }
  };

  const handleSaleAction = async (id: string, action: OrderAction) => {
    setActioning({ id, action });
    try {
      const updated = await SALE_ACTIONS[action](id);
      setSaleOrders((prev) => prev.map((o) => (o.id === id ? updated : o)));
      setSaleResults((prev) => prev && prev.map((o) => (o.id === id ? updated : o)));
      showToast(`Sale order ${id} has been ${ACTION_VERB[action]}.`, true);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409) showToast(`This sale order is already ${ACTION_VERB[action]}.`, false);
        else if (err.status === 403) showToast(`You do not have permission to ${action} sale orders.`, false);
        else if (err.status === 404) showToast('Sale order not found.', false);
        else showToast(`Error: ${err.message}`, false);
      }
    } finally {
      setActioning(null);
    }
  };

  if (!isAuthenticated || !user) {
    return (
      <div style={{ padding: '32px' }}>
        <AccessBlock
          icon="🔒"
          title="Authentication Required"
          message="Please login to access the admin panel"
          action={
            <button onClick={() => router.push('/dashboard')} style={btnStyle('var(--blue)')}>
              Go to Dashboard
            </button>
          }
        />
      </div>
    );
  }

  if (!canViewPurchases && !canViewSales) {
    return (
      <div style={{ padding: '32px' }}>
        <AccessBlock icon="⛔" title="Access Denied" message="You don't have permission to view this section" />
      </div>
    );
  }

  const shownPurchases = purchaseResults ?? purchaseOrders;
  const shownSales = saleResults ?? saleOrders;
  const purchaseTotalPages = Math.max(1, Math.ceil(shownPurchases.length / PAGE_SIZE));
  const saleTotalPages = Math.max(1, Math.ceil(shownSales.length / PAGE_SIZE));
  const pagedPurchaseOrders = shownPurchases.slice(
    purchasePage * PAGE_SIZE,
    purchasePage * PAGE_SIZE + PAGE_SIZE
  );
  const pagedSaleOrders = shownSales.slice(salePage * PAGE_SIZE, salePage * PAGE_SIZE + PAGE_SIZE);

  return (
    <div style={{ padding: '0', height: '100%' }}>
      {/* Header */}
      <div className="page-header">
        <div>
          <h1>Order Management Panel</h1>
          <p>
            {canViewPurchases && canViewSales
              ? 'Manage and review all purchase and sale orders'
              : canViewPurchases
              ? 'Manage and review purchase orders'
              : 'Manage and review sale orders'}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        {canViewPurchases && canViewSales && (
          <div
            style={{
              display: 'flex',
              gap: '8px',
              background: 'var(--card)',
              padding: '6px',
              borderRadius: '8px',
              border: '1px solid var(--border)',
            }}
          >
            <TabButton
              label={`Purchase (${purchaseOrders.length})`}
              active={filter === 'purchase'}
              color="var(--blue)"
              onClick={() => setFilter('purchase')}
            />
            <TabButton
              label={`Sales (${saleOrders.length})`}
              active={filter === 'sale'}
              color="var(--teal)"
              onClick={() => setFilter('sale')}
            />
          </div>
        )}
        </div>
      </div>

      <div className="page-content">
        <SearchBox
          onSearch={setSearchQuery}
          placeholder={filter === 'purchase' ? 'Search purchase orders by product, company…' : 'Search sales orders by product, company…'}
        />
        {loading || searching ? (
          <div style={{ textAlign: 'center', padding: '60px', color: 'var(--gray)' }}>
            {loading ? 'Loading orders…' : 'Searching…'}
          </div>
        ) : filter === 'purchase' && canViewPurchases ? (
          <>
            <PurchaseTable
              orders={pagedPurchaseOrders}
              actioning={actioning}
              onAction={handlePurchaseAction}
              onView={setViewingPurchaseId}
              onEdit={setEditingPurchaseId}
              onDataUpdater={(id, part) => setReceiptTarget({ id, part })}
            />
            <PaginationBar
              page={purchasePage}
              totalPages={purchaseTotalPages}
              totalItems={shownPurchases.length}
              pageSize={PAGE_SIZE}
              onPageChange={setPurchasePage}
            />
          </>
        ) : filter === 'sale' && canViewSales ? (
          <>
            <SaleTable
              orders={pagedSaleOrders}
              actioning={actioning}
              onAction={handleSaleAction}
              onView={setViewingSaleId}
              onEdit={(sale) => setEditingId(sale.id)}
              onSaleFlow={(id, step) => setSaleFlowTarget({ id, step })}
            />
            <PaginationBar
              page={salePage}
              totalPages={saleTotalPages}
              totalItems={shownSales.length}
              pageSize={PAGE_SIZE}
              onPageChange={setSalePage}
            />
          </>
        ) : null}
      </div>

      <PurchaseDetailModal purchaseId={viewingPurchaseId} onClose={() => setViewingPurchaseId(null)} />
      <PurchaseEditModal
        purchaseId={can('purchases', 'canEdit') ? editingPurchaseId : null}
        feedOptions={feedOptions}
        onClose={() => setEditingPurchaseId(null)}
        onSaved={loadOrders}
      />
      <PurchaseReceiptModal
        purchaseId={canViewPurchases ? receiptTarget?.id ?? null : null}
        part={receiptTarget?.part ?? 'quantity'}
        canEdit={can('purchases', 'canEdit')}
        onClose={() => setReceiptTarget(null)}
        onSaved={loadOrders}
      />
      <SaleDetailModal saleId={viewingSaleId} onClose={() => setViewingSaleId(null)} />
      <SaleEditModal
        saleId={can('sales', 'canEdit') ? editingId : null}
        feedOptions={feedOptions}
        onClose={() => setEditingId(null)}
        onSaved={loadOrders}
      />
      <SaleFlowModal
        saleId={canViewSales ? saleFlowTarget?.id ?? null : null}
        step={saleFlowTarget?.step ?? 'do'}
        canEdit={can('sales', 'canEdit')}
        onClose={() => setSaleFlowTarget(null)}
        onSaved={loadOrders}
      />
      <Toast message={toast.message} ok={toast.ok} visible={toast.visible} />
    </div>
  );
}

// ─── Action Menu Helper ────────────────────────────────────────────────────────

function orderActionItems(
  orderId: string,
  status: StatusValue | undefined,
  actioning: { id: string; action: OrderAction } | null,
  onAction: (id: string, action: OrderAction) => void
) {
  const busyAction = actioning?.id === orderId ? actioning.action : null;
  const statusId = (getStatusId(status) || getStatusName(status)).toUpperCase();
  const items = [];
  if (statusId !== 'CONFIRMED') {
    items.push({
      label: busyAction === 'confirm' ? 'Confirming…' : 'Confirm Order',
      onClick: () => onAction(orderId, 'confirm'),
      color: '#48bb78',
      disabled: busyAction !== null,
    });
  }
  if (statusId !== 'UNCONFIRMED') {
    items.push({
      label: busyAction === 'unconfirm' ? 'Unconfirming…' : 'Unconfirm Order',
      onClick: () => onAction(orderId, 'unconfirm'),
      color: '#ed8936',
      disabled: busyAction !== null,
    });
  }
  items.push({
    label: busyAction === 'cancel' ? 'Cancelling…' : 'Cancel Order',
    onClick: () => onAction(orderId, 'cancel'),
    color: '#f56565',
    disabled: busyAction !== null,
  });
  return items;
}

// ─── Purchase Table ───────────────────────────────────────────────────────────

function PurchaseTable({
  orders,
  actioning,
  onAction,
  onView,
  onEdit,
  onDataUpdater,
}: {
  orders: PurchaseOrder[];
  actioning: { id: string; action: OrderAction } | null;
  onAction: (id: string, action: OrderAction) => void;
  onView: (id: string) => void;
  onEdit: (id: string) => void;
  onDataUpdater: (id: string, part: ReceiptsPart) => void;
}) {
  const { can } = usePermissions();
  if (orders.length === 0) return <EmptyState label="purchase" />;
  return (
    <div
      className="table-scroll"
      style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: '12px' }}
    >
      <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '1000px' }}>
        <thead>
          <tr style={{ background: 'var(--navy-light)', borderBottom: '1px solid var(--border)' }}>
            <th style={TH}>ID</th>
            <th style={TH}>Product</th>
            <th style={TH}>Company From</th>
            <th style={TH}>Company To</th>
            <th style={{ ...TH, textAlign: 'right' }}>Qty (MT)</th>
            <th style={{ ...TH, textAlign: 'right' }}>Price (FC)</th>
            <th style={TH}>Currency</th>
            <th style={TH}>Delivery Term</th>
            <th style={TH}>Port</th>
            <th style={{ ...TH, textAlign: 'center' }}>Status</th>
            <th style={{ ...TH, textAlign: 'center' }}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => {
            return (
              <tr
                key={o.id}
                style={{ borderBottom: '1px solid var(--border)', transition: 'background 0.15s' }}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.02)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
              >
                <td style={{ padding: '16px', fontSize: '14px', color: 'var(--gray)' }}>{o.id}</td>
                <td style={{ padding: '16px', fontSize: '14px', fontWeight: '600' }}>{getProductName(o.product)}</td>
                <td style={{ padding: '16px', fontSize: '14px' }}>{o.companyFrom}</td>
                <td style={{ padding: '16px', fontSize: '14px', color: 'var(--gray)' }}>{o.companyTo}</td>
                <td style={{ padding: '16px', fontSize: '14px', textAlign: 'right' }}>
                  {o.quantity != null ? o.quantity.toLocaleString('en-IN') : '—'}
                </td>
                <td style={{ padding: '16px', fontSize: '14px', textAlign: 'right', fontWeight: '600' }}>
                  {o.priceFc != null ? o.priceFc.toLocaleString('en-IN') : '—'}
                </td>
                <td style={{ padding: '16px', fontSize: '14px' }}>{o.currency ?? '—'}</td>
                <td style={{ padding: '16px', fontSize: '14px' }}>{o.deliveryTerm ?? '—'}</td>
                <td style={{ padding: '16px', fontSize: '14px' }}>{getPortName(o.port)}</td>
                <td style={{ padding: '16px', textAlign: 'center' }}>
                  <StatusBadge status={o.status} />
                </td>
                <td style={{ padding: '16px', textAlign: 'center' }}>
                  <ActionMenu items={[
                    { label: 'View Details', onClick: () => onView(o.id) },
                    ...(can('purchases', 'canEdit') ? [{ label: 'Edit', onClick: () => onEdit(o.id) }] : []),
                    ...((getStatusId(o.status) || getStatusName(o.status)).toUpperCase() === 'CONFIRMED'
                      ? [
                          {
                            label: can('purchases', 'canEdit') ? 'Quantity Received' : 'View Quantity Received',
                            onClick: () => onDataUpdater(o.id, 'quantity'),
                            color: '#4299e1',
                          },
                          {
                            label: can('purchases', 'canEdit') ? 'Payments' : 'View Payments',
                            onClick: () => onDataUpdater(o.id, 'payment'),
                            color: '#48bb78',
                          },
                        ]
                      : []),
                    ...(can('purchases', 'canApprove') ? orderActionItems(o.id, o.status, actioning, onAction) : []),
                  ]} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ─── Sale Table ───────────────────────────────────────────────────────────────

function SaleTable({
  orders,
  actioning,
  onAction,
  onView,
  onEdit,
  onSaleFlow,
}: {
  orders: SaleEntry[];
  actioning: { id: string; action: OrderAction } | null;
  onAction: (id: string, action: OrderAction) => void;
  onView: (id: string) => void;
  onEdit: (sale: SaleEntry) => void;
  onSaleFlow: (id: string, step: SaleFlowStep) => void;
}) {
  const { can } = usePermissions();
  if (orders.length === 0) return <EmptyState label="sale" />;
  return (
    <div
      className="table-scroll"
      style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: '12px' }}
    >
      <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '1000px' }}>
        <thead>
          <tr style={{ background: 'var(--navy-light)', borderBottom: '1px solid var(--border)' }}>
            <th style={TH}>ID</th>
            <th style={TH}>Date</th>
            <th style={TH}>Product</th>
            <th style={TH}>Company To</th>
            <th style={TH}>Company From</th>
            <th style={{ ...TH, textAlign: 'right' }}>Qty (MT)</th>
            <th style={{ ...TH, textAlign: 'right' }}>Lifted Qty (MT)</th>
            <th style={{ ...TH, textAlign: 'right' }}>Price (₹)</th>
            <th style={TH}>Delivery Term</th>
            <th style={TH}>Port</th>
            <th style={{ ...TH, textAlign: 'center' }}>Status</th>
            <th style={{ ...TH, textAlign: 'center' }}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => {
            return (
              <tr
                key={o.id}
                style={{ borderBottom: '1px solid var(--border)', transition: 'background 0.15s' }}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.02)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
              >
                <td style={{ padding: '16px', fontSize: '14px', color: 'var(--gray)' }}>{o.id}</td>
                <td style={{ padding: '16px', fontSize: '14px', color: 'var(--gray)' }}>{o.date}</td>
                <td style={{ padding: '16px', fontSize: '14px', fontWeight: '600' }}>{getProductName(o.product)}</td>
                <td style={{ padding: '16px', fontSize: '14px' }}>{o.companyTo}</td>
                <td style={{ padding: '16px', fontSize: '14px', color: 'var(--gray)' }}>{o.companyFrom}</td>
                <td style={{ padding: '16px', fontSize: '14px', textAlign: 'right' }}>
                  {o.quantity != null ? o.quantity.toLocaleString('en-IN') : '—'}
                </td>
                <td style={{ padding: '16px', fontSize: '14px', textAlign: 'right' }}>
                  {o.liftedQty != null ? o.liftedQty.toLocaleString('en-IN') : '—'}
                </td>
                <td style={{ padding: '16px', fontSize: '14px', textAlign: 'right', fontWeight: '600' }}>
                  {o.price != null ? `₹${o.price.toLocaleString('en-IN')}` : '—'}
                </td>
                <td style={{ padding: '16px', fontSize: '14px' }}>{o.deliveryTerm ?? '—'}</td>
                <td style={{ padding: '16px', fontSize: '14px' }}>{getPortName(o.port)}</td>
                <td style={{ padding: '16px', textAlign: 'center' }}>
                  <StatusBadge status={o.status} />
                </td>
                <td style={{ padding: '16px', textAlign: 'center' }}>
                  <ActionMenu items={[
                    { label: 'View Details', onClick: () => onView(o.id) },
                    ...(can('sales', 'canEdit') ? [{ label: 'Edit', onClick: () => onEdit(o) }] : []),
                    ...((getStatusId(o.status) || getStatusName(o.status)).toUpperCase() === 'CONFIRMED'
                      // Sale Flow (post-confirmation): Delivery Orders → Liftings → Payment Receipts
                      ? SALE_FLOW_STEPS.map((s, i) => ({
                          label: `${i + 1}. ${s.label}`,
                          onClick: () => onSaleFlow(o.id, s.id),
                          color: i === 2 ? '#48bb78' : '#4299e1',
                        }))
                      : []),
                    ...(can('sales', 'canApprove') ? orderActionItems(o.id, o.status, actioning, onAction) : []),
                  ]} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status?: StatusValue }) {
  const name = getStatusName(status);
  const id = getStatusId(status) || name;
  const map: Record<string, { bg: string; color: string }> = {
    CONFIRMED:   { bg: 'rgba(72,187,120,0.15)', color: '#48bb78' },
    UNCONFIRMED: { bg: 'rgba(237,137,54,0.15)', color: '#ed8936' },
    CANCELLED:   { bg: 'rgba(245,101,101,0.15)', color: '#f56565' },
  };
  const style = map[id.toUpperCase()] ?? { bg: 'rgba(160,174,192,0.15)', color: '#a0aec0' };
  return (
    <span
      style={{
        display: 'inline-block',
        padding: '3px 10px',
        borderRadius: '999px',
        fontSize: '11px',
        fontWeight: '600',
        letterSpacing: '0.04em',
        textTransform: 'uppercase',
        background: style.bg,
        color: style.color,
      }}
    >
      {name}
    </span>
  );
}

function PaginationBar({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}) {
  if (totalItems === 0) return null;
  const startEntry = page * pageSize + 1;
  const endEntry = Math.min(page * pageSize + pageSize, totalItems);

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: '16px',
        padding: '0 4px',
        flexWrap: 'wrap',
        gap: '12px',
      }}
    >
      <span style={{ fontSize: '13px', color: 'var(--gray)' }}>
        Showing {startEntry}–{endEntry} of {totalItems} orders
      </span>

      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <PaginationButton label="«" onClick={() => onPageChange(0)} disabled={page === 0} />
        <PaginationButton label="‹" onClick={() => onPageChange(page - 1)} disabled={page === 0} />

        {buildPageRange(page, totalPages).map((item, i) =>
          item === '...' ? (
            <span key={`ellipsis-${i}`} style={{ padding: '0 4px', color: 'var(--gray)', fontSize: '14px' }}>
              …
            </span>
          ) : (
            <PaginationButton
              key={item}
              label={String((item as number) + 1)}
              onClick={() => onPageChange(item as number)}
              active={item === page}
            />
          )
        )}

        <PaginationButton
          label="›"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages - 1}
        />
        <PaginationButton
          label="»"
          onClick={() => onPageChange(totalPages - 1)}
          disabled={page >= totalPages - 1}
        />
      </div>
    </div>
  );
}

function PaginationButton({
  label,
  onClick,
  disabled = false,
  active = false,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        minWidth: '34px',
        height: '34px',
        padding: '0 8px',
        border: `1px solid ${active ? 'var(--blue)' : 'var(--border)'}`,
        borderRadius: '6px',
        background: active ? 'var(--blue)' : 'var(--card)',
        color: active ? 'white' : disabled ? 'var(--gray)' : 'var(--text)',
        fontSize: '13px',
        fontWeight: active ? '600' : '400',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.4 : 1,
        transition: 'all 0.15s',
      }}
    >
      {label}
    </button>
  );
}

function buildPageRange(current: number, total: number): (number | '...')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i);

  const pages: (number | '...')[] = [];
  const addPage = (p: number) => pages.push(p);
  const addEllipsis = () => {
    if (pages[pages.length - 1] !== '...') pages.push('...');
  };

  addPage(0);
  if (current > 3) addEllipsis();

  const start = Math.max(1, current - 1);
  const end = Math.min(total - 2, current + 1);
  for (let i = start; i <= end; i++) addPage(i);

  if (current < total - 4) addEllipsis();
  addPage(total - 1);

  return pages;
}

function TabButton({
  label,
  active,
  color,
  onClick,
}: {
  label: string;
  active: boolean;
  color: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: '10px 24px',
        background: active ? color : 'transparent',
        color: active ? 'white' : 'var(--text)',
        border: 'none',
        borderRadius: '6px',
        fontSize: '14px',
        fontWeight: '600',
        cursor: 'pointer',
        transition: 'all 0.2s',
      }}
    >
      {label}
    </button>
  );
}

function EmptyState({ label }: { label: string }) {
  return (
    <div
      style={{
        textAlign: 'center',
        padding: '60px',
        background: 'var(--card)',
        borderRadius: '12px',
        border: '2px dashed var(--border)',
      }}
    >
      <div style={{ fontSize: '48px', marginBottom: '16px' }}>📋</div>
      <h3 style={{ fontSize: '18px', fontWeight: '600', marginBottom: '8px' }}>
        No {label} orders found
      </h3>
      <p style={{ color: 'var(--gray)' }}>Orders will appear here once created</p>
    </div>
  );
}

function AccessBlock({
  icon,
  title,
  message,
  action,
}: {
  icon: string;
  title: string;
  message: string;
  action?: React.ReactNode;
}) {
  return (
    <div
      style={{
        textAlign: 'center',
        padding: '60px',
        background: 'var(--card)',
        borderRadius: '12px',
        border: '2px dashed var(--border)',
      }}
    >
      <div style={{ fontSize: '48px', marginBottom: '16px' }}>{icon}</div>
      <h3 style={{ fontSize: '18px', fontWeight: '600', marginBottom: '8px' }}>{title}</h3>
      <p style={{ color: 'var(--gray)', marginBottom: action ? '20px' : 0 }}>{message}</p>
      {action}
    </div>
  );
}

function btnStyle(bg: string): React.CSSProperties {
  return {
    padding: '10px 24px',
    background: bg,
    color: 'white',
    border: 'none',
    borderRadius: '6px',
    fontSize: '14px',
    fontWeight: '600',
    cursor: 'pointer',
  };
}
