import { eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  assetReturnItems,
  assetReturnTransactions,
  assets,
  inwardGatePasses,
  inwardGatePassItems,
  outwardGatePasses,
  outwardGatePassItems,
  repairHistory,
  repairRequests,
} from '../db/schema.ts';
import { createNotification, nextSequenceNumber, recordAuditLog } from './auditService.ts';
import type { UserContext } from './authService.ts';

export interface PartialReturnItemInput {
  outwardItemId: string;
  quantityReceived: number;
  quantityAccepted: number;
  quantityRejected: number;
  serialNumbers?: string[];
  conditionAtArrival: string;
  repairOutcome?: string;
  remarks?: string;
}

export interface ProcessInwardReturnInput {
  referenceOutwardPassId: string;
  inwardType: string;
  vendorChallanNumber?: string;
  invoiceNumber?: string;
  vendorContact?: string;
  remarks?: string;
  photoUrl?: string;
  attachmentUrl?: string;
  items: PartialReturnItemInput[];
  actor: UserContext;
  ipAddress?: string | null;
}

export class ReconciliationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'ReconciliationError';
    this.statusCode = statusCode;
  }
}

export async function processPartialOrFullInwardReturn(input: ProcessInwardReturnInput) {
  if (!input.items || input.items.length === 0) {
    throw new ReconciliationError('At least one return item must be provided.');
  }

  return await db.transaction(async (tx) => {
    // 1. Lock the outward gate pass row FOR UPDATE to guarantee atomic concurrency safety
    const lockedPassResult = await tx.execute(
      sql`SELECT * FROM outward_gate_passes WHERE id = ${input.referenceOutwardPassId} FOR UPDATE`,
    );
    const passRow = lockedPassResult.rows[0] as Record<string, unknown> | undefined;

    if (!passRow) {
      throw new ReconciliationError('Referenced Outward Gate Pass not found.', 404);
    }

    const [outwardPass] = await tx
      .select()
      .from(outwardGatePasses)
      .where(eq(outwardGatePasses.id, input.referenceOutwardPassId))
      .limit(1);

    if (!outwardPass) {
      throw new ReconciliationError('Referenced Outward Gate Pass not found.', 404);
    }

    if (outwardPass.returnStatus === 'CLOSED' || outwardPass.returnStatus === 'CANCELLED') {
      throw new ReconciliationError(
        `Outward Gate Pass ${outwardPass.gatePassNumber} is already ${outwardPass.returnStatus}.`,
      );
    }

    if (
      outwardPass.approvalStatus !== 'DISPATCHED' &&
      outwardPass.approvalStatus !== 'APPROVED'
    ) {
      throw new ReconciliationError(
        `Outward Gate Pass ${outwardPass.gatePassNumber} has not been approved and dispatched yet (current status: ${outwardPass.approvalStatus}).`,
      );
    }

    // Load outward items
    const outwardItems = await tx
      .select()
      .from(outwardGatePassItems)
      .where(eq(outwardGatePassItems.outwardGatePassId, outwardPass.id));

    const itemMap = new Map(outwardItems.map((i) => [i.id, i]));

    // Validate all incoming item quantities and serial numbers before mutating
    let batchAcceptedTotal = 0;
    let batchRejectedTotal = 0;

    for (const reqItem of input.items) {
      const targetItem = itemMap.get(reqItem.outwardItemId);
      if (!targetItem) {
        throw new ReconciliationError(
          `Outward item ${reqItem.outwardItemId} does not belong to ${outwardPass.gatePassNumber}.`,
        );
      }

      if (
        !Number.isInteger(reqItem.quantityReceived) ||
        !Number.isInteger(reqItem.quantityAccepted) ||
        !Number.isInteger(reqItem.quantityRejected) ||
        reqItem.quantityReceived <= 0 ||
        reqItem.quantityAccepted < 0 ||
        reqItem.quantityRejected < 0
      ) {
        throw new ReconciliationError('Quantities must be valid non-negative integers.');
      }

      if (reqItem.quantityAccepted + reqItem.quantityRejected > reqItem.quantityReceived) {
        throw new ReconciliationError(
          'Accepted + Rejected quantity cannot exceed Received quantity.',
        );
      }

      if (reqItem.quantityAccepted === 0 && reqItem.quantityRejected === 0) {
        throw new ReconciliationError(
          'Each item must have at least 1 accepted or rejected unit.',
        );
      }

      // CRITICAL VALIDATION 1: Returned quantity cannot exceed outstanding outward quantity
      if (reqItem.quantityAccepted > targetItem.pendingQuantity) {
        throw new ReconciliationError(
          `Accepted quantity (${reqItem.quantityAccepted}) exceeds pending return quantity (${targetItem.pendingQuantity}).`,
        );
      }

      if (reqItem.quantityReceived > targetItem.pendingQuantity) {
        throw new ReconciliationError(
          `Received quantity (${reqItem.quantityReceived}) cannot exceed outstanding outward quantity (${targetItem.pendingQuantity}).`,
        );
      }

      // CRITICAL VALIDATION 2: Serialized asset cannot be returned twice
      const submittedSerials = (reqItem.serialNumbers ?? []).map((s) => s.trim()).filter(Boolean);
      const uniqueSubmitted = new Set(submittedSerials);
      if (uniqueSubmitted.size !== submittedSerials.length) {
        throw new ReconciliationError('Duplicate serial numbers found within the same return submission.');
      }

      if (targetItem.serialNumbers.length > 0 && submittedSerials.length > 0) {
        for (const sn of submittedSerials) {
          if (!targetItem.serialNumbers.includes(sn)) {
            throw new ReconciliationError(
              `Serial number "${sn}" was not part of Outward Gate Pass ${outwardPass.gatePassNumber}.`,
            );
          }
          if (targetItem.returnedSerialNumbers.includes(sn)) {
            throw new ReconciliationError(
              `Serial number "${sn}" has already been returned and reconciled.`,
            );
          }
        }
        if (submittedSerials.length !== reqItem.quantityAccepted) {
          throw new ReconciliationError(
            `Serialized item requires ${reqItem.quantityAccepted} serial number(s), got ${submittedSerials.length}.`,
          );
        }
      }

      batchAcceptedTotal += reqItem.quantityAccepted;
      batchRejectedTotal += reqItem.quantityRejected;
    }

    // 2. Generate Inward Gate Pass Number atomically
    const inwardPassNumber = await nextSequenceNumber(tx, 'GP_IN', 'GP-IN-');

    const [createdInwardPass] = await tx
      .insert(inwardGatePasses)
      .values({
        gatePassNumber: inwardPassNumber,
        inwardType: input.inwardType || 'Repaired Asset Received',
        vendorId: outwardPass.vendorId,
        vendorContact: input.vendorContact ?? outwardPass.mobileNumber ?? null,
        vendorChallanNumber: input.vendorChallanNumber ?? null,
        invoiceNumber: input.invoiceNumber ?? null,
        referenceOutwardPassId: outwardPass.id,
        receivingDepartmentId: outwardPass.requestingDepartmentId,
        receivedById: input.actor.id,
        securityVerifiedById: input.actor.id,
        remarks: input.remarks ?? null,
        photoUrl: input.photoUrl ?? null,
        attachmentUrl: input.attachmentUrl ?? null,
        approvalStatus: 'VERIFIED',
      })
      .returning();

    // Load affected assets
    const assetIds = Array.from(new Set(outwardItems.map((i) => i.assetId)));
    const assetRows = await tx.select().from(assets).where(inArray(assets.id, assetIds));
    const assetMap = new Map(assetRows.map((a) => [a.id, a]));

    const createdInwardItems: {
      inwardItemId: string;
      outwardItemId: string;
      assetId: string;
      serialNumber: string | null;
      quantityAccepted: number;
      quantityRejected: number;
      condition: string;
      repairStatus: string;
      remarks?: string;
    }[] = [];

    // 3. Process each returned item & reconcile outward item + asset register
    for (const reqItem of input.items) {
      const outwardItem = itemMap.get(reqItem.outwardItemId)!;
      const asset = assetMap.get(outwardItem.assetId)!;
      const submittedSerials = (reqItem.serialNumbers ?? []).map((s) => s.trim()).filter(Boolean);

      const [inwardItem] = await tx
        .insert(inwardGatePassItems)
        .values({
          inwardGatePassId: createdInwardPass.id,
          outwardGatePassItemId: outwardItem.id,
          assetId: asset.id,
          assetNameSnapshot: asset.name,
          assetCodeSnapshot: asset.assetCode,
          serialNumbers: submittedSerials,
          quantityReceived: reqItem.quantityReceived,
          quantityAccepted: reqItem.quantityAccepted,
          quantityRejected: reqItem.quantityRejected,
          conditionAtArrival: reqItem.conditionAtArrival || 'Good',
          repairOutcome: reqItem.repairOutcome || 'Repaired',
          remarks: reqItem.remarks ?? null,
        })
        .returning();

      const newReturnedQty = outwardItem.returnedQuantity + reqItem.quantityAccepted;
      const newRejectedQty = outwardItem.rejectedQuantity + reqItem.quantityRejected;
      const newPendingQty = outwardItem.quantity - newReturnedQty;
      const mergedReturnedSerials = Array.from(
        new Set([...outwardItem.returnedSerialNumbers, ...submittedSerials]),
      );

      const itemReconStatus =
        newPendingQty === 0
          ? 'FULLY_RETURNED'
          : newReturnedQty > 0
            ? 'PARTIALLY_RETURNED'
            : 'PENDING';

      await tx
        .update(outwardGatePassItems)
        .set({
          returnedQuantity: newReturnedQty,
          rejectedQuantity: newRejectedQty,
          pendingQuantity: newPendingQty,
          returnedSerialNumbers: mergedReturnedSerials,
          reconciliationStatus: itemReconStatus,
        })
        .where(eq(outwardGatePassItems.id, outwardItem.id));

      // Update asset stock & status
      if (reqItem.quantityAccepted > 0) {
        const newOutside = Math.max(0, asset.outsideQuantity - reqItem.quantityAccepted);
        const newAvailable = Math.min(
          asset.totalQuantity,
          asset.availableQuantity + reqItem.quantityAccepted,
        );
        const newUnderRepair = Math.max(
          0,
          asset.underRepairQuantity -
            (outwardPass.purpose === 'Repair' ? reqItem.quantityAccepted : 0),
        );

        let newStatus = asset.status;
        if (newOutside === 0 && newUnderRepair === 0) {
          newStatus = 'Active';
        } else if (newOutside > 0 && newAvailable > 0) {
          newStatus = 'Partially Outward';
        } else if (newOutside > 0 && newAvailable === 0) {
          newStatus = 'Outward';
        }

        await tx
          .update(assets)
          .set({
            outsideQuantity: newOutside,
            availableQuantity: newAvailable,
            underRepairQuantity: newUnderRepair,
            status: newStatus,
            condition: reqItem.conditionAtArrival || asset.condition,
            updatedAt: new Date(),
          })
          .where(eq(assets.id, asset.id));

        // Keep local map synced if multiple outward items reference same asset
        asset.outsideQuantity = newOutside;
        asset.availableQuantity = newAvailable;
        asset.underRepairQuantity = newUnderRepair;
        asset.status = newStatus;
      }

      createdInwardItems.push({
        inwardItemId: inwardItem.id,
        outwardItemId: outwardItem.id,
        assetId: asset.id,
        serialNumber: submittedSerials.join(', ') || asset.serialNumber || null,
        quantityAccepted: reqItem.quantityAccepted,
        quantityRejected: reqItem.quantityRejected,
        condition: reqItem.conditionAtArrival || 'Good',
        repairStatus: reqItem.repairOutcome || 'Repaired',
        remarks: reqItem.remarks,
      });
    }

    // 4. Recompute outward gate pass header totals from updated DB rows
    const updatedOutwardItems = await tx
      .select()
      .from(outwardGatePassItems)
      .where(eq(outwardGatePassItems.outwardGatePassId, outwardPass.id));

    const totalOutward = updatedOutwardItems.reduce((acc, i) => acc + i.quantity, 0);
    const totalReturned = updatedOutwardItems.reduce((acc, i) => acc + i.returnedQuantity, 0);
    const totalRejected = updatedOutwardItems.reduce((acc, i) => acc + i.rejectedQuantity, 0);
    const pendingReturn = totalOutward - totalReturned;

    const isFullyReconciled = pendingReturn === 0;
    const newReturnStatus = isFullyReconciled
      ? 'CLOSED'
      : totalReturned > 0
        ? 'PARTIALLY_RETURNED'
        : 'PENDING_RETURN';

    const [updatedOutwardPass] = await tx
      .update(outwardGatePasses)
      .set({
        totalOutwardQty: totalOutward,
        totalReturnedQty: totalReturned,
        totalRejectedQty: totalRejected,
        pendingReturnQty: pendingReturn,
        returnStatus: newReturnStatus,
        closedAt: isFullyReconciled ? new Date() : null,
        closedById: isFullyReconciled ? input.actor.id : null,
        updatedAt: new Date(),
      })
      .where(eq(outwardGatePasses.id, outwardPass.id))
      .returning();

    // 5. Record Return Transaction & Items
    const [returnTx] = await tx
      .insert(assetReturnTransactions)
      .values({
        outwardGatePassId: outwardPass.id,
        inwardGatePassId: createdInwardPass.id,
        totalAcceptedQty: batchAcceptedTotal,
        totalRejectedQty: batchRejectedTotal,
        cumulativeReturnedAfter: totalReturned,
        pendingRemainingAfter: pendingReturn,
        recordedById: input.actor.id,
        remarks: input.remarks ?? null,
      })
      .returning();

    for (const ri of createdInwardItems) {
      await tx.insert(assetReturnItems).values({
        returnTransactionId: returnTx.id,
        outwardItemId: ri.outwardItemId,
        inwardItemId: ri.inwardItemId,
        assetId: ri.assetId,
        serialNumber: ri.serialNumber,
        quantityAccepted: ri.quantityAccepted,
        quantityRejected: ri.quantityRejected,
        condition: ri.condition,
        repairStatus: ri.repairStatus,
        remarks: ri.remarks ?? null,
      });
    }

    // 6. Link and update Repair Requests if any exist for this outward gate pass
    const linkedRepairs = await tx
      .select()
      .from(repairRequests)
      .where(eq(repairRequests.outwardGatePassId, outwardPass.id));

    for (const rep of linkedRepairs) {
      const nextRepairStatus = isFullyReconciled ? 'Fully Received' : 'Partially Received';
      await tx
        .update(repairRequests)
        .set({
          inwardGatePassId: createdInwardPass.id,
          status: nextRepairStatus,
          completionDate: isFullyReconciled
            ? new Date().toISOString().slice(0, 10)
            : rep.completionDate,
          updatedAt: new Date(),
        })
        .where(eq(repairRequests.id, rep.id));

      await tx.insert(repairHistory).values({
        repairRequestId: rep.id,
        assetId: rep.assetId,
        status: nextRepairStatus,
        notes: `Inward ${inwardPassNumber} recorded (${batchAcceptedTotal} accepted, ${batchRejectedTotal} rejected). Pending: ${pendingReturn}.`,
        changedById: input.actor.id,
        changedByName: input.actor.fullName,
      });
    }

    // 7. Immutable Audit Log & Notifications
    await recordAuditLog(tx, {
      userId: input.actor.id,
      userName: input.actor.fullName,
      userRole: input.actor.roleCode,
      action: isFullyReconciled ? 'FULL_RETURN_RECONCILED_AND_CLOSED' : 'PARTIAL_RETURN_RECORDED',
      module: 'INWARD_RECONCILIATION',
      recordId: outwardPass.gatePassNumber,
      previousValue: {
        totalReturnedQty: outwardPass.totalReturnedQty,
        pendingReturnQty: outwardPass.pendingReturnQty,
        returnStatus: outwardPass.returnStatus,
      },
      newValue: {
        inwardGatePass: inwardPassNumber,
        acceptedInBatch: batchAcceptedTotal,
        rejectedInBatch: batchRejectedTotal,
        totalReturnedQty: totalReturned,
        pendingReturnQty: pendingReturn,
        returnStatus: newReturnStatus,
      },
      ipAddress: input.ipAddress ?? null,
    });

    await createNotification(tx, {
      departmentId: outwardPass.requestingDepartmentId,
      roleTargetCode: 'DEPARTMENT_HOD',
      title: isFullyReconciled
        ? `Gate Pass ${outwardPass.gatePassNumber} Fully Reconciled & Closed`
        : `Partial Return Recorded for ${outwardPass.gatePassNumber}`,
      message: `${inwardPassNumber} recorded ${batchAcceptedTotal} accepted unit(s). Total returned: ${totalReturned}/${totalOutward}. Pending: ${pendingReturn}.`,
      category: isFullyReconciled ? 'SUCCESS' : 'INFO',
      entityType: 'OUTWARD_GATE_PASS',
      entityId: outwardPass.id,
    });

    return {
      inwardGatePass: createdInwardPass,
      outwardGatePass: updatedOutwardPass,
      returnTransaction: returnTx,
    };
  });
}

