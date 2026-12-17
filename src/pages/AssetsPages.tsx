import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import QRCode from 'qrcode';
import ExcelJS from 'exceljs';
import {
  Download,
  FileSpreadsheet,
  Plus,
  Printer,
  QrCode,
  Search,
  Upload,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateIN, formatDateTimeIN, formatINR } from '../lib/format.ts';
import { exportToCSV, exportToExcel } from '../lib/exportUtils.ts';
import type { AssetRecord, MastersBundle, UserProfile } from '../types.ts';
import {
  Button,
  DataTableContainer,
  Modal,
  PageHeader,
  StatusTag,
  toneForAssetStatus,
} from '../components/ui.tsx';
import type { NavPageId } from '../components/Layout.tsx';

export function AssetRegistryPage({
  masters,
  onSelectAsset,
  onNavigate,
}: {
  masters: MastersBundle;
  onSelectAsset: (assetId: string) => void;
  onNavigate: (page: NavPageId) => void;
}) {
  const [items, setItems] = useState<AssetRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [classification, setClassification] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [status, setStatus] = useState('');
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkStatus, setBulkStatus] = useState<string | null>(null);

  const loadAssets = async (targetPage = page) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(targetPage), pageSize: '15' });
      if (search) qs.set('search', search);
      if (classification) qs.set('classification', classification);
      if (departmentId) qs.set('departmentId', departmentId);
      if (status) qs.set('status', status);
      const res = await authFetch(`/api/assets?${qs.toString()}`);
      const json = await res.json();
      setItems(json.items ?? []);
      setTotal(json.total ?? 0);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAssets(1);
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classification, departmentId, status]);

  const handleBulkExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBulkStatus('Parsing Excel workbook...');
    try {
      const buf = await file.arrayBuffer();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf);
      const ws = wb.worksheets[0];
      if (!ws) throw new Error('Excel file has no worksheets.');
      const headers: string[] = [];
      ws.getRow(1).eachCell((cell, colNum) => {
        headers[colNum] = String(cell.value ?? '').trim();
      });
      const rawRows: Record<string, unknown>[] = [];
      ws.eachRow((row, rowNum) => {
        if (rowNum === 1) return;
        const obj: Record<string, unknown> = {};
        row.eachCell((cell, colNum) => {
          const h = headers[colNum];
          if (h) obj[h] = cell.value;
        });
        if (Object.keys(obj).length > 0) rawRows.push(obj);
      });
      const mapped = rawRows.map((r) => ({
        assetCode: r['Asset Code'] ? String(r['Asset Code']) : undefined,
        name: String(r['Asset Name'] || r['Name'] || ''),
        classification: (String(r['Classification'] || 'Fixed') as 'Fixed' | 'Tangible' | 'Intangible'),
        categoryName: String(r['Category'] || 'Biomedical Equipment'),
        departmentName: r['Department'] ? String(r['Department']) : undefined,
        serialNumber: r['Serial Number'] ? String(r['Serial Number']) : undefined,
        manufacturer: r['Manufacturer'] ? String(r['Manufacturer']) : undefined,
        modelNumber: r['Model Number'] ? String(r['Model Number']) : undefined,
        purchaseCost: Number(r['Purchase Cost'] || 0),
        totalQuantity: Number(r['Quantity'] || 1),
        condition: String(r['Condition'] || 'Good'),
      }));

      const res = await authFetch('/api/assets/bulk-import', {
        method: 'POST',
        body: JSON.stringify({ rows: mapped }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Import failed');
      setBulkStatus(`Imported ${json.importedCount} asset(s) successfully.`);
      loadAssets(1);
    } catch (err: unknown) {
      setBulkStatus(err instanceof Error ? err.message : 'Bulk import failed.');
    }
  };

  const downloadBulkTemplate = () => {
    exportToExcel(
      'HRH_Asset_Import_Template',
      'Assets',
      [
        { key: 'Asset Name', label: 'Asset Name' },
        { key: 'Classification', label: 'Classification' },
        { key: 'Category', label: 'Category' },
        { key: 'Department', label: 'Department' },
        { key: 'Serial Number', label: 'Serial Number' },
        { key: 'Manufacturer', label: 'Manufacturer' },
        { key: 'Model Number', label: 'Model Number' },
        { key: 'Purchase Cost', label: 'Purchase Cost' },
        { key: 'Quantity', label: 'Quantity' },
        { key: 'Condition', label: 'Condition' },
      ],
      [
        {
          'Asset Name': 'ICU Bedside Monitor',
          Classification: 'Fixed',
          Category: 'Biomedical Equipment',
          Department: 'Biomedical',
          'Serial Number': 'SN-DEMO-9001',
          Manufacturer: 'Philips',
          'Model Number': 'IntelliVue MX450',
          'Purchase Cost': 225000,
          Quantity: 1,
          Condition: 'Excellent',
        },
      ],
    );
  };

  const exportCols = [
    { key: 'assetCode', label: 'Asset ID' },
    { key: 'name', label: 'Asset Name' },
    { key: 'classification', label: 'Classification' },
    { key: 'categoryName', label: 'Category' },
    { key: 'departmentName', label: 'Department' },
    { key: 'totalQuantity', label: 'Total Qty' },
    { key: 'availableQuantity', label: 'Available' },
    { key: 'outsideQuantity', label: 'Outside' },
    { key: 'purchaseCost', label: 'Purchase Cost (INR)' },
    { key: 'status', label: 'Status' },
  ];

  const totalPages = Math.max(1, Math.ceil(total / 15));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Asset Master Registry"
        subtitle="Fixed biomedical/IT infrastructure, tangible movable instruments, and intangible software licenses"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => setBulkModalOpen(true)}>
              <Upload className="w-3.5 h-3.5" />
              Bulk Excel Import
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportToExcel('HRH_Asset_Registry', 'Assets', exportCols, items as unknown as Record<string, unknown>[])
              }
            >
              <Download className="w-3.5 h-3.5" />
              Excel
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportToCSV('HRH_Asset_Registry', exportCols, items as unknown as Record<string, unknown>[])
              }
            >
              CSV
            </Button>
            <Button variant="primary" size="sm" onClick={() => onNavigate('add-asset')}>
              <Plus className="w-3.5 h-3.5" />
              Register Asset
            </Button>
          </>
        }
      />

      {/* Search & Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            loadAssets(1);
          }}
          className="flex-1 min-w-[240px] flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Asset Code, Name, Serial Number, Manufacturer..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-[#0D9488]"
            />
          </div>
          <Button type="submit" variant="secondary" size="sm">
            Search
          </Button>
        </form>

        <select
          value={classification}
          onChange={(e) => setClassification(e.target.value)}
          className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
        >
          <option value="">All Classifications</option>
          <option value="Fixed">Fixed Assets</option>
          <option value="Tangible">Tangible Assets</option>
          <option value="Intangible">Intangible Assets</option>
        </select>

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
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
        >
          <option value="">All Statuses</option>
          <option value="Active">Active</option>
          <option value="Partially Outward">Partially Outward</option>
          <option value="Outward">Outward</option>
          <option value="Under Repair">Under Repair</option>
          <option value="Damaged">Damaged</option>
        </select>
      </div>

      <DataTableContainer>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <th className="py-2.5 px-4">Asset ID</th>
              <th className="py-2.5 px-4">Asset Name &amp; Model</th>
              <th className="py-2.5 px-4">Class / Category</th>
              <th className="py-2.5 px-4">Department</th>
              <th className="py-2.5 px-4 text-right">Total</th>
              <th className="py-2.5 px-4 text-right">Avail</th>
              <th className="py-2.5 px-4 text-right">Outside</th>
              <th className="py-2.5 px-4 text-right">Cost (INR)</th>
              <th className="py-2.5 px-4">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {loading ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-slate-500">
                  Loading asset registry...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-slate-500">
                  No matching assets found.
                </td>
              </tr>
            ) : (
              items.map((a) => (
                <tr
                  key={a.id}
                  onClick={() => onSelectAsset(a.id)}
                  className="hover:bg-slate-50 cursor-pointer transition-colors"
                >
                  <td className="py-2.5 px-4 font-mono-tabular font-semibold text-[#0F294A]">
                    {a.assetCode}
                  </td>
                  <td className="py-2.5 px-4">
                    <div className="font-medium text-slate-900">{a.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {a.manufacturer || 'Standard'}
                      {a.serialNumber ? ` · SN: ${a.serialNumber}` : ''}
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-slate-700">
                    <div>{a.classification}</div>
                    <div className="text-[11px] text-slate-500">{a.categoryName}</div>
                  </td>
                  <td className="py-2.5 px-4 text-slate-700">{a.departmentName || '-'}</td>
                  <td className="py-2.5 px-4 text-right font-mono-tabular">{a.totalQuantity}</td>
                  <td className="py-2.5 px-4 text-right font-mono-tabular text-emerald-700 font-medium">
                    {a.availableQuantity}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-tabular text-amber-700 font-medium">
                    {a.outsideQuantity}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-800">
                    {formatINR(a.purchaseCost)}
                  </td>
                  <td className="py-2.5 px-4">
                    <StatusTag label={a.status} tone={toneForAssetStatus(a.status)} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </DataTableContainer>

      {/* Pagination */}
      <div className="flex items-center justify-between text-xs text-slate-600">
        <span>
          Showing {items.length} of {total} registered assets
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => {
              const p = page - 1;
              setPage(p);
              loadAssets(p);
            }}
          >
            Previous
          </Button>
          <span className="font-mono-tabular">
            Page {page} of {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => {
              const p = page + 1;
              setPage(p);
              loadAssets(p);
            }}
          >
            Next
          </Button>
        </div>
      </div>

      <Modal
        open={bulkModalOpen}
        onClose={() => {
          setBulkModalOpen(false);
          setBulkStatus(null);
        }}
        title="Bulk Asset Registration via Excel (.xlsx)"
      >
        <div className="space-y-4 text-sm">
          <p className="text-slate-600 text-xs">
            Upload an Excel workbook containing columns: Asset Name, Classification (Fixed/Tangible/Intangible), Category, Department, Serial Number, Manufacturer, Model Number, Purchase Cost, Quantity, Condition.
          </p>
          <div className="flex items-center gap-3">
            <Button variant="outline" size="sm" onClick={downloadBulkTemplate}>
              <FileSpreadsheet className="w-4 h-4" />
              Download Sample Excel Template
            </Button>
          </div>
          <div className="border border-dashed border-slate-300 rounded-lg p-6 text-center bg-slate-50">
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleBulkExcelUpload}
              className="text-xs"
            />
          </div>
          {bulkStatus && (
            <div className="p-3 rounded-md bg-teal-50 border border-teal-200 text-xs text-teal-900">
              {bulkStatus}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}

const assetFormSchema = z.object({
  assetCode: z.string().optional(),
  name: z.string().min(2, 'Asset name is required'),
  classification: z.enum(['Fixed', 'Tangible', 'Intangible']),
  categoryId: z.string().uuid('Select a category'),
  subcategory: z.string().optional(),
  assetType: z.enum(['Serialized', 'Bulk', 'License']),
  manufacturer: z.string().optional(),
  modelNumber: z.string().optional(),
  serialNumber: z.string().optional(),
  purchaseDate: z.string().optional(),
  purchaseCost: z.number().min(0),
  invoiceNumber: z.string().optional(),
  warrantyStartDate: z.string().optional(),
  warrantyEndDate: z.string().optional(),
  amcDetails: z.string().optional(),
  departmentId: z.string().optional(),
  locationId: z.string().optional(),
  assignedEmployeeId: z.string().optional(),
  vendorId: z.string().optional(),
  condition: z.string(),
  totalQuantity: z.number().int().min(1),
  description: z.string().optional(),
  licenseKey: z.string().optional(),
  licenseSeats: z.number().optional(),
  licenseExpiryDate: z.string().optional(),
});

type AssetFormValues = z.infer<typeof assetFormSchema>;

export function AddAssetPage({
  masters,
  onCreated,
  onCancel,
}: {
  masters: MastersBundle;
  onCreated: (assetId: string) => void;
  onCancel: () => void;
}) {
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    watch,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<AssetFormValues>({
    resolver: zodResolver(assetFormSchema),
    defaultValues: {
      classification: 'Fixed',
      assetType: 'Serialized',
      condition: 'Good',
      totalQuantity: 1,
      purchaseCost: 0,
    },
  });

  const selectedClass = watch('classification');
  const filteredCats = masters.categories.filter((c) => c.classification === selectedClass);

  const onSubmit = async (values: AssetFormValues) => {
    setServerError(null);
    try {
      const res = await authFetch('/api/assets', {
        method: 'POST',
        body: JSON.stringify({
          ...values,
          departmentId: values.departmentId || null,
          locationId: values.locationId || null,
          assignedEmployeeId: values.assignedEmployeeId || null,
          vendorId: values.vendorId || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save asset');
      onCreated(json.asset.id);
    } catch (err: unknown) {
      setServerError(err instanceof Error ? err.message : 'Unable to register asset');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Register New Hospital Asset"
        subtitle="Fixed biomedical equipment, tangible movable assets, or intangible software licenses"
        actions={
          <Button variant="outline" size="sm" onClick={onCancel}>
            Back to Registry
          </Button>
        }
      />

      {serverError && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {serverError}
        </div>
      )}

      <form
        onSubmit={handleSubmit(onSubmit)}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Asset Classification *
            </label>
            <select
              {...register('classification')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="Fixed">Fixed Asset</option>
              <option value="Tangible">Tangible Asset</option>
              <option value="Intangible">Intangible Asset (License/IP)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Asset Category *
            </label>
            <select
              {...register('categoryId')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="">Select Category</option>
              {filteredCats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {errors.categoryId && (
              <p className="mt-1 text-[11px] text-red-600">{errors.categoryId.message}</p>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Asset Code (Auto if blank)
            </label>
            <input
              {...register('assetCode')}
              placeholder="e.g. HRH-BME-002"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Asset Name *
            </label>
            <input
              {...register('name')}
              placeholder="e.g. Multiparameter ICU Monitor"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
            {errors.name && (
              <p className="mt-1 text-[11px] text-red-600">{errors.name.message}</p>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Tracking Type *
            </label>
            <select
              {...register('assetType')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="Serialized">Serialized (Unique S/N)</option>
              <option value="Bulk">Bulk Quantity</option>
              <option value="License">Software / License</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Manufacturer</label>
            <input
              {...register('manufacturer')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Model Number</label>
            <input
              {...register('modelNumber')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Serial Number</label>
            <input
              {...register('serialNumber')}
              placeholder="Must be unique"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Total Quantity *</label>
            <input
              type="number"
              min={1}
              {...register('totalQuantity', { valueAsNumber: true })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
            <select
              {...register('departmentId')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="">Select Department</option>
              {masters.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Location</label>
            <select
              {...register('locationId')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="">Select Location</option>
              {masters.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Vendor</label>
            <select
              {...register('vendorId')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="">Select Vendor</option>
              {masters.vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Assigned Employee</label>
            <select
              {...register('assignedEmployeeId')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="">Unassigned</option>
              {masters.employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.fullName}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Purchase Date</label>
            <input
              type="date"
              {...register('purchaseDate')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Purchase Cost (₹ INR)
            </label>
            <input
              type="number"
              step="0.01"
              {...register('purchaseCost', { valueAsNumber: true })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Number</label>
            <input
              {...register('invoiceNumber')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Warranty End Date</label>
            <input
              type="date"
              {...register('warrantyEndDate')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
        </div>

        {selectedClass === 'Intangible' && (
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">License Key</label>
              <input
                {...register('licenseKey')}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Seat Count</label>
              <input
                type="number"
                {...register('licenseSeats', { setValueAs: (v) => (v === '' ? undefined : Number(v)) })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                License Expiry Date
              </label>
              <input
                type="date"
                {...register('licenseExpiryDate')}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              />
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            AMC / Technical Description
          </label>
          <textarea
            rows={2}
            {...register('amcDetails')}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
          />
        </div>

        <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={isSubmitting}>
            {isSubmitting ? 'Saving Asset...' : 'Register Asset & Generate QR'}
          </Button>
        </div>
      </form>
    </div>
  );
}

export function AssetDetailsPage({
  assetId,
  onBack,
  onStartOutward,
}: {
  assetId: string;
  onBack: () => void;
  onStartOutward: (assetId: string) => void;
}) {
  const [detail, setDetail] = useState<{
    asset: AssetRecord;
    outwardHistory: Array<{ pass: { id: string; gatePassNumber: string; outwardDate: string; purpose: string; returnStatus: string }; item: { quantity: number; returnedQuantity: number; pendingQuantity: number }; vendorName: string }>;
    inwardHistory: Array<{ pass: { id: string; gatePassNumber: string; inwardDateTime: string; inwardType: string }; item: { quantityAccepted: number; quantityRejected: number }; vendorName: string }>;
    repairs: Array<{ id: string; repairNumber: string; status: string; issueDescription: string; estimatedCost: string }>;
    transfers: Array<{ transfer: { id: string; transferNumber: string; transferDate: string; status: string } }>;
    auditLogs: Array<{ id: string; action: string; userName: string; createdAt: string }>;
  } | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const res = await authFetch(`/api/assets/${assetId}`);
        const json = await res.json();
        setDetail(json);
        if (json.asset?.qrCodeValue) {
          const url = await QRCode.toDataURL(json.asset.qrCodeValue, { width: 160, margin: 1 });
          setQrDataUrl(url);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [assetId]);

  if (loading || !detail) {
    return <div className="p-8 text-sm text-slate-500">Loading asset lifecycle record...</div>;
  }

  const a = detail.asset;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${a.assetCode} — ${a.name}`}
        subtitle={`${a.classification} Asset · ${a.categoryName} · ${a.departmentName || 'Unassigned Department'}`}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={onBack}>
              Back to Registry
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="w-3.5 h-3.5" />
              Print QR &amp; Sheet
            </Button>
            {!a.isIntangible && a.availableQuantity > 0 && (
              <Button variant="primary" size="sm" onClick={() => onStartOutward(a.id)}>
                Initiate Outward Gate Pass
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <div className="text-xs text-slate-500">Operational Status</div>
              <div className="mt-1">
                <StatusTag label={a.status} tone={toneForAssetStatus(a.status)} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-6 text-right">
              <div>
                <div className="text-xs text-slate-500">Total Qty</div>
                <div className="text-lg font-bold font-mono-tabular text-[#0F294A]">
                  {a.totalQuantity}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Available</div>
                <div className="text-lg font-bold font-mono-tabular text-emerald-700">
                  {a.availableQuantity}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Outside</div>
                <div className="text-lg font-bold font-mono-tabular text-amber-700">
                  {a.outsideQuantity}
                </div>
              </div>
            </div>
          </div>

          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <dt className="text-slate-500">Manufacturer / Model</dt>
              <dd className="mt-0.5 font-medium text-slate-900">
                {a.manufacturer || '-'} {a.modelNumber || ''}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Serial Number</dt>
              <dd className="mt-0.5 font-mono-tabular font-medium text-slate-900">
                {a.serialNumber || 'Bulk Managed'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Location</dt>
              <dd className="mt-0.5 font-medium text-slate-900">{a.locationName || '-'}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Purchase Date</dt>
              <dd className="mt-0.5 font-mono-tabular text-slate-900">
                {formatDateIN(a.purchaseDate)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Purchase Cost</dt>
              <dd className="mt-0.5 font-mono-tabular font-semibold text-slate-900">
                {formatINR(a.purchaseCost)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Warranty Expiry</dt>
              <dd className="mt-0.5 font-mono-tabular text-slate-900">
                {formatDateIN(a.warrantyEndDate)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Primary Vendor</dt>
              <dd className="mt-0.5 text-slate-900">{a.vendorName || '-'}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Condition</dt>
              <dd className="mt-0.5 text-slate-900">{a.condition}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Custodian</dt>
              <dd className="mt-0.5 text-slate-900">{a.assignedEmployeeName || '-'}</dd>
            </div>
          </dl>

          {a.isIntangible && (
            <div className="p-4 rounded-lg bg-teal-50 border border-teal-200 text-xs space-y-1">
              <div className="font-semibold text-teal-900">
                Intangible License Lifecycle (Excluded from Physical Gate Passes)
              </div>
              <div className="text-teal-800">
                License Key: <span className="font-mono-tabular">{a.licenseKey || 'N/A'}</span> · Seats:{' '}
                <span className="font-mono-tabular">{a.licenseSeats ?? a.totalQuantity}</span> · Expires:{' '}
                <span className="font-mono-tabular">{formatDateIN(a.licenseExpiryDate)}</span>
              </div>
            </div>
          )}
        </div>

        {/* QR Code Label Card */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col items-center justify-center text-center">
          <div className="text-xs font-semibold text-[#0F294A] mb-2">
            HARIA ROTARY HOSPITAL ASSET TAG
          </div>
          {qrDataUrl && (
            <img
              src={qrDataUrl}
              alt={`QR Code for ${a.assetCode}`}
              className="w-40 h-40 border border-slate-200 rounded-md p-2 bg-white"
            />
          )}
          <div className="mt-2 font-mono-tabular text-sm font-bold text-[#0F294A]">
            {a.assetCode}
          </div>
          <div className="text-xs text-slate-500">{a.name}</div>
          {a.photoUrl && (
            <img
              src={a.photoUrl}
              alt={a.name}
              referrerPolicy="no-referrer"
              className="mt-4 w-full h-32 object-cover rounded-md border border-slate-200"
            />
          )}
        </div>
      </div>

      {/* Movement & Custody History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <DataTableContainer>
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-[#0F294A]">
            Outward Movement History ({detail.outwardHistory.length})
          </div>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 px-3">Pass No</th>
                <th className="py-2 px-3">Date</th>
                <th className="py-2 px-3">Vendor</th>
                <th className="py-2 px-3 text-right">Out / Ret / Pend</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {detail.outwardHistory.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-4 text-center text-slate-500">
                    No outward movements recorded.
                  </td>
                </tr>
              ) : (
                detail.outwardHistory.map((h) => (
                  <tr key={h.pass.id}>
                    <td className="py-2 px-3 font-mono-tabular font-semibold text-[#0F294A]">
                      {h.pass.gatePassNumber}
                    </td>
                    <td className="py-2 px-3 font-mono-tabular">
                      {formatDateIN(h.pass.outwardDate)}
                    </td>
                    <td className="py-2 px-3">{h.vendorName}</td>
                    <td className="py-2 px-3 text-right font-mono-tabular">
                      {h.item.quantity} / {h.item.returnedQuantity} / {h.item.pendingQuantity}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </DataTableContainer>

        <DataTableContainer>
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-[#0F294A]">
            Inward &amp; Return Receipts ({detail.inwardHistory.length})
          </div>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 px-3">Inward No</th>
                <th className="py-2 px-3">Date</th>
                <th className="py-2 px-3">Type</th>
                <th className="py-2 px-3 text-right">Accepted</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {detail.inwardHistory.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-4 text-center text-slate-500">
                    No inward transactions recorded.
                  </td>
                </tr>
              ) : (
                detail.inwardHistory.map((h) => (
                  <tr key={h.pass.id}>
                    <td className="py-2 px-3 font-mono-tabular font-semibold text-[#0D9488]">
                      {h.pass.gatePassNumber}
                    </td>
                    <td className="py-2 px-3 font-mono-tabular">
                      {formatDateIN(h.pass.inwardDateTime)}
                    </td>
                    <td className="py-2 px-3">{h.pass.inwardType}</td>
                    <td className="py-2 px-3 text-right font-mono-tabular">
                      {h.item.quantityAccepted}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </DataTableContainer>
      </div>

      {/* Audit History */}
      <DataTableContainer>
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-[#0F294A]">
          Asset Audit Log
        </div>
        <table className="w-full text-left text-xs">
          <tbody className="divide-y divide-slate-100">
            {detail.auditLogs.map((l) => (
              <tr key={l.id}>
                <td className="py-2 px-4 font-mono-tabular text-slate-500">
                  {formatDateTimeIN(l.createdAt)}
                </td>
                <td className="py-2 px-4 font-medium text-slate-800">{l.action}</td>
                <td className="py-2 px-4 text-slate-600">{l.userName}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTableContainer>
    </div>
  );
}

export function QrScannerPage({
  profile,
  onSelectAsset,
  onNavigate,
}: {
  profile: UserProfile;
  onSelectAsset: (assetId: string) => void;
  onNavigate: (page: NavPageId) => void;
}) {
  const [codeInput, setCodeInput] = useState('HRH-BME-001');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ assetId: string; assetCode: string; name: string } | null>(
    null,
  );

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);
    try {
      const res = await authFetch(`/api/assets/by-qr/${encodeURIComponent(codeInput.trim())}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Asset not found');
      setResult(json);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'QR lookup failed');
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <PageHeader
        title="QR Code Asset Lookup & Gate Verification"
        subtitle="Scan or enter an asset QR code payload (e.g. HRH-ASSET:HRH-BME-001 or HRH-BME-001)"
      />

      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <QrCode className="w-4 h-4 text-[#0D9488]" />
          <span>
            Authenticated as <strong>{profile.fullName}</strong> ({profile.roleName}). Gate actions still require approved workflows.
          </span>
        </div>

        <form onSubmit={handleLookup} className="flex gap-2">
          <input
            type="text"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="Scan barcode / QR code..."
            className="flex-1 px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-md"
          />
          <Button type="submit" variant="primary">
            Verify QR
          </Button>
        </form>

        {error && (
          <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
            {error}
          </div>
        )}

        {result && (
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
            <div>
              <div className="text-xs text-slate-500">Matched Asset</div>
              <div className="text-base font-semibold text-[#0F294A]">
                {result.assetCode} — {result.name}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => onSelectAsset(result.assetId)}>
                View Asset &amp; History
              </Button>
              <Button variant="outline" size="sm" onClick={() => onNavigate('create-outward')}>
                Initiate Outward Request
              </Button>
              <Button variant="outline" size="sm" onClick={() => onNavigate('partial-return')}>
                Verify Inward Return
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
