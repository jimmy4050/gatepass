import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  approvalTransactions,
  assetCategories,
  assetDocuments,
  assetReturnItems,
  assetReturnTransactions,
  assets,
  assetTransferItems,
  assetTransfers,
  auditLogs,
  departments,
  employees,
  inwardGatePasses,
  inwardGatePassItems,
  locations,
  notifications,
  outwardGatePasses,
  outwardGatePassItems,
  permissions,
  profiles,
  repairHistory,
  repairRequests,
  rolePermissions,
  roles,
  systemSettings,
  vendors,
} from '../db/schema.ts';
import { hashPassword } from '../lib/localAuth.ts';
import { requireAuth, requirePermission, type AuthRequest } from '../middleware/auth.ts';
import { loadUserContextByProfileId } from '../services/authService.ts';
import { createNotification, nextSequenceNumber, recordAuditLog } from '../services/auditService.ts';
import {
  closeOutwardGatePassManually,
  processPartialOrFullInwardReturn,
  ReconciliationError,
} from '../services/reconciliationService.ts';

export const apiRouter = Router();

apiRouter.use(requireAuth);

function getIp(req: AuthRequest): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function handleError(res: Response, error: unknown, fallback = 'Operation failed'): void {
  if (error instanceof ReconciliationError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }
  if (error instanceof z.ZodError) {
    res.status(400).json({ error: error.issues.map((i) => i.message).join('; ') });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({ error: fallback });
}

// ==========================================
// 1. AUTH PROFILE & ROLE CONTEXT
// ==========================================
apiRouter.get('/me', async (req: AuthRequest, res) => {
  res.json({ profile: req.profile });
});

apiRouter.post('/admin/switch-role', async (req: AuthRequest, res) => {
  try {
    const actor = req.profile!;
    if (
      actor.roleCode !== 'SUPER_ADMIN' &&
      actor.email.toLowerCase() !== 'hariahospital.it@gmail.com'
    ) {
      res.status(403).json({ error: 'Only Super Administrator can switch evaluation roles.' });
      return;
    }
    const { roleCode, departmentId } = z
      .object({
        roleCode: z.string().min(1),
        departmentId: z.string().uuid().optional().nullable(),
      })
      .parse(req.body);

    const [targetRole] = await db.select().from(roles).where(eq(roles.code, roleCode)).limit(1);
    if (!targetRole) {
      res.status(404).json({ error: 'Role not found.' });
      return;
    }

    await db
      .update(profiles)
      .set({
        roleId: targetRole.id,
        departmentId: departmentId === undefined ? actor.departmentId : departmentId,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, actor.id));

    await recordAuditLog(db, {
      userId: actor.id,
      userName: actor.fullName,
      userRole: actor.roleCode,
      action: 'ROLE_CONTEXT_SWITCHED',
      module: 'AUTH',
      recordId: actor.id,
      previousValue: { roleCode: actor.roleCode },
      newValue: { roleCode: targetRole.code },
      ipAddress: getIp(req),
    });

    const updated = await loadUserContextByProfileId(actor.id);
    res.json({ profile: updated });
  } catch (err) {
    handleError(res, err, 'Failed to switch role context');
  }
});

// ==========================================
// 2. DASHBOARD ANALYTICS (Live DB Calculations)
// ==========================================
apiRouter.get('/dashboard', async (req: AuthRequest, res) => {
  try {
    const { departmentId, categoryId, vendorId, status, startDate, endDate } = req.query as Record<
      string,
      string | undefined
    >;

    const allAssets = await db.select().from(assets);
    const allDepts = await db.select().from(departments);
    const allCats = await db.select().from(assetCategories);
    const allVendors = await db.select().from(vendors);
    const allOutward = await db.select().from(outwardGatePasses);
    const allInward = await db.select().from(inwardGatePasses);
    const allRepairs = await db.select().from(repairRequests);

    const deptMap = new Map(allDepts.map((d) => [d.id, d.name]));
    const catMap = new Map(allCats.map((c) => [c.id, c.name]));
    const vendorMap = new Map(allVendors.map((v) => [v.id, v.name]));

    const filteredAssets = allAssets.filter((a) => {
      if (departmentId && a.departmentId !== departmentId) return false;
      if (categoryId && a.categoryId !== categoryId) return false;
      if (vendorId && a.vendorId !== vendorId) return false;
      if (status && a.status !== status) return false;
      return true;
    });

    const filteredOutward = allOutward.filter((o) => {
      if (departmentId && o.requestingDepartmentId !== departmentId) return false;
      if (vendorId && o.vendorId !== vendorId) return false;
      if (startDate && o.outwardDate < startDate) return false;
      if (endDate && o.outwardDate > endDate) return false;
      return true;
    });

    const filteredInward = allInward.filter((i) => {
      if (departmentId && i.receivingDepartmentId !== departmentId) return false;
      if (vendorId && i.vendorId !== vendorId) return false;
      const d = i.inwardDateTime.toISOString().slice(0, 10);
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      return true;
    });

    const todayStr = new Date().toISOString().slice(0, 10);
    const monthPrefix = todayStr.slice(0, 7);

    const totalRegisteredAssets = filteredAssets.length;
    const totalAssetUnits = filteredAssets.reduce((s, a) => s + a.totalQuantity, 0);
    const fixedAssets = filteredAssets.filter((a) => a.classification === 'Fixed').length;
    const tangibleAssets = filteredAssets.filter((a) => a.classification === 'Tangible').length;
    const intangibleAssets = filteredAssets.filter((a) => a.classification === 'Intangible').length;
    const assetsOutsideHospital = filteredAssets.reduce((s, a) => s + a.outsideQuantity, 0);
    const assetsUnderRepair = filteredAssets.reduce((s, a) => s + a.underRepairQuantity, 0);

    const pendingAssetReturns = filteredOutward
      .filter((o) => o.approvalStatus === 'DISPATCHED' && o.pendingReturnQty > 0)
      .reduce((s, o) => s + o.pendingReturnQty, 0);

    const overdueOutwardPasses = filteredOutward.filter(
      (o) =>
        o.approvalStatus === 'DISPATCHED' &&
        o.pendingReturnQty > 0 &&
        o.expectedReturnDate &&
        o.expectedReturnDate < todayStr,
    );

    const overdueAssetReturns = overdueOutwardPasses.reduce((s, o) => s + o.pendingReturnQty, 0);

    const pendingApprovalRequests = filteredOutward.filter((o) =>
      o.approvalStatus.startsWith('PENDING'),
    ).length;

    const assetsReceivedThisMonth = filteredInward.filter(
      (i) => i.inwardDateTime.toISOString().slice(0, 7) === monthPrefix,
    ).length;

    // Chart 1 & 7: Monthly Inward vs Outward & Trend
    const monthBuckets = new Map<string, { month: string; inward: number; outward: number }>();
    for (const o of filteredOutward) {
      const m = o.outwardDate.slice(0, 7);
      const entry = monthBuckets.get(m) ?? { month: m, inward: 0, outward: 0 };
      entry.outward += o.totalOutwardQty;
      monthBuckets.set(m, entry);
    }
    for (const i of filteredInward) {
      const m = i.inwardDateTime.toISOString().slice(0, 7);
      const entry = monthBuckets.get(m) ?? { month: m, inward: 0, outward: 0 };
      entry.inward += 1;
      monthBuckets.set(m, entry);
    }
    const monthlyMovements = Array.from(monthBuckets.values()).sort((a, b) =>
      a.month.localeCompare(b.month),
    );

    // Chart 2: Department-wise Asset Distribution
    const deptCounts = new Map<string, number>();
    for (const a of filteredAssets) {
      const name = (a.departmentId && deptMap.get(a.departmentId)) || 'Unassigned';
      deptCounts.set(name, (deptCounts.get(name) ?? 0) + a.totalQuantity);
    }
    const departmentDistribution = Array.from(deptCounts.entries()).map(([name, value]) => ({
      name,
      value,
    }));

    // Chart 3: Category-wise Asset Distribution
    const catCounts = new Map<string, number>();
    for (const a of filteredAssets) {
      const name = catMap.get(a.categoryId) || 'Other';
      catCounts.set(name, (catCounts.get(name) ?? 0) + a.totalQuantity);
    }
    const categoryDistribution = Array.from(catCounts.entries()).map(([name, value]) => ({
      name,
      value,
    }));

    // Chart 4: Pending Returns by Vendor
    const vendorPending = new Map<string, number>();
    for (const o of filteredOutward) {
      if (o.approvalStatus === 'DISPATCHED' && o.pendingReturnQty > 0) {
        const vName = vendorMap.get(o.vendorId) || 'Unknown Vendor';
        vendorPending.set(vName, (vendorPending.get(vName) ?? 0) + o.pendingReturnQty);
      }
    }
    const pendingReturnsByVendor = Array.from(vendorPending.entries()).map(([name, pending]) => ({
      name,
      pending,
    }));

    // Chart 5: Repair Status Distribution
    const repCounts = new Map<string, number>();
    for (const r of allRepairs) {
      if (departmentId && r.departmentId !== departmentId) continue;
      repCounts.set(r.status, (repCounts.get(r.status) ?? 0) + 1);
    }
    const repairDistribution = Array.from(repCounts.entries()).map(([statusName, countVal]) => ({
      name: statusName,
      value: countVal,
    }));

    // Chart 6: Overdue Outward Gate Passes list
    const overduePassesSummary = overdueOutwardPasses.map((o) => {
      const days = Math.max(
        1,
        Math.floor(
          (new Date(todayStr).getTime() - new Date(o.expectedReturnDate!).getTime()) / 86400000,
        ),
      );
      return {
        id: o.id,
        gatePassNumber: o.gatePassNumber,
        vendorName: vendorMap.get(o.vendorId) || 'Vendor',
        departmentName: deptMap.get(o.requestingDepartmentId) || 'Dept',
        expectedReturnDate: o.expectedReturnDate,
        pendingReturnQty: o.pendingReturnQty,
        daysOverdue: days,
      };
    });

    res.json({
      kpis: {
        totalRegisteredAssets,
        totalAssetUnits,
        fixedAssets,
        tangibleAssets,
        intangibleAssets,
        totalInwardTransactions: filteredInward.length,
        totalOutwardTransactions: filteredOutward.length,
        assetsOutsideHospital,
        pendingAssetReturns,
        overdueAssetReturns,
        assetsUnderRepair,
        pendingApprovalRequests,
        assetsReceivedThisMonth,
      },
      charts: {
        monthlyMovements,
        departmentDistribution,
        categoryDistribution,
        pendingReturnsByVendor,
        repairDistribution,
        overduePassesSummary,
      },
    });
  } catch (err) {
    handleError(res, err, 'Failed to load dashboard metrics');
  }
});

// ==========================================
// 3. ASSETS & BULK EXCEL IMPORT & QR LOOKUP
// ==========================================
apiRouter.get('/assets', async (req: AuthRequest, res) => {
  try {
    const {
      search = '',
      classification,
      categoryId,
      departmentId,
      status,
      page = '1',
      pageSize = '25',
    } = req.query as Record<string, string | undefined>;

    const conditions = [];
    if (classification) conditions.push(eq(assets.classification, classification));
    if (categoryId) conditions.push(eq(assets.categoryId, categoryId));
    if (departmentId) conditions.push(eq(assets.departmentId, departmentId));
    if (status) conditions.push(eq(assets.status, status));
    if (search.trim()) {
      const pattern = `%${search.trim()}%`;
      conditions.push(
        or(
          ilike(assets.name, pattern),
          ilike(assets.assetCode, pattern),
          ilike(assets.serialNumber, pattern),
          ilike(assets.manufacturer, pattern),
          ilike(assets.modelNumber, pattern),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const allRows = await db
      .select({
        asset: assets,
        categoryName: assetCategories.name,
        departmentName: departments.name,
        locationName: locations.name,
        vendorName: vendors.name,
        assignedEmployeeName: employees.fullName,
      })
      .from(assets)
      .innerJoin(assetCategories, eq(assets.categoryId, assetCategories.id))
      .leftJoin(departments, eq(assets.departmentId, departments.id))
      .leftJoin(locations, eq(assets.locationId, locations.id))
      .leftJoin(vendors, eq(assets.vendorId, vendors.id))
      .leftJoin(employees, eq(assets.assignedEmployeeId, employees.id))
      .where(whereClause)
      .orderBy(desc(assets.createdAt));

    const p = Math.max(1, Number(page) || 1);
    const ps = Math.min(100, Math.max(1, Number(pageSize) || 25));
    const total = allRows.length;
    const paged = allRows.slice((p - 1) * ps, p * ps).map((r) => ({
      ...r.asset,
      categoryName: r.categoryName,
      departmentName: r.departmentName,
      locationName: r.locationName,
      vendorName: r.vendorName,
      assignedEmployeeName: r.assignedEmployeeName,
    }));

    res.json({ items: paged, total, page: p, pageSize: ps });
  } catch (err) {
    handleError(res, err, 'Failed to load assets');
  }
});

apiRouter.get('/assets/by-qr/:code', async (req: AuthRequest, res) => {
  try {
    const raw = decodeURIComponent(req.params.code).trim();
    const cleaned = raw.replace(/^HRH-ASSET:/, '');
    const [found] = await db
      .select()
      .from(assets)
      .where(or(eq(assets.qrCodeValue, raw), eq(assets.assetCode, cleaned)))
      .limit(1);

    if (!found) {
      res.status(404).json({ error: `No registered asset matched QR/Code "${raw}".` });
      return;
    }
    res.json({ assetId: found.id, assetCode: found.assetCode, name: found.name });
  } catch (err) {
    handleError(res, err, 'QR lookup failed');
  }
});

apiRouter.get('/assets/:id', async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const [row] = await db
      .select({
        asset: assets,
        categoryName: assetCategories.name,
        departmentName: departments.name,
        locationName: locations.name,
        vendorName: vendors.name,
        assignedEmployeeName: employees.fullName,
      })
      .from(assets)
      .innerJoin(assetCategories, eq(assets.categoryId, assetCategories.id))
      .leftJoin(departments, eq(assets.departmentId, departments.id))
      .leftJoin(locations, eq(assets.locationId, locations.id))
      .leftJoin(vendors, eq(assets.vendorId, vendors.id))
      .leftJoin(employees, eq(assets.assignedEmployeeId, employees.id))
      .where(eq(assets.id, id))
      .limit(1);

    if (!row) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }

    const docs = await db
      .select()
      .from(assetDocuments)
      .where(eq(assetDocuments.assetId, id))
      .orderBy(desc(assetDocuments.createdAt));

    const outwardHistory = await db
      .select({
        item: outwardGatePassItems,
        pass: outwardGatePasses,
        vendorName: vendors.name,
        deptName: departments.name,
      })
      .from(outwardGatePassItems)
      .innerJoin(
        outwardGatePasses,
        eq(outwardGatePassItems.outwardGatePassId, outwardGatePasses.id),
      )
      .innerJoin(vendors, eq(outwardGatePasses.vendorId, vendors.id))
      .innerJoin(departments, eq(outwardGatePasses.requestingDepartmentId, departments.id))
      .where(eq(outwardGatePassItems.assetId, id))
      .orderBy(desc(outwardGatePasses.requestDate));

    const inwardHistory = await db
      .select({
        item: inwardGatePassItems,
        pass: inwardGatePasses,
        vendorName: vendors.name,
      })
      .from(inwardGatePassItems)
      .innerJoin(inwardGatePasses, eq(inwardGatePassItems.inwardGatePassId, inwardGatePasses.id))
      .innerJoin(vendors, eq(inwardGatePasses.vendorId, vendors.id))
      .where(eq(inwardGatePassItems.assetId, id))
      .orderBy(desc(inwardGatePasses.inwardDateTime));

    const repairs = await db
      .select()
      .from(repairRequests)
      .where(eq(repairRequests.assetId, id))
      .orderBy(desc(repairRequests.createdAt));

    const transfers = await db
      .select({
        transfer: assetTransfers,
        item: assetTransferItems,
      })
      .from(assetTransferItems)
      .innerJoin(assetTransfers, eq(assetTransferItems.transferId, assetTransfers.id))
      .where(eq(assetTransferItems.assetId, id))
      .orderBy(desc(assetTransfers.createdAt));

    const logs = await db
      .select()
      .from(auditLogs)
      .where(or(eq(auditLogs.recordId, row.asset.assetCode), eq(auditLogs.recordId, id)))
      .orderBy(desc(auditLogs.createdAt))
      .limit(50);

    res.json({
      asset: {
        ...row.asset,
        categoryName: row.categoryName,
        departmentName: row.departmentName,
        locationName: row.locationName,
        vendorName: row.vendorName,
        assignedEmployeeName: row.assignedEmployeeName,
      },
      documents: docs,
      outwardHistory,
      inwardHistory,
      repairs,
      transfers,
      auditLogs: logs,
    });
  } catch (err) {
    handleError(res, err, 'Failed to load asset details');
  }
});

const createAssetSchema = z.object({
  assetCode: z.string().trim().optional(),
  name: z.string().trim().min(2),
  classification: z.enum(['Fixed', 'Tangible', 'Intangible']),
  categoryId: z.string().uuid(),
  subcategory: z.string().optional().nullable(),
  assetType: z.enum(['Serialized', 'Bulk', 'License']).default('Serialized'),
  description: z.string().optional().nullable(),
  manufacturer: z.string().optional().nullable(),
  modelNumber: z.string().optional().nullable(),
  serialNumber: z.string().trim().optional().nullable(),
  purchaseDate: z.string().optional().nullable(),
  purchaseCost: z.union([z.string(), z.number()]).default('0'),
  invoiceNumber: z.string().optional().nullable(),
  warrantyStartDate: z.string().optional().nullable(),
  warrantyEndDate: z.string().optional().nullable(),
  amcDetails: z.string().optional().nullable(),
  departmentId: z.string().uuid().optional().nullable(),
  locationId: z.string().uuid().optional().nullable(),
  assignedEmployeeId: z.string().uuid().optional().nullable(),
  vendorId: z.string().uuid().optional().nullable(),
  condition: z.string().default('Good'),
  status: z.string().default('Active'),
  totalQuantity: z.coerce.number().int().min(1).default(1),
  licenseKey: z.string().optional().nullable(),
  licenseSeats: z.coerce.number().int().optional().nullable(),
  licenseExpiryDate: z.string().optional().nullable(),
  photoUrl: z.string().optional().nullable(),
  invoiceUrl: z.string().optional().nullable(),
});

apiRouter.post('/assets', requirePermission('CREATE'), async (req: AuthRequest, res) => {
  try {
    const parsed = createAssetSchema.parse(req.body);
    const actor = req.profile!;

    if (parsed.serialNumber) {
      const [dup] = await db
        .select({ id: assets.id })
        .from(assets)
        .where(eq(assets.serialNumber, parsed.serialNumber))
        .limit(1);
      if (dup) {
        res.status(400).json({ error: `Duplicate serial number "${parsed.serialNumber}" already exists.` });
        return;
      }
    }

    const created = await db.transaction(async (tx) => {
      const code =
        parsed.assetCode && parsed.assetCode.length > 0
          ? parsed.assetCode
          : await nextSequenceNumber(tx, 'ASSET', 'HRH-AST-');

      const [existingCode] = await tx
        .select({ id: assets.id })
        .from(assets)
        .where(eq(assets.assetCode, code))
        .limit(1);
      if (existingCode) {
        throw new ReconciliationError(`Asset Code "${code}" is already registered.`);
      }

      const isIntangible = parsed.classification === 'Intangible';
      const [assetRow] = await tx
        .insert(assets)
        .values({
          assetCode: code,
          name: parsed.name,
          classification: parsed.classification,
          categoryId: parsed.categoryId,
          subcategory: parsed.subcategory ?? null,
          assetType: isIntangible ? 'License' : parsed.assetType,
          description: parsed.description ?? null,
          manufacturer: parsed.manufacturer ?? null,
          modelNumber: parsed.modelNumber ?? null,
          serialNumber: parsed.serialNumber || null,
          qrCodeValue: `HRH-ASSET:${code}`,
          purchaseDate: parsed.purchaseDate ?? null,
          purchaseCost: String(parsed.purchaseCost ?? '0'),
          invoiceNumber: parsed.invoiceNumber ?? null,
          warrantyStartDate: parsed.warrantyStartDate ?? null,
          warrantyEndDate: parsed.warrantyEndDate ?? null,
          amcDetails: parsed.amcDetails ?? null,
          departmentId: parsed.departmentId ?? actor.departmentId ?? null,
          locationId: parsed.locationId ?? null,
          assignedEmployeeId: parsed.assignedEmployeeId ?? null,
          vendorId: parsed.vendorId ?? null,
          condition: parsed.condition,
          status: parsed.status,
          totalQuantity: parsed.totalQuantity,
          availableQuantity: parsed.totalQuantity,
          outsideQuantity: 0,
          underRepairQuantity: 0,
          isIntangible,
          licenseKey: parsed.licenseKey ?? null,
          licenseSeats: parsed.licenseSeats ?? null,
          licenseExpiryDate: parsed.licenseExpiryDate ?? null,
          photoUrl: parsed.photoUrl ?? null,
          invoiceUrl: parsed.invoiceUrl ?? null,
          createdById: actor.id,
        })
        .returning();

      await recordAuditLog(tx, {
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.roleCode,
        action: 'ASSET_CREATED',
        module: 'ASSET_REGISTRY',
        recordId: assetRow.assetCode,
        newValue: { name: assetRow.name, classification: assetRow.classification, qty: assetRow.totalQuantity },
        ipAddress: getIp(req),
      });

      return assetRow;
    });

    res.status(201).json({ asset: created });
  } catch (err) {
    handleError(res, err, 'Failed to register asset');
  }
});

apiRouter.post('/assets/bulk-import', requirePermission('CREATE'), async (req: AuthRequest, res) => {
  try {
    const actor = req.profile!;
    const rows = z
      .array(
        z.object({
          assetCode: z.string().trim().optional(),
          name: z.string().trim().min(1),
          classification: z.enum(['Fixed', 'Tangible', 'Intangible']).default('Fixed'),
          categoryName: z.string().trim().min(1),
          departmentName: z.string().trim().optional(),
          serialNumber: z.string().trim().optional(),
          manufacturer: z.string().trim().optional(),
          modelNumber: z.string().trim().optional(),
          purchaseCost: z.coerce.number().min(0).default(0),
          totalQuantity: z.coerce.number().int().min(1).default(1),
          condition: z.string().default('Good'),
        }),
      )
      .min(1)
      .parse(req.body.rows);

    const allCats = await db.select().from(assetCategories);
    const allDepts = await db.select().from(departments);
    const catByName = new Map(allCats.map((c) => [c.name.toLowerCase(), c]));
    const deptByName = new Map(allDepts.map((d) => [d.name.toLowerCase(), d]));

    const imported = await db.transaction(async (tx) => {
      const results = [];
      for (const r of rows) {
        const cat =
          catByName.get(r.categoryName.toLowerCase()) ??
          allCats.find((c) => c.classification === r.classification) ??
          allCats[0];
        const dept = r.departmentName ? deptByName.get(r.departmentName.toLowerCase()) : null;

        if (r.serialNumber) {
          const [dup] = await tx
            .select({ id: assets.id })
            .from(assets)
            .where(eq(assets.serialNumber, r.serialNumber))
            .limit(1);
          if (dup) {
            throw new ReconciliationError(`Bulk import aborted: Duplicate serial "${r.serialNumber}".`);
          }
        }

        const code = r.assetCode || (await nextSequenceNumber(tx, 'ASSET', 'HRH-AST-'));
        const isIntangible = r.classification === 'Intangible';
        const [inserted] = await tx
          .insert(assets)
          .values({
            assetCode: code,
            name: r.name,
            classification: r.classification,
            categoryId: cat.id,
            assetType: isIntangible ? 'License' : r.serialNumber ? 'Serialized' : 'Bulk',
            serialNumber: r.serialNumber || null,
            manufacturer: r.manufacturer || null,
            modelNumber: r.modelNumber || null,
            purchaseCost: String(r.purchaseCost),
            totalQuantity: r.totalQuantity,
            availableQuantity: r.totalQuantity,
            outsideQuantity: 0,
            underRepairQuantity: 0,
            departmentId: dept?.id ?? actor.departmentId ?? null,
            condition: r.condition,
            status: 'Active',
            isIntangible,
            qrCodeValue: `HRH-ASSET:${code}`,
            createdById: actor.id,
          })
          .returning();
        results.push(inserted);
      }

      await recordAuditLog(tx, {
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.roleCode,
        action: 'ASSET_BULK_IMPORT',
        module: 'ASSET_REGISTRY',
        recordId: `BULK-${results.length}`,
        newValue: { count: results.length, codes: results.map((x) => x.assetCode) },
        ipAddress: getIp(req),
      });

      return results;
    });

    res.status(201).json({ importedCount: imported.length, items: imported });
  } catch (err) {
    handleError(res, err, 'Bulk Excel import failed');
  }
});

apiRouter.patch('/assets/:id', requirePermission('EDIT'), async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const actor = req.profile!;
    const [existing] = await db.select().from(assets).where(eq(assets.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }

    const patch = z
      .object({
        name: z.string().min(2).optional(),
        condition: z.string().optional(),
        status: z.string().optional(),
        amcDetails: z.string().optional().nullable(),
        warrantyEndDate: z.string().optional().nullable(),
        licenseKey: z.string().optional().nullable(),
        licenseSeats: z.coerce.number().int().optional().nullable(),
        licenseExpiryDate: z.string().optional().nullable(),
        description: z.string().optional().nullable(),
      })
      .parse(req.body);

    const [updated] = await db
      .update(assets)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(assets.id, id))
      .returning();

    await recordAuditLog(db, {
      userId: actor.id,
      userName: actor.fullName,
      userRole: actor.roleCode,
      action: 'ASSET_UPDATED',
      module: 'ASSET_REGISTRY',
      recordId: existing.assetCode,
      previousValue: existing,
      newValue: patch,
      ipAddress: getIp(req),
    });

    res.json({ asset: updated });
  } catch (err) {
    handleError(res, err, 'Failed to update asset');
  }
});

