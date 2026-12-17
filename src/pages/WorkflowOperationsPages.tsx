import React, { useEffect, useState } from 'react';
import { Check, CheckCircle2, Plus, RotateCcw, XCircle } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateIN, formatDateTimeIN, formatINR, todayISODateIST } from '../lib/format.ts';
import type { AssetRecord, MastersBundle, OutwardPassRecord } from '../types.ts';
import {
  Button,
  DataTableContainer,
  Modal,
  PageHeader,
  StatusTag,
} from '../components/ui.tsx';

const REPAIR_STATUSES = [
  'Repair Requested',
  'Approval Pending',
  'Sent to Vendor',
  'Under Repair',
  'Quotation Received',
  'Repair Approved',
  'Repair Completed',
  'Partially Received',
  'Fully Received',
  'Repair Rejected',
  'Closed',
];

export function ApprovalInboxPage() {
  const [passes, setPasses] = useState<OutwardPassRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{
    pass: OutwardPassRecord;
    approvals: Array<{
      id: string;
      stepOrder: number;
      stepName: string;
      requiredRoleCode: string;
      status: string;
      actorName: string | null;
      remarks: string | null;
      actedAt: string | null;
    }>;
  } | null>(null);
  const [remarks, setRemarks] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [loading, setLoading] = useState(true);

  const loadPending = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/outward-passes');
      const json = await res.json();
      setPasses(json.items ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPending();
  }, []);

  const loadDetail = async (id: string) => {
    setSelectedId(id);
    const res = await authFetch(`/api/outward-passes/${id}`);
    if (res.ok) {
      setDetail(await res.json());
    }
  };

  const act = async (decision: 'APPROVE' | 'REJECT' | 'SEND_BACK') => {
    if (!selectedId) return;
    setFeedback(null);
    const res = await authFetch(`/api/outward-passes/${selectedId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ decision, remarks }),
    });
    const json = await res.json();
    if (!res.ok) {
      setFeedback({ type: 'err', msg: json.error || 'Action denied' });
      return;
    }
    setFeedback({
      type: 'ok',
      msg: `Action ${decision} applied. New status: ${json.outwardGatePass.approvalStatus}`,
    });
    setRemarks('');
    await loadPending();
    await loadDetail(selectedId);
  };

  const pendingQueue = passes.filter(
    (p) => p.approvalStatus !== 'DISPATCHED' && p.approvalStatus !== 'CANCELLED',
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Multi-Level Approval Inbox"
        subtitle="6-Step Outward Governance: Department User → HOD → Asset Custodian → Hospital Admin → Security Supervisor → Gate Operator"
      />

      {feedback && (
        <div
          className={`p-3 rounded-lg border text-xs ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.msg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7">
          <DataTableContainer>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3">Gate Pass</th>
                  <th className="py-2.5 px-3">Department</th>
                  <th className="py-2.5 px-3">Vendor</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 px-3">Current Stage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      Loading approval queue...
                    </td>
                  </tr>
                ) : pendingQueue.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      No pending outward approval requests.
                    </td>
                  </tr>
                ) : (
                  pendingQueue.map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => loadDetail(p.id)}
                      className={`cursor-pointer hover:bg-slate-50 ${
                        selectedId === p.id ? 'bg-teal-50/50' : ''
                      }`}
                    >
                      <td className="py-2.5 px-3 font-mono-tabular font-semibold text-[#0F294A]">
                        {p.gatePassNumber}
                      </td>
                      <td className="py-2.5 px-3">{p.departmentName}</td>
                      <td className="py-2.5 px-3">{p.vendorName}</td>
                      <td className="py-2.5 px-3 text-right font-mono-tabular">
                        {p.totalOutwardQty}
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusTag
                          label={p.approvalStatus}
                          tone={p.approvalStatus === 'REJECTED' ? 'red' : 'blue'}
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </DataTableContainer>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5">
          {!detail ? (
            <div className="py-12 text-center text-xs text-slate-500">
              Select a gate pass from the queue to inspect its 6-step approval timeline and take action.
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="border-b border-slate-200 pb-3">
                <div className="font-mono-tabular text-sm font-bold text-[#0F294A]">
                  {detail.pass.gatePassNumber} — {detail.pass.purpose}
                </div>
                <div className="text-slate-600 mt-0.5">
                  {detail.pass.departmentName} · Requested by {detail.pass.requestedByName}
                </div>
              </div>

              <div className="space-y-2">
                {detail.approvals.map((step) => (
                  <div
                    key={step.id}
                    className="p-2.5 rounded-md border border-slate-200 flex items-start justify-between gap-2"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">
                        Step {step.stepOrder}: {step.stepName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Required Role: {step.requiredRoleCode}
                        {step.actorName ? ` · Acted by ${step.actorName}` : ''}
                      </div>
                      {step.remarks && (
                        <div className="mt-1 text-[11px] text-slate-600">{step.remarks}</div>
                      )}
                    </div>
                    <StatusTag
                      label={step.status}
                      tone={
                        step.status === 'APPROVED'
                          ? 'green'
                          : step.status === 'REJECTED'
                            ? 'red'
                            : 'yellow'
                      }
                    />
                  </div>
                ))}
              </div>

              {detail.pass.approvalStatus !== 'DISPATCHED' &&
                detail.pass.approvalStatus !== 'REJECTED' && (
                  <div className="pt-3 border-t border-slate-200 space-y-3">
                    <textarea
                      rows={2}
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      placeholder="Approval or rejection remarks..."
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button variant="primary" size="sm" onClick={() => act('APPROVE')}>
                        <Check className="w-3.5 h-3.5" />
                        Approve / Verify Step
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => act('SEND_BACK')}>
                        <RotateCcw className="w-3.5 h-3.5" />
                        Send Back
                      </Button>
                      <Button variant="danger" size="sm" onClick={() => act('REJECT')}>
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </Button>
                    </div>
                  </div>
                )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function RepairManagementPage({ masters }: { masters: MastersBundle }) {
  const [repairs, setRepairs] = useState<
    Array<{
      id: string;
      repairNumber: string;
      assetId: string;
      assetName: string;
      assetCode: string;
      departmentName: string;
      vendorName: string | null;
      outwardPassNumber: string | null;
      inwardPassNumber: string | null;
      issueDescription: string;
      status: string;
      quotationRef: string | null;
      estimatedCost: string;
      actualCost: string;
      warrantyClaim: boolean;
      completionDate: string | null;
      history: Array<{ id: string; status: string; notes: string | null; changedByName: string; changedAt: string }>;
    }>
  >([]);
  const [assetsList, setAssetsList] = useState<AssetRecord[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState({
    assetId: '',
    departmentId: masters.departments[0]?.id || '',
    vendorId: masters.vendors[0]?.id || '',
    issueDescription: '',
    quotationRef: '',
    estimatedCost: '0',
    warrantyClaim: false,
  });
  const [editForm, setEditForm] = useState({
    status: 'Under Repair',
    actualCost: '0',
    quotationRef: '',
    remarks: '',
  });

  const load = async () => {
    const [rRes, aRes] = await Promise.all([
      authFetch('/api/repairs'),
      authFetch('/api/assets?pageSize=100'),
    ]);
    const rJson = await rRes.json();
    const aJson = await aRes.json();
    setRepairs(rJson.items ?? []);
    const physical = ((aJson.items ?? []) as AssetRecord[]).filter((a) => !a.isIntangible);
    setAssetsList(physical);
    if (!form.assetId && physical.length > 0) {
      setForm((f) => ({ ...f, assetId: physical[0].id }));
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/repairs', {
      method: 'POST',
      body: JSON.stringify({
        ...form,
        estimatedCost: Number(form.estimatedCost),
      }),
    });
    if (res.ok) {
      setCreateOpen(false);
      await load();
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editId) return;
    const res = await authFetch(`/api/repairs/${editId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        ...editForm,
        actualCost: Number(editForm.actualCost),
      }),
    });
    if (res.ok) {
      setEditId(null);
      await load();
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Repair & AMC Management"
        subtitle="Track repair requests, vendor quotations, warranty claims, costs (₹ INR), and linked gate passes"
        actions={
          <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            New Repair Request
          </Button>
        }
      />

      <DataTableContainer>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <th className="py-2.5 px-4">Repair ID</th>
              <th className="py-2.5 px-4">Asset</th>
              <th className="py-2.5 px-4">Vendor</th>
              <th className="py-2.5 px-4">Gate Passes</th>
              <th className="py-2.5 px-4 text-right">Est / Actual Cost</th>
              <th className="py-2.5 px-4">Status</th>
              <th className="py-2.5 px-4">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {repairs.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="py-2.5 px-4 font-mono-tabular font-semibold text-[#0F294A]">
                  {r.repairNumber}
                </td>
                <td className="py-2.5 px-4">
                  <div className="font-medium text-slate-900">
                    {r.assetCode} — {r.assetName}
                  </div>
                  <div className="text-[11px] text-slate-500">{r.issueDescription}</div>
                </td>
                <td className="py-2.5 px-4">{r.vendorName || '-'}</td>
                <td className="py-2.5 px-4 font-mono-tabular">
                  {r.outwardPassNumber || '-'} {r.inwardPassNumber ? `→ ${r.inwardPassNumber}` : ''}
                </td>
                <td className="py-2.5 px-4 text-right font-mono-tabular">
                  <div>{formatINR(r.estimatedCost)}</div>
                  <div className="text-[11px] text-slate-500">Act: {formatINR(r.actualCost)}</div>
                </td>
                <td className="py-2.5 px-4">
                  <StatusTag
                    label={r.status}
                    tone={
                      r.status === 'Closed' || r.status === 'Fully Received'
                        ? 'green'
                        : r.status === 'Repair Rejected'
                          ? 'red'
                          : 'yellow'
                    }
                  />
                </td>
                <td className="py-2.5 px-4">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setEditId(r.id);
                      setEditForm({
                        status: r.status,
                        actualCost: r.actualCost,
                        quotationRef: r.quotationRef || '',
                        remarks: '',
                      });
                    }}
                  >
                    Update
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTableContainer>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Log Repair Request">
        <form onSubmit={handleCreate} className="space-y-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Asset *</label>
            <select
              value={form.assetId}
              onChange={(e) => setForm({ ...form, assetId: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
            >
              {assetsList.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.assetCode} — {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Department *</label>
              <select
                value={form.departmentId}
                onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
              >
                {masters.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Service Vendor</label>
              <select
                value={form.vendorId}
                onChange={(e) => setForm({ ...form, vendorId: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
              >
                {masters.vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Estimated Cost (₹)</label>
              <input
                type="number"
                value={form.estimatedCost}
                onChange={(e) => setForm({ ...form, estimatedCost: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Quotation Ref</label>
              <input
                value={form.quotationRef}
                onChange={(e) => setForm({ ...form, quotationRef: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Issue Description *</label>
            <textarea
              required
              rows={2}
              value={form.issueDescription}
              onChange={(e) => setForm({ ...form, issueDescription: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-md"
            />
          </div>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.warrantyClaim}
              onChange={(e) => setForm({ ...form, warrantyClaim: e.target.checked })}
            />
            <span>Covered under Warranty / AMC Claim</span>
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Create Repair Request
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editId)} onClose={() => setEditId(null)} title="Update Repair Workflow">
        <form onSubmit={handleUpdate} className="space-y-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Repair Status</label>
            <select
              value={editForm.status}
              onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
            >
              {REPAIR_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Actual Cost (₹)</label>
              <input
                type="number"
                value={editForm.actualCost}
                onChange={(e) => setEditForm({ ...editForm, actualCost: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Quotation Ref</label>
              <input
                value={editForm.quotationRef}
                onChange={(e) => setEditForm({ ...editForm, quotationRef: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">History Remarks</label>
            <textarea
              rows={2}
              value={editForm.remarks}
              onChange={(e) => setEditForm({ ...editForm, remarks: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditId(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Update
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function AssetTransferPage({ masters }: { masters: MastersBundle }) {
  const [transfers, setTransfers] = useState<
    Array<{
      id: string;
      transferNumber: string;
      fromDepartmentName: string;
      toDepartmentName: string;
      fromLocationName: string;
      toLocationName: string;
      reason: string;
      status: string;
      transferDate: string;
      receivedBy: string | null;
      items: Array<{ id: string; assetName: string; assetCode: string; quantity: number }>;
    }>
  >([]);
  const [assetsList, setAssetsList] = useState<AssetRecord[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    assetId: '',
    toDepartmentId: masters.departments[0]?.id || '',
    toLocationId: masters.locations[0]?.id || '',
    reason: '',
    transferDate: todayISODateIST(),
    quantity: 1,
  });

  const load = async () => {
    const [tRes, aRes] = await Promise.all([
      authFetch('/api/transfers'),
      authFetch('/api/assets?pageSize=100'),
    ]);
    const tJson = await tRes.json();
    const aJson = await aRes.json();
    setTransfers(tJson.items ?? []);
    const list = (aJson.items ?? []) as AssetRecord[];
    setAssetsList(list);
    if (!form.assetId && list.length > 0) {
      setForm((f) => ({ ...f, assetId: list[0].id }));
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/transfers', {
      method: 'POST',
      body: JSON.stringify(form),
    });
    if (res.ok) {
      setModalOpen(false);
      await load();
    }
  };

  const act = async (id: string, action: 'APPROVE' | 'REJECT' | 'ACKNOWLEDGE') => {
    await authFetch(`/api/transfers/${id}/action`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    await load();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Internal Asset Transfer Management"
        subtitle="Department-to-department & location transfers. Asset master location updates only upon receiving acknowledgement."
        actions={
          <Button variant="primary" size="sm" onClick={() => setModalOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            Initiate Transfer
          </Button>
        }
      />

      <DataTableContainer>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <th className="py-2.5 px-4">Transfer No</th>
              <th className="py-2.5 px-4">Date</th>
              <th className="py-2.5 px-4">Asset</th>
              <th className="py-2.5 px-4">From → To</th>
              <th className="py-2.5 px-4">Reason</th>
              <th className="py-2.5 px-4">Status</th>
              <th className="py-2.5 px-4">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {transfers.map((t) => (
              <tr key={t.id} className="hover:bg-slate-50">
                <td className="py-2.5 px-4 font-mono-tabular font-semibold text-[#0F294A]">
                  {t.transferNumber}
                </td>
                <td className="py-2.5 px-4 font-mono-tabular">{formatDateIN(t.transferDate)}</td>
                <td className="py-2.5 px-4">
                  {t.items.map((i) => `${i.assetCode} (${i.assetName})`).join(', ')}
                </td>
                <td className="py-2.5 px-4">
                  <div>
                    {t.fromDepartmentName} → <strong>{t.toDepartmentName}</strong>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {t.fromLocationName} → {t.toLocationName}
                  </div>
                </td>
                <td className="py-2.5 px-4">{t.reason}</td>
                <td className="py-2.5 px-4">
                  <StatusTag
                    label={t.status}
                    tone={
                      t.status === 'ACKNOWLEDGED'
                        ? 'green'
                        : t.status === 'APPROVED'
                          ? 'teal'
                          : t.status === 'REJECTED'
                            ? 'red'
                            : 'blue'
                    }
                  />
                </td>
                <td className="py-2.5 px-4">
                  <div className="flex gap-1.5">
                    {t.status === 'PENDING_APPROVAL' && (
                      <>
                        <Button variant="primary" size="sm" onClick={() => act(t.id, 'APPROVE')}>
                          Approve
                        </Button>
                        <Button variant="danger" size="sm" onClick={() => act(t.id, 'REJECT')}>
                          Reject
                        </Button>
                      </>
                    )}
                    {t.status === 'APPROVED' && (
                      <Button variant="secondary" size="sm" onClick={() => act(t.id, 'ACKNOWLEDGE')}>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Acknowledge Receipt
                      </Button>
                    )}
                    {t.status === 'ACKNOWLEDGED' && (
                      <span className="text-slate-500">Received: {t.receivedBy}</span>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTableContainer>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Initiate Asset Transfer">
        <form onSubmit={handleCreate} className="space-y-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Asset *</label>
            <select
              value={form.assetId}
              onChange={(e) => setForm({ ...form, assetId: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
            >
              {assetsList.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.assetCode} — {a.name} ({a.departmentName || 'No Dept'})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">New Department *</label>
              <select
                value={form.toDepartmentId}
                onChange={(e) => setForm({ ...form, toDepartmentId: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
              >
                {masters.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">New Location</label>
              <select
                value={form.toLocationId}
                onChange={(e) => setForm({ ...form, toLocationId: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
              >
                {masters.locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Transfer Date *</label>
              <input
                type="date"
                value={form.transferDate}
                onChange={(e) => setForm({ ...form, transferDate: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Quantity</label>
              <input
                type="number"
                min={1}
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Transfer Reason *</label>
            <textarea
              required
              rows={2}
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Submit Transfer Request
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
