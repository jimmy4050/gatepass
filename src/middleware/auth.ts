import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from '../lib/localAuth.ts';
import {
  loadUserContextByProfileId,
  syncAndLoadProfile,
  type UserContext,
} from '../services/authService.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  profile?: UserContext;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty authentication token' });
    return;
  }

  try {
    const localSession = verifySessionToken(token);
    if (localSession) {
      req.profile = await loadUserContextByProfileId(localSession.sub);
    } else {
      const decoded = await adminAuth.verifyIdToken(token);
      req.user = decoded;
      req.profile = await syncAndLoadProfile({
        uid: decoded.uid,
        email: decoded.email ?? `${decoded.uid}@hariahospital.org`,
        name: decoded.name ?? decoded.email?.split('@')[0] ?? 'Hospital Staff',
      });
    }

    if (!req.profile.isActive) {
      res.status(403).json({ error: 'Account is deactivated. Contact Hospital Administrator.' });
      return;
    }
    next();
  } catch (error) {
    console.error('Auth verification failed:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session token' });
  }
};

export function requirePermission(permissionCode: string) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const profile = req.profile;
    if (!profile) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (profile.roleCode === 'SUPER_ADMIN' || profile.permissions.includes(permissionCode)) {
      next();
      return;
    }
    res.status(403).json({
      error: `Access denied: Role "${profile.roleName}" lacks "${permissionCode}" permission.`,
    });
  };
}