apiRouter.post('/assets/:id/documents', requirePermission('EDIT'), async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const actor = req.profile!;
    const data = z
      .object({
        documentType: z.string().min(1),
        fileName: z.string().min(1),
        fileUrl: z.string().min(1),
      })
      .parse(req.body);

    const [doc] = await db
      .insert(assetDocuments)
      .values({
        assetId: id,
        documentType: data.documentType,
        fileName: data.fileName,
        fileUrl: data.fileUrl,
        uploadedById: actor.id,
      })
      .returning();

    res.status(201).json({ document: doc });
  } catch (err) {
    handleError(res, err, 'Failed to attach document');
  }
});

// ==========================================
// 4. OUTWARD GATE PASSES & MULTI-LEVEL APPROVALS
// ==========================================
apiRouter.get('/outward-passes', async (req: AuthRequest, res) => {
  try {
    const { status, departmentId, vendorId, search = '' } = req.query as Record<
      string,
      string | undefined
    >;

    const passes = await db
      .select({
        pass: outwardGatePasses,
        departmentName: departments.name,
        vendorName: vendors.name,
        requestedByName: profiles.fullName,
      })
      .from(outwardGatePasses)
      .innerJoin(departments, eq(outwardGatePasses.requestingDepartmentId, departments.id))
      .innerJoin(vendors, eq(outwardGatePasses.vendorId, vendors.id))
      .innerJoin(profiles, eq(outwardGatePasses.requestedById, profiles.id))
      .orderBy(desc(outwardGatePasses.createdAt));

    const passIds = passes.map((p) => p.pass.id);
    const items =
      passIds.length > 0
        ? await db
            .select({
              item: outwardGatePassItems,
              assetName: assets.name,
              assetCode: assets.assetCode,
            })
            .from(outwardGatePassItems)
            .innerJoin(assets, eq(outwardGatePassItems.assetId, assets.id))
            .where(inArray(outwardGatePassItems.outwardGatePassId, passIds))
        : [];

    const itemsByPass = new Map<string, typeof items>();
    for (const row of items) {
      const list = itemsByPass.get(row.item.outwardGatePassId) ?? [];
      list.push(row);
      itemsByPass.set(row.item.outwardGatePassId, list);
    }

    const filtered = passes
      .filter((r) => {
        if (status && r.pass.returnStatus !== status && r.pass.approvalStatus !== status) return false;
        if (departmentId && r.pass.requestingDepartmentId !== departmentId) return false;
        if (vendorId && r.pass.vendorId !== vendorId) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          const passItems = itemsByPass.get(r.pass.id) ?? [];
          const hitItem = passItems.some(
            (i) =>
              i.assetName.toLowerCase().includes(q) || i.assetCode.toLowerCase().includes(q),
          );
          if (
            !r.pass.gatePassNumber.toLowerCase().includes(q) &&
            !r.vendorName.toLowerCase().includes(q) &&
            !r.departmentName.toLowerCase().includes(q) &&
            !hitItem
          ) {
            return false;
          }
        }
        return true;
      })
      .map((r) => ({
        ...r.pass,
        departmentName: r.departmentName,
        vendorName: r.vendorName,
        requestedByName: r.requestedByName,
        items: (itemsByPass.get(r.pass.id) ?? []).map((i) => ({
          ...i.item,
          assetName: i.assetName,
          assetCode: i.assetCode,
        })),
      }));

    res.json({ items: filtered });
  } catch (err) {
    handleError(res, err, 'Failed to load outward gate passes');
  }
});

