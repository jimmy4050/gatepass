import crypto from 'node:crypto';
import { Router } from 'express';
import { eq, isNotNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { departments, profiles, roles } from '../db/schema.ts';
import {
  constantTimeEqual,
  hashPassword,
  signSessionToken,
  verifyPassword,
} from '../lib/localAuth.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { createNotification, recordAuditLog } from '../services/auditService.ts';
import { loadUserContextByProfileId } from '../services/authService.ts';
import { seedInitialDataIfEmpty } from '../services/seedService.ts';

export const authRouter = Router();

function getIp(req: AuthRequest): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

authRouter.get('/status', async (_req, res) => {
  try {
    await seedInitialDataIfEmpty();
    const envPasscode = process.env['ADMIN_PASSCODE']?.trim();
    const existingPasswordAccounts = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(isNotNull(profiles.passwordHash))
      .limit(1);

    const needsAdminSetup = !envPasscode && existingPasswordAccounts.length === 0;
    res.json({
      needsAdminSetup,
      adminEmailHint: 'hariahospital.it@gmail.com',
    });
  } catch (err) {
    console.error('Failed to check auth status:', err);
    res.status(500).json({ error: 'Unable to determine authentication status.' });
  }
});

authRouter.post('/setup-admin', async (req: AuthRequest, res) => {
  try {
    await seedInitialDataIfEmpty();
    const envPasscode = process.env['ADMIN_PASSCODE']?.trim();
    if (envPasscode) {
      res.status(409).json({
        error: 'Super Administrator passcode is configured via environment. Please sign in.',
      });
      return;
    }

    const input = z
      .object({
        fullName: z.string().trim().min(2, 'Full name is required'),
        username: z
          .string()
          .trim()
          .min(3, 'Username must be at least 3 characters')
          .max(40)
          .regex(/^[a-zA-Z0-9._-]+$/, 'Username can only contain letters, numbers, ., _, and -'),
        email: z.string().trim().email('Valid hospital email is required'),
        password: z.string().min(8, 'Password must be at least 8 characters'),
      })
      .parse(req.body);

    const normalizedEmail = input.email.toLowerCase();
    const normalizedUsername = input.username.toLowerCase();
    const passwordHash = await hashPassword(input.password);

    const claimedProfileId = await db.transaction(async (tx) => {
      // Lock existing passworded rows / check if setup was already claimed
      const existingClaimed = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(isNotNull(profiles.passwordHash))
        .limit(1);

      if (existingClaimed.length > 0) {
        throw new Error('ALREADY_CLAIMED');
      }

      const [superAdminRole] = await tx
        .select()
        .from(roles)
        .where(eq(roles.code, 'SUPER_ADMIN'))
        .limit(1);

      if (!superAdminRole) {
        throw new Error('SUPER_ADMIN role not initialized');
      }

      const [itDept] = await tx
        .select()
        .from(departments)
        .where(eq(departments.code, 'IT'))
        .limit(1);

      const [existingEmailRow] = await tx
        .select()
        .from(profiles)
        .where(sql`lower(${profiles.email}) = ${normalizedEmail}`)
        .limit(1);

      const [existingUsernameRow] = await tx
        .select()
        .from(profiles)
        .where(sql`lower(${profiles.username}) = ${normalizedUsername}`)
        .limit(1);

      if (
        existingUsernameRow &&
        (!existingEmailRow || existingUsernameRow.id !== existingEmailRow.id)
      ) {
        throw new Error('USERNAME_TAKEN');
      }

      let profileId: string;
      if (existingEmailRow) {
        const [updated] = await tx
          .update(profiles)
          .set({
            fullName: input.fullName,
            username: normalizedUsername,
            passwordHash,
            mustChangePassword: false,
            roleId: superAdminRole.id,
            departmentId: existingEmailRow.departmentId ?? itDept?.id ?? null,
            isActive: true,
            lastLoginAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(profiles.id, existingEmailRow.id))
          .returning({ id: profiles.id });
        profileId = updated.id;
      } else {
        const [inserted] = await tx
          .insert(profiles)
          .values({
            firebaseUid: `local-${crypto.randomUUID()}`,
            username: normalizedUsername,
            email: normalizedEmail,
            passwordHash,
            mustChangePassword: false,
            fullName: input.fullName,
            roleId: superAdminRole.id,
            departmentId: itDept?.id ?? null,
            isActive: true,
            lastLoginAt: new Date(),
          })
          .returning({ id: profiles.id });
        profileId = inserted.id;
      }

      await recordAuditLog(tx, {
        userId: profileId,
        userName: input.fullName,
        userRole: 'SUPER_ADMIN',
        action: 'ADMIN_ACCOUNT_CLAIMED',
        module: 'AUTH',
        recordId: profileId,
        newValue: { email: normalizedEmail, username: normalizedUsername },
        ipAddress: getIp(req),
      });

      return profileId;
    });

    const profile = await loadUserContextByProfileId(claimedProfileId);
    const token = signSessionToken({ sub: profile.id, email: profile.email });

    res.status(201).json({ token, profile });
  } catch (err) {
    if (err instanceof Error && err.message === 'ALREADY_CLAIMED') {
      res.status(409).json({
        error: 'Super Administrator account has already been set up. Please sign in.',
      });
      return;
    }
    if (err instanceof Error && err.message === 'USERNAME_TAKEN') {
      res.status(409).json({ error: 'That username is already assigned to another account.' });
      return;
    }
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.issues.map((i) => i.message).join('; ') });
      return;
    }
    console.error('Setup admin failed:', err);
    res.status(500).json({ error: 'Failed to configure Super Administrator account.' });
  }
});

