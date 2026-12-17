import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { departments, permissions, profiles, rolePermissions, roles } from '../db/schema.ts';
import { seedInitialDataIfEmpty } from './seedService.ts';
import { recordAuditLog } from './auditService.ts';

export interface UserContext {
  id: string;
  firebaseUid: string;
  username: string | null;
  email: string;
  fullName: string;
  roleId: string;
  roleCode: string;
  roleName: string;
  departmentId: string | null;
  departmentName: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  permissions: string[];
}

export const PERMISSION_CODES = [
  'VIEW',
  'CREATE',
  'EDIT',
  'DELETE',
  'SUBMIT_APPROVAL',
  'APPROVE',
  'REJECT',
  'VERIFY_INWARD',
  'VERIFY_OUTWARD',
  'GENERATE_REPORTS',
  'EXPORT_REPORTS',
  'MANAGE_USERS',
  'CONFIGURE_MASTERS',
] as const;

export async function syncAndLoadProfile(firebaseUser: {
  uid: string;
  email: string;
  name: string;
}): Promise<UserContext> {
  await seedInitialDataIfEmpty();

  const existing = await db
    .select()
    .from(profiles)
    .where(eq(profiles.firebaseUid, firebaseUser.uid))
    .limit(1);

  let profileRow = existing[0];

  if (!profileRow) {
    // Check if pre-created by email
    const byEmail = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, firebaseUser.email.toLowerCase()))
      .limit(1);

    if (byEmail[0]) {
      const updated = await db
        .update(profiles)
        .set({
          firebaseUid: firebaseUser.uid,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(profiles.id, byEmail[0].id))
        .returning();
      profileRow = updated[0];
    } else {
      const allProfiles = await db.select({ id: profiles.id }).from(profiles).limit(2);
      const isPrimaryAdmin =
        firebaseUser.email.toLowerCase() === 'hariahospital.it@gmail.com' ||
        allProfiles.length === 0;

      const targetRoleCode = isPrimaryAdmin ? 'SUPER_ADMIN' : 'DEPARTMENT_USER';
      const [roleRow] = await db
        .select()
        .from(roles)
        .where(eq(roles.code, targetRoleCode))
        .limit(1);

      const [defaultDept] = await db
        .select()
        .from(departments)
        .where(eq(departments.code, isPrimaryAdmin ? 'IT' : 'BME'))
        .limit(1);

      const inserted = await db
        .insert(profiles)
        .values({
          firebaseUid: firebaseUser.uid,
          email: firebaseUser.email.toLowerCase(),
          fullName: firebaseUser.name || 'Hospital User',
          roleId: roleRow.id,
          departmentId: defaultDept?.id ?? null,
          isActive: true,
          lastLoginAt: new Date(),
        })
        .onConflictDoUpdate({
          target: profiles.firebaseUid,
          set: {
            lastLoginAt: new Date(),
            updatedAt: new Date(),
          },
        })
        .returning();

      profileRow = inserted[0];

      await recordAuditLog(db, {
        userId: profileRow.id,
        userName: profileRow.fullName,
        userRole: targetRoleCode,
        action: 'USER_LOGIN_PROVISIONED',
        module: 'AUTH',
        recordId: profileRow.id,
        newValue: { email: profileRow.email, role: targetRoleCode },
      });
    }
  } else {
    await db
      .update(profiles)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(profiles.id, profileRow.id));
  }

  return loadUserContextByProfileId(profileRow.id);
}

export async function loadUserContextByProfileId(profileId: string): Promise<UserContext> {
  const [row] = await db
    .select({
      id: profiles.id,
      firebaseUid: profiles.firebaseUid,
      username: profiles.username,
      email: profiles.email,
      fullName: profiles.fullName,
      roleId: profiles.roleId,
      roleCode: roles.code,
      roleName: roles.name,
      departmentId: profiles.departmentId,
      departmentName: departments.name,
      isActive: profiles.isActive,
      mustChangePassword: profiles.mustChangePassword,
    })
    .from(profiles)
    .innerJoin(roles, eq(profiles.roleId, roles.id))
    .leftJoin(departments, eq(profiles.departmentId, departments.id))
    .where(eq(profiles.id, profileId))
    .limit(1);

  if (!row) {
    throw new Error('User profile not found.');
  }

  const perms = await db
    .select({ code: permissions.code })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(rolePermissions.roleId, row.roleId));

  const grantedCodes = perms.map((p) => p.code);

  return {
    id: row.id,
    firebaseUid: row.firebaseUid,
    username: row.username,
    email: row.email,
    fullName: row.fullName,
    roleId: row.roleId,
    roleCode: row.roleCode,
    roleName: row.roleName,
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    isActive: row.isActive,
    mustChangePassword: row.mustChangePassword,
    permissions: grantedCodes,
  };
}