apiRouter.get('/outward-passes/:id', async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const [row] = await db
      .select({
        pass: outwardGatePasses,
        departmentName: departments.name,
        vendorName: vendors.name,
        requestedByName: profiles.fullName,
      })
      .from(outwardGatePasses)
      .innerJoin(departments, eq(outwardGatePasses.requestingDepartmentId, departments.id))
      .innerJoin(vendors, eq(outwardGatePasses.vendorId, vendors.id))
      .innerJoin(profiles, eq(outwardGatePasses.requestedById, profiles.id))
      .where(eq(outwardGatePasses.id, id))
      .limit(1);

    if (!row) {
      res.status(404).json({ error: 'Outward Gate Pass not found.' });
      return;
    }

    const items = await db
      .select({
        item: outwardGatePassItems,
        assetName: assets.name,
        assetCode: assets.assetCode,
        assetType: assets.assetType,
        serialNumber: assets.serialNumber,
      })
      .from(outwardGatePassItems)
      .innerJoin(assets, eq(outwardGatePassItems.assetId, assets.id))
      .where(eq(outwardGatePassItems.outwardGatePassId, id));

    const approvals = await db
      .select()
      .from(approvalTransactions)
      .where(
        and(eq(approvalTransactions.entityType, 'OUTWARD'), eq(approvalTransactions.entityId, id)),
      )
      .orderBy(approvalTransactions.stepOrder);

    const returnTxs = await db
      .select({
        tx: assetReturnTransactions,
        inwardPassNumber: inwardGatePasses.gatePassNumber,
        inwardChallan: inwardGatePasses.vendorChallanNumber,
        recordedByName: profiles.fullName,
      })
      .from(assetReturnTransactions)
      .innerJoin(
        inwardGatePasses,
        eq(assetReturnTransactions.inwardGatePassId, inwardGatePasses.id),
      )
      .innerJoin(profiles, eq(assetReturnTransactions.recordedById, profiles.id))
      .where(eq(assetReturnTransactions.outwardGatePassId, id))
      .orderBy(desc(assetReturnTransactions.returnDate));

    const returnItemRows =
      returnTxs.length > 0
        ? await db
            .select({
              retItem: assetReturnItems,
              assetName: assets.name,
              assetCode: assets.assetCode,
            })
            .from(assetReturnItems)
            .innerJoin(assets, eq(assetReturnItems.assetId, assets.id))
            .where(
              inArray(
                assetReturnItems.returnTransactionId,
                returnTxs.map((t) => t.tx.id),
              ),
            )
        : [];

    res.json({
      pass: {
        ...row.pass,
        departmentName: row.departmentName,
        vendorName: row.vendorName,
        requestedByName: row.requestedByName,
      },
      items: items.map((i) => ({
        ...i.item,
        assetName: i.assetName,
        assetCode: i.assetCode,
        assetType: i.assetType,
        masterSerialNumber: i.serialNumber,
      })),
      approvals,
      returnTransactions: returnTxs.map((t) => ({
        ...t.tx,
        inwardPassNumber: t.inwardPassNumber,
        inwardChallan: t.inwardChallan,
        recordedByName: t.recordedByName,
        items: returnItemRows
          .filter((ri) => ri.retItem.returnTransactionId === t.tx.id)
          .map((ri) => ({
            ...ri.retItem,
            assetName: ri.assetName,
            assetCode: ri.assetCode,
          })),
      })),
    });
  } catch (err) {
    handleError(res, err, 'Failed to fetch outward gate pass details');
  }
});

const createOutwardSchema = z.object({
  outwardDate: z.string().min(8),
  requestingDepartmentId: z.string().uuid(),
  vendorId: z.string().uuid(),
  vendorAddress: z.string().optional().nullable(),
  contactPerson: z.string().optional().nullable(),
  mobileNumber: z.string().optional().nullable(),
  purpose: z.string().min(2),
  expectedReturnDate: z.string().optional().nullable(),
  isReturnable: z.boolean().default(true),
  transportDetails: z.string().optional().nullable(),
  vehicleNumber: z.string().optional().nullable(),
  challanNumber: z.string().optional().nullable(),
  remarks: z.string().optional().nullable(),
  items: z
    .array(
      z.object({
        assetId: z.string().uuid(),
        quantity: z.coerce.number().int().min(1),
        serialNumbers: z.array(z.string()).default([]),
        conditionBeforeOutward: z.string().default('Good'),
        remarks: z.string().optional().nullable(),
      }),
    )
    .min(1),
});