authRouter.post('/login', async (req: AuthRequest, res) => {
  try {
    await seedInitialDataIfEmpty();
    const { identifier, password } = z
      .object({
        identifier: z.string().trim().min(2, 'Email or username is required'),
        password: z.string().min(1, 'Password is required'),
      })
      .parse(req.body);

    const ident = identifier.toLowerCase();
    const envPasscode = process.env['ADMIN_PASSCODE']?.trim();

    const [matchedRow] = await db
      .select({
        profile: profiles,
        roleCode: roles.code,
      })
      .from(profiles)
      .innerJoin(roles, eq(profiles.roleId, roles.id))
      .where(
        or(
          sql`lower(${profiles.email}) = ${ident}`,
          sql`lower(${profiles.username}) = ${ident}`,
        ),
      )
      .limit(1);

    // Environment ADMIN_PASSCODE override for Super Admin login
    if (envPasscode && constantTimeEqual(password, envPasscode)) {
      const isPrimaryAdminIdent =
        ident === 'hariahospital.it@gmail.com' ||
        ident === 'superadmin' ||
        matchedRow?.roleCode === 'SUPER_ADMIN';

      if (isPrimaryAdminIdent) {
        let profileId: string;
        if (matchedRow) {
          if (!matchedRow.profile.isActive) {
            res.status(403).json({ error: 'Account is deactivated. Contact Hospital Administrator.' });
            return;
          }
          await db
            .update(profiles)
            .set({ lastLoginAt: new Date(), updatedAt: new Date() })
            .where(eq(profiles.id, matchedRow.profile.id));
          profileId = matchedRow.profile.id;
        } else {
          const [superAdminRole] = await db
            .select()
            .from(roles)
            .where(eq(roles.code, 'SUPER_ADMIN'))
            .limit(1);
          const [itDept] = await db
            .select()
            .from(departments)
            .where(eq(departments.code, 'IT'))
            .limit(1);
          const [existingPrimary] = await db
            .select()
            .from(profiles)
            .where(sql`lower(${profiles.email}) = 'hariahospital.it@gmail.com'`)
            .limit(1);

          if (existingPrimary) {
            if (!existingPrimary.isActive) {
              res.status(403).json({ error: 'Account is deactivated. Contact Hospital Administrator.' });
              return;
            }
            await db
              .update(profiles)
              .set({
                username: existingPrimary.username || 'superadmin',
                roleId: superAdminRole.id,
                lastLoginAt: new Date(),
                updatedAt: new Date(),
              })
              .where(eq(profiles.id, existingPrimary.id));
            profileId = existingPrimary.id;
          } else {
            const [created] = await db
              .insert(profiles)
              .values({
                firebaseUid: `local-${crypto.randomUUID()}`,
                username: 'superadmin',
                email: 'hariahospital.it@gmail.com',
                fullName: 'Super Administrator (IT)',
                roleId: superAdminRole.id,
                departmentId: itDept?.id ?? null,
                isActive: true,
                lastLoginAt: new Date(),
              })
              .returning({ id: profiles.id });
            profileId = created.id;
          }
        }

        const profile = await loadUserContextByProfileId(profileId);
        await recordAuditLog(db, {
          userId: profile.id,
          userName: profile.fullName,
          userRole: profile.roleCode,
          action: 'USER_LOGIN',
          module: 'AUTH',
          recordId: profile.id,
          newValue: { method: 'LOCAL_ADMIN_PASSCODE' },
          ipAddress: getIp(req),
        });
        const token = signSessionToken({ sub: profile.id, email: profile.email });
        res.json({ token, profile });
        return;
      }
    }

    if (!matchedRow || !matchedRow.profile.passwordHash) {
      res.status(401).json({ error: 'Invalid email/username or password.' });
      return;
    }

    const valid = await verifyPassword(password, matchedRow.profile.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email/username or password.' });
      return;
    }

    if (!matchedRow.profile.isActive) {
      res.status(403).json({ error: 'Account is deactivated. Contact Hospital Administrator.' });
      return;
    }

    await db
      .update(profiles)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(profiles.id, matchedRow.profile.id));

    const profile = await loadUserContextByProfileId(matchedRow.profile.id);
    await recordAuditLog(db, {
      userId: profile.id,
      userName: profile.fullName,
      userRole: profile.roleCode,
      action: 'USER_LOGIN',
      module: 'AUTH',
      recordId: profile.id,
      newValue: { method: 'LOCAL_CREDENTIALS', identifier: ident },
      ipAddress: getIp(req),
    });

    const token = signSessionToken({ sub: profile.id, email: profile.email });
    res.json({ token, profile });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.issues.map((i) => i.message).join('; ') });
      return;
    }
    console.error('Login failed:', err);
    res.status(500).json({ error: 'Authentication failed.' });
  }
});

