import React, { useEffect, useState } from 'react';
import { ArrowDownLeft, CheckCircle2, History, Lock, Search } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateIN, formatDateTimeIN } from '../lib/format.ts';
import type { ReturnTrackerRow } from '../types.ts';
import {
  Button,
  DataTableContainer,
  Modal,
  PageHeader,
  StatusTag,
  toneForIndicator,
} from '../components/ui.tsx';

export function ReturnTrackerPage({
  onlyPending = false,
  initialSelectedPassId = null,
  onStartPartialReturn,
}: {
  onlyPending?: boolean;
  initialSelectedPassId?: string | null;
  onStartPartialReturn: (passId: string) => void;
}) {
  const [rows, setRows] = useState<ReturnTrackerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [colorFilter, setColorFilter] = useState<string>('ALL');
  const [selectedPassId, setSelectedPassId] = useState<string | null>(initialSelectedPassId);
  const [historyDetail, setHistoryDetail] = useState<{
    pass: {
      id: string;
      gatePassNumber: string;
      outwardDate: string;
      vendorName: string;
      departmentName: string;
      purpose: string;
      expectedReturnDate: string | null;
      totalOutwardQty: number;
      totalReturnedQty: number;
      totalRejectedQty: number;
      pendingReturnQty: number;
      returnStatus: string;
    };
    items: Array<{
      id: string;
      assetName: string;
      assetCode: string;
      quantity: number;
      returnedQuantity: number;
      rejectedQuantity: number;
      pendingQuantity: number;
      reconciliationStatus: string;
    }>;
    returnTransactions: Array<{
      id: string;
      inwardPassNumber: string;
      inwardChallan: string | null;
      returnDate: string;
      totalAcceptedQty: number;
      totalRejectedQty: number;
      cumulativeReturnedAfter: number;
      pendingRemainingAfter: number;
      recordedByName: string;
      remarks: string | null;
    }>;
  } | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const loadTracker = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/return-tracker');
      const json = await res.json();
      setRows(json.items ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTracker();
  }, []);

  useEffect(() => {
    if (selectedPassId) {
      (async () => {
        const res = await authFetch(`/api/outward-passes/${selectedPassId}`);
        if (res.ok) {
          const json = await res.json();
          setHistoryDetail(json);
        }
      })();
    } else {
      setHistoryDetail(null);
    }
  }, [selectedPassId]);

  const filtered = rows.filter((r) => {
    if (onlyPending && (r.pendingReturn === 0 || r.returnStatus === 'CLOSED')) return false;
    if (colorFilter !== 'ALL' && r.indicatorColor !== colorFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      if (
        !r.gatePassNumber.toLowerCase().includes(q) &&
        !r.vendorName.toLowerCase().includes(q) &&
        !r.departmentName.toLowerCase().includes(q) &&
        !r.assetSummary.toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  });

  const handleClosePass = async (passId: string) => {
    setActionMsg(null);
    const res = await authFetch(`/api/outward-passes/${passId}/close`, { method: 'POST' });
    const json = await res.json();
    if (!res.ok) {
      setActionMsg(json.error || 'Could not close gate pass.');
      return;
    }
    setActionMsg(`Gate pass ${json.outwardGatePass.gatePassNumber} verified and closed.`);
    await loadTracker();
    if (selectedPassId === passId) setSelectedPassId(passId);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={onlyPending ? 'Pending Asset Return Dashboard' : 'OUTWARD ASSET RETURN TRACKER'}
        subtitle="Real-time reconciliation of outward quantities, partial inward returns, overdue items, and pending vendor balances"
      />

      {/* Indicator Legend & Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Gate Pass No (e.g. GP-OUT-0001), Vendor, Asset, Department..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-md"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-lg">
          {[
            { id: 'ALL', label: 'All' },
            { id: 'GREEN', label: 'Fully Returned (Green)' },
            { id: 'YELLOW', label: 'Partially Returned (Yellow)' },
            { id: 'RED', label: 'Overdue / Pending (Red)' },
            { id: 'BLUE', label: 'Awaiting Approval (Blue)' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setColorFilter(tab.id)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                colorFilter === tab.id
                  ? 'bg-white text-[#0F294A] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {actionMsg && (
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
          {actionMsg}
        </div>
      )}

      <DataTableContainer>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <th className="py-2.5 px-3">Outward Pass No</th>
              <th className="py-2.5 px-3">Outward Date</th>
              <th className="py-2.5 px-3">Vendor Name</th>
              <th className="py-2.5 px-3">Department</th>
              <th className="py-2.5 px-3">Asset Name</th>
              <th className="py-2.5 px-3 text-right">Total Out</th>
              <th className="py-2.5 px-3 text-right">Total Ret</th>
              <th className="py-2.5 px-3 text-right">Pending</th>
              <th className="py-2.5 px-3">Expected Return</th>
              <th className="py-2.5 px-3 text-right">Days Out</th>
              <th className="py-2.5 px-3">Return Status</th>
              <th className="py-2.5 px-3">Responsible</th>
              <th className="py-2.5 px-3">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {loading ? (
              <tr>
                <td colSpan={13} className="py-8 text-center text-slate-500">
                  Loading return tracker...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={13} className="py-8 text-center text-slate-500">
                  No outward passes match the selected filter.
                </td>
              </tr>
            ) : (
              filtered.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => setSelectedPassId(row.id)}
                  className="hover:bg-slate-50 cursor-pointer transition-colors"
                >
                  <td className="py-2.5 px-3 font-mono-tabular font-semibold text-[#0F294A]">
                    {row.gatePassNumber}
                  </td>
                  <td className="py-2.5 px-3 font-mono-tabular whitespace-nowrap">
                    {formatDateIN(row.outwardDate)}
                  </td>
                  <td className="py-2.5 px-3 text-slate-800">{row.vendorName}</td>
                  <td className="py-2.5 px-3 text-slate-600">{row.departmentName}</td>
                  <td className="py-2.5 px-3 text-slate-800 max-w-[200px] truncate">
                    {row.assetSummary}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-tabular font-medium">
                    {row.totalOutward}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-tabular font-medium text-emerald-700">
                    {row.totalReturned}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-tabular font-bold text-[#0F294A]">
                    {row.pendingReturn}
                  </td>
                  <td className="py-2.5 px-3 font-mono-tabular whitespace-nowrap">
                    {formatDateIN(row.expectedReturnDate)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-tabular">
                    {row.daysOutstanding > 0 ? `${row.daysOutstanding}d` : '-'}
                  </td>
                  <td className="py-2.5 px-3">
                    <StatusTag
                      label={row.displayStatus}
                      tone={toneForIndicator(row.indicatorColor)}
                    />
                  </td>
                  <td className="py-2.5 px-3 text-slate-600">{row.responsiblePerson}</td>
                  <td
                    className="py-2.5 px-3"
                    onClick={(e) => {
                      e.stopPropagation();
                    }}
                  >
                    {row.approvalStatus === 'DISPATCHED' && row.pendingReturn > 0 ? (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => onStartPartialReturn(row.id)}
                      >
                        Record Return
                      </Button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSelectedPassId(row.id)}
                        className="text-xs text-[#0D9488] font-medium hover:underline cursor-pointer"
                      >
                        View History
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </DataTableContainer>

      {/* Full Inward/Outward Transaction History Modal */}
      <Modal
        open={Boolean(selectedPassId && historyDetail)}
        onClose={() => setSelectedPassId(null)}
        title={`Gate Pass Reconciliation History — ${historyDetail?.pass.gatePassNumber ?? ''}`}
        wide
      >
        {historyDetail && (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 bg-slate-50 p-4 rounded-lg border border-slate-200">
              <div>
                <div className="text-slate-500">Total Outward</div>
                <div className="text-xl font-bold font-mono-tabular text-[#0F294A]">
                  {historyDetail.pass.totalOutwardQty}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Total Returned</div>
                <div className="text-xl font-bold font-mono-tabular text-emerald-700">
                  {historyDetail.pass.totalReturnedQty}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Pending Return</div>
                <div className="text-xl font-bold font-mono-tabular text-amber-700">
                  {historyDetail.pass.pendingReturnQty}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Status</div>
                <div className="mt-1">
                  <StatusTag
                    label={historyDetail.pass.returnStatus}
                    tone={
                      historyDetail.pass.returnStatus === 'CLOSED'
                        ? 'green'
                        : historyDetail.pass.returnStatus === 'PARTIALLY_RETURNED'
                          ? 'yellow'
                          : 'blue'
                    }
                  />
                </div>
              </div>
            </div>

            <div>
              <h4 className="font-semibold text-[#0F294A] mb-2">Line Item Reconciliation</h4>
              <DataTableContainer>
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-2 px-3">Asset</th>
                      <th className="py-2 px-3 text-right">Outward</th>
                      <th className="py-2 px-3 text-right">Accepted Ret</th>
                      <th className="py-2 px-3 text-right">Rejected</th>
                      <th className="py-2 px-3 text-right">Pending</th>
                      <th className="py-2 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historyDetail.items.map((it) => (
                      <tr key={it.id}>
                        <td className="py-2 px-3 font-medium">
                          {it.assetCode} — {it.assetName}
                        </td>
                        <td className="py-2 px-3 text-right font-mono-tabular">{it.quantity}</td>
                        <td className="py-2 px-3 text-right font-mono-tabular text-emerald-700">
                          {it.returnedQuantity}
                        </td>
                        <td className="py-2 px-3 text-right font-mono-tabular text-red-700">
                          {it.rejectedQuantity}
                        </td>
                        <td className="py-2 px-3 text-right font-mono-tabular font-bold">
                          {it.pendingQuantity}
                        </td>
                        <td className="py-2 px-3">{it.reconciliationStatus}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </DataTableContainer>
            </div>

            <div>
              <h4 className="font-semibold text-[#0F294A] mb-2 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-[#0D9488]" />
                Inward Return Batches Recorded ({historyDetail.returnTransactions.length})
              </h4>
              <DataTableContainer>
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-2 px-3">Inward Pass</th>
                      <th className="py-2 px-3">Return Date</th>
                      <th className="py-2 px-3 text-right">Accepted</th>
                      <th className="py-2 px-3 text-right">Rejected</th>
                      <th className="py-2 px-3 text-right">Cumulative Ret</th>
                      <th className="py-2 px-3 text-right">Pending After</th>
                      <th className="py-2 px-3">Verified By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historyDetail.returnTransactions.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-4 text-center text-slate-500">
                          No partial or full inward returns recorded yet.
                        </td>
                      </tr>
                    ) : (
                      historyDetail.returnTransactions.map((tx) => (
                        <tr key={tx.id}>
                          <td className="py-2 px-3 font-mono-tabular font-semibold text-[#0D9488]">
                            {tx.inwardPassNumber}
                          </td>
                          <td className="py-2 px-3 font-mono-tabular">
                            {formatDateTimeIN(tx.returnDate)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-tabular">
                            {tx.totalAcceptedQty}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-tabular text-red-700">
                            {tx.totalRejectedQty}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-tabular">
                            {tx.cumulativeReturnedAfter}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-tabular font-semibold">
                            {tx.pendingRemainingAfter}
                          </td>
                          <td className="py-2 px-3">{tx.recordedByName}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </DataTableContainer>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
              {historyDetail.pass.pendingReturnQty > 0 && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const pid = historyDetail.pass.id;
                    setSelectedPassId(null);
                    onStartPartialReturn(pid);
                  }}
                >
                  <ArrowDownLeft className="w-3.5 h-3.5" />
                  Record Partial / Full Return
                </Button>
              )}
              {historyDetail.pass.pendingReturnQty === 0 &&
                historyDetail.pass.returnStatus !== 'CLOSED' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleClosePass(historyDetail.pass.id)}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Close Gate Pass
                  </Button>
                )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export function PartialReturnEntryPage({
  preselectedOutwardId,
  onCompleted,
  onCancel,
}: {
  preselectedOutwardId: string | null;
  onCompleted: () => void;
  onCancel: () => void;
}) {
  const [openPasses, setOpenPasses] = useState<ReturnTrackerRow[]>([]);
  const [selectedPassId, setSelectedPassId] = useState<string>(preselectedOutwardId || '');
  const [inwardType, setInwardType] = useState('Repaired Asset Received');
  const [vendorChallanNumber, setVendorChallanNumber] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [remarks, setRemarks] = useState('');
  const [itemEntries, setItemEntries] = useState<
    Record<
      string,
      {
        quantityReceived: number;
        quantityAccepted: number;
        quantityRejected: number;
        serialNumbersText: string;
        conditionAtArrival: string;
        repairOutcome: string;
      }
    >
  >({});
  const [error, setError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    inwardNumber: string;
    totalOutward: number;
    totalReturned: number;
    pending: number;
    status: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadOpenPasses = async () => {
    const res = await authFetch('/api/return-tracker');
    const json = await res.json();
    const eligible = ((json.items ?? []) as ReturnTrackerRow[]).filter(
      (r) => r.approvalStatus === 'DISPATCHED' && r.pendingReturn > 0,
    );
    setOpenPasses(eligible);
    if (!selectedPassId && eligible.length > 0) {
      setSelectedPassId(eligible[0].id);
    }
  };

  useEffect(() => {
    loadOpenPasses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedPass = openPasses.find((p) => p.id === selectedPassId);

  useEffect(() => {
    if (!selectedPass) return;
    const init: typeof itemEntries = {};
    for (const it of selectedPass.items) {
      if (it.pendingQuantity > 0) {
        init[it.id] = {
          quantityReceived: it.pendingQuantity,
          quantityAccepted: it.pendingQuantity,
          quantityRejected: 0,
          serialNumbersText: '',
          conditionAtArrival: 'Good',
          repairOutcome: 'Repaired',
        };
      }
    }
    setItemEntries(init);
  }, [selectedPassId, openPasses.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPass) return;
    setError(null);
    setSuccessInfo(null);
    setSubmitting(true);

    try {
      const payloadItems = Object.entries(itemEntries)
        .filter(([, val]) => val.quantityReceived > 0)
        .map(([outwardItemId, val]) => ({
          outwardItemId,
          quantityReceived: Number(val.quantityReceived),
          quantityAccepted: Number(val.quantityAccepted),
          quantityRejected: Number(val.quantityRejected),
          serialNumbers: val.serialNumbersText
            ? val.serialNumbersText.split(',').map((s) => s.trim()).filter(Boolean)
            : [],
          conditionAtArrival: val.conditionAtArrival,
          repairOutcome: val.repairOutcome,
        }));

      const res = await authFetch('/api/inward-passes', {
        method: 'POST',
        body: JSON.stringify({
          referenceOutwardPassId: selectedPass.id,
          inwardType,
          vendorChallanNumber,
          invoiceNumber,
          remarks,
          items: payloadItems,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Reconciliation failed');

      setSuccessInfo({
        inwardNumber: json.inwardGatePass.gatePassNumber,
        totalOutward: json.outwardGatePass.totalOutwardQty,
        totalReturned: json.outwardGatePass.totalReturnedQty,
        pending: json.outwardGatePass.pendingReturnQty,
        status: json.outwardGatePass.returnStatus,
      });

      await loadOpenPasses();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to record partial return');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Partial / Full Asset Return Entry"
        subtitle="Automatically generates an Inward Gate Pass, reconciles pending balances inside a PostgreSQL transaction, and updates the Asset Register"
        actions={
          <Button variant="outline" size="sm" onClick={onCancel}>
            Back to Return Tracker
          </Button>
        }
      />

      {successInfo && (
        <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-2">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
            Inward Gate Pass {successInfo.inwardNumber} Reconciled
          </div>
          <div className="font-mono-tabular">
            Total Outward: <strong>{successInfo.totalOutward}</strong> · Total Returned:{' '}
            <strong>{successInfo.totalReturned}</strong> · Pending Return:{' '}
            <strong>{successInfo.pending}</strong> · Status:{' '}
            <strong>{successInfo.status}</strong>
          </div>
          <div>
            <Button variant="secondary" size="sm" onClick={onCompleted}>
              Return to Tracker
            </Button>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}

      {openPasses.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-600">
          All dispatched outward gate passes have been fully returned and closed.
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-slate-200 rounded-lg p-6 space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Select Reference Outward Gate Pass *
              </label>
              <select
                value={selectedPassId}
                onChange={(e) => setSelectedPassId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                {openPasses.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.gatePassNumber} — {p.vendorName} (Pending: {p.pendingReturn} / {p.totalOutward})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Inward Type *</label>
              <select
                value={inwardType}
                onChange={(e) => setInwardType(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="Repaired Asset Received">Repaired Asset Received</option>
                <option value="AMC Equipment Received">AMC Equipment Received</option>
                <option value="Calibration Equipment Received">Calibration Equipment Received</option>
                <option value="Asset Return">Asset Return</option>
              </select>
            </div>
          </div>

          {selectedPass && (
            <>
              <div className="grid grid-cols-3 gap-4 p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                <div>
                  <span className="text-slate-500">Total Outward:</span>{' '}
                  <strong className="font-mono-tabular text-[#0F294A]">
                    {selectedPass.totalOutward}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">Already Returned:</span>{' '}
                  <strong className="font-mono-tabular text-emerald-700">
                    {selectedPass.totalReturned}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">Pending Return Balance:</span>{' '}
                  <strong className="font-mono-tabular text-amber-700">
                    {selectedPass.pendingReturn}
                  </strong>
                </div>
              </div>

              <div className="space-y-3">
                <div className="text-xs font-semibold text-[#0F294A]">
                  Items Pending Return (Enter Accepted &amp; Rejected Quantities)
                </div>
                {selectedPass.items
                  .filter((it) => it.pendingQuantity > 0)
                  .map((it) => {
                    const entry = itemEntries[it.id];
                    if (!entry) return null;
                    return (
                      <div
                        key={it.id}
                        className="p-4 border border-slate-200 rounded-lg space-y-3 bg-slate-50/50"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#0F294A]">
                            {it.assetCode} — {it.assetName}
                          </span>
                          <span className="font-mono-tabular text-amber-700 font-semibold">
                            Outstanding: {it.pendingQuantity} (of {it.quantity})
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                          <div>
                            <label className="block text-[11px] text-slate-600 mb-1">
                              Qty Received *
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={it.pendingQuantity}
                              value={entry.quantityReceived}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                setItemEntries({
                                  ...itemEntries,
                                  [it.id]: {
                                    ...entry,
                                    quantityReceived: v,
                                    quantityAccepted: Math.min(v, it.pendingQuantity),
                                    quantityRejected: 0,
                                  },
                                });
                              }}
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono-tabular bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-600 mb-1">
                              Qty Accepted *
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={entry.quantityReceived}
                              value={entry.quantityAccepted}
                              onChange={(e) =>
                                setItemEntries({
                                  ...itemEntries,
                                  [it.id]: { ...entry, quantityAccepted: Number(e.target.value) },
                                })
                              }
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono-tabular bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-600 mb-1">
                              Qty Rejected
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={entry.quantityReceived}
                              value={entry.quantityRejected}
                              onChange={(e) =>
                                setItemEntries({
                                  ...itemEntries,
                                  [it.id]: { ...entry, quantityRejected: Number(e.target.value) },
                                })
                              }
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono-tabular bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-600 mb-1">
                              Arrival Condition
                            </label>
                            <select
                              value={entry.conditionAtArrival}
                              onChange={(e) =>
                                setItemEntries({
                                  ...itemEntries,
                                  [it.id]: { ...entry, conditionAtArrival: e.target.value },
                                })
                              }
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                            >
                              <option value="Good">Good</option>
                              <option value="Excellent">Excellent</option>
                              <option value="Fair">Fair</option>
                              <option value="Damaged">Damaged</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-600 mb-1">
                              Repair Outcome
                            </label>
                            <select
                              value={entry.repairOutcome}
                              onChange={(e) =>
                                setItemEntries({
                                  ...itemEntries,
                                  [it.id]: { ...entry, repairOutcome: e.target.value },
                                })
                              }
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                            >
                              <option value="Repaired">Repaired</option>
                              <option value="Unrepaired">Unrepaired</option>
                              <option value="Replaced">Replaced</option>
                            </select>
                          </div>
                        </div>

                        {it.serialNumbers.length > 0 && (
                          <div>
                            <label className="block text-[11px] text-slate-600 mb-1">
                              Returned Serial Numbers (Outstanding:{' '}
                              {it.serialNumbers
                                .filter((s) => !it.returnedSerialNumbers.includes(s))
                                .join(', ')}
                              )
                            </label>
                            <input
                              value={entry.serialNumbersText}
                              onChange={(e) =>
                                setItemEntries({
                                  ...itemEntries,
                                  [it.id]: { ...entry, serialNumbersText: e.target.value },
                                })
                              }
                              placeholder="Comma-separated serial numbers"
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono-tabular"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Vendor Delivery Challan No
              </label>
              <input
                value={vendorChallanNumber}
                onChange={(e) => setVendorChallanNumber(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Service Invoice Number
              </label>
              <input
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Gate Verification Remarks
            </label>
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
              {submitting ? 'Reconciling...' : 'Generate Inward Gate Pass & Reconcile'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