apiRouter.post('/outward-passes', requirePermission('CREATE'), async (req: AuthRequest, res) => {
  try {
    const actor = req.profile!;
    const parsed = createOutwardSchema.parse(req.body);

    // Department access restriction for Department Users
    if (
      actor.roleCode === 'DEPARTMENT_USER' &&
      actor.departmentId &&
      parsed.requestingDepartmentId !== actor.departmentId
    ) {
      res.status(403).json({
        error: 'Department Users can only initiate outward requests for their assigned department.',
      });
      return;
    }

    if (parsed.isReturnable && !parsed.expectedReturnDate) {
      res.status(400).json({ error: 'Expected return date is required for returnable outward assets.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const assetIds = parsed.items.map((i) => i.assetId);
      const assetRows = await tx.select().from(assets).where(inArray(assets.id, assetIds));
      const assetMap = new Map(assetRows.map((a) => [a.id, a]));

      let totalQty = 0;
      for (const item of parsed.items) {
        const asset = assetMap.get(item.assetId);
        if (!asset) {
          throw new ReconciliationError('Selected asset does not exist.');
        }
        // Intangible asset rule: Do not force intangible assets into physical gate-pass transactions
        if (asset.isIntangible || asset.classification === 'Intangible') {
          throw new ReconciliationError(
            `Asset "${asset.name}" is an Intangible Asset and cannot be placed in a physical outward gate pass.`,
          );
        }
        if (item.quantity > asset.availableQuantity) {
          throw new ReconciliationError(
            `Requested quantity (${item.quantity}) for "${asset.name}" exceeds available quantity (${asset.availableQuantity}).`,
          );
        }
        totalQty += item.quantity;
      }

      const gpNumber = await nextSequenceNumber(tx, 'GP_OUT', 'GP-OUT-');
      const [pass] = await tx
        .insert(outwardGatePasses)
        .values({
          gatePassNumber: gpNumber,
          outwardDate: parsed.outwardDate,
          requestingDepartmentId: parsed.requestingDepartmentId,
          requestedById: actor.id,
          vendorId: parsed.vendorId,
          vendorAddress: parsed.vendorAddress ?? null,
          contactPerson: parsed.contactPerson ?? null,
          mobileNumber: parsed.mobileNumber ?? null,
          purpose: parsed.purpose,
          expectedReturnDate: parsed.expectedReturnDate ?? null,
          isReturnable: parsed.isReturnable,
          transportDetails: parsed.transportDetails ?? null,
          vehicleNumber: parsed.vehicleNumber ?? null,
          challanNumber: parsed.challanNumber ?? null,
          remarks: parsed.remarks ?? null,
          approvalStatus: 'PENDING_HOD',
          currentApprovalStep: 2,
          totalOutwardQty: totalQty,
          totalReturnedQty: 0,
          totalRejectedQty: 0,
          pendingReturnQty: totalQty,
          returnStatus: 'AWAITING_APPROVAL',
        })
        .returning();

      for (const item of parsed.items) {
        await tx.insert(outwardGatePassItems).values({
          outwardGatePassId: pass.id,
          assetId: item.assetId,
          quantity: item.quantity,
          returnedQuantity: 0,
          rejectedQuantity: 0,
          pendingQuantity: item.quantity,
          serialNumbers: item.serialNumbers,
          returnedSerialNumbers: [],
          conditionBeforeOutward: item.conditionBeforeOutward,
          remarks: item.remarks ?? null,
          reconciliationStatus: 'PENDING',
        });
      }

      // Initialize 6-step Outward Approval Workflow
      await tx.insert(approvalTransactions).values([
        {
          entityType: 'OUTWARD',
          entityId: pass.id,
          stepOrder: 1,
          stepName: 'Department Request Initiated',
          requiredRoleCode: 'DEPARTMENT_USER',
          status: 'APPROVED',
          actorProfileId: actor.id,
          actorName: actor.fullName,
          remarks: 'Request created and submitted for approval',
          actedAt: new Date(),
        },
        {
          entityType: 'OUTWARD',
          entityId: pass.id,
          stepOrder: 2,
          stepName: 'Department HOD Review',
          requiredRoleCode: 'DEPARTMENT_HOD',
          status: 'PENDING',
        },
        {
          entityType: 'OUTWARD',
          entityId: pass.id,
          stepOrder: 3,
          stepName: 'Asset Custodian Review (IT/BME)',
          requiredRoleCode: 'IT_DEPARTMENT',
          status: 'PENDING',
        },
        {
          entityType: 'OUTWARD',
          entityId: pass.id,
          stepOrder: 4,
          stepName: 'Hospital Administration Approval',
          requiredRoleCode: 'HOSPITAL_ADMIN',
          status: 'PENDING',
        },
        {
          entityType: 'OUTWARD',
          entityId: pass.id,
          stepOrder: 5,
          stepName: 'Security Supervisor Authorization',
          requiredRoleCode: 'SECURITY_SUPERVISOR',
          status: 'PENDING',
        },
        {
          entityType: 'OUTWARD',
          entityId: pass.id,
          stepOrder: 6,
          stepName: 'Security Gate Physical Outward',
          requiredRoleCode: 'SECURITY_GATE_OPERATOR',
          status: 'PENDING',
        },
      ]);

      await recordAuditLog(tx, {
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.roleCode,
        action: 'OUTWARD_GATE_PASS_CREATED',
        module: 'OUTWARD_GATE_PASS',
        recordId: pass.gatePassNumber,
        newValue: { totalOutwardQty: totalQty, purpose: parsed.purpose },
        ipAddress: getIp(req),
      });

      await createNotification(tx, {
        departmentId: parsed.requestingDepartmentId,
        roleTargetCode: 'DEPARTMENT_HOD',
        title: `New Outward Request: ${pass.gatePassNumber}`,
        message: `${actor.fullName} requested outward movement of ${totalQty} unit(s) for ${parsed.purpose}.`,
        category: 'ACTION',
        entityType: 'OUTWARD_GATE_PASS',
        entityId: pass.id,
      });

      return pass;
    });

    res.status(201).json({ outwardGatePass: created });
  } catch (err) {
    handleError(res, err, 'Failed to create outward gate pass');
  }
});

apiRouter.post('/outward-passes/:id/approve', async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const actor = req.profile!;
    const { decision, remarks } = z
      .object({
        decision: z.enum(['APPROVE', 'REJECT', 'SEND_BACK', 'VERIFY_OUTWARD']),
        remarks: z.string().optional(),
      })
      .parse(req.body);

    const updated = await db.transaction(async (tx) => {
      const [pass] = await tx
        .select()
        .from(outwardGatePasses)
        .where(eq(outwardGatePasses.id, id))
        .limit(1);

      if (!pass) {
        throw new ReconciliationError('Outward Gate Pass not found.', 404);
      }

      if (pass.approvalStatus === 'REJECTED' || pass.approvalStatus === 'CANCELLED') {
        throw new ReconciliationError(`Pass is already ${pass.approvalStatus}.`);
      }

      if (pass.approvalStatus === 'DISPATCHED') {
        throw new ReconciliationError('Pass has already been physically dispatched.');
      }

      // Enforce self-approval restriction (Prompt Section 3)
      if (
        decision === 'APPROVE' &&
        pass.requestedById === actor.id &&
        actor.roleCode !== 'SUPER_ADMIN'
      ) {
        throw new ReconciliationError(
          'Access denied: You cannot approve your own outward request.',
          403,
        );
      }

      const steps = await tx
        .select()
        .from(approvalTransactions)
        .where(
          and(
            eq(approvalTransactions.entityType, 'OUTWARD'),
            eq(approvalTransactions.entityId, id),
          ),
        )
        .orderBy(approvalTransactions.stepOrder);

      const currentStep = steps.find((s) => s.status === 'PENDING');
      if (!currentStep) {
        throw new ReconciliationError('No pending approval step remains for this gate pass.');
      }

      // Check role authorization for this step
      const canActOnStep =
        actor.roleCode === 'SUPER_ADMIN' ||
        actor.roleCode === currentStep.requiredRoleCode ||
        (currentStep.stepOrder === 6 &&
          (actor.roleCode === 'SECURITY_GATE_OPERATOR' ||
            actor.roleCode === 'SECURITY_SUPERVISOR') &&
          actor.permissions.includes('VERIFY_OUTWARD')) ||
        (currentStep.stepOrder < 6 && actor.permissions.includes('APPROVE'));

      if (!canActOnStep) {
        throw new ReconciliationError(
          `Step ${currentStep.stepOrder} (${currentStep.stepName}) requires role ${currentStep.requiredRoleCode}.`,
          403,
        );
      }

      if (decision === 'REJECT' || decision === 'SEND_BACK') {
        const nextStatus = decision === 'REJECT' ? 'REJECTED' : 'SENT_BACK';
        await tx
          .update(approvalTransactions)
          .set({
            status: nextStatus,
            actorProfileId: actor.id,
            actorName: actor.fullName,
            remarks: remarks || `${nextStatus} by ${actor.fullName}`,
            actedAt: new Date(),
          })
          .where(eq(approvalTransactions.id, currentStep.id));

        const [resPass] = await tx
          .update(outwardGatePasses)
          .set({
            approvalStatus: nextStatus,
            returnStatus: decision === 'REJECT' ? 'REJECTED' : 'AWAITING_APPROVAL',
            updatedAt: new Date(),
          })
          .where(eq(outwardGatePasses.id, id))
          .returning();

        await recordAuditLog(tx, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.roleCode,
          action: `OUTWARD_${nextStatus}`,
          module: 'APPROVAL_WORKFLOW',
          recordId: pass.gatePassNumber,
          previousValue: { step: currentStep.stepOrder, status: pass.approvalStatus },
          newValue: { step: currentStep.stepOrder, status: nextStatus, remarks },
          ipAddress: getIp(req),
        });

        await createNotification(tx, {
          recipientProfileId: pass.requestedById,
          title: `${pass.gatePassNumber} ${nextStatus === 'REJECTED' ? 'Rejected' : 'Sent Back'}`,
          message: `${actor.fullName} marked step "${currentStep.stepName}" as ${nextStatus}. ${remarks || ''}`,
          category: 'WARNING',
          entityType: 'OUTWARD_GATE_PASS',
          entityId: pass.id,
        });

        return resPass;
      }

      // Approve current step
      await tx
        .update(approvalTransactions)
        .set({
          status: 'APPROVED',
          actorProfileId: actor.id,
          actorName: actor.fullName,
          remarks: remarks || 'Approved',
          actedAt: new Date(),
        })
        .where(eq(approvalTransactions.id, currentStep.id));

      const nextPending = steps.find((s) => s.stepOrder > currentStep.stepOrder);
      let nextApprovalStatus = pass.approvalStatus;
      let nextReturnStatus = pass.returnStatus;
      let nextStepNum = currentStep.stepOrder;

      if (nextPending) {
        nextStepNum = nextPending.stepOrder;
        const statusMap: Record<number, string> = {
          2: 'PENDING_HOD',
          3: 'PENDING_CUSTODIAN',
          4: 'PENDING_ADMIN',
          5: 'PENDING_SECURITY_SUPERVISOR',
          6: 'APPROVED', // Ready for Security Gate physical outward verification
        };
        nextApprovalStatus = statusMap[nextPending.stepOrder] || 'PENDING_ADMIN';
      } else {
        // Step 6 completed: physical outward dispatch!
        nextApprovalStatus = 'DISPATCHED';
        nextReturnStatus = 'PENDING_RETURN';

        const outwardItems = await tx
          .select()
          .from(outwardGatePassItems)
          .where(eq(outwardGatePassItems.outwardGatePassId, id));

        for (const item of outwardItems) {
          const [asset] = await tx
            .select()
            .from(assets)
            .where(eq(assets.id, item.assetId))
            .limit(1);
          if (!asset) continue;
          if (item.quantity > asset.availableQuantity) {
            throw new ReconciliationError(
              `Cannot dispatch "${asset.name}": available quantity (${asset.availableQuantity}) < requested (${item.quantity}).`,
            );
          }
          const newAvail = asset.availableQuantity - item.quantity;
          const newOutside = asset.outsideQuantity + item.quantity;
          const newUnderRepair =
            pass.purpose === 'Repair'
              ? asset.underRepairQuantity + item.quantity
              : asset.underRepairQuantity;

          const newAssetStatus =
            newAvail === 0 ? (pass.purpose === 'Repair' ? 'Under Repair' : 'Outward') : 'Partially Outward';

          await tx
            .update(assets)
            .set({
              availableQuantity: newAvail,
              outsideQuantity: newOutside,
              underRepairQuantity: newUnderRepair,
              status: newAssetStatus,
              updatedAt: new Date(),
            })
            .where(eq(assets.id, asset.id));
        }
      }

      const [resPass] = await tx
        .update(outwardGatePasses)
        .set({
          approvalStatus: nextApprovalStatus,
          returnStatus: nextReturnStatus,
          currentApprovalStep: nextStepNum,
          approvedById: currentStep.stepOrder === 4 ? actor.id : pass.approvedById,
          securityVerifiedById: currentStep.stepOrder === 6 ? actor.id : pass.securityVerifiedById,
          actualOutwardAt: currentStep.stepOrder === 6 ? new Date() : pass.actualOutwardAt,
          updatedAt: new Date(),
        })
        .where(eq(outwardGatePasses.id, id))
        .returning();

      await recordAuditLog(tx, {
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.roleCode,
        action:
          currentStep.stepOrder === 6 ? 'PHYSICAL_OUTWARD_VERIFIED' : 'OUTWARD_STEP_APPROVED',
        module: 'APPROVAL_WORKFLOW',
        recordId: pass.gatePassNumber,
        previousValue: { step: currentStep.stepOrder, approvalStatus: pass.approvalStatus },
        newValue: {
          step: currentStep.stepOrder,
          stepName: currentStep.stepName,
          approvalStatus: nextApprovalStatus,
        },
        ipAddress: getIp(req),
      });

      await createNotification(tx, {
        recipientProfileId: pass.requestedById,
        title:
          currentStep.stepOrder === 6
            ? `Physical Outward Dispatched: ${pass.gatePassNumber}`
            : `Approved Step ${currentStep.stepOrder}: ${pass.gatePassNumber}`,
        message: `${actor.fullName} completed "${currentStep.stepName}". Current status: ${nextApprovalStatus}.`,
        category: 'SUCCESS',
        entityType: 'OUTWARD_GATE_PASS',
        entityId: pass.id,
      });

      return resPass;
    });

    res.json({ outwardGatePass: updated });
  } catch (err) {
    handleError(res, err, 'Failed to process approval action');
  }
});

apiRouter.post('/outward-passes/:id/cancel', requirePermission('APPROVE'), async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const actor = req.profile!;
    const { reason } = z.object({ reason: z.string().min(5) }).parse(req.body);

    const cancelled = await db.transaction(async (tx) => {
      const [pass] = await tx
        .select()
        .from(outwardGatePasses)
        .where(eq(outwardGatePasses.id, id))
        .limit(1);
      if (!pass) throw new ReconciliationError('Outward Gate Pass not found.', 404);
      if (pass.totalReturnedQty > 0) {
        throw new ReconciliationError('Cannot cancel an outward pass that already has partial returns.');
      }

      if (pass.approvalStatus === 'DISPATCHED') {
        const items = await tx
          .select()
          .from(outwardGatePassItems)
          .where(eq(outwardGatePassItems.outwardGatePassId, id));
        for (const item of items) {
          const [asset] = await tx.select().from(assets).where(eq(assets.id, item.assetId)).limit(1);
          if (asset) {
            const newOutside = Math.max(0, asset.outsideQuantity - item.quantity);
            const newAvail = Math.min(asset.totalQuantity, asset.availableQuantity + item.quantity);
            await tx
              .update(assets)
              .set({
                outsideQuantity: newOutside,
                availableQuantity: newAvail,
                status: newOutside === 0 ? 'Active' : 'Partially Outward',
                updatedAt: new Date(),
              })
              .where(eq(assets.id, asset.id));
          }
        }
      }

      const [resPass] = await tx
        .update(outwardGatePasses)
        .set({
          approvalStatus: 'CANCELLED',
          returnStatus: 'CANCELLED',
          cancellationReason: reason,
          updatedAt: new Date(),
        })
        .where(eq(outwardGatePasses.id, id))
        .returning();

      await recordAuditLog(tx, {
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.roleCode,
        action: 'OUTWARD_GATE_PASS_CANCELLED',
        module: 'OUTWARD_GATE_PASS',
        recordId: pass.gatePassNumber,
        previousValue: { approvalStatus: pass.approvalStatus },
        newValue: { approvalStatus: 'CANCELLED', reason },
        ipAddress: getIp(req),
      });

      return resPass;
    });

    res.json({ outwardGatePass: cancelled });
  } catch (err) {
    handleError(res, err, 'Failed to cancel outward pass');
  }
});

apiRouter.post('/outward-passes/:id/close', requirePermission('APPROVE'), async (req: AuthRequest, res) => {
  try {
    const closed = await closeOutwardGatePassManually(req.params.id, req.profile!, getIp(req));
    res.json({ outwardGatePass: closed });
  } catch (err) {
    handleError(res, err, 'Failed to close outward gate pass');
  }
});

// ==========================================
// 5. INWARD GATE PASSES & RETURN TRACKER
// ==========================================
apiRouter.get('/inward-passes', async (req: AuthRequest, res) => {
  try {
    const { search = '', inwardType } = req.query as Record<string, string | undefined>;
    const rows = await db
      .select({
        pass: inwardGatePasses,
        vendorName: vendors.name,
        departmentName: departments.name,
        receivedByName: profiles.fullName,
        refOutwardNumber: outwardGatePasses.gatePassNumber,
      })
      .from(inwardGatePasses)
      .innerJoin(vendors, eq(inwardGatePasses.vendorId, vendors.id))
      .innerJoin(departments, eq(inwardGatePasses.receivingDepartmentId, departments.id))
      .innerJoin(profiles, eq(inwardGatePasses.receivedById, profiles.id))
      .leftJoin(
        outwardGatePasses,
        eq(inwardGatePasses.referenceOutwardPassId, outwardGatePasses.id),
      )
      .orderBy(desc(inwardGatePasses.inwardDateTime));

    const passIds = rows.map((r) => r.pass.id);
    const items =
      passIds.length > 0
        ? await db
            .select()
            .from(inwardGatePassItems)
            .where(inArray(inwardGatePassItems.inwardGatePassId, passIds))
        : [];

    const itemsByPass = new Map<string, typeof items>();
    for (const item of items) {
      const list = itemsByPass.get(item.inwardGatePassId) ?? [];
      list.push(item);
      itemsByPass.set(item.inwardGatePassId, list);
    }

    const result = rows
      .filter((r) => {
        if (inwardType && r.pass.inwardType !== inwardType) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          const passItems = itemsByPass.get(r.pass.id) ?? [];
          const hitItem = passItems.some(
            (i) =>
              i.assetNameSnapshot.toLowerCase().includes(q) ||
              i.assetCodeSnapshot.toLowerCase().includes(q),
          );
          if (
            !r.pass.gatePassNumber.toLowerCase().includes(q) &&
            !r.vendorName.toLowerCase().includes(q) &&
            !(r.refOutwardNumber ?? '').toLowerCase().includes(q) &&
            !hitItem
          ) {
            return false;
          }
        }
        return true;
      })
      .map((r) => ({
        ...r.pass,
        vendorName: r.vendorName,
        departmentName: r.departmentName,
        receivedByName: r.receivedByName,
        refOutwardNumber: r.refOutwardNumber,
        items: itemsByPass.get(r.pass.id) ?? [],
      }));

    res.json({ items: result });
  } catch (err) {
    handleError(res, err, 'Failed to load inward gate passes');
  }
});

