import { sql } from 'drizzle-orm';
import { auditLogs, notifications, sequenceCounters } from '../db/schema.ts';
import type { db as DbType } from '../db/index.ts';

type DbOrTx = typeof DbType | Parameters<Parameters<typeof DbType.transaction>[0]>[0];

export async function nextSequenceNumber(
  executor: DbOrTx,
  key: 'GP_OUT' | 'GP_IN' | 'REPAIR' | 'TRANSFER' | 'ASSET',
  prefix: string,
): Promise<string> {
  const rows = await executor
    .insert(sequenceCounters)
    .values({ key, lastValue: 1 })
    .onConflictDoUpdate({
      target: sequenceCounters.key,
      set: { lastValue: sql`${sequenceCounters.lastValue} + 1` },
    })
    .returning({ lastValue: sequenceCounters.lastValue });

  const num = rows[0]?.lastValue ?? 1;
  return `${prefix}${String(num).padStart(4, '0')}`;
}

export interface AuditEntryInput {
  userId?: string | null;
  userName: string;
  userRole: string;
  action: string;
  module: string;
  recordId: string;
  previousValue?: unknown;
  newValue?: unknown;
  ipAddress?: string | null;
}

export async function recordAuditLog(executor: DbOrTx, entry: AuditEntryInput): Promise<void> {
  await executor.insert(auditLogs).values({
    userId: entry.userId ?? null,
    userName: entry.userName,
    userRole: entry.userRole,
    action: entry.action,
    module: entry.module,
    recordId: entry.recordId,
    previousValue: entry.previousValue ?? null,
    newValue: entry.newValue ?? null,
    ipAddress: entry.ipAddress ?? null,
  });
}

export interface NotificationInput {
  recipientProfileId?: string | null;
  roleTargetCode?: string | null;
  departmentId?: string | null;
  title: string;
  message: string;
  category?: 'INFO' | 'ACTION' | 'WARNING' | 'CRITICAL' | 'SUCCESS';
  entityType?: string | null;
  entityId?: string | null;
}

export async function createNotification(
  executor: DbOrTx,
  input: NotificationInput,
): Promise<void> {
  await executor.insert(notifications).values({
    recipientProfileId: input.recipientProfileId ?? null,
    roleTargetCode: input.roleTargetCode ?? null,
    departmentId: input.departmentId ?? null,
    title: input.title,
    message: input.message,
    category: input.category ?? 'INFO',
    entityType: input.entityType ?? null,
    entityId: input.entityId ?? null,
  });
}
