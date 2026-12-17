import React, { useEffect, useState } from 'react';
import { Plus, Printer, Search, Trash2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateIN, formatDateTimeIN, todayISODateIST } from '../lib/format.ts';
import type { AssetRecord, MastersBundle, OutwardPassRecord, UserProfile } from '../types.ts';
import {
  Button,
  DataTableContainer,
  Modal,
  PageHeader,
  StatusTag,
  toneForIndicator,
} from '../components/ui.tsx';
import type { NavPageId } from '../components/Layout.tsx';

const OUTWARD_PURPOSES = [
  'Repair',
  'AMC Service',
  'Calibration',
  'Warranty Claim',
  'Replacement',
  'Vendor Inspection',
  'Demonstration',
  'Temporary Loan',
  'Department Transfer',
  'Other',
];

const INWARD_TYPES = [
  'New Purchase',
  'Repaired Asset Received',
  'AMC Equipment Received',
  'Calibration Equipment Received',
  'Vendor Delivery',
  'Equipment Demonstration',
  'Asset Return',
  'Other',
];

export function OutwardListPage({
  onNavigate,
  onOpenTrackerDetail,
}: {
  onNavigate: (page: NavPageId) => void;
  onOpenTrackerDetail: (passId: string) => void;
}) {
  const [items, setItems] = useState<OutwardPassRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [printPass, setPrintPass] = useState<OutwardPassRecord | null>(null);

  const loadPasses = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      const res = await authFetch(`/api/outward-passes?${qs.toString()}`);
      const json = await res.json();
      setItems(json.items ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPasses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Outward Gate Pass Register"
        subtitle="All outward movement requests, multi-level approval progress, and printable gate pass slips"
        actions={
          <Button variant="primary" size="sm" onClick={() => onNavigate('create-outward')}>
            <Plus className="w-3.5 h-3.5" />
            Create Outward Request
          </Button>
        }
      />

      <div className="bg-white border border-slate-200 rounded-lg p-4 flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Gate Pass Number, Vendor, Department, Asset..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-md"
          />
        </div>
        <Button variant="secondary" size="sm" onClick={loadPasses}>
          Filter
        </Button>
      </div>

      <DataTableContainer>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <th className="py-2.5 px-4">Gate Pass No</th>
              <th className="py-2.5 px-4">Outward Date</th>
              <th className="py-2.5 px-4">Department</th>
              <th className="py-2.5 px-4">Vendor / Destination</th>
              <th className="py-2.5 px-4">Purpose</th>
              <th className="py-2.5 px-4 text-right">Out / Ret / Pend</th>
              <th className="py-2.5 px-4">Approval</th>
              <th className="py-2.5 px-4">Return Status</th>
              <th className="py-2.5 px-4">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {loading ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-slate-500">
                  Loading outward gate passes...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-slate-500">
                  No outward gate passes found.
                </td>
              </tr>
            ) : (
              items.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-mono-tabular font-semibold text-[#0F294A]">
                    <button
                      type="button"
                      onClick={() => onOpenTrackerDetail(p.id)}
                      className="hover:underline cursor-pointer"
                    >
                      {p.gatePassNumber}
                    </button>
                  </td>
                  <td className="py-2.5 px-4 font-mono-tabular">{formatDateIN(p.outwardDate)}</td>
                  <td className="py-2.5 px-4">{p.departmentName}</td>
                  <td className="py-2.5 px-4">{p.vendorName}</td>
                  <td className="py-2.5 px-4">{p.purpose}</td>
                  <td className="py-2.5 px-4 text-right font-mono-tabular">
                    {p.totalOutwardQty} / {p.totalReturnedQty} /{' '}
                    <span className="font-semibold text-amber-700">{p.pendingReturnQty}</span>
                  </td>
                  <td className="py-2.5 px-4">
                    <StatusTag
                      label={p.approvalStatus}
                      tone={p.approvalStatus === 'DISPATCHED' ? 'teal' : p.approvalStatus === 'REJECTED' ? 'red' : 'blue'}
                    />
                  </td>
                  <td className="py-2.5 px-4">
                    <StatusTag
                      label={p.returnStatus}
                      tone={
                        p.returnStatus === 'CLOSED'
                          ? 'green'
                          : p.returnStatus === 'PARTIALLY_RETURNED'
                            ? 'yellow'
                            : 'blue'
                      }
                    />
                  </td>
                  <td className="py-2.5 px-4">
                    <button
                      type="button"
                      onClick={() => setPrintPass(p)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#0D9488] hover:underline cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print Slip
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </DataTableContainer>

      {/* Printable Outward Gate Pass Document */}
      <Modal
        open={Boolean(printPass)}
        onClose={() => setPrintPass(null)}
        title={`Printable Outward Gate Pass — ${printPass?.gatePassNumber ?? ''}`}
        wide
      >
        {printPass && (
          <div className="space-y-6 text-xs text-slate-900">
            <div className="flex items-center justify-between border-b-2 border-[#0F294A] pb-4">
              <div className="flex items-center gap-3">
                <img
                  src="/assets/aistudio/images__1__8fb03729.jfif"
                  alt="Haria Rotary Hospital"
                  className="w-12 h-12 object-contain"
                />
                <div>
                  <div className="text-base font-bold text-[#0F294A]">HARIA ROTARY HOSPITAL</div>
                  <div className="text-[11px] text-slate-600">
                    GIDC Industrial Estate, Vapi, Gujarat 396195 · Asset &amp; Gate Pass Control
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm font-bold text-[#0F294A]">OUTWARD GATE PASS</div>
                <div className="font-mono-tabular text-sm font-bold text-[#0D9488]">
                  {printPass.gatePassNumber}
                </div>
                <div>Date: {formatDateIN(printPass.outwardDate)}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 bg-slate-50 p-4 rounded-md border border-slate-200">
              <div>
                <div className="font-semibold text-[#0F294A]">Vendor / Destination</div>
                <div className="mt-1 font-medium">{printPass.vendorName}</div>
                <div className="text-slate-600">{printPass.vendorAddress || '-'}</div>
                <div className="text-slate-600">
                  Contact: {printPass.contactPerson || '-'} ({printPass.mobileNumber || '-'})
                </div>
              </div>
              <div>
                <div className="font-semibold text-[#0F294A]">Movement &amp; Transport Details</div>
                <div className="mt-1">Department: {printPass.departmentName}</div>
                <div>Purpose: {printPass.purpose}</div>
                <div>Expected Return: {formatDateIN(printPass.expectedReturnDate)}</div>
                <div>
                  Vehicle / Challan: {printPass.vehicleNumber || '-'} /{' '}
                  {printPass.challanNumber || '-'}
                </div>
              </div>
            </div>

            <table className="w-full border border-slate-300 border-collapse">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-300">
                  <th className="p-2 text-left border-r border-slate-300">Asset Code</th>
                  <th className="p-2 text-left border-r border-slate-300">Asset Description</th>
                  <th className="p-2 text-right border-r border-slate-300">Outward Qty</th>
                  <th className="p-2 text-left">Condition</th>
                </tr>
              </thead>
              <tbody>
                {(printPass.items ?? []).map((it) => (
                  <tr key={it.id} className="border-b border-slate-200">
                    <td className="p-2 font-mono-tabular border-r border-slate-300">
                      {it.assetCode}
                    </td>
                    <td className="p-2 border-r border-slate-300">{it.assetName}</td>
                    <td className="p-2 text-right font-mono-tabular font-semibold border-r border-slate-300">
                      {it.quantity}
                    </td>
                    <td className="p-2">{it.conditionBeforeOutward}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="grid grid-cols-3 gap-6 pt-8 text-center">
              <div className="border-t border-slate-400 pt-2">
                <div className="font-semibold">Requested By</div>
                <div className="text-slate-600">{printPass.requestedByName}</div>
              </div>
              <div className="border-t border-slate-400 pt-2">
                <div className="font-semibold">Approval Authority</div>
                <div className="text-slate-600">{printPass.approvalStatus}</div>
              </div>
              <div className="border-t border-slate-400 pt-2">
                <div className="font-semibold">Security Gate Verification</div>
                <div className="text-slate-600">
                  {printPass.actualOutwardAt
                    ? formatDateTimeIN(printPass.actualOutwardAt)
                    : 'Pending Gate Dispatch'}
                </div>
              </div>
            </div>

            <div className="flex justify-end no-print">
              <Button variant="primary" size="sm" onClick={() => window.print()}>
                <Printer className="w-3.5 h-3.5" />
                Print Gate Pass
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export function CreateOutwardPage({
  profile,
  masters,
  preselectedAssetId,
  onCreated,
  onCancel,
}: {
  profile: UserProfile;
  masters: MastersBundle;
  preselectedAssetId?: string | null;
  onCreated: () => void;
  onCancel: () => void;
}) {
  const [assetsList, setAssetsList] = useState<AssetRecord[]>([]);
  const [departmentId, setDepartmentId] = useState(
    profile.departmentId || masters.departments[0]?.id || '',
  );
  const [vendorId, setVendorId] = useState(masters.vendors[0]?.id || '');
  const [purpose, setPurpose] = useState('Repair');
  const [outwardDate, setOutwardDate] = useState(todayISODateIST());
  const [expectedReturnDate, setExpectedReturnDate] = useState('2026-12-26');
  const [isReturnable, setIsReturnable] = useState(true);
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [challanNumber, setChallanNumber] = useState('');
  const [transportDetails, setTransportDetails] = useState('');
  const [remarks, setRemarks] = useState('');
  const [lineItems, setLineItems] = useState<
    { assetId: string; quantity: number; conditionBeforeOutward: string }[]
  >([{ assetId: preselectedAssetId || '', quantity: 1, conditionBeforeOutward: 'Good' }]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    (async () => {
      const res = await authFetch('/api/assets?pageSize=100');
      const json = await res.json();
      const physical = ((json.items ?? []) as AssetRecord[]).filter(
        (a) => !a.isIntangible && a.availableQuantity > 0,
      );
      setAssetsList(physical);
      if (!preselectedAssetId && physical.length > 0 && !lineItems[0].assetId) {
        setLineItems([{ assetId: physical[0].id, quantity: 1, conditionBeforeOutward: 'Good' }]);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedVendor = masters.vendors.find((v) => v.id === vendorId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await authFetch('/api/outward-passes', {
        method: 'POST',
        body: JSON.stringify({
          outwardDate,
          requestingDepartmentId: departmentId,
          vendorId,
          vendorAddress: selectedVendor?.address,
          contactPerson: selectedVendor?.contactPerson,
          mobileNumber: selectedVendor?.phone,
          purpose,
          expectedReturnDate: isReturnable ? expectedReturnDate : null,
          isReturnable,
          transportDetails,
          vehicleNumber,
          challanNumber,
          remarks,
          items: lineItems.map((li) => ({
            assetId: li.assetId,
            quantity: Number(li.quantity),
            conditionBeforeOutward: li.conditionBeforeOutward,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to submit outward request');
      onCreated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to create outward gate pass');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Create Outward Gate Pass Request"
        subtitle="Submits request into the 6-step approval workflow (Intangible licenses are automatically excluded)"
        actions={
          <Button variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        }
      />

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Requesting Department *
            </label>
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              disabled={profile.roleCode === 'DEPARTMENT_USER' && Boolean(profile.departmentId)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              {masters.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Vendor / Destination *
            </label>
            <select
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              {masters.vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Purpose of Outward *
            </label>
            <select
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              {OUTWARD_PURPOSES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Outward Date *</label>
            <input
              type="date"
              value={outwardDate}
              onChange={(e) => setOutwardDate(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Returnable?</label>
            <select
              value={isReturnable ? 'yes' : 'no'}
              onChange={(e) => setIsReturnable(e.target.value === 'yes')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="yes">Yes (Returnable)</option>
              <option value="no">No (Non-Returnable)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Expected Return Date {isReturnable ? '*' : ''}
            </label>
            <input
              type="date"
              value={expectedReturnDate}
              disabled={!isReturnable}
              onChange={(e) => setExpectedReturnDate(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Vehicle Number</label>
            <input
              value={vehicleNumber}
              onChange={(e) => setVehicleNumber(e.target.value)}
              placeholder="GJ-15-XX-0000"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Transport Details</label>
            <input
              value={transportDetails}
              onChange={(e) => setTransportDetails(e.target.value)}
              placeholder="Courier / Vendor Pickup / Hospital Van"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Challan Number</label>
            <input
              value={challanNumber}
              onChange={(e) => setChallanNumber(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
        </div>

        {/* Multi-Asset Line Items */}
        <div className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#0F294A]">
              Assets Included in Outward Pass
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setLineItems([
                  ...lineItems,
                  {
                    assetId: assetsList[0]?.id || '',
                    quantity: 1,
                    conditionBeforeOutward: 'Good',
                  },
                ])
              }
            >
              <Plus className="w-3.5 h-3.5" />
              Add Asset Line
            </Button>
          </div>

          {lineItems.map((li, idx) => {
            const matched = assetsList.find((a) => a.id === li.assetId);
            return (
              <div
                key={idx}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-3 rounded-md border border-slate-200"
              >
                <div className="sm:col-span-6">
                  <select
                    value={li.assetId}
                    onChange={(e) => {
                      const copy = [...lineItems];
                      copy[idx].assetId = e.target.value;
                      setLineItems(copy);
                    }}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    {assetsList.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.assetCode} — {a.name} (Avail: {a.availableQuantity})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <input
                    type="number"
                    min={1}
                    max={matched?.availableQuantity ?? 999}
                    value={li.quantity}
                    onChange={(e) => {
                      const copy = [...lineItems];
                      copy[idx].quantity = Number(e.target.value);
                      setLineItems(copy);
                    }}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono-tabular"
                  />
                </div>
                <div className="sm:col-span-3">
                  <select
                    value={li.conditionBeforeOutward}
                    onChange={(e) => {
                      const copy = [...lineItems];
                      copy[idx].conditionBeforeOutward = e.target.value;
                      setLineItems(copy);
                    }}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="Excellent">Excellent</option>
                    <option value="Good">Good</option>
                    <option value="Fair">Fair</option>
                    <option value="Faulty">Faulty / Needs Repair</option>
                  </select>
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  {lineItems.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLineItems(lineItems.filter((_, i) => i !== idx))}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Remarks</label>
          <textarea
            rows={2}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
          />
        </div>

        <div className="flex justify-end gap-3 pt-2 border-t border-slate-200">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? 'Submitting...' : 'Submit Outward Request'}
          </Button>
        </div>
      </form>
    </div>
  );
}

export function InwardListPage({ onNavigate }: { onNavigate: (page: NavPageId) => void }) {
  const [items, setItems] = useState<
    Array<{
      id: string;
      gatePassNumber: string;
      inwardDateTime: string;
      inwardType: string;
      vendorName: string;
      departmentName: string;
      receivedByName: string;
      refOutwardNumber: string | null;
      vendorChallanNumber: string | null;
      items: Array<{ id: string; assetNameSnapshot: string; quantityAccepted: number; quantityRejected: number }>;
    }>
  >([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      const res = await authFetch(`/api/inward-passes?${qs.toString()}`);
      const json = await res.json();
      setItems(json.items ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Inward Gate Pass Register"
        subtitle="All hospital inward deliveries, new purchases, and outward return receipts"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => onNavigate('partial-return')}>
              Partial Return Against Outward
            </Button>
            <Button variant="primary" size="sm" onClick={() => onNavigate('create-inward')}>
              <Plus className="w-3.5 h-3.5" />
              New Inward Gate Pass
            </Button>
          </>
        }
      />

      <div className="bg-white border border-slate-200 rounded-lg p-4 flex gap-2">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search Inward Pass Number, Reference Outward Pass, Vendor, Asset..."
          className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-md"
        />
        <Button variant="secondary" size="sm" onClick={load}>
          Search
        </Button>
      </div>

      <DataTableContainer>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <th className="py-2.5 px-4">Inward Pass No</th>
              <th className="py-2.5 px-4">Date &amp; Time</th>
              <th className="py-2.5 px-4">Inward Type</th>
              <th className="py-2.5 px-4">Vendor</th>
              <th className="py-2.5 px-4">Ref Outward Pass</th>
              <th className="py-2.5 px-4">Assets &amp; Qty Accepted</th>
              <th className="py-2.5 px-4">Received By</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500">
                  Loading inward gate passes...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500">
                  No inward gate passes recorded.
                </td>
              </tr>
            ) : (
              items.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-mono-tabular font-semibold text-[#0D9488]">
                    {p.gatePassNumber}
                  </td>
                  <td className="py-2.5 px-4 font-mono-tabular">
                    {formatDateTimeIN(p.inwardDateTime)}
                  </td>
                  <td className="py-2.5 px-4">{p.inwardType}</td>
                  <td className="py-2.5 px-4">{p.vendorName}</td>
                  <td className="py-2.5 px-4 font-mono-tabular font-semibold text-[#0F294A]">
                    {p.refOutwardNumber || '-'}
                  </td>
                  <td className="py-2.5 px-4">
                    {p.items.map((it) => (
                      <div key={it.id} className="font-mono-tabular">
                        {it.assetNameSnapshot}: <strong>{it.quantityAccepted}</strong> accepted
                        {it.quantityRejected > 0 ? ` (${it.quantityRejected} rejected)` : ''}
                      </div>
                    ))}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600">{p.receivedByName}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </DataTableContainer>
    </div>
  );
}

export function CreateInwardPage({
  masters,
  onCreated,
  onCancel,
}: {
  masters: MastersBundle;
  onCreated: () => void;
  onCancel: () => void;
}) {
  const [inwardType, setInwardType] = useState('New Purchase');
  const [vendorId, setVendorId] = useState(masters.vendors[0]?.id || '');
  const [departmentId, setDepartmentId] = useState(masters.departments[0]?.id || '');
  const [vendorChallanNumber, setVendorChallanNumber] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [remarks, setRemarks] = useState('');
  const [assetName, setAssetName] = useState('');
  const [quantityReceived, setQuantityReceived] = useState(1);
  const [quantityAccepted, setQuantityAccepted] = useState(1);
  const [quantityRejected, setQuantityRejected] = useState(0);
  const [conditionAtArrival, setConditionAtArrival] = useState('Good');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await authFetch('/api/inward-passes', {
        method: 'POST',
        body: JSON.stringify({
          inwardType,
          vendorId,
          receivingDepartmentId: departmentId,
          vendorChallanNumber,
          invoiceNumber,
          remarks,
          items: [
            {
              assetName,
              quantityReceived: Number(quantityReceived),
              quantityAccepted: Number(quantityAccepted),
              quantityRejected: Number(quantityRejected),
              conditionAtArrival,
            },
          ],
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to record inward gate pass');
      onCreated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save inward gate pass');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="Record General Inward Gate Pass"
        subtitle="For returning assets sent outward (e.g. Repaired/Calibrated), use Partial Return Entry to auto-reconcile"
        actions={
          <Button variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        }
      />

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Inward Type *</label>
            <select
              value={inwardType}
              onChange={(e) => setInwardType(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              {INWARD_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Vendor *</label>
            <select
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              {masters.vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Receiving Department *
            </label>
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              {masters.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Vendor Challan Number
            </label>
            <input
              value={vendorChallanNumber}
              onChange={(e) => setVendorChallanNumber(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Number</label>
            <input
              value={invoiceNumber}
              onChange={(e) => setInvoiceNumber(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Asset Name *</label>
            <input
              required
              value={assetName}
              onChange={(e) => setAssetName(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Received Qty *</label>
            <input
              type="number"
              min={1}
              value={quantityReceived}
              onChange={(e) => {
                const v = Number(e.target.value);
                setQuantityReceived(v);
                setQuantityAccepted(v);
              }}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Accepted Qty *</label>
            <input
              type="number"
              min={0}
              max={quantityReceived}
              value={quantityAccepted}
              onChange={(e) => setQuantityAccepted(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Rejected Qty</label>
            <input
              type="number"
              min={0}
              value={quantityRejected}
              onChange={(e) => setQuantityRejected(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Condition at Arrival
            </label>
            <select
              value={conditionAtArrival}
              onChange={(e) => setConditionAtArrival(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="Excellent">Excellent</option>
              <option value="Good">Good</option>
              <option value="Fair">Fair</option>
              <option value="Damaged">Damaged</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Remarks</label>
          <textarea
            rows={2}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
          />
        </div>

        <div className="flex justify-end gap-3 pt-2 border-t border-slate-200">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? 'Recording...' : 'Verify & Save Inward Gate Pass'}
          </Button>
        </div>
      </form>
    </div>
  );
}