apiRouter.post('/inward-passes', requirePermission('VERIFY_INWARD'), async (req: AuthRequest, res) => {
  try {
    const actor = req.profile!;
    const body = req.body;

    // Case A: Linked to an Outward Gate Pass -> Atomic Partial/Full Return Reconciliation
    if (body.referenceOutwardPassId) {
      const schema = z.object({
        referenceOutwardPassId: z.string().uuid(),
        inwardType: z.string().min(1),
        vendorChallanNumber: z.string().optional(),
        invoiceNumber: z.string().optional(),
        vendorContact: z.string().optional(),
        remarks: z.string().optional(),
        items: z
          .array(
            z.object({
              outwardItemId: z.string().uuid(),
              quantityReceived: z.coerce.number().int().min(1),
              quantityAccepted: z.coerce.number().int().min(0),
              quantityRejected: z.coerce.number().int().min(0).default(0),
              serialNumbers: z.array(z.string()).optional(),
              conditionAtArrival: z.string().default('Good'),
              repairOutcome: z.string().optional(),
              remarks: z.string().optional(),
            }),
          )
          .min(1),
      });

      const parsed = schema.parse(body);
      const outcome = await processPartialOrFullInwardReturn({
        ...parsed,
        actor,
        ipAddress: getIp(req),
      });

      res.status(201).json(outcome);
      return;
    }

    // Case B: Standalone Inward Gate Pass (New Purchase, Vendor Delivery, Demo, etc.)
    const standaloneSchema = z.object({
      inwardType: z.string().min(1),
      vendorId: z.string().uuid(),
      vendorContact: z.string().optional(),
      vendorChallanNumber: z.string().optional(),
      invoiceNumber: z.string().optional(),
      receivingDepartmentId: z.string().uuid(),
      remarks: z.string().optional(),
      items: z
        .array(
          z.object({
            assetId: z.string().uuid().optional().nullable(),
            assetName: z.string().min(1),
            assetCode: z.string().optional(),
            serialNumbers: z.array(z.string()).default([]),
            quantityReceived: z.coerce.number().int().min(1),
            quantityAccepted: z.coerce.number().int().min(0),
            quantityRejected: z.coerce.number().int().min(0).default(0),
            conditionAtArrival: z.string().default('Good'),
            remarks: z.string().optional(),
          }),
        )
        .min(1),
    });

    const parsed = standaloneSchema.parse(body);

    const created = await db.transaction(async (tx) => {
      const gpNumber = await nextSequenceNumber(tx, 'GP_IN', 'GP-IN-');
      const [inwardPass] = await tx
        .insert(inwardGatePasses)
        .values({
          gatePassNumber: gpNumber,
          inwardType: parsed.inwardType,
          vendorId: parsed.vendorId,
          vendorContact: parsed.vendorContact ?? null,
          vendorChallanNumber: parsed.vendorChallanNumber ?? null,
          invoiceNumber: parsed.invoiceNumber ?? null,
          receivingDepartmentId: parsed.receivingDepartmentId,
          receivedById: actor.id,
          securityVerifiedById: actor.id,
          remarks: parsed.remarks ?? null,
          approvalStatus: 'VERIFIED',
        })
        .returning();

      for (const item of parsed.items) {
        if (item.quantityAccepted + item.quantityRejected > item.quantityReceived) {
          throw new ReconciliationError('Accepted + Rejected quantity cannot exceed Received quantity.');
        }
        await tx.insert(inwardGatePassItems).values({
          inwardGatePassId: inwardPass.id,
          assetId: item.assetId ?? null,
          assetNameSnapshot: item.assetName,
          assetCodeSnapshot: item.assetCode || 'NEW-INWARD',
          serialNumbers: item.serialNumbers,
          quantityReceived: item.quantityReceived,
          quantityAccepted: item.quantityAccepted,
          quantityRejected: item.quantityRejected,
          conditionAtArrival: item.conditionAtArrival,
          repairOutcome: 'N/A',
          remarks: item.remarks ?? null,
        });

        // If linked to an existing asset for New Purchase replenishment, update stock
        if (item.assetId && parsed.inwardType === 'New Purchase' && item.quantityAccepted > 0) {
          const [asset] = await tx
            .select()
            .from(assets)
            .where(eq(assets.id, item.assetId))
            .limit(1);
          if (asset) {
            await tx
              .update(assets)
              .set({
                totalQuantity: asset.totalQuantity + item.quantityAccepted,
                availableQuantity: asset.availableQuantity + item.quantityAccepted,
                updatedAt: new Date(),
              })
              .where(eq(assets.id, asset.id));
          }
        }
      }

      await recordAuditLog(tx, {
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.roleCode,
        action: 'INWARD_GATE_PASS_CREATED',
        module: 'INWARD_GATE_PASS',
        recordId: gpNumber,
        newValue: { inwardType: parsed.inwardType, itemsCount: parsed.items.length },
        ipAddress: getIp(req),
      });

      return inwardPass;
    });

    res.status(201).json({ inwardGatePass: created });
  } catch (err) {
    handleError(res, err, 'Failed to record inward gate pass');
  }
});

// Dedicated Return Tracker Screen Endpoint
apiRouter.get('/return-tracker', async (req: AuthRequest, res) => {
  try {
    const todayStr = new Date().toISOString().slice(0, 10);
    const passes = await db
      .select({
        pass: outwardGatePasses,
        vendorName: vendors.name,
        departmentName: departments.name,
        responsiblePerson: profiles.fullName,
      })
      .from(outwardGatePasses)
      .innerJoin(vendors, eq(outwardGatePasses.vendorId, vendors.id))
      .innerJoin(departments, eq(outwardGatePasses.requestingDepartmentId, departments.id))
      .innerJoin(profiles, eq(outwardGatePasses.requestedById, profiles.id))
      .orderBy(desc(outwardGatePasses.createdAt));

    const passIds = passes.map((p) => p.pass.id);
    const items =
      passIds.length > 0
        ? await db
            .select({
              item: outwardGatePassItems,
              assetName: assets.name,
              assetCode: assets.assetCode,
            })
            .from(outwardGatePassItems)
            .innerJoin(assets, eq(outwardGatePassItems.assetId, assets.id))
            .where(inArray(outwardGatePassItems.outwardGatePassId, passIds))
        : [];

    const itemsByPass = new Map<string, typeof items>();
    for (const row of items) {
      const list = itemsByPass.get(row.item.outwardGatePassId) ?? [];
      list.push(row);
      itemsByPass.set(row.item.outwardGatePassId, list);
    }

    const trackerRows = passes.map((r) => {
      const p = r.pass;
      const passItems = itemsByPass.get(p.id) ?? [];
      const primaryAssetName =
        passItems.length === 1
          ? `${passItems[0].assetName} (${passItems[0].assetCode})`
          : passItems.length > 1
            ? `${passItems[0].assetName} + ${passItems.length - 1} more`
            : 'N/A';

      const outwardTime = new Date(p.outwardDate).getTime();
      const todayTime = new Date(todayStr).getTime();
      const daysOutstanding =
        p.pendingReturnQty > 0 && p.approvalStatus === 'DISPATCHED'
          ? Math.max(0, Math.floor((todayTime - outwardTime) / 86400000))
          : 0;

      const isOverdue =
        p.approvalStatus === 'DISPATCHED' &&
        p.pendingReturnQty > 0 &&
        Boolean(p.expectedReturnDate) &&
        p.expectedReturnDate! < todayStr;

      // Colour indicator logic from Section 7:
      // Green: Fully Returned | Yellow: Partially Returned | Red: Overdue / Pending | Blue: Awaiting Approval
      let indicatorColor: 'GREEN' | 'YELLOW' | 'RED' | 'BLUE' = 'BLUE';
      let displayStatus = 'Awaiting Approval';

      if (p.returnStatus === 'CLOSED' || p.returnStatus === 'FULLY_RETURNED') {
        indicatorColor = 'GREEN';
        displayStatus = 'Fully Returned / Closed';
      } else if (p.returnStatus === 'CANCELLED' || p.returnStatus === 'REJECTED') {
        indicatorColor = 'BLUE';
        displayStatus = p.returnStatus === 'CANCELLED' ? 'Cancelled' : 'Rejected';
      } else if (p.approvalStatus.startsWith('PENDING') || p.approvalStatus === 'APPROVED') {
        indicatorColor = 'BLUE';
        displayStatus = 'Awaiting Approval / Dispatch';
      } else if (isOverdue) {
        indicatorColor = 'RED';
        displayStatus = p.totalReturnedQty > 0 ? 'Overdue (Partial)' : 'Overdue / Pending';
      } else if (p.returnStatus === 'PARTIALLY_RETURNED') {
        indicatorColor = 'YELLOW';
        displayStatus = 'Partially Returned';
      } else {
        indicatorColor = 'RED';
        displayStatus = 'Pending Return';
      }

      return {
        id: p.id,
        gatePassNumber: p.gatePassNumber,
        outwardDate: p.outwardDate,
        vendorName: r.vendorName,
        departmentName: r.departmentName,
        assetSummary: primaryAssetName,
        totalOutward: p.totalOutwardQty,
        totalReturned: p.totalReturnedQty,
        totalRejected: p.totalRejectedQty,
        pendingReturn: p.pendingReturnQty,
        expectedReturnDate: p.expectedReturnDate,
        daysOutstanding,
        isOverdue,
        returnStatus: p.returnStatus,
        approvalStatus: p.approvalStatus,
        displayStatus,
        indicatorColor,
        responsiblePerson: r.responsiblePerson,
        items: passItems.map((i) => ({
          ...i.item,
          assetName: i.assetName,
          assetCode: i.assetCode,
        })),
      };
    });

    res.json({ items: trackerRows });
  } catch (err) {
    handleError(res, err, 'Failed to load outward return tracker');
  }
});

// ==========================================
// 6. REPAIR & AMC MANAGEMENT
// ==========================================
apiRouter.get('/repairs', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        repair: repairRequests,
        assetName: assets.name,
        assetCode: assets.assetCode,
        departmentName: departments.name,
        vendorName: vendors.name,
        outwardPassNumber: outwardGatePasses.gatePassNumber,
        inwardPassNumber: inwardGatePasses.gatePassNumber,
      })
      .from(repairRequests)
      .innerJoin(assets, eq(repairRequests.assetId, assets.id))
      .innerJoin(departments, eq(repairRequests.departmentId, departments.id))
      .leftJoin(vendors, eq(repairRequests.vendorId, vendors.id))
      .leftJoin(outwardGatePasses, eq(repairRequests.outwardGatePassId, outwardGatePasses.id))
      .leftJoin(inwardGatePasses, eq(repairRequests.inwardGatePassId, inwardGatePasses.id))
      .orderBy(desc(repairRequests.createdAt));

    const historyRows = await db
      .select()
      .from(repairHistory)
      .orderBy(desc(repairHistory.changedAt));

    res.json({
      items: rows.map((r) => ({
        ...r.repair,
        assetName: r.assetName,
        assetCode: r.assetCode,
        departmentName: r.departmentName,
        vendorName: r.vendorName,
        outwardPassNumber: r.outwardPassNumber,
        inwardPassNumber: r.inwardPassNumber,
        history: historyRows.filter((h) => h.repairRequestId === r.repair.id),
      })),
    });
  } catch (err) {
    handleError(res, err, 'Failed to load repair requests');
  }
});

apiRouter.post('/repairs', requirePermission('CREATE'), async (req: AuthRequest, res) => {
  try {
    const actor = req.profile!;
    const data = z
      .object({
        assetId: z.string().uuid(),
        departmentId: z.string().uuid(),
        vendorId: z.string().uuid().optional().nullable(),
        outwardGatePassId: z.string().uuid().optional().nullable(),
        issueDescription: z.string().min(4),
        quotationRef: z.string().optional().nullable(),
        estimatedCost: z.coerce.number().min(0).default(0),
        warrantyClaim: z.boolean().default(false),
        remarks: z.string().optional().nullable(),
      })
      .parse(req.body);

    const created = await db.transaction(async (tx) => {
      const repairNumber = await nextSequenceNumber(tx, 'REPAIR', 'HRH-REP-');
      const [row] = await tx
        .insert(repairRequests)
        .values({
          repairNumber,
          assetId: data.assetId,
          departmentId: data.departmentId,
          vendorId: data.vendorId ?? null,
          outwardGatePassId: data.outwardGatePassId ?? null,
          requestedById: actor.id,
          issueDescription: data.issueDescription,
          status: 'Repair Requested',
          quotationRef: data.quotationRef ?? null,
          estimatedCost: String(data.estimatedCost),
          warrantyClaim: data.warrantyClaim,
          remarks: data.remarks ?? null,
        })
        .returning();

      await tx.insert(repairHistory).values({
        repairRequestId: row.id,
        assetId: data.assetId,
        status: 'Repair Requested',
        notes: data.issueDescription,
        changedById: actor.id,
        changedByName: actor.fullName,
      });

      await recordAuditLog(tx, {
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.roleCode,
        action: 'REPAIR_REQUEST_CREATED',
        module: 'REPAIR_MANAGEMENT',
        recordId: repairNumber,
        newValue: data,
        ipAddress: getIp(req),
      });

      return row;
    });

    res.status(201).json({ repair: created });
  } catch (err) {
    handleError(res, err, 'Failed to create repair request');
  }
});