authRouter.post('/forgot-password', async (req: AuthRequest, res) => {
  try {
    const { identifier } = z
      .object({ identifier: z.string().trim().min(2, 'Email or username is required') })
      .parse(req.body);

    const ident = identifier.toLowerCase();
    const [matched] = await db
      .select({ id: profiles.id, fullName: profiles.fullName, email: profiles.email })
      .from(profiles)
      .where(
        or(
          sql`lower(${profiles.email}) = ${ident}`,
          sql`lower(${profiles.username}) = ${ident}`,
        ),
      )
      .limit(1);

    if (matched) {
      await createNotification(db, {
        roleTargetCode: 'SUPER_ADMIN',
        title: 'Local Password Reset Requested',
        message: `${matched.fullName} (${matched.email}) requested a local account password reset from the login portal.`,
        category: 'ACTION',
        entityType: 'PROFILE',
        entityId: matched.id,
      });
      await recordAuditLog(db, {
        userId: matched.id,
        userName: matched.fullName,
        userRole: 'USER',
        action: 'PASSWORD_RESET_REQUESTED',
        module: 'AUTH',
        recordId: matched.id,
        ipAddress: getIp(req),
      });
    }

    res.json({
      ok: true,
      message:
        'If an account matches that email or username, a password reset alert has been sent to the Super Administrator and Hospital IT team.',
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.issues.map((i) => i.message).join('; ') });
      return;
    }
    res.status(500).json({ error: 'Unable to process access recovery request.' });
  }
});

authRouter.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = req.profile!;
    const { currentPassword, newPassword } = z
      .object({
        currentPassword: z.string().optional(),
        newPassword: z.string().min(8, 'New password must be at least 8 characters'),
      })
      .parse(req.body);

    const [row] = await db
      .select({ passwordHash: profiles.passwordHash })
      .from(profiles)
      .where(eq(profiles.id, actor.id))
      .limit(1);

    if (row?.passwordHash) {
      if (!currentPassword) {
        res.status(400).json({ error: 'Current password is required.' });
        return;
      }
      const ok = await verifyPassword(currentPassword, row.passwordHash);
      if (!ok) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }
    }

    const nextHash = await hashPassword(newPassword);
    await db
      .update(profiles)
      .set({
        passwordHash: nextHash,
        mustChangePassword: false,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, actor.id));

    await recordAuditLog(db, {
      userId: actor.id,
      userName: actor.fullName,
      userRole: actor.roleCode,
      action: 'PASSWORD_CHANGED',
      module: 'AUTH',
      recordId: actor.id,
      ipAddress: getIp(req),
    });

    const updatedProfile = await loadUserContextByProfileId(actor.id);
    res.json({ ok: true, profile: updatedProfile });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.issues.map((i) => i.message).join('; ') });
      return;
    }
    console.error('Password change failed:', err);
    res.status(500).json({ error: 'Failed to update password.' });
  }
});
