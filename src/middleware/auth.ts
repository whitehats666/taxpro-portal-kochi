import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq, sql } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { auditLogs, clients, users, type AdminPermissions } from '../db/schema.ts';

export type AppUser = typeof users.$inferSelect;

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  appUser?: AppUser;
}

const DEFAULT_SUPER_ADMIN_EMAIL =
  process.env.SUPER_ADMIN_EMAIL?.toLowerCase().trim() || 'asquaremails@gmail.com';

const SUPER_ADMIN_PERMISSIONS: AdminPermissions = {
  canViewPan: true,
  canUpload: true,
  canGenerateReports: true,
  canApproveReports: true,
  canExportConsolidated: true,
};

const DEFAULT_ADMIN_PERMISSIONS: AdminPermissions = {
  canViewPan: false,
  canUpload: true,
  canGenerateReports: true,
  canApproveReports: false,
  canExportConsolidated: false,
};

async function resolveOrProvisionUser(decoded: DecodedIdToken): Promise<AppUser> {
  const email = (decoded.email || '').toLowerCase().trim();
  const fullName = decoded.name || email.split('@')[0] || 'TaxPro User';

  const byUid = await db
    .select()
    .from(users)
    .where(eq(users.uid, decoded.uid))
    .limit(1);

  if (byUid.length > 0) {
    const [updated] = await db
      .update(users)
      .set({ lastLoginAt: new Date() })
      .where(eq(users.id, byUid[0].id))
      .returning();
    return updated;
  }

  if (email) {
    const byEmail = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (byEmail.length > 0) {
      const [linked] = await db
        .update(users)
        .set({
          uid: decoded.uid,
          fullName: byEmail[0].fullName || fullName,
          lastLoginAt: new Date(),
        })
        .where(eq(users.id, byEmail[0].id))
        .returning();
      return linked;
    }
  }

  // Check if any super_admin exists or if this is the designated Super Admin email
  const superAdmins = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .where(eq(users.role, 'super_admin'));

  const isFirstSuperAdmin =
    (superAdmins[0]?.count ?? 0) === 0 || email === DEFAULT_SUPER_ADMIN_EMAIL;

  const [created] = await db
    .insert(users)
    .values({
      uid: decoded.uid,
      email: email || `${decoded.uid}@taxpro.local`,
      fullName,
      role: isFirstSuperAdmin ? 'super_admin' : 'admin',
      status: isFirstSuperAdmin ? 'active' : 'inactive',
      permissions: isFirstSuperAdmin
        ? SUPER_ADMIN_PERMISSIONS
        : DEFAULT_ADMIN_PERMISSIONS,
      lastLoginAt: new Date(),
    })
    .onConflictDoUpdate({
      target: users.email,
      set: {
        uid: decoded.uid,
        lastLoginAt: new Date(),
      },
    })
    .returning();

  return created;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    const appUser = await resolveOrProvisionUser(decoded);

    if (appUser.status !== 'active') {
      return res.status(403).json({
        error:
          'Account pending activation. Please ask your Super Admin to activate your TaxPro account.',
        pendingActivation: true,
        email: appUser.email,
      });
    }

    req.appUser = appUser;
    next();
  } catch (error) {
    console.error('Auth verification error:', error);
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired session token' });
  }
};

export const requireRole = (...roles: Array<'super_admin' | 'admin' | 'client'>) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.appUser) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    if (!roles.includes(req.appUser.role as 'super_admin' | 'admin' | 'client')) {
      return res.status(403).json({ error: 'Forbidden: Insufficient role privileges' });
    }
    next();
  };
};

export async function verifyClientAccess(
  user: AppUser,
  clientId: number
): Promise<typeof clients.$inferSelect | null> {
  const found = await db
    .select()
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);

  if (found.length === 0) return null;
  const client = found[0];

  if (user.role === 'super_admin') return client;
  if (user.role === 'admin' && client.assignedAdminId === user.id) return client;
  if (user.role === 'client' && user.assignedClientId === client.id) return client;
  return null;
}

export function maskPanNumber(pan: string, canView: boolean): string {
  if (canView) return pan;
  if (!pan || pan.length < 4) return '**********';
  return `${pan.slice(0, 2)}****${pan.slice(-4)}`;
}

export async function recordAuditLog(params: {
  user?: AppUser;
  action: string;
  entityType: string;
  entityId?: string | number;
  details?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      userId: params.user?.id ?? null,
      userEmail: params.user?.email ?? 'system',
      userRole: params.user?.role ?? 'system',
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId !== undefined ? String(params.entityId) : null,
      details: params.details ?? {},
    });
  } catch (err) {
    console.error('Failed to record audit log:', err);
  }
}