apiRouter.patch('/repairs/:id', requirePermission('EDIT'), async (req: AuthRequest, res) => {
  try {
    const actor = req.profile!;
    const { id } = req.params;
    const patch = z
      .object({
        status: z.string().min(2),
        vendorId: z.string().uuid().optional().nullable(),
        outwardGatePassId: z.string().uuid().optional().nullable(),
        quotationRef: z.string().optional().nullable(),
        estimatedCost: z.coerce.number().min(0).optional(),
        actualCost: z.coerce.number().min(0).optional(),
        completionDate: z.string().optional().nullable(),
        remarks: z.string().optional().nullable(),
      })
      .parse(req.body);

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(repairRequests)
        .where(eq(repairRequests.id, id))
        .limit(1);
      if (!existing) throw new ReconciliationError('Repair request not found.', 404);

      const [row] = await tx
        .update(repairRequests)
        .set({
          status: patch.status,
          vendorId: patch.vendorId !== undefined ? patch.vendorId : existing.vendorId,
          outwardGatePassId:
            patch.outwardGatePassId !== undefined
              ? patch.outwardGatePassId
              : existing.outwardGatePassId,
          quotationRef:
            patch.quotationRef !== undefined ? patch.quotationRef : existing.quotationRef,
          estimatedCost:
            patch.estimatedCost !== undefined
              ? String(patch.estimatedCost)
              : existing.estimatedCost,
          actualCost:
            patch.actualCost !== undefined ? String(patch.actualCost) : existing.actualCost,
          completionDate:
            patch.completionDate !== undefined ? patch.completionDate : existing.completionDate,
          remarks: patch.remarks !== undefined ? patch.remarks : existing.remarks,
          updatedAt: new Date(),
        })
        .where(eq(repairRequests.id, id))
        .returning();

      await tx.insert(repairHistory).values({
        repairRequestId: id,
        assetId: existing.assetId,
        status: patch.status,
        notes: patch.remarks || `Status changed to ${patch.status}`,
        changedById: actor.id,
        changedByName: actor.fullName,
      });

      await recordAuditLog(tx, {
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.roleCode,
        action: 'REPAIR_STATUS_UPDATED',
        module: 'REPAIR_MANAGEMENT',
        recordId: existing.repairNumber,
        previousValue: { status: existing.status },
        newValue: { status: patch.status, actualCost: patch.actualCost },
        ipAddress: getIp(req),
      });

      return row;
    });

    res.json({ repair: updated });
  } catch (err) {
    handleError(res, err, 'Failed to update repair request');
  }
});

// ==========================================
// 7. ASSET TRANSFERS (Location/Department Update ONLY on Acknowledgement)
// ==========================================
apiRouter.get('/transfers', async (_req: AuthRequest, res) => {
  try {
    const allDepts = await db.select().from(departments);
    const allLocs = await db.select().from(locations);
    const deptMap = new Map(allDepts.map((d) => [d.id, d.name]));
    const locMap = new Map(allLocs.map((l) => [l.id, l.name]));

    const rows = await db
      .select({
        transfer: assetTransfers,
        requestedByName: profiles.fullName,
      })
      .from(assetTransfers)
      .innerJoin(profiles, eq(assetTransfers.requestedById, profiles.id))
      .orderBy(desc(assetTransfers.createdAt));

    const items = await db
      .select({
        item: assetTransferItems,
        assetName: assets.name,
        assetCode: assets.assetCode,
      })
      .from(assetTransferItems)
      .innerJoin(assets, eq(assetTransferItems.assetId, assets.id));

    res.json({
      items: rows.map((r) => ({
        ...r.transfer,
        fromDepartmentName: deptMap.get(r.transfer.fromDepartmentId) || '',
        toDepartmentName: deptMap.get(r.transfer.toDepartmentId) || '',
        fromLocationName:
          (r.transfer.fromLocationId && locMap.get(r.transfer.fromLocationId)) || '-',
        toLocationName: (r.transfer.toLocationId && locMap.get(r.transfer.toLocationId)) || '-',
        requestedByName: r.requestedByName,
        items: items
          .filter((i) => i.item.transferId === r.transfer.id)
          .map((i) => ({ ...i.item, assetName: i.assetName, assetCode: i.assetCode })),
      })),
    });
  } catch (err) {
    handleError(res, err, 'Failed to load asset transfers');
  }
});

apiRouter.post('/transfers', requirePermission('CREATE'), async (req: AuthRequest, res) => {
  try {
    const actor = req.profile!;
    const data = z
      .object({
        assetId: z.string().uuid(),
        toDepartmentId: z.string().uuid(),
        toLocationId: z.string().uuid().optional().nullable(),
        reason: z.string().min(3),
        transferDate: z.string().min(8),
        handedOverBy: z.string().optional(),
        quantity: z.coerce.number().int().min(1).default(1),
      })
      .parse(req.body);

    const created = await db.transaction(async (tx) => {
      const [asset] = await tx.select().from(assets).where(eq(assets.id, data.assetId)).limit(1);
      if (!asset) throw new ReconciliationError('Asset not found.', 404);
      if (!asset.departmentId) {
        throw new ReconciliationError('Asset has no current department assigned.');
      }
      if (asset.outsideQuantity > 0 && asset.availableQuantity === 0) {
        throw new ReconciliationError('Cannot transfer an asset that is currently outside the hospital.');
      }

      const trfNumber = await nextSequenceNumber(tx, 'TRANSFER', 'HRH-TRF-');
      const [trf] = await tx
        .insert(assetTransfers)
        .values({
          transferNumber: trfNumber,
          fromDepartmentId: asset.departmentId,
          toDepartmentId: data.toDepartmentId,
          fromLocationId: asset.locationId,
          toLocationId: data.toLocationId ?? null,
          reason: data.reason,
          status: 'PENDING_APPROVAL',
          requestedById: actor.id,
          handedOverBy: data.handedOverBy ?? actor.fullName,
          transferDate: data.transferDate,
        })
        .returning();

      await tx.insert(assetTransferItems).values({
        transferId: trf.id,
        assetId: asset.id,
        quantity: data.quantity,
        serialNumber: asset.serialNumber,
      });

      await recordAuditLog(tx, {
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.roleCode,
        action: 'TRANSFER_REQUESTED',
        module: 'ASSET_TRANSFER',
        recordId: trfNumber,
        newValue: { assetCode: asset.assetCode, toDepartmentId: data.toDepartmentId },
        ipAddress: getIp(req),
      });

      return trf;
    });

    res.status(201).json({ transfer: created });
  } catch (err) {
    handleError(res, err, 'Failed to create asset transfer');
  }
});

apiRouter.post('/transfers/:id/action', async (req: AuthRequest, res) => {
  try {
    const actor = req.profile!;
    const { id } = req.params;
    const { action, receivedBy } = z
      .object({
        action: z.enum(['APPROVE', 'REJECT', 'ACKNOWLEDGE']),
        receivedBy: z.string().optional(),
      })
      .parse(req.body);

    const updated = await db.transaction(async (tx) => {
      const [trf] = await tx
        .select()
        .from(assetTransfers)
        .where(eq(assetTransfers.id, id))
        .limit(1);
      if (!trf) throw new ReconciliationError('Transfer record not found.', 404);

      if (action === 'APPROVE') {
        if (!actor.permissions.includes('APPROVE') && actor.roleCode !== 'SUPER_ADMIN') {
          throw new ReconciliationError('You do not have approval permission.', 403);
        }
        const [row] = await tx
          .update(assetTransfers)
          .set({ status: 'APPROVED', approvedById: actor.id })
          .where(eq(assetTransfers.id, id))
          .returning();
        await recordAuditLog(tx, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.roleCode,
          action: 'TRANSFER_APPROVED',
          module: 'ASSET_TRANSFER',
          recordId: trf.transferNumber,
          ipAddress: getIp(req),
        });
        return row;
      }

      if (action === 'REJECT') {
        if (!actor.permissions.includes('REJECT') && actor.roleCode !== 'SUPER_ADMIN') {
          throw new ReconciliationError('You do not have rejection permission.', 403);
        }
        const [row] = await tx
          .update(assetTransfers)
          .set({ status: 'REJECTED', approvedById: actor.id })
          .where(eq(assetTransfers.id, id))
          .returning();
        await recordAuditLog(tx, {
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.roleCode,
          action: 'TRANSFER_REJECTED',
          module: 'ASSET_TRANSFER',
          recordId: trf.transferNumber,
          ipAddress: getIp(req),
        });
        return row;
      }

      // ACKNOWLEDGE: Only now update the asset's current department & location!
      if (trf.status !== 'APPROVED') {
        throw new ReconciliationError('Transfer must be approved before acknowledgement.');
      }

      const items = await tx
        .select()
        .from(assetTransferItems)
        .where(eq(assetTransferItems.transferId, id));

      for (const item of items) {
        await tx
          .update(assets)
          .set({
            departmentId: trf.toDepartmentId,
            locationId: trf.toLocationId,
            updatedAt: new Date(),
          })
          .where(eq(assets.id, item.assetId));
      }

      const [row] = await tx
        .update(assetTransfers)
        .set({
          status: 'ACKNOWLEDGED',
          receivedBy: receivedBy || actor.fullName,
          acknowledgedAt: new Date(),
        })
        .where(eq(assetTransfers.id, id))
        .returning();

      await recordAuditLog(tx, {
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.roleCode,
        action: 'TRANSFER_ACKNOWLEDGED_ASSET_UPDATED',
        module: 'ASSET_TRANSFER',
        recordId: trf.transferNumber,
        previousValue: { departmentId: trf.fromDepartmentId, locationId: trf.fromLocationId },
        newValue: { departmentId: trf.toDepartmentId, locationId: trf.toLocationId },
        ipAddress: getIp(req),
      });

      return row;
    });

    res.json({ transfer: updated });
  } catch (err) {
    handleError(res, err, 'Failed to process transfer action');
  }
});

// ==========================================
// 8. MASTERS, USERS, ROLES, SETTINGS, NOTIFICATIONS, AUDIT
// ==========================================
apiRouter.get('/masters', async (_req: AuthRequest, res) => {
  try {
    const [depts, locs, emps, vends, cats, roleRows, permRows, rpRows] = await Promise.all([
      db.select().from(departments).orderBy(departments.name),
      db.select().from(locations).orderBy(locations.name),
      db.select().from(employees).orderBy(employees.fullName),
      db.select().from(vendors).orderBy(vendors.name),
      db.select().from(assetCategories).orderBy(assetCategories.classification, assetCategories.name),
      db.select().from(roles).orderBy(roles.name),
      db.select().from(permissions).orderBy(permissions.module, permissions.name),
      db.select().from(rolePermissions),
    ]);

    res.json({
      departments: depts,
      locations: locs,
      employees: emps,
      vendors: vends,
      categories: cats,
      roles: roleRows,
      permissions: permRows,
      rolePermissions: rpRows,
    });
  } catch (err) {
    handleError(res, err, 'Failed to load masters');
  }
});

apiRouter.post('/masters/vendors', requirePermission('CONFIGURE_MASTERS'), async (req: AuthRequest, res) => {
  try {
    const data = z
      .object({
        vendorCode: z.string().min(2),
        name: z.string().min(2),
        contactPerson: z.string().optional(),
        phone: z.string().optional(),
        email: z.string().optional(),
        address: z.string().optional(),
        gstNumber: z.string().optional(),
        category: z.string().optional(),
      })
      .parse(req.body);
    const [row] = await db.insert(vendors).values(data).returning();
    res.status(201).json({ vendor: row });
  } catch (err) {
    handleError(res, err, 'Failed to create vendor');
  }
});

apiRouter.post('/masters/departments', requirePermission('CONFIGURE_MASTERS'), async (req: AuthRequest, res) => {
  try {
    const data = z
      .object({
        code: z.string().min(2),
        name: z.string().min(2),
        hodName: z.string().optional(),
        contactExt: z.string().optional(),
      })
      .parse(req.body);
    const [row] = await db.insert(departments).values(data).returning();
    res.status(201).json({ department: row });
  } catch (err) {
    handleError(res, err, 'Failed to create department');
  }
});

apiRouter.post('/masters/locations', requirePermission('CONFIGURE_MASTERS'), async (req: AuthRequest, res) => {
  try {
    const data = z
      .object({
        code: z.string().min(2),
        name: z.string().min(2),
        building: z.string().min(1),
        floor: z.string().min(1),
        wing: z.string().optional(),
        departmentId: z.string().uuid().optional().nullable(),
      })
      .parse(req.body);
    const [row] = await db.insert(locations).values(data).returning();
    res.status(201).json({ location: row });
  } catch (err) {
    handleError(res, err, 'Failed to create location');
  }
});

apiRouter.post('/masters/employees', requirePermission('CONFIGURE_MASTERS'), async (req: AuthRequest, res) => {
  try {
    const data = z
      .object({
        employeeCode: z.string().min(2),
        fullName: z.string().min(2),
        designation: z.string().min(2),
        email: z.string().optional(),
        phone: z.string().optional(),
        departmentId: z.string().uuid().optional().nullable(),
      })
      .parse(req.body);
    const [row] = await db.insert(employees).values(data).returning();
    res.status(201).json({ employee: row });
  } catch (err) {
    handleError(res, err, 'Failed to create employee');
  }
});

apiRouter.get('/users', requirePermission('MANAGE_USERS'), async (_req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        id: profiles.id,
        firebaseUid: profiles.firebaseUid,
        username: profiles.username,
        email: profiles.email,
        fullName: profiles.fullName,
        phone: profiles.phone,
        roleId: profiles.roleId,
        departmentId: profiles.departmentId,
        employeeId: profiles.employeeId,
        isActive: profiles.isActive,
        mustChangePassword: profiles.mustChangePassword,
        hasPassword: sql<boolean>`(${profiles.passwordHash} IS NOT NULL)`,
        lastLoginAt: profiles.lastLoginAt,
        createdAt: profiles.createdAt,
        roleName: roles.name,
        roleCode: roles.code,
        departmentName: departments.name,
      })
      .from(profiles)
      .innerJoin(roles, eq(profiles.roleId, roles.id))
      .leftJoin(departments, eq(profiles.departmentId, departments.id))
      .orderBy(profiles.fullName);

    res.json({ users: rows });
  } catch (err) {
    handleError(res, err, 'Failed to load users');
  }
});

