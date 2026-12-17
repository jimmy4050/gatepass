import 'dotenv/config';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { db, pool } from '../db/index.ts';
import {
  assetCategories,
  assets,
  departments,
  outwardGatePasses,
  outwardGatePassItems,
  profiles,
  vendors,
} from '../db/schema.ts';
import { seedInitialDataIfEmpty } from '../services/seedService.ts';
import {
  closeOutwardGatePassManually,
  processPartialOrFullInwardReturn,
  ReconciliationError,
} from '../services/reconciliationService.ts';
import type { UserContext } from '../services/authService.ts';

async function runTests() {
  console.log('Running HAM-GPMS Partial Return & Validation Test Suite...');
  await seedInitialDataIfEmpty();

  // Verify initial seeded 40 -> 20 -> 20 state exists
  const [seededPass] = await db
    .select()
    .from(outwardGatePasses)
    .where(eq(outwardGatePasses.gatePassNumber, 'GP-OUT-0001'))
    .limit(1);

  assert.ok(seededPass, 'Seeded GP-OUT-0001 must exist');
  assert.equal(seededPass.totalOutwardQty, 40, 'GP-OUT-0001 total outward must be 40');
  assert.equal(seededPass.totalReturnedQty, 20, 'GP-OUT-0001 returned must be 20');
  assert.equal(seededPass.pendingReturnQty, 20, 'GP-OUT-0001 pending must be 20');
  assert.equal(seededPass.returnStatus, 'PARTIALLY_RETURNED');
  console.log('✓ Verified seeded GP-OUT-0001 state: 40 outward, 20 returned, 20 pending');

  // Create isolated test asset & outward pass to test 40 -> 20 -> 10 -> 10 + edge cases
  const [cat] = await db.select().from(assetCategories).limit(1);
  const [dept] = await db.select().from(departments).limit(1);
  const [vendor] = await db.select().from(vendors).limit(1);
  const [actorRow] = await db.select().from(profiles).limit(1);

  const actor: UserContext = {
    id: actorRow.id,
    firebaseUid: actorRow.firebaseUid,
    username: actorRow.username ?? null,
    email: actorRow.email,
    fullName: actorRow.fullName,
    roleId: actorRow.roleId,
    roleCode: 'SECURITY_GATE_OPERATOR',
    roleName: 'Security Gate Operator',
    departmentId: dept.id,
    departmentName: dept.name,
    isActive: true,
    mustChangePassword: actorRow.mustChangePassword ?? false,
    permissions: ['VIEW', 'CREATE', 'VERIFY_INWARD', 'VERIFY_OUTWARD'],
  };

  const testCode = `TEST-MON-${Date.now()}`;
  const [testAsset] = await db
    .insert(assets)
    .values({
      assetCode: testCode,
      name: 'Test ICU Monitor Batch',
      classification: 'Fixed',
      categoryId: cat.id,
      assetType: 'Bulk',
      qrCodeValue: `HRH-ASSET:${testCode}`,
      departmentId: dept.id,
      vendorId: vendor.id,
      totalQuantity: 40,
      availableQuantity: 0,
      outsideQuantity: 40,
      underRepairQuantity: 40,
      status: 'Outward',
    })
    .returning();

  const [testOutward] = await db
    .insert(outwardGatePasses)
    .values({
      gatePassNumber: `GP-TEST-${Date.now()}`,
      outwardDate: '2026-12-10',
      requestingDepartmentId: dept.id,
      requestedById: actor.id,
      vendorId: vendor.id,
      purpose: 'Repair',
      expectedReturnDate: '2026-12-20',
      approvalStatus: 'DISPATCHED',
      currentApprovalStep: 6,
      totalOutwardQty: 40,
      totalReturnedQty: 0,
      pendingReturnQty: 40,
      returnStatus: 'PENDING_RETURN',
    })
    .returning();

  const [testOutwardItem] = await db
    .insert(outwardGatePassItems)
    .values({
      outwardGatePassId: testOutward.id,
      assetId: testAsset.id,
      quantity: 40,
      returnedQuantity: 0,
      rejectedQuantity: 0,
      pendingQuantity: 40,
      serialNumbers: ['SN-01', 'SN-02'],
      returnedSerialNumbers: [],
    })
    .returning();

  try {
    // Test 1: Cannot close while 40 units are pending
    await assert.rejects(
      () => closeOutwardGatePassManually(testOutward.id, actor),
      ReconciliationError,
      'Must reject closing pass with pending items',
    );
    console.log('✓ Blocked premature closure while items are pending');

    // Test 2: Cannot return more than outstanding quantity (41 > 40)
    await assert.rejects(
      () =>
        processPartialOrFullInwardReturn({
          referenceOutwardPassId: testOutward.id,
          inwardType: 'Repaired Asset Received',
          actor,
          items: [
            {
              outwardItemId: testOutwardItem.id,
              quantityReceived: 41,
              quantityAccepted: 41,
              quantityRejected: 0,
              conditionAtArrival: 'Good',
            },
          ],
        }),
      ReconciliationError,
      'Must block return quantity exceeding pending outward quantity',
    );
    console.log('✓ Blocked over-return quantity exceeding pending balance');

    // Test 3: First partial return of 20 (including SN-01) -> 20 returned, 20 pending, PARTIALLY_RETURNED
    const res1 = await processPartialOrFullInwardReturn({
      referenceOutwardPassId: testOutward.id,
      inwardType: 'Repaired Asset Received',
      actor,
      items: [
        {
          outwardItemId: testOutwardItem.id,
          quantityReceived: 20,
          quantityAccepted: 20,
          quantityRejected: 0,
          conditionAtArrival: 'Good',
        },
      ],
    });
    assert.equal(res1.outwardGatePass.totalReturnedQty, 20);
    assert.equal(res1.outwardGatePass.pendingReturnQty, 20);
    assert.equal(res1.outwardGatePass.returnStatus, 'PARTIALLY_RETURNED');
    console.log('✓ Batch 1 (20 returned): Outward 40, Returned 20, Pending 20 -> PARTIALLY_RETURNED');

    // Test 4: Second partial return of 10 -> 30 returned, 10 pending, PARTIALLY_RETURNED
    const res2 = await processPartialOrFullInwardReturn({
      referenceOutwardPassId: testOutward.id,
      inwardType: 'Repaired Asset Received',
      actor,
      items: [
        {
          outwardItemId: testOutwardItem.id,
          quantityReceived: 10,
          quantityAccepted: 10,
          quantityRejected: 0,
          conditionAtArrival: 'Good',
        },
      ],
    });
    assert.equal(res2.outwardGatePass.totalReturnedQty, 30);
    assert.equal(res2.outwardGatePass.pendingReturnQty, 10);
    assert.equal(res2.outwardGatePass.returnStatus, 'PARTIALLY_RETURNED');
    console.log('✓ Batch 2 (10 returned): Outward 40, Returned 30, Pending 10 -> PARTIALLY_RETURNED');

    // Test 5: Final return of 10 -> 40 returned, 0 pending, CLOSED
    const res3 = await processPartialOrFullInwardReturn({
      referenceOutwardPassId: testOutward.id,
      inwardType: 'Repaired Asset Received',
      actor,
      items: [
        {
          outwardItemId: testOutwardItem.id,
          quantityReceived: 10,
          quantityAccepted: 10,
          quantityRejected: 0,
          conditionAtArrival: 'Good',
        },
      ],
    });
    assert.equal(res3.outwardGatePass.totalReturnedQty, 40);
    assert.equal(res3.outwardGatePass.pendingReturnQty, 0);
    assert.equal(res3.outwardGatePass.returnStatus, 'CLOSED');
    console.log('✓ Batch 3 (10 returned): Outward 40, Returned 40, Pending 0 -> CLOSED');

    // Test 6: Verify asset stock fully restored
    const [restoredAsset] = await db
      .select()
      .from(assets)
      .where(eq(assets.id, testAsset.id))
      .limit(1);
    assert.equal(restoredAsset.availableQuantity, 40);
    assert.equal(restoredAsset.outsideQuantity, 0);
    assert.equal(restoredAsset.status, 'Active');
    console.log('✓ Asset Register restored: Available 40, Outside 0, Status Active');
  } finally {
    // Cleanup synthetic test records
    await db.delete(outwardGatePasses).where(eq(outwardGatePasses.id, testOutward.id));
    await db.delete(assets).where(eq(assets.id, testAsset.id));
    await pool.end();
  }

  console.log('All HAM-GPMS reconciliation tests passed.');
}

runTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
