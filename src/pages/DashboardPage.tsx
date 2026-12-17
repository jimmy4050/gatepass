import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Filter, RotateCcw } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateIN } from '../lib/format.ts';
import type { MastersBundle } from '../types.ts';
import { Button, DataTableContainer, PageHeader, StatusTag } from '../components/ui.tsx';
import type { NavPageId } from '../components/Layout.tsx';

interface DashboardData {
  kpis: {
    totalRegisteredAssets: number;
    totalAssetUnits: number;
    fixedAssets: number;
    tangibleAssets: number;
    intangibleAssets: number;
    totalInwardTransactions: number;
    totalOutwardTransactions: number;
    assetsOutsideHospital: number;
    pendingAssetReturns: number;
    overdueAssetReturns: number;
    assetsUnderRepair: number;
    pendingApprovalRequests: number;
    assetsReceivedThisMonth: number;
  };
  charts: {
    monthlyMovements: { month: string; inward: number; outward: number }[];
    departmentDistribution: { name: string; value: number }[];
    categoryDistribution: { name: string; value: number }[];
    pendingReturnsByVendor: { name: string; pending: number }[];
    repairDistribution: { name: string; value: number }[];
    overduePassesSummary: {
      id: string;
      gatePassNumber: string;
      vendorName: string;
      departmentName: string;
      expectedReturnDate: string;
      pendingReturnQty: number;
      daysOverdue: number;
    }[];
  };
}

const CHART_COLORS = ['#0F294A', '#0D9488', '#2563EB', '#D97706', '#DC2626', '#475569', '#059669'];