apiRouter.post('/users', requirePermission('MANAGE_USERS'), async (req: AuthRequest, res) => {
  try {
    const actor = req.profile!;
    const data = z
      .object({
        email: z.string().trim().email(),
        username: z
          .string()
          .trim()
          .min(3, 'Username must be at least 3 characters')
          .max(40)
          .regex(/^[a-zA-Z0-9._-]+$/, 'Username can only contain letters, numbers, ., _, and -')
          .optional()
          .or(z.literal('')),
        fullName: z.string().trim().min(2),
        phone: z.string().optional(),
        roleId: z.string().uuid(),
        departmentId: z.string().uuid().optional().nullable(),
        password: z.string().min(8, 'Password must be at least 8 characters'),
        mustChangePassword: z.boolean().optional(),
      })
      .parse(req.body);

    const normalizedEmail = data.email.toLowerCase();
    const normalizedUsername = data.username ? data.username.toLowerCase() : null;

    const [dupEmail] = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(sql`lower(${profiles.email}) = ${normalizedEmail}`)
      .limit(1);
    if (dupEmail) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    if (normalizedUsername) {
      const [dupUser] = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(sql`lower(${profiles.username}) = ${normalizedUsername}`)
        .limit(1);
      if (dupUser) {
        res.status(409).json({ error: 'An account with this username already exists.' });
        return;
      }
    }

    const passwordHash = await hashPassword(data.password);

    const [created] = await db
      .insert(profiles)
      .values({
        firebaseUid: `local-${crypto.randomUUID()}`,
        username: normalizedUsername,
        email: normalizedEmail,
        passwordHash,
        mustChangePassword: data.mustChangePassword ?? false,
        fullName: data.fullName,
        phone: data.phone ?? null,
        roleId: data.roleId,
        departmentId: data.departmentId ?? null,
        isActive: true,
      })
      .returning({
        id: profiles.id,
        username: profiles.username,
        email: profiles.email,
        fullName: profiles.fullName,
        roleId: profiles.roleId,
        departmentId: profiles.departmentId,
        isActive: profiles.isActive,
        mustChangePassword: profiles.mustChangePassword,
      });

    await recordAuditLog(db, {
      userId: actor.id,
      userName: actor.fullName,
      userRole: actor.roleCode,
      action: 'USER_PROVISIONED',
      module: 'USER_MANAGEMENT',
      recordId: created.email,
      newValue: {
        email: created.email,
        username: created.username,
        fullName: created.fullName,
        roleId: created.roleId,
        departmentId: created.departmentId,
      },
      ipAddress: getIp(req),
    });

    res.status(201).json({ user: created });
  } catch (err) {
    handleError(res, err, 'Failed to create user');
  }
});

apiRouter.patch('/users/:id', requirePermission('MANAGE_USERS'), async (req: AuthRequest, res) => {
  try {
    const actor = req.profile!;
    const { id } = req.params;
    const patch = z
      .object({
        username: z
          .string()
          .trim()
          .min(3)
          .max(40)
          .regex(/^[a-zA-Z0-9._-]+$/)
          .optional()
          .nullable(),
        roleId: z.string().uuid().optional(),
        departmentId: z.string().uuid().optional().nullable(),
        isActive: z.boolean().optional(),
        fullName: z.string().min(2).optional(),
      })
      .parse(req.body);

    const normalizedPatch = {
      ...patch,
      ...(patch.username !== undefined
        ? { username: patch.username ? patch.username.toLowerCase() : null }
        : {}),
    };

    if (normalizedPatch.username) {
      const [dup] = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(
          and(
            sql`lower(${profiles.username}) = ${normalizedPatch.username}`,
            sql`${profiles.id} <> ${id}`,
          ),
        )
        .limit(1);
      if (dup) {
        res.status(409).json({ error: 'Username is already assigned to another user.' });
        return;
      }
    }

    const [updated] = await db
      .update(profiles)
      .set({ ...normalizedPatch, updatedAt: new Date() })
      .where(eq(profiles.id, id))
      .returning({
        id: profiles.id,
        username: profiles.username,
        email: profiles.email,
        fullName: profiles.fullName,
        roleId: profiles.roleId,
        departmentId: profiles.departmentId,
        isActive: profiles.isActive,
        mustChangePassword: profiles.mustChangePassword,
      });

    await recordAuditLog(db, {
      userId: actor.id,
      userName: actor.fullName,
      userRole: actor.roleCode,
      action: 'USER_UPDATED',
      module: 'USER_MANAGEMENT',
      recordId: id,
      newValue: normalizedPatch,
      ipAddress: getIp(req),
    });

    res.json({ user: updated });
  } catch (err) {
    handleError(res, err, 'Failed to update user');
  }
});

apiRouter.post('/users/:id/reset-password', requirePermission('MANAGE_USERS'), async (req: AuthRequest, res) => {
  try {
    const actor = req.profile!;
    const { id } = req.params;
    const { newPassword, mustChangePassword } = z
      .object({
        newPassword: z.string().min(8, 'Password must be at least 8 characters'),
        mustChangePassword: z.boolean().optional(),
      })
      .parse(req.body);

    const passwordHash = await hashPassword(newPassword);
    const [updated] = await db
      .update(profiles)
      .set({
        passwordHash,
        mustChangePassword: mustChangePassword ?? false,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, id))
      .returning({ id: profiles.id, email: profiles.email, fullName: profiles.fullName });

    if (!updated) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    await recordAuditLog(db, {
      userId: actor.id,
      userName: actor.fullName,
      userRole: actor.roleCode,
      action: 'USER_PASSWORD_RESET',
      module: 'USER_MANAGEMENT',
      recordId: updated.email,
      newValue: { mustChangePassword: mustChangePassword ?? false },
      ipAddress: getIp(req),
    });

    res.json({ ok: true });
  } catch (err) {
    handleError(res, err, 'Failed to reset user password');
  }
});

apiRouter.put('/roles/:id/permissions', requirePermission('MANAGE_USERS'), async (req: AuthRequest, res) => {
  try {
    const actor = req.profile!;
    const { id } = req.params;
    const { permissionIds } = z.object({ permissionIds: z.array(z.string().uuid()) }).parse(req.body);

    await db.transaction(async (tx) => {
      await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, id));
      if (permissionIds.length > 0) {
        await tx
          .insert(rolePermissions)
          .values(permissionIds.map((pid) => ({ roleId: id, permissionId: pid, granted: true })));
      }
      await recordAuditLog(tx, {
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.roleCode,
        action: 'ROLE_PERMISSIONS_UPDATED',
        module: 'ROLE_MANAGEMENT',
        recordId: id,
        newValue: { permissionCount: permissionIds.length },
        ipAddress: getIp(req),
      });
    });

    res.json({ ok: true });
  } catch (err) {
    handleError(res, err, 'Failed to update role permissions');
  }
});

apiRouter.get('/notifications', async (req: AuthRequest, res) => {
  try {
    const actor = req.profile!;
    const rows = await db
      .select()
      .from(notifications)
      .where(
        or(
          eq(notifications.recipientProfileId, actor.id),
          eq(notifications.roleTargetCode, actor.roleCode),
          sql`${notifications.recipientProfileId} IS NULL AND ${notifications.roleTargetCode} IS NULL`,
        ),
      )
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    res.json({ notifications: rows });
  } catch (err) {
    handleError(res, err, 'Failed to fetch notifications');
  }
});

apiRouter.post('/notifications/:id/read', async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.id, req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleError(res, err, 'Failed to mark notification read');
  }
});

apiRouter.post('/notifications/read-all', async (_req: AuthRequest, res) => {
  try {
    await db.update(notifications).set({ isRead: true });
    res.json({ ok: true });
  } catch (err) {
    handleError(res, err, 'Failed to mark all notifications read');
  }
});

