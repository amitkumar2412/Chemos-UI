'use client';

import { useState, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import AutocompleteInput from './AutocompleteInput';
import CompanyAutocompleteInput from './CompanyAutocompleteInput';
import ProductAutocompleteInput from './ProductAutocompleteInput';
import CountryAutocompleteInput from './CountryAutocompleteInput';
import VesselAutocompleteInput from './VesselAutocompleteInput';
import PortAutocompleteInput from './PortAutocompleteInput';
import PortMultiAutocompleteInput from './PortMultiAutocompleteInput';
import { fetchMarketStatuses, fetchPaymentTerms, purchaseFileNoExists } from '@/lib/api';
import type {
  FeedOptions,
  SalePunchPayload,
  MarketStatusType,
  MarketStatusOption,
  PaymentTermOption,
  CreatePunchResponse,
} from '@/lib/types';

interface SaleEntryCardProps {
  feedOptions: FeedOptions;
  onSubmit: (payload: SalePunchPayload) => Promise<CreatePunchResponse>;
  initialData?: any;
}


const DELIVERY_TERMS = ['CIF', 'CFR', 'FOB' ,'FOR DELIVERED', 'EX-WORKS' ];
const PURCHASE_TYPES = ['Import', 'HSS', 'Local', 'Tow'];

function getDeliveryTerms(purchaseType: string): string[] {
  if (['Import', 'Export', 'HSS'].includes(purchaseType)) return ['CIF', 'FOB', 'CFR'];
  return DELIVERY_TERMS;
}


export default function SaleEntryCard({ feedOptions, onSubmit, initialData }: SaleEntryCardProps) {
  // Form state
  const [companyTo, setCompanyTo] = useState('');
  const COMPANY_TO_OPTIONS = [
    'KLJ Resources',
    'Sidhe Petrochemical',
    'Sidhgun Technologies',
  ];
  const [purchaseType, setPurchaseType] = useState(initialData?.purchase_type || '');
  const [fileNo, setFileNo] = useState(initialData?.file_no || '');
  const [sumairoLink, setSumairoLink] = useState(initialData?.sumairo_link_field || '');
  const [fileNoError, setFileNoError] = useState<string | null>(null);
  const DUP_MSG = 'This File No already exists. Please use a different one.';
  const checkFileNo = async (): Promise<boolean> => {
    if (!fileNo.trim()) return false;
    try {
      const dup = await purchaseFileNoExists(fileNo);
      setFileNoError(dup ? DUP_MSG : null);
      return dup;
    } catch {
      return false; // can't verify (network error) — don't block the user
    }
  };
  const [companyFrom, setCompanyFrom] = useState(initialData?.company_from || '');
  const [product, setProduct] = useState(initialData?.product || '');
  const [productId, setProductId] = useState('');
  const [vesselName, setVesselName] = useState('');
  // Set when a suggestion is picked; otherwise the user types shipIdInput manually.
  const [selectedShipId, setSelectedShipId] = useState<number | null>(null);
  const [shipIdInput, setShipIdInput] = useState('');
  const [shipmentStart, setShipmentStart] = useState('');
  const [shipmentEnd, setShipmentEnd] = useState('');
  const [quantity, setQuantity] = useState(initialData?.quantity ? String(initialData.quantity) : '');
  const [priceFc, setPriceFc] = useState(initialData?.price_fc ? String(initialData.price_fc) : '');
  const [currency, setCurrency] = useState(initialData?.currency || 'USD');
  const [offerUsd, setOfferUsd] = useState('');
  const [exchangeRate, setExchangeRate] = useState(initialData?.exchange_rate ? String(initialData.exchange_rate) : '');
  const [deliveryTerm, setDeliveryTerm] = useState('');
  const [paymentDays, setPaymentDays] = useState('');
  const [port, setPort] = useState(initialData?.port || '');
  const [dischargePorts, setDischargePorts] = useState<string[]>(initialData?.discharge_ports || []);
  const [marketPrice, setMarketPrice] = useState(initialData?.market_price ? String(initialData.market_price) : '');
  const [marketStatus, setMarketStatus] = useState<MarketStatusType>('');
  const [marketStatusOptions, setMarketStatusOptions] = useState<MarketStatusOption[]>([]);
  const [costPrice, setCostPrice] = useState('');
  const [replacementCost, setReplacementCost] = useState('');

  const [expense, setExpense] = useState('');
  const [customDuty, setCustomDuty] = useState('');
  const [sws, setSws] = useState('');
  const [otherExpense, setOtherExpense] = useState('');
  const [addUsd, setAddUsd] = useState(initialData?.add_usd ? String(initialData.add_usd) : '');

  const [make, setMake] = useState('');
  const [packaging, setPackaging] = useState('');
  const [origin, setOrigin] = useState(initialData?.origin || '');
  const [originId, setOriginId] = useState('');
  const [priceType, setPriceType] = useState(initialData?.price_type || 'Fixed Price');
  const [paymentTerm, setPaymentTerm] = useState(initialData?.payment_term ? String(initialData.payment_term) : '');
  const [paymentTermOptions, setPaymentTermOptions] = useState<PaymentTermOption[]>([]);
  const [etd, setEtd] = useState(initialData?.etd || '');
  const [eta, setEta] = useState(initialData?.eta || '');

  // Price (₹/kg) = Price(FC) × Exchange Rate / 1000
  const computedPriceInr =
    ((parseFloat(priceFc) || 0) * (parseFloat(exchangeRate) || 0)) / 1000;
  const priceDisplay =
    computedPriceInr > 0
      ? computedPriceInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : '';

  const bcdAmount = (parseFloat(customDuty) || 0) / 100 * computedPriceInr;
  const swsAmount = bcdAmount * (parseFloat(sws) || 0) / 100;
  // ADD (₹) = Exchange Rate × ADD ($/MT)
  const computedAddInr = (parseFloat(exchangeRate) || 0) * (parseFloat(addUsd) || 0);
  const addInrDisplay =
    computedAddInr > 0
      ? computedAddInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : '';
  const computedTotalPrice =
    computedPriceInr + bcdAmount + swsAmount + computedAddInr + (parseFloat(otherExpense) || 0);
  const totalPriceDisplay =
    computedTotalPrice > 0
      ? computedTotalPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : '';

  // UI state
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false); // synchronous guard — state update alone is too late
  const [dateStamp, setDateStamp] = useState('');
  const [orderDate, setOrderDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Live clock for the card header
  useEffect(() => {
    const update = () => {
      const now = new Date();
      const d = now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
      const t = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
      setDateStamp(`${d}  ·  ${t}`);
    };
    update();
    const id = setInterval(update, 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    fetchMarketStatuses().then(setMarketStatusOptions).catch(() => {});
  }, []);

  useEffect(() => {
    fetchPaymentTerms().then(setPaymentTermOptions).catch(() => {});
  }, []);

  const clearForm = () => {
    setCompanyTo(''); setCompanyFrom(''); setProduct(''); setProductId(''); setVesselName('');
    setSelectedShipId(null); setShipIdInput('');
    setShipmentStart(''); setShipmentEnd(''); setQuantity(''); setPriceFc(''); setCurrency('USD'); setOfferUsd(''); setExchangeRate('');
    setDeliveryTerm(''); setPaymentDays(''); setPort(''); setMarketPrice('');
    setMarketStatus(''); setCostPrice(''); setReplacementCost(''); setMake('');
    setExpense(''); setCustomDuty(''); setSws(''); setOtherExpense('');
    setPurchaseType('');
    setFileNo(''); setFileNoError(null);
    setPackaging(''); setOrigin(''); setOriginId('');
    setDischargePorts([]);
    setPriceType('Fixed Price');
    setPaymentTerm('');
    setEtd('');
    setEta('');
    setAddUsd('');
    setOrderDate(new Date().toISOString().slice(0, 10));
  };

  const handleSubmit = async () => {
    if (submittingRef.current) return; // block concurrent submissions synchronously
    const qty = parseFloat(quantity);
    const fc = parseFloat(priceFc) || 0;
    const exRate = parseFloat(exchangeRate) || 0;
    const shipName = vesselName.trim();
    const shipId = selectedShipId ?? (/^\d+$/.test(shipIdInput.trim()) ? Number(shipIdInput.trim()) : NaN);

    const missing: string[] = [];
    if (!fileNo.trim()) missing.push('File No');
    if (!shipName) missing.push('Vessel Name');
    if (!Number.isSafeInteger(shipId) || shipId <= 0) missing.push('Ship ID');
    if (!companyTo) missing.push('Company To');
    if (!companyFrom) missing.push('Company From');
    if (!product) missing.push('Product');
    if (!Number.isFinite(qty) || qty <= 0) missing.push('Quantity');
    if (!port) missing.push('Port');
    if (!origin) missing.push('Origin');
    if (!marketStatus) missing.push('Market Status');
    if (!dischargePorts.length) missing.push('Discharge Ports');
    if (missing.length) {
      toast.error('Please fill: ' + missing.join(', '));
      return;
    }

    const priceTypeMap: Record<string, string> = {
      'Fixed Price': 'FIXED',
      'Formula Price': 'FORMULA',
    };

    submittingRef.current = true;
    setSubmitting(true);
    try {
      if (await checkFileNo()) {
        toast.error(DUP_MSG);
        return;
      }
      const data = await onSubmit({
        company_to: companyTo,
        purchase_type: purchaseType,
        file_no: fileNo.trim(),
        sumairo_link_field: sumairoLink.trim() || undefined,
        company_from: companyFrom,
        product: productId || product,
        ship_id: shipId,
        ship_name: shipName,
        vessel_name: shipName,
        shipment: shipmentStart && shipmentEnd ? `${shipmentStart} to ${shipmentEnd}` : '',
        quantity: qty,
        price_fc: fc,
        currency,
        offer_usd: fc,
        exchange_rate: exRate,
        price_inr: computedPriceInr,
        delivery_term: deliveryTerm,
        payment_days: parseFloat(paymentDays) || 0,
        port,
        market_price: parseFloat(marketPrice) || 0,
        market_status: marketStatus,
        cost_price: parseFloat(costPrice) || 0,
        replacement_cost: parseFloat(replacementCost) || 0,
        make,
        packaging,
        origin: originId || origin,
        expense: parseFloat(expense) || 0,
        custom_duty: parseFloat(customDuty) || 0,
        sws: parseFloat(sws) || 0,
        add: computedAddInr,
        other_expense: parseFloat(otherExpense) || 0,
        add_usd: parseFloat(addUsd) || 0,
        discharge_ports: dischargePorts.join(', '),
        price_type: priceTypeMap[priceType] ?? priceType,
        payment_term: paymentTerm ? parseInt(paymentTerm, 10) : undefined,
        etd: etd || undefined,
        eta: eta || undefined,
      } as any);
      const orderId = data?.id ?? data?.data?.id ?? data?.data?.purchaseId ?? data?.data?.purchase_id;
      const summary = `${product} · ${qty.toLocaleString('en-IN')} MT`;
      toast.success(
        orderId !== undefined && orderId !== null && orderId !== ''
          ? `Order #${orderId} created — ${summary}`
          : `Order created — ${summary}`
      );
      clearForm();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="card">
      <div className="card-head">
        <div className="card-t"> New Purchase</div>
        <div className="card-meta">{dateStamp}</div>
      </div>
      <div className="card-body">

        <div className="form-grid top-row">
          <div className="fg">
            <label className="fl">Purchase Type</label>
            <select className="fi" value={purchaseType} onChange={e => {
              const t = e.target.value;
              setPurchaseType(t);
              if (!getDeliveryTerms(t).includes(deliveryTerm)) setDeliveryTerm('');
            }}>
              <option value="">Select…</option>
              {PURCHASE_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <div className="fg">
            <label className="fl">Date</label>
            <input className="fi" type="date" value={orderDate} onChange={e => setOrderDate(e.target.value)} />
          </div>
          <div className="fg">
            <label className="fl">File No <span className="req">*</span></label>
            <input className="fi" id="f-file-no" value={fileNo}
              onChange={e => { setFileNo(e.target.value); setFileNoError(null); }}
              onBlur={() => void checkFileNo()}
              aria-invalid={!!fileNoError}
              style={fileNoError ? { borderColor: 'var(--red, #dc2626)' } : undefined}
              placeholder="e.g. FN-2026-001" />
            {fileNoError && <div style={{ color: 'var(--red, #dc2626)', fontSize: '12px', marginTop: '4px' }}>{fileNoError}</div>}
          </div>
          <div className="fg">
            <label className="fl">Sumairo Link Number</label>
            <input className="fi" id="f-sumairo-link" value={sumairoLink}
              onChange={e => setSumairoLink(e.target.value)}
              placeholder="e.g. PO123" />
          </div>
        </div>

        <div className="form-grid">
          {/* Buyer */}
          <div className="fg">
            <label className="fl">Buyer <span className="req">*</span></label>
            <AutocompleteInput id="f-company-to" value={companyTo} onChange={setCompanyTo}
              options={COMPANY_TO_OPTIONS} placeholder="Buyer / customer name" />
          </div>

          {/* Seller */}
          <div className="fg">
            <label className="fl">Seller <span className="req">*</span></label>
            <CompanyAutocompleteInput id="f-company-from" value={companyFrom} onChange={setCompanyFrom}
              placeholder="Seller / supplier name" allowCreate={false} />
          </div>

          {/* Product, Origin, Make */}
          <div className="fg">
            <label className="fl">Product <span className="req">*</span></label>
            <ProductAutocompleteInput id="f-product" value={product}
              onChange={val => { setProduct(val); setProductId(''); }}
              onSelect={p => setProductId(p.id)}
              placeholder="e.g. VAM (Carbide Base)" />
          </div>
          <div className="fg">
            <label className="fl">Origin <span className="req">*</span></label>
            <CountryAutocompleteInput id="f-origin" value={origin}
              onChange={val => { setOrigin(val); setOriginId(''); }}
              onSelect={country => setOriginId(country.id)}
              placeholder="Country of origin" />
          </div>
          <div className="fg">
            <label className="fl">Make</label>
            <AutocompleteInput id="f-make" value={make} onChange={setMake}
              options={feedOptions.makes} placeholder="Manufacturer" />
          </div>

          {/* Vessel, Shipment, Load Port */}
          <div className="fg">
            <label className="fl">Vessel Name <span className="req">*</span></label>
            <VesselAutocompleteInput id="f-vessel" value={vesselName}
              onChange={val => { setVesselName(val); setSelectedShipId(null); setShipIdInput(''); }}
              onSelect={v => { setSelectedShipId(v.shipId); setShipIdInput(String(v.shipId)); }}
              placeholder="Search vessel name…" />
          </div>
          <div className="fg">
            <label className="fl">Ship ID <span className="req">*</span></label>
            <input className="fi" id="f-ship-id" inputMode="numeric" value={selectedShipId !== null ? String(selectedShipId) : shipIdInput}
              readOnly={selectedShipId !== null}
              onChange={e => setShipIdInput(e.target.value.replace(/\D/g, ''))}
              placeholder="Auto-filled when a vessel is selected" />
          </div>
          <div className="fg">
            <label className="fl">Shipment Start</label>
            <input className="fi" type="date" value={shipmentStart} onChange={e => setShipmentStart(e.target.value)} />
          </div>
          <div className="fg">
            <label className="fl">Shipment End</label>
            <input className="fi" type="date" value={shipmentEnd} onChange={e => setShipmentEnd(e.target.value)} />
          </div>
          <div className="fg">
            <label className="fl">Load Port <span className="req">*</span></label>
            <PortAutocompleteInput id="f-port" value={port} onChange={setPort}
              placeholder="Search or add port…" />
          </div>

          <div className="fg">
            <label className="fl">Discharge Ports <span className="req">*</span></label>
            <PortMultiAutocompleteInput value={dischargePorts} onChange={setDischargePorts}
              placeholder="Search or add ports…" />
          </div>

          {/* Packaging, Market Status, Quantity, Price */}
          <div className="fg">
            <label className="fl">Packaging</label>
            <AutocompleteInput id="f-packaging" value={packaging} onChange={setPackaging}
              options={feedOptions.packagings} placeholder="e.g. Bulk, IBC, Drum" />
          </div>
          <div className="fg">
            <label className="fl">Market Status <span className="req">*</span></label>
            <select className="fi" value={marketStatus} onChange={e => setMarketStatus(e.target.value)}>
              <option value="">Select…</option>
              {marketStatusOptions.map(o => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
            </select>
          </div>
          <div className="fg">
            <label className="fl">Quantity (MT) <span className="req">*</span></label>
            <input className="fi" type="number" min={0} step={0.01} placeholder="500"
              value={quantity} onChange={e => setQuantity(e.target.value)} />
          </div>
          <div className="fg">
            <label className="fl">Price (FC)</label>
            <input className="fi" type="number" min={0} step={0.01} placeholder="0.00"
              value={priceFc} onChange={e => setPriceFc(e.target.value)} />
          </div>
          <div className="fg">
            <label className="fl">Price Type</label>
            <select className="fi" value={priceType} onChange={e => setPriceType(e.target.value)}>
              <option value="Formula Price">Formula Price</option>
              <option value="Fixed Price">Fixed Price</option>
            </select>
          </div>
          <div className="fg">
            <label className="fl">Currency</label>
            <select className="fi" value={currency} onChange={e => setCurrency(e.target.value)}>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
              <option value="INR">INR</option>
              <option value="GBP">GBP</option>
              <option value="JPY">JPY</option>
              <option value="CNY">CNY</option>
              <option value="AED">AED</option>
              <option value="SGD">SGD</option>
              <option value="AUD">AUD</option>
              <option value="CAD">CAD</option>
              <option value="CHF">CHF</option>
              <option value="ZAR">ZAR</option>
              <option value="THB">THB</option>
              <option value="HKD">HKD</option>
              <option value="KRW">KRW</option>
              <option value="MYR">MYR</option>
              <option value="NZD">NZD</option>
              <option value="SEK">SEK</option>
              <option value="NOK">NOK</option>
              <option value="DKK">DKK</option>
              <option value="RUB">RUB</option>
              <option value="BRL">BRL</option>
              <option value="MXN">MXN</option>
              <option value="IDR">IDR</option>
              <option value="TRY">TRY</option>
              <option value="SAR">SAR</option>
              <option value="PLN">PLN</option>
              <option value="TWD">TWD</option>
              <option value="VND">VND</option>
            </select>
          </div>
          <div className="fg">
            <label className="fl">Exchange Rate (₹/$)</label>
            <input className="fi" type="number" min={0} step={0.01} placeholder="84.50"
              value={exchangeRate} onChange={e => setExchangeRate(e.target.value)} />
          </div>
          <div className="fg">
            <label className="fl">Price (₹/kg)</label>
            <input className="fi locked price-computed" value={priceDisplay} readOnly placeholder="" />
          </div>

          {/* Delivery, Payment */}
          <div className="fg">
            <label className="fl">Inco Term</label>
            <select className="fi" value={deliveryTerm} onChange={e => setDeliveryTerm(e.target.value)}>
              <option value="">Select…</option>
              {getDeliveryTerms(purchaseType).map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <div className="fg">
            <label className="fl">Payment Term</label>
            <select className="fi" value={paymentTerm} onChange={e => setPaymentTerm(e.target.value)}>
              <option value="">Select…</option>
              {paymentTermOptions.map(o => (
                <option key={o.id} value={o.id}>{o.paymentTerm}</option>
              ))}
            </select>
          </div>
          <div className="fg">
            <label className="fl">Payment</label>
            <AutocompleteInput id="f-payment" value={paymentDays} onChange={setPaymentDays}
              options={feedOptions.payments} placeholder="e.g. 60 Days" />
          </div>
          <div className="fg">
            <label className="fl">Expense (Freight & Insurance)</label>
            <input className="fi" type="number" min={0} step={0.01} placeholder="0.00"
              value={expense} onChange={e => setExpense(e.target.value)} />
          </div>

          {/* Duties */}
          <div className="fg">
            <label className="fl">Custom Duty BCD (%/kg)</label>
            <input className="fi" type="number" min={0} step={0.01} placeholder="e.g. 7.5"
              value={customDuty} onChange={e => setCustomDuty(e.target.value)} />
          </div>
          <div className="fg">
            <label className="fl">SWS (%)</label>
            <input className="fi" type="number" min={0} step={0.01} placeholder="e.g. 10"
              value={sws} onChange={e => setSws(e.target.value)} />
          </div>
          <div className="fg">
            <label className="fl">ADD ($/MT)</label>
            <input className="fi" type="number" min={0} step={0.01} placeholder="0.00"
              value={addUsd} onChange={e => setAddUsd(e.target.value)} />
          </div>
          <div className="fg">
            <label className="fl">ADD (₹)</label>
            <input className="fi locked price-computed" value={addInrDisplay} readOnly placeholder="" />
          </div>
          <div className="fg">
            <label className="fl">Other Expense (₹/kg)</label>
            <input className="fi" type="number" min={0} step={0.01} placeholder="0.00"
              value={otherExpense} onChange={e => setOtherExpense(e.target.value)} />
          </div>

          {/* Total Price */}
          <div className="fg">
            <label className="fl">Total Price (₹/kg)</label>
            <input className="fi locked price-computed" value={totalPriceDisplay} readOnly placeholder="" />
          </div>

          {/* Market */}
          <div className="fg">
            <label className="fl">Replacement Cost (₹/kg)</label>
            <input className="fi" type="number" min={0} step={0.01} placeholder="0.00"
              value={replacementCost} onChange={e => setReplacementCost(e.target.value)} />
          </div>
          <div className="fg">
            <label className="fl">Market Price (₹/kg)</label>
            <input className="fi" type="number" min={0} step={0.01} placeholder="0.00"
              value={marketPrice} onChange={e => setMarketPrice(e.target.value)} />
          </div>
        </div>

        <div className="form-grid">
          <div className="fg">
            <label className="fl">ETD</label>
            <input className="fi" type="date" value={etd} onChange={e => setEtd(e.target.value)} />
          </div>
          <div className="fg">
            <label className="fl">ETA</label>
            <input className="fi" type="date" value={eta} onChange={e => setEta(e.target.value)} />
          </div>
        </div>

        <div className="btn-row">
          <button className="btn btn-red" disabled={submitting} onClick={handleSubmit}>
            {submitting ? '⏳ Saving…' : '💾 Submit'}
          </button>
          <button className="btn btn-ghost" onClick={clearForm}>Clear</button>
        </div>

      </div>
    </div>
  );
}