export async function closeOutwardGatePassManually(
  outwardPassId: string,
  actor: UserContext,
  ipAddress?: string | null,
) {
  return await db.transaction(async (tx) => {
    const [outwardPass] = await tx
      .select()
      .from(outwardGatePasses)
      .where(eq(outwardGatePasses.id, outwardPassId))
      .limit(1);

    if (!outwardPass) {
      throw new ReconciliationError('Outward Gate Pass not found.', 404);
    }

    // CRITICAL VALIDATION 3: Cannot close while any asset is pending
    if (outwardPass.pendingReturnQty > 0) {
      throw new ReconciliationError(
        `Cannot close ${outwardPass.gatePassNumber}: ${outwardPass.pendingReturnQty} unit(s) are still pending return.`,
        400,
      );
    }

    const [closed] = await tx
      .update(outwardGatePasses)
      .set({
        returnStatus: 'CLOSED',
        closedAt: new Date(),
        closedById: actor.id,
        updatedAt: new Date(),
      })
      .where(eq(outwardGatePasses.id, outwardPassId))
      .returning();

    await recordAuditLog(tx, {
      userId: actor.id,
      userName: actor.fullName,
      userRole: actor.roleCode,
      action: 'OUTWARD_GATE_PASS_CLOSED',
      module: 'OUTWARD_GATE_PASS',
      recordId: outwardPass.gatePassNumber,
      previousValue: { returnStatus: outwardPass.returnStatus },
      newValue: { returnStatus: 'CLOSED' },
      ipAddress,
    });

    return closed;
  });
}