apiRouter.get('/audit-logs', async (req: AuthRequest, res) => {
  try {
    const { module, search = '' } = req.query as Record<string, string | undefined>;
    const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(200);
    const filtered = rows.filter((r) => {
      if (module && r.module !== module) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        if (
          !r.userName.toLowerCase().includes(q) &&
          !r.action.toLowerCase().includes(q) &&
          !r.recordId.toLowerCase().includes(q) &&
          !r.module.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
    res.json({ logs: filtered });
  } catch (err) {
    handleError(res, err, 'Failed to load audit logs');
  }
});

apiRouter.get('/settings', async (_req: AuthRequest, res) => {
  try {
    const [row] = await db.select().from(systemSettings).limit(1);
    res.json({ settings: row });
  } catch (err) {
    handleError(res, err, 'Failed to load settings');
  }
});

apiRouter.put('/settings', requirePermission('CONFIGURE_MASTERS'), async (req: AuthRequest, res) => {
  try {
    const actor = req.profile!;
    const [existing] = await db.select().from(systemSettings).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Settings record missing.' });
      return;
    }

    const patch = z
      .object({
        hospitalName: z.string().min(2).optional(),
        hospitalAddress: z.string().min(2).optional(),
        emailNotificationsEnabled: z.boolean().optional(),
        smtpHost: z.string().optional().nullable(),
        whatsappModuleEnabled: z.boolean().optional(),
        overdueAlertDays: z.coerce.number().int().min(0).optional(),
      })
      .parse(req.body);

    const [updated] = await db
      .update(systemSettings)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(systemSettings.id, existing.id))
      .returning();

    await recordAuditLog(db, {
      userId: actor.id,
      userName: actor.fullName,
      userRole: actor.roleCode,
      action: 'SYSTEM_SETTINGS_UPDATED',
      module: 'SYSTEM_SETTINGS',
      recordId: existing.id,
      previousValue: existing,
      newValue: patch,
      ipAddress: getIp(req),
    });

    res.json({ settings: updated });
  } catch (err) {
    handleError(res, err, 'Failed to update settings');
  }
});

// ==========================================
// 9. ALL 15 ENTERPRISE REPORTS
// ==========================================
apiRouter.get('/reports/:reportKey', requirePermission('GENERATE_REPORTS'), async (req: AuthRequest, res) => {
  try {
    const { reportKey } = req.params;
    const { departmentId, vendorId, startDate, endDate, status, search = '' } = req.query as Record<
      string,
      string | undefined
    >;

    const [
      allAssets,
      allCats,
      allDepts,
      allLocs,
      allVendors,
      allOutward,
      allOutwardItems,
      allInward,
      allInwardItems,
      allProfiles,
      allRepairs,
      allTransfers,
      allTransferItems,
      allApprovals,
      allAudits,
    ] = await Promise.all([
      db.select().from(assets),
      db.select().from(assetCategories),
      db.select().from(departments),
      db.select().from(locations),
      db.select().from(vendors),
      db.select().from(outwardGatePasses),
      db.select().from(outwardGatePassItems),
      db.select().from(inwardGatePasses),
      db.select().from(inwardGatePassItems),
      db.select().from(profiles),
      db.select().from(repairRequests),
      db.select().from(assetTransfers),
      db.select().from(assetTransferItems),
      db.select().from(approvalTransactions),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(250),
    ]);

    const catMap = new Map(allCats.map((c) => [c.id, c.name]));
    const deptMap = new Map(allDepts.map((d) => [d.id, d.name]));
    const locMap = new Map(allLocs.map((l) => [l.id, l.name]));
    const vendorMap = new Map(allVendors.map((v) => [v.id, v.name]));
    const profMap = new Map(allProfiles.map((p) => [p.id, p.fullName]));
    const assetMap = new Map(allAssets.map((a) => [a.id, a]));
    const outwardMap = new Map(allOutward.map((o) => [o.id, o]));
    const todayStr = new Date().toISOString().slice(0, 10);

    let columns: { key: string; label: string }[] = [];
    let rows: Record<string, unknown>[] = [];

    switch (reportKey) {
      case 'asset-register': {
        columns = [
          { key: 'assetCode', label: 'Asset ID' },
          { key: 'name', label: 'Asset Name' },
          { key: 'category', label: 'Category' },
          { key: 'serialNumber', label: 'Serial Number' },
          { key: 'department', label: 'Department' },
          { key: 'location', label: 'Location' },
          { key: 'purchaseDate', label: 'Purchase Date' },
          { key: 'purchaseCost', label: 'Purchase Cost (INR)' },
          { key: 'warrantyEnd', label: 'Warranty End' },
          { key: 'status', label: 'Status' },
        ];
        rows = allAssets
          .filter((a) => (!departmentId || a.departmentId === departmentId) && (!status || a.status === status))
          .map((a) => ({
            assetCode: a.assetCode,
            name: a.name,
            category: catMap.get(a.categoryId) || '-',
            serialNumber: a.serialNumber || `Bulk (${a.totalQuantity})`,
            department: (a.departmentId && deptMap.get(a.departmentId)) || '-',
            location: (a.locationId && locMap.get(a.locationId)) || '-',
            purchaseDate: a.purchaseDate || '-',
            purchaseCost: Number(a.purchaseCost),
            warrantyEnd: a.warrantyEndDate || '-',
            status: a.status,
          }));
        break;
      }

      case 'inward-gate-pass': {
        columns = [
          { key: 'gatePassNumber', label: 'Inward Pass Number' },
          { key: 'date', label: 'Date' },
          { key: 'assetName', label: 'Asset Name' },
          { key: 'vendor', label: 'Vendor' },
          { key: 'quantity', label: 'Quantity Accepted' },
          { key: 'inwardType', label: 'Inward Type' },
          { key: 'refOutward', label: 'Reference Outward Pass' },
          { key: 'receivedBy', label: 'Received By' },
        ];
        rows = allInwardItems.map((it) => {
          const p = allInward.find((x) => x.id === it.inwardGatePassId)!;
          return {
            gatePassNumber: p.gatePassNumber,
            date: p.inwardDateTime.toISOString().slice(0, 10),
            assetName: it.assetNameSnapshot,
            vendor: vendorMap.get(p.vendorId) || '-',
            quantity: it.quantityAccepted,
            inwardType: p.inwardType,
            refOutward: (p.referenceOutwardPassId && outwardMap.get(p.referenceOutwardPassId)?.gatePassNumber) || '-',
            receivedBy: profMap.get(p.receivedById) || '-',
          };
        });
        break;
      }

      case 'outward-gate-pass': {
        columns = [
          { key: 'gatePassNumber', label: 'Outward Pass Number' },
          { key: 'date', label: 'Outward Date' },
          { key: 'department', label: 'Department' },
          { key: 'assetName', label: 'Asset Name' },
          { key: 'vendor', label: 'Vendor' },
          { key: 'quantity', label: 'Quantity' },
          { key: 'purpose', label: 'Purpose' },
          { key: 'expectedReturnDate', label: 'Expected Return Date' },
          { key: 'approvedBy', label: 'Approved By' },
        ];
        rows = allOutwardItems.map((it) => {
          const p = outwardMap.get(it.outwardGatePassId)!;
          return {
            gatePassNumber: p.gatePassNumber,
            date: p.outwardDate,
            department: deptMap.get(p.requestingDepartmentId) || '-',
            assetName: assetMap.get(it.assetId)?.name || '-',
            vendor: vendorMap.get(p.vendorId) || '-',
            quantity: it.quantity,
            purpose: p.purpose,
            expectedReturnDate: p.expectedReturnDate || '-',
            approvedBy: (p.approvedById && profMap.get(p.approvedById)) || p.approvalStatus,
          };
        });
        break;
      }

      case 'pending-return':
      case 'partial-return':
      case 'overdue-asset': {
        columns = [
          { key: 'gatePassNumber', label: 'Outward Pass Number' },
          { key: 'outwardDate', label: 'Outward Date' },
          { key: 'vendor', label: 'Vendor' },
          { key: 'assetName', label: 'Asset Name' },
          { key: 'totalOutward', label: 'Total Outward' },
          { key: 'totalReturned', label: 'Total Returned' },
          { key: 'pendingQuantity', label: 'Pending Quantity' },
          { key: 'expectedReturnDate', label: 'Expected Return Date' },
          { key: 'daysPending', label: 'Days Pending' },
        ];
        rows = allOutward
          .filter((p) => {
            if (p.approvalStatus !== 'DISPATCHED') return false;
            if (reportKey === 'pending-return') return p.pendingReturnQty > 0;
            if (reportKey === 'partial-return') return p.totalReturnedQty > 0 && p.pendingReturnQty > 0;
            return p.pendingReturnQty > 0 && Boolean(p.expectedReturnDate) && p.expectedReturnDate! < todayStr;
          })
          .map((p) => {
            const pItems = allOutwardItems.filter((i) => i.outwardGatePassId === p.id);
            const names = pItems.map((i) => assetMap.get(i.assetId)?.name || '').join(', ');
            const days = Math.max(0, Math.floor((new Date(todayStr).getTime() - new Date(p.outwardDate).getTime()) / 86400000));
            return {
              gatePassNumber: p.gatePassNumber,
              outwardDate: p.outwardDate,
              vendor: vendorMap.get(p.vendorId) || '-',
              assetName: names || '-',
              totalOutward: p.totalOutwardQty,
              totalReturned: p.totalReturnedQty,
              pendingQuantity: p.pendingReturnQty,
              expectedReturnDate: p.expectedReturnDate || '-',
              daysPending: days,
            };
          });
        break;
      }

      case 'vendor-wise': {
        columns = [
          { key: 'vendorName', label: 'Vendor Name' },
          { key: 'passesCount', label: 'Total Passes' },
          { key: 'totalSent', label: 'Assets Sent' },
          { key: 'totalReturned', label: 'Assets Returned' },
          { key: 'pendingQty', label: 'Pending Quantity' },
          { key: 'repairCost', label: 'Repair Cost (INR)' },
        ];
        rows = allVendors.map((v) => {
          const vPasses = allOutward.filter((o) => o.vendorId === v.id && o.approvalStatus === 'DISPATCHED');
          const vRepairs = allRepairs.filter((r) => r.vendorId === v.id);
          return {
            vendorName: v.name,
            passesCount: vPasses.length,
            totalSent: vPasses.reduce((s, o) => s + o.totalOutwardQty, 0),
            totalReturned: vPasses.reduce((s, o) => s + o.totalReturnedQty, 0),
            pendingQty: vPasses.reduce((s, o) => s + o.pendingReturnQty, 0),
            repairCost: vRepairs.reduce((s, r) => s + Number(r.actualCost || r.estimatedCost), 0),
          };
        });
        break;
      }

      case 'department-wise': {
        columns = [
          { key: 'department', label: 'Department' },
          { key: 'assetCount', label: 'Asset Records' },
          { key: 'totalUnits', label: 'Total Units' },
          { key: 'availableUnits', label: 'Available Units' },
          { key: 'outsideUnits', label: 'Outside Hospital' },
          { key: 'totalValue', label: 'Total Value (INR)' },
        ];
        rows = allDepts.map((d) => {
          const dAssets = allAssets.filter((a) => a.departmentId === d.id);
          return {
            department: d.name,
            assetCount: dAssets.length,
            totalUnits: dAssets.reduce((s, a) => s + a.totalQuantity, 0),
            availableUnits: dAssets.reduce((s, a) => s + a.availableQuantity, 0),
            outsideUnits: dAssets.reduce((s, a) => s + a.outsideQuantity, 0),
            totalValue: dAssets.reduce((s, a) => s + Number(a.purchaseCost) * a.totalQuantity, 0),
          };
        });
        break;
      }

      case 'repair-history': {
        columns = [
          { key: 'repairNumber', label: 'Repair ID' },
          { key: 'assetName', label: 'Asset Name' },
          { key: 'vendor', label: 'Vendor' },
          { key: 'outwardPass', label: 'Outward Pass' },
          { key: 'status', label: 'Status' },
          { key: 'estimatedCost', label: 'Estimated Cost (INR)' },
          { key: 'actualCost', label: 'Actual Cost (INR)' },
          { key: 'completionDate', label: 'Completion Date' },
        ];
        rows = allRepairs.map((r) => ({
          repairNumber: r.repairNumber,
          assetName: assetMap.get(r.assetId)?.name || '-',
          vendor: (r.vendorId && vendorMap.get(r.vendorId)) || '-',
          outwardPass: (r.outwardGatePassId && outwardMap.get(r.outwardGatePassId)?.gatePassNumber) || '-',
          status: r.status,
          estimatedCost: Number(r.estimatedCost),
          actualCost: Number(r.actualCost),
          completionDate: r.completionDate || '-',
        }));
        break;
      }

      case 'asset-transfer': {
        columns = [
          { key: 'transferNumber', label: 'Transfer Number' },
          { key: 'transferDate', label: 'Transfer Date' },
          { key: 'assetName', label: 'Asset Name' },
          { key: 'fromDept', label: 'From Department' },
          { key: 'toDept', label: 'To Department' },
          { key: 'status', label: 'Status' },
          { key: 'receivedBy', label: 'Received By' },
        ];
        rows = allTransferItems.map((ti) => {
          const t = allTransfers.find((x) => x.id === ti.transferId)!;
          return {
            transferNumber: t.transferNumber,
            transferDate: t.transferDate,
            assetName: assetMap.get(ti.assetId)?.name || '-',
            fromDept: deptMap.get(t.fromDepartmentId) || '-',
            toDept: deptMap.get(t.toDepartmentId) || '-',
            status: t.status,
            receivedBy: t.receivedBy || '-',
          };
        });
        break;
      }

      case 'movement-register': {
        columns = [
          { key: 'direction', label: 'Direction' },
          { key: 'passNumber', label: 'Gate Pass Number' },
          { key: 'date', label: 'Movement Date' },
          { key: 'vendor', label: 'Vendor' },
          { key: 'department', label: 'Department' },
          { key: 'status', label: 'Status' },
        ];
        rows = [
          ...allOutward.map((o) => ({
            direction: 'OUTWARD',
            passNumber: o.gatePassNumber,
            date: o.outwardDate,
            vendor: vendorMap.get(o.vendorId) || '-',
            department: deptMap.get(o.requestingDepartmentId) || '-',
            status: o.returnStatus,
          })),
          ...allInward.map((i) => ({
            direction: 'INWARD',
            passNumber: i.gatePassNumber,
            date: i.inwardDateTime.toISOString().slice(0, 10),
            vendor: vendorMap.get(i.vendorId) || '-',
            department: deptMap.get(i.receivingDepartmentId) || '-',
            status: i.approvalStatus,
          })),
        ];
        break;
      }

      case 'approval-pending': {
        columns = [
          { key: 'gatePassNumber', label: 'Gate Pass' },
          { key: 'department', label: 'Department' },
          { key: 'purpose', label: 'Purpose' },
          { key: 'currentStep', label: 'Pending Step' },
          { key: 'requiredRole', label: 'Required Role' },
          { key: 'status', label: 'Approval Status' },
        ];
        rows = allOutward
          .filter((o) => o.approvalStatus.startsWith('PENDING') || o.approvalStatus === 'APPROVED')
          .map((o) => {
            const pendingStep = allApprovals.find(
              (a) => a.entityId === o.id && a.status === 'PENDING',
            );
            return {
              gatePassNumber: o.gatePassNumber,
              department: deptMap.get(o.requestingDepartmentId) || '-',
              purpose: o.purpose,
              currentStep: pendingStep?.stepName || 'Ready for Gate',
              requiredRole: pendingStep?.requiredRoleCode || 'SECURITY_GATE_OPERATOR',
              status: o.approvalStatus,
            };
          });
        break;
      }

      case 'asset-condition': {
        columns = [
          { key: 'assetCode', label: 'Asset ID' },
          { key: 'name', label: 'Asset Name' },
          { key: 'department', label: 'Department' },
          { key: 'condition', label: 'Condition' },
          { key: 'status', label: 'Operational Status' },
          { key: 'availableQty', label: 'Available' },
          { key: 'outsideQty', label: 'Outside' },
        ];
        rows = allAssets.map((a) => ({
          assetCode: a.assetCode,
          name: a.name,
          department: (a.departmentId && deptMap.get(a.departmentId)) || '-',
          condition: a.condition,
          status: a.status,
          availableQty: a.availableQuantity,
          outsideQty: a.outsideQuantity,
        }));
        break;
      }

      case 'security-gate': {
        columns = [
          { key: 'movement', label: 'Gate Movement' },
          { key: 'passNumber', label: 'Gate Pass' },
          { key: 'timestamp', label: 'Timestamp' },
          { key: 'vendor', label: 'Vendor' },
          { key: 'verifiedBy', label: 'Security Verified By' },
        ];
        rows = [
          ...allOutward
            .filter((o) => o.actualOutwardAt)
            .map((o) => ({
              movement: 'PHYSICAL OUTWARD',
              passNumber: o.gatePassNumber,
              timestamp: o.actualOutwardAt!.toISOString().slice(0, 16).replace('T', ' '),
              vendor: vendorMap.get(o.vendorId) || '-',
              verifiedBy: (o.securityVerifiedById && profMap.get(o.securityVerifiedById)) || '-',
            })),
          ...allInward.map((i) => ({
            movement: 'PHYSICAL INWARD',
            passNumber: i.gatePassNumber,
            timestamp: i.inwardDateTime.toISOString().slice(0, 16).replace('T', ' '),
            vendor: vendorMap.get(i.vendorId) || '-',
            verifiedBy: (i.securityVerifiedById && profMap.get(i.securityVerifiedById)) || '-',
          })),
        ];
        break;
      }

      case 'audit-trail': {
        columns = [
          { key: 'timestamp', label: 'Timestamp' },
          { key: 'userName', label: 'User' },
          { key: 'userRole', label: 'Role' },
          { key: 'module', label: 'Module' },
          { key: 'action', label: 'Action' },
          { key: 'recordId', label: 'Record ID' },
        ];
        rows = allAudits.map((l) => ({
          timestamp: l.createdAt.toISOString().slice(0, 19).replace('T', ' '),
          userName: l.userName,
          userRole: l.userRole,
          module: l.module,
          action: l.action,
          recordId: l.recordId,
        }));
        break;
      }

      default:
        res.status(404).json({ error: `Unknown report "${reportKey}".` });
        return;
    }

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      rows = rows.filter((r) =>
        Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(q)),
      );
    }

    // Apply optional generic filters if column exists
    if (departmentId) {
      const targetDept = deptMap.get(departmentId);
      if (targetDept) {
        rows = rows.filter((r) => !('department' in r) || r.department === targetDept);
      }
    }
    if (vendorId) {
      const targetVendor = vendorMap.get(vendorId);
      if (targetVendor) {
        rows = rows.filter((r) => !('vendor' in r) || r.vendor === targetVendor);
      }
    }
    if (startDate || endDate) {
      rows = rows.filter((r) => {
        const d = String(r.date || r.outwardDate || r.transferDate || '');
        if (!d || d === '-') return true;
        if (startDate && d < startDate) return false;
        if (endDate && d > endDate) return false;
        return true;
      });
    }

    res.json({ reportKey, columns, rows });
  } catch (err) {
    handleError(res, err, 'Failed to generate report');
  }
});

apiRouter.post('/reports/export-log', requirePermission('EXPORT_REPORTS'), async (req: AuthRequest, res) => {
  try {
    const actor = req.profile!;
    const { reportKey, format } = z
      .object({ reportKey: z.string(), format: z.enum(['EXCEL', 'CSV', 'PDF', 'PRINT']) })
      .parse(req.body);
    await recordAuditLog(db, {
      userId: actor.id,
      userName: actor.fullName,
      userRole: actor.roleCode,
      action: `REPORT_EXPORTED_${format}`,
      module: 'REPORTS',
      recordId: reportKey,
      ipAddress: getIp(req),
    });
    res.json({ ok: true });
  } catch (err) {
    handleError(res, err, 'Failed to log report export');
  }
});