export function DashboardPage({
  masters,
  onNavigate,
}: {
  masters: MastersBundle;
  onNavigate: (page: NavPageId) => void;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [filters, setFilters] = useState({
    departmentId: '',
    categoryId: '',
    vendorId: '',
    status: '',
    startDate: '',
    endDate: '',
  });

  const fetchDashboard = async (f = filters) => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (f.departmentId) qs.set('departmentId', f.departmentId);
      if (f.categoryId) qs.set('categoryId', f.categoryId);
      if (f.vendorId) qs.set('vendorId', f.vendorId);
      if (f.status) qs.set('status', f.status);
      if (f.startDate) qs.set('startDate', f.startDate);
      if (f.endDate) qs.set('endDate', f.endDate);
      const res = await authFetch(`/api/dashboard?${qs.toString()}`);
      if (!res.ok) throw new Error('Failed to load dashboard');
      const json = await res.json();
      setData(json);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch dashboard metrics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resetFilters = () => {
    const empty = {
      departmentId: '',
      categoryId: '',
      vendorId: '',
      status: '',
      startDate: '',
      endDate: '',
    };
    setFilters(empty);
    fetchDashboard(empty);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hospital Asset & Gate Pass Command Center"
        subtitle="Live operational telemetry across departments, vendor returns, and biomedical maintenance (Asia/Kolkata IST)"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => onNavigate('return-tracker')}>
              Return Tracker
            </Button>
            <Button variant="primary" size="sm" onClick={() => onNavigate('create-outward')}>
              New Outward Request
            </Button>
          </>
        }
      />

      {/* Dashboard Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#0F294A] mb-3">
          <Filter className="w-3.5 h-3.5 text-[#0D9488]" />
          <span>Dashboard Filters</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <select
            value={filters.departmentId}
            onChange={(e) => setFilters({ ...filters, departmentId: e.target.value })}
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
            value={filters.categoryId}
            onChange={(e) => setFilters({ ...filters, categoryId: e.target.value })}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="">All Categories</option>
            {masters.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.classification})
              </option>
            ))}
          </select>

          <select
            value={filters.vendorId}
            onChange={(e) => setFilters({ ...filters, vendorId: e.target.value })}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="">All Vendors</option>
            {masters.vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>

          <select
            value={filters.status}
            onChange={(e) => setFilters({ ...filters, status: e.target.value })}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="">All Asset Statuses</option>
            <option value="Active">Active</option>
            <option value="Partially Outward">Partially Outward</option>
            <option value="Outward">Outward</option>
            <option value="Under Repair">Under Repair</option>
            <option value="Damaged">Damaged</option>
          </select>

          <input
            type="date"
            value={filters.startDate}
            onChange={(e) => setFilters({ ...filters, startDate: e.target.value })}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
            aria-label="Start Date"
          />

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => fetchDashboard(filters)}
            >
              Apply
            </Button>
            <Button variant="outline" size="sm" onClick={resetFilters} title="Reset filters">
              <RotateCcw className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading || !data ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div
              key={idx}
              className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse"
            />
          ))}
        </div>
      ) : (
        <>
          {/* 12 KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {[
              { label: 'Total Registered Assets', value: data.kpis.totalRegisteredAssets, sub: `${data.kpis.totalAssetUnits} total units` },
              { label: 'Fixed Assets', value: data.kpis.fixedAssets, sub: 'Medical, IT & Infra' },
              { label: 'Tangible Assets', value: data.kpis.tangibleAssets, sub: 'Movable & Tools' },
              { label: 'Intangible Assets', value: data.kpis.intangibleAssets, sub: 'Software & Licenses' },
              { label: 'Total Inward Transactions', value: data.kpis.totalInwardTransactions, sub: 'Verified receipts' },
              { label: 'Total Outward Transactions', value: data.kpis.totalOutwardTransactions, sub: 'Gate passes issued' },
              { label: 'Assets Currently Outside', value: data.kpis.assetsOutsideHospital, sub: 'Physical units outside', highlight: 'text-amber-700' },
              { label: 'Pending Asset Returns', value: data.kpis.pendingAssetReturns, sub: 'Open outward balance', highlight: 'text-[#0F294A]' },
              { label: 'Overdue Asset Returns', value: data.kpis.overdueAssetReturns, sub: 'Past expected return', highlight: data.kpis.overdueAssetReturns > 0 ? 'text-red-700' : 'text-emerald-700' },
              { label: 'Assets Under Repair', value: data.kpis.assetsUnderRepair, sub: 'At service vendors' },
              { label: 'Pending Approval Requests', value: data.kpis.pendingApprovalRequests, sub: 'Awaiting sign-off', highlight: 'text-sky-700' },
              { label: 'Received This Month', value: data.kpis.assetsReceivedThisMonth, sub: 'Inward gate passes' },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between"
              >
                <div className="text-xs font-medium text-slate-600">{kpi.label}</div>
                <div className={`mt-2 text-2xl font-bold tabular-nums ${kpi.highlight || 'text-[#0F294A]'}`}>
                  {kpi.value}
                </div>
                <div className="mt-1 text-xs text-slate-500">{kpi.sub}</div>
              </div>
            ))}
          </div>

          {/* Charts Row 1 */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="text-sm font-semibold text-[#0F294A]">
                Monthly Inward vs Outward Movements
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Units dispatched outward vs inward gate receipts by month
              </p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.charts.monthlyMovements}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="outward" name="Outward Units" fill="#0F294A" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="inward" name="Inward Passes" fill="#0D9488" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="text-sm font-semibold text-[#0F294A]">
                Department-wise Asset Distribution
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Registered asset unit allocation across hospital departments
              </p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.charts.departmentDistribution} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis type="number" tick={{ fontSize: 12 }} />
                    <YAxis dataKey="name" type="category" width={100} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="value" name="Total Units" fill="#0D9488" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Charts Row 2 */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="text-sm font-semibold text-[#0F294A]">
                Category-wise Asset Distribution
              </h3>
              <p className="text-xs text-slate-500 mb-3">Units grouped by master category</p>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.charts.categoryDistribution}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={78}
                      label
                    >
                      {data.charts.categoryDistribution.map((_, idx) => (
                        <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="text-sm font-semibold text-[#0F294A]">
                Pending Returns by Vendor
              </h3>
              <p className="text-xs text-slate-500 mb-3">Outstanding units currently with vendors</p>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.charts.pendingReturnsByVendor}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="pending" name="Pending Units" fill="#D97706" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="text-sm font-semibold text-[#0F294A]">
                Monthly Movement Trend &amp; Repair Status
              </h3>
              <p className="text-xs text-slate-500 mb-3">Outward vs Inward trajectory</p>
              <div className="h-40">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.charts.monthlyMovements}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Line type="monotone" dataKey="outward" stroke="#0F294A" strokeWidth={2} />
                    <Line type="monotone" dataKey="inward" stroke="#0D9488" strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-3 pt-3 border-t border-slate-100 space-y-1">
                {data.charts.repairDistribution.map((r) => (
                  <div key={r.name} className="flex items-center justify-between text-xs">
                    <span className="text-slate-600">{r.name}</span>
                    <span className="font-mono-tabular font-semibold text-[#0F294A]">
                      {r.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Overdue Outward Gate Passes Table */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F294A]">
                Overdue Outward Gate Passes Requiring Immediate Follow-up
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('return-tracker')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0D9488] hover:underline cursor-pointer"
              >
                Open Full Return Tracker
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <DataTableContainer>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Gate Pass Number</th>
                    <th className="py-2.5 px-4">Vendor</th>
                    <th className="py-2.5 px-4">Department</th>
                    <th className="py-2.5 px-4">Expected Return</th>
                    <th className="py-2.5 px-4 text-right">Pending Qty</th>
                    <th className="py-2.5 px-4 text-right">Days Overdue</th>
                    <th className="py-2.5 px-4">Alert</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {data.charts.overduePassesSummary.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-500">
                        No overdue outward gate passes. All active returns are within schedule.
                      </td>
                    </tr>
                  ) : (
                    data.charts.overduePassesSummary.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono-tabular font-semibold text-[#0F294A]">
                          {row.gatePassNumber}
                        </td>
                        <td className="py-2.5 px-4 text-slate-800">{row.vendorName}</td>
                        <td className="py-2.5 px-4 text-slate-600">{row.departmentName}</td>
                        <td className="py-2.5 px-4 font-mono-tabular text-slate-700">
                          {formatDateIN(row.expectedReturnDate)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-red-700">
                          {row.pendingReturnQty}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-tabular text-red-700">
                          {row.daysOverdue}d
                        </td>
                        <td className="py-2.5 px-4">
                          <StatusTag label="Overdue" tone="red" />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </DataTableContainer>
          </div>
        </>
      )}
    </div>
  );
}
