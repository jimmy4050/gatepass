import React, { useEffect, useState } from 'react';
import { Download, FileText, Printer, Search } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { exportToCSV, exportToExcel, exportToPDF } from '../lib/exportUtils.ts';
import type { MastersBundle } from '../types.ts';
import { Button, DataTableContainer, PageHeader } from '../components/ui.tsx';

const REPORT_CATALOG = [
  { key: 'asset-register', label: '01. Asset Register Report' },
  { key: 'inward-gate-pass', label: '02. Inward Gate Pass Report' },
  { key: 'outward-gate-pass', label: '03. Outward Gate Pass Report' },
  { key: 'pending-return', label: '04. Pending Asset Return Report' },
  { key: 'partial-return', label: '05. Partial Return Report' },
  { key: 'overdue-asset', label: '06. Overdue Asset Report' },
  { key: 'vendor-wise', label: '07. Vendor-wise Asset Report' },
  { key: 'department-wise', label: '08. Department-wise Asset Report' },
  { key: 'repair-history', label: '09. Asset Repair History Report' },
  { key: 'asset-transfer', label: '10. Asset Transfer Report' },
  { key: 'movement-register', label: '11. Asset Movement Register' },
  { key: 'approval-pending', label: '12. Approval Pending Report' },
  { key: 'asset-condition', label: '13. Asset Condition Report' },
  { key: 'security-gate', label: '14. Security Gate Movement Report' },
  { key: 'audit-trail', label: '15. User Activity & Audit Trail Report' },
];

export function ReportsPage({ masters }: { masters: MastersBundle }) {
  const [selectedKey, setSelectedKey] = useState('pending-return');
  const [columns, setColumns] = useState<{ key: string; label: string }[]>([]);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const activeMeta = REPORT_CATALOG.find((r) => r.key === selectedKey) ?? REPORT_CATALOG[0];

  const loadReport = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (departmentId) qs.set('departmentId', departmentId);
      if (vendorId) qs.set('vendorId', vendorId);
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      const res = await authFetch(`/api/reports/${selectedKey}?${qs.toString()}`);
      const json = await res.json();
      setColumns(json.columns ?? []);
      setRows(json.rows ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, departmentId, vendorId]);

  const logExport = async (format: 'EXCEL' | 'CSV' | 'PDF' | 'PRINT') => {
    await authFetch('/api/reports/export-log', {
      method: 'POST',
      body: JSON.stringify({ reportKey: selectedKey, format }),
    }).catch(() => {});
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Enterprise Reports Center (15 Operational & Audit Reports)"
        subtitle="Real-time PostgreSQL report generation with Excel, CSV, PDF export, and print formatting"
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                exportToExcel(`HRH_${selectedKey}`, activeMeta.label, columns, rows);
                await logExport('EXCEL');
              }}
            >
              <Download className="w-3.5 h-3.5" />
              Excel
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                exportToCSV(`HRH_${selectedKey}`, columns, rows);
                await logExport('CSV');
              }}
            >
              CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                exportToPDF(`HRH_${selectedKey}`, activeMeta.label, columns, rows);
                await logExport('PDF');
              }}
            >
              <FileText className="w-3.5 h-3.5" />
              PDF
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                await logExport('PRINT');
                window.print();
              }}
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Report Selector List */}
        <div className="lg:col-span-3 bg-white border border-slate-200 rounded-lg p-3 space-y-1 no-print h-fit">
          <div className="px-2 py-1.5 text-xs font-semibold text-[#0F294A] border-b border-slate-100 mb-1">
            Select Report
          </div>
          {REPORT_CATALOG.map((rep) => (
            <button
              key={rep.key}
              type="button"
              onClick={() => setSelectedKey(rep.key)}
              className={`w-full text-left px-2.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                selectedKey === rep.key
                  ? 'bg-[#0D9488] text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {rep.label}
            </button>
          ))}
        </div>

        {/* Report Viewport */}
        <div className="lg:col-span-9 space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 no-print">
            <div className="lg:col-span-2 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search report rows..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="">All Departments</option>
              {masters.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
              className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="">All Vendors</option>
              {masters.vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md"
              />
              <Button variant="secondary" size="sm" onClick={loadReport}>
                Run
              </Button>
            </div>
          </div>

          <DataTableContainer>
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0F294A]">{activeMeta.label}</span>
              <span className="text-xs text-slate-500 font-mono-tabular">
                {rows.length} record(s)
              </span>
            </div>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-600 bg-slate-50/50">
                  {columns.map((c) => (
                    <th key={c.key} className="py-2.5 px-3 whitespace-nowrap">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={Math.max(1, columns.length)} className="py-8 text-center text-slate-500">
                      Generating report...
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={Math.max(1, columns.length)} className="py-8 text-center text-slate-500">
                      No matching records for the selected criteria.
                    </td>
                  </tr>
                ) : (
                  rows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      {columns.map((c) => (
                        <td key={c.key} className="py-2 px-3 font-mono-tabular text-slate-800">
                          {String(row[c.key] ?? '-')}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </DataTableContainer>
        </div>
      </div>
    </div>
  );
}
