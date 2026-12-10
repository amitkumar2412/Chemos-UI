'use client';

import Modal from './Modal';
import PurchaseReceiptsSection, { type ReceiptsPart } from './PurchaseReceiptsSection';

interface Props {
  purchaseId: string | null;
  /** Which part to open: quantity received or payments. */
  part: ReceiptsPart;
  /** Users with purchases canEdit may add / edit / delete. Others get a read-only view. */
  canEdit: boolean;
  onClose: () => void;
  /** Called after every successful mutation so the parent can refresh purchase details. */
  onSaved: () => void;
}

const TITLES: Record<ReceiptsPart, string> = {
  quantity: 'Quantity Received',
  payment: 'Payments',
  both: 'Receipts & Payments',
};

export default function PurchaseReceiptModal({ purchaseId, part, canEdit, onClose, onSaved }: Props) {
  if (!purchaseId) return null;
  return (
    <Modal isOpen={true} onClose={onClose} title={`${TITLES[part]} — ${purchaseId}`} size="xlarge">
      <div className="card">
        <div className="card-body">
          <PurchaseReceiptsSection key={`${purchaseId}-${part}`} purchaseId={purchaseId} part={part} canEdit={canEdit} onChanged={onSaved} />
          <div className="btn-row">
            <button className="btn btn-ghost" onClick={onClose}>Close</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
