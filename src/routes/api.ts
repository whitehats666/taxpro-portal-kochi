import express from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import multer from 'multer';
import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import { db } from '../db/index.ts';
import {
  auditLogs,
  automationJobs,
  clientNotesAndTasks,
  clients,
  columnMappingTemplates,
  notifications,
  reports,
  transactions,
  uploads,
  users,
  type AdminPermissions,
  type ColumnMappingConfig,
} from '../db/schema.ts';
import {
  type AuthRequest,
  maskPanNumber,
  recordAuditLog,
  requireAuth,
  requireRole,
  verifyClientAccess,
} from '../middleware/auth.ts';
import {
  computeFinancialSummary,
  getIsoWeekLabel,
  getMonthLabel,
  validateAndTransformRows,
} from '../services/financialEngine.ts';
import { runAutomationJob, type AutomationJobType } from '../services/automationService.ts';
import { seedSamplePracticeData } from '../services/seedService.ts';

const router = express.Router();
const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

router.use(requireAuth);

// Current User Profile
router.get('/me', async (req: AuthRequest, res) => {
  res.json({ user: req.appUser });
});

// Dashboard Overview with filters
router.get('/dashboard', async (req: AuthRequest, res) => {
  try {
    const user = req.appUser!;
    const fyFilter = typeof req.query.financialYear === 'string' ? req.query.financialYear : '';
    const monthFilter = typeof req.query.month === 'string' ? req.query.month : '';
    const clientFilter = req.query.clientId ? Number(req.query.clientId) : null;
    const adminFilter = req.query.adminId ? Number(req.query.adminId) : null;
    const reportStatusFilter =
      typeof req.query.reportStatus === 'string' ? req.query.reportStatus : '';

    const allClients = await db.select().from(clients).orderBy(desc(clients.createdAt));

    // Role-based client scoping
    let authorizedClients = allClients.filter((c) => {
      if (user.role === 'super_admin') return true;
      if (user.role === 'admin') return c.assignedAdminId === user.id;
      if (user.role === 'client') return user.assignedClientId === c.id;
      return false;
    });

    if (adminFilter && user.role === 'super_admin') {
      authorizedClients = authorizedClients.filter((c) => c.assignedAdminId === adminFilter);
    }
    if (clientFilter) {
      authorizedClients = authorizedClients.filter((c) => c.id === clientFilter);
    }

    const clientIds = authorizedClients.map((c) => c.id);

    const allUsers = await db.select().from(users);
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    let clientUploads: Array<typeof uploads.$inferSelect> = [];
    let clientReports: Array<typeof reports.$inferSelect> = [];
    let clientTransactions: Array<typeof transactions.$inferSelect> = [];

    if (clientIds.length > 0) {
      clientUploads = await db
        .select()
        .from(uploads)
        .where(inArray(uploads.clientId, clientIds))
        .orderBy(desc(uploads.createdAt));

      clientReports = await db
        .select()
        .from(reports)
        .where(inArray(reports.clientId, clientIds))
        .orderBy(desc(reports.createdAt));

      clientTransactions = await db
        .select()
        .from(transactions)
        .where(inArray(transactions.clientId, clientIds))
        .orderBy(desc(transactions.transactionDate));
    }

    if (fyFilter) {
      clientTransactions = clientTransactions.filter((t) => t.financialYear === fyFilter);
      clientReports = clientReports.filter((r) => r.financialYear === fyFilter);
      clientUploads = clientUploads.filter((u) => u.financialYear === fyFilter);
    }

    if (monthFilter) {
      clientTransactions = clientTransactions.filter((t) =>
        t.transactionDate.startsWith(monthFilter)
      );
      clientReports = clientReports.filter(
        (r) => r.periodStart.startsWith(monthFilter) || r.periodEnd.startsWith(monthFilter)
      );
    }

    if (reportStatusFilter) {
      clientReports = clientReports.filter((r) => r.status === reportStatusFilter);
    }

    const activeClients = authorizedClients.filter((c) => c.status === 'active');
    const inactiveClients = authorizedClients.filter((c) => c.status === 'inactive');

    // Pending uploads: active clients with zero uploads in the filtered FY/month
    const clientsWithUploads = new Set(clientUploads.map((u) => u.clientId));
    const pendingUploadsCount = activeClients.filter(
      (c) => !clientsWithUploads.has(c.id)
    ).length;

    const reportsAwaitingReview = clientReports.filter(
      (r) => r.status === 'awaiting_review'
    ).length;

    // Monthly financial overview across authorized transactions
    const monthlyAggMap = new Map<
      string,
      {
        month: string;
        label: string;
        sales: number;
        purchases: number;
        expenses: number;
        gstCollected: number;
        gstPaid: number;
      }
    >();

    for (const tx of clientTransactions) {
      const m = getMonthLabel(tx.transactionDate);
      const bucket = monthlyAggMap.get(m.monthKey) ?? {
        month: m.monthKey,
        label: m.label.slice(0, 3) + ' ' + m.monthKey.slice(2, 4),
        sales: 0,
        purchases: 0,
        expenses: 0,
        gstCollected: 0,
        gstPaid: 0,
      };
      bucket.sales += Number(tx.salesAmount) || 0;
      bucket.purchases += Number(tx.purchaseAmount) || 0;
      bucket.expenses += Number(tx.expenseAmount) || 0;
      if (tx.gstDirection === 'output') bucket.gstCollected += Number(tx.gstAmount) || 0;
      else if (tx.gstDirection === 'input') bucket.gstPaid += Number(tx.gstAmount) || 0;
      monthlyAggMap.set(m.monthKey, bucket);
    }

    const monthlyOverview = Array.from(monthlyAggMap.values()).sort((a, b) =>
      a.month.localeCompare(b.month)
    );

    const recentActivities =
      user.role === 'super_admin'
        ? await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(12)
        : await db
            .select()
            .from(auditLogs)
            .where(eq(auditLogs.userId, user.id))
            .orderBy(desc(auditLogs.createdAt))
            .limit(12);

    const recentNotifications = await db
      .select()
      .from(notifications)
      .orderBy(desc(notifications.createdAt))
      .limit(15);

    const visibleNotifications = recentNotifications.filter((n) => {
      if (user.role === 'super_admin') return true;
      if (n.userId === user.id) return true;
      if (n.clientId && clientIds.includes(n.clientId)) return true;
      return false;
    });

    const overallSummary = computeFinancialSummary(clientTransactions);

    res.json({
      kpis: {
        totalClients: authorizedClients.length,
        activeClients: activeClients.length,
        inactiveClients: inactiveClients.length,
        pendingUploads: pendingUploadsCount,
        reportsGenerated: clientReports.length,
        reportsAwaitingReview,
      },
      overallSummary,
      monthlyOverview,
      recentActivities,
      notifications: visibleNotifications,
      clientsSummary: authorizedClients.map((c) => ({
        id: c.id,
        clientCode: c.clientCode,
        companyName: c.companyName,
        ownerName: c.ownerName,
        gstin: c.gstin,
        pan: maskPanNumber(c.pan, user.role === 'super_admin' || user.permissions.canViewPan),
        financialYear: c.financialYear,
        status: c.status,
        assignedAdminName: c.assignedAdminId
          ? userMap.get(c.assignedAdminId)?.fullName ?? 'Unassigned'
          : 'Unassigned',
      })),
      adminsList:
        user.role === 'super_admin'
          ? allUsers
              .filter((u) => u.role === 'admin' || u.role === 'super_admin')
              .map((u) => ({ id: u.id, fullName: u.fullName, role: u.role }))
          : [],
    });
  } catch (err) {
    console.error('Dashboard fetch error:', err);
    res.status(500).json({ error: 'Unable to load dashboard analytics.' });
  }
});

// ==================== USER & ADMIN MANAGEMENT (SUPER ADMIN) ====================

router.get('/users', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const allUsers = await db.select().from(users).orderBy(desc(users.createdAt));
    res.json({ users: allUsers });
  } catch (err) {
    console.error('List users error:', err);
    res.status(500).json({ error: 'Failed to retrieve admin accounts.' });
  }
});

router.post('/users', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const { email, fullName, role, permissions, assignedClientId, mfaEnabled } = req.body;
    if (!email || !fullName) {
      return res.status(400).json({ error: 'Email and full name are required.' });
    }
    const cleanEmail = String(email).toLowerCase().trim();
    const validRole = ['super_admin', 'admin', 'client'].includes(role) ? role : 'admin';

    const defaultPerms: AdminPermissions = {
      canViewPan: Boolean(permissions?.canViewPan),
      canUpload: permissions?.canUpload !== false,
      canGenerateReports: permissions?.canGenerateReports !== false,
      canApproveReports: Boolean(permissions?.canApproveReports),
      canExportConsolidated: Boolean(permissions?.canExportConsolidated),
    };

    const [created] = await db
      .insert(users)
      .values({
        email: cleanEmail,
        fullName: String(fullName).trim(),
        role: validRole,
        status: 'active',
        permissions: defaultPerms,
        assignedClientId: assignedClientId ? Number(assignedClientId) : null,
        mfaEnabled: Boolean(mfaEnabled),
      })
      .returning();

    await recordAuditLog({
      user: req.appUser,
      action: 'CREATE_USER_ACCOUNT',
      entityType: 'user',
      entityId: created.id,
      details: { email: created.email, role: created.role },
    });

    res.status(201).json({ user: created });
  } catch (err: unknown) {
    console.error('Create user error:', err);
    const msg = err instanceof Error && err.message.includes('unique')
      ? 'A user account with this email already exists.'
      : 'Failed to create user account.';
    res.status(400).json({ error: msg });
  }
});

router.patch('/users/:id', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const targetId = Number(req.params.id);
    const { role, status, permissions, fullName, mfaEnabled, assignedClientId } = req.body;

    const updatePayload: Partial<typeof users.$inferInsert> = {};
    if (role && ['super_admin', 'admin', 'client'].includes(role)) updatePayload.role = role;
    if (status && ['active', 'inactive'].includes(status)) updatePayload.status = status;
    if (permissions) updatePayload.permissions = permissions;
    if (fullName) updatePayload.fullName = String(fullName).trim();
    if (typeof mfaEnabled === 'boolean') updatePayload.mfaEnabled = mfaEnabled;
    if (assignedClientId !== undefined) {
      updatePayload.assignedClientId = assignedClientId ? Number(assignedClientId) : null;
    }

    const [updated] = await db
      .update(users)
      .set(updatePayload)
      .where(eq(users.id, targetId))
      .returning();

    if (!updated) return res.status(404).json({ error: 'User account not found.' });

    await recordAuditLog({
      user: req.appUser,
      action: 'UPDATE_USER_PERMISSIONS',
      entityType: 'user',
      entityId: updated.id,
      details: updatePayload as Record<string, unknown>,
    });

    res.json({ user: updated });
  } catch (err) {
    console.error('Update user error:', err);
    res.status(500).json({ error: 'Failed to update user account.' });
  }
});

router.delete('/users/:id', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const targetId = Number(req.params.id);
    if (targetId === req.appUser!.id) {
      return res.status(400).json({ error: 'Cannot delete your own Super Admin account.' });
    }
    const [deleted] = await db
      .delete(users)
      .where(eq(users.id, targetId))
      .returning();
    if (!deleted) return res.status(404).json({ error: 'User not found.' });

    await recordAuditLog({
      user: req.appUser,
      action: 'DELETE_USER_ACCOUNT',
      entityType: 'user',
      entityId: targetId,
      details: { email: deleted.email },
    });

    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete user error:', err);
    res.status(500).json({ error: 'Failed to delete user account.' });
  }
});

// ==================== CLIENT MANAGEMENT ====================

router.get('/clients', async (req: AuthRequest, res) => {
  try {
    const user = req.appUser!;
    const allClients = await db.select().from(clients).orderBy(desc(clients.createdAt));
    const allUsers = await db.select().from(users);
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    const visibleClients = allClients.filter((c) => {
      if (user.role === 'super_admin') return true;
      if (user.role === 'admin') return c.assignedAdminId === user.id;
      if (user.role === 'client') return user.assignedClientId === c.id;
      return false;
    });

    const canViewPan = user.role === 'super_admin' || user.permissions.canViewPan;

    res.json({
      clients: visibleClients.map((c) => ({
        ...c,
        panMasked: true,
        pan: maskPanNumber(c.pan, canViewPan),
        assignedAdminName: c.assignedAdminId
          ? userMap.get(c.assignedAdminId)?.fullName ?? 'Unassigned'
          : 'Unassigned',
      })),
    });
  } catch (err) {
    console.error('List clients error:', err);
    res.status(500).json({ error: 'Failed to load client directory.' });
  }
});

router.post('/clients', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const {
      companyName,
      ownerName,
      gstin,
      pan,
      contactNumber,
      email,
      businessType,
      businessCategory,
      financialYear,
      assignedAdminId,
      registrationDate,
    } = req.body;

    if (!companyName || !ownerName || !gstin || !pan || !email) {
      return res.status(400).json({
        error: 'Company name, owner name, GSTIN, PAN, and email are required.',
      });
    }

    const countRes = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(clients);
    const seq = (countRes[0]?.count ?? 0) + 1;
    const fyShort = String(financialYear || '2026-27').replace('-', '').slice(-4);
    const clientCode = `TXP-${fyShort}-${String(seq).padStart(4, '0')}`;

    const [created] = await db
      .insert(clients)
      .values({
        clientCode,
        companyName: String(companyName).trim(),
        ownerName: String(ownerName).trim(),
        gstin: String(gstin).toUpperCase().trim(),
        pan: String(pan).toUpperCase().trim(),
        contactNumber: String(contactNumber || '').trim(),
        email: String(email).toLowerCase().trim(),
        businessType: String(businessType || 'Private Limited'),
        businessCategory: String(businessCategory || 'General Services'),
        financialYear: String(financialYear || '2026-27'),
        assignedAdminId: assignedAdminId ? Number(assignedAdminId) : req.appUser!.id,
        registrationDate: registrationDate || new Date().toISOString().slice(0, 10),
        status: 'active',
      })
      .returning();

    await recordAuditLog({
      user: req.appUser,
      action: 'CREATE_CLIENT_PROFILE',
      entityType: 'client',
      entityId: created.id,
      details: { clientCode: created.clientCode, companyName: created.companyName },
    });

    res.status(201).json({ client: created });
  } catch (err) {
    console.error('Create client error:', err);
    res.status(500).json({ error: 'Failed to register new client.' });
  }
});

router.patch('/clients/:id', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const clientId = Number(req.params.id);
    const {
      companyName,
      ownerName,
      gstin,
      pan,
      contactNumber,
      email,
      businessType,
      businessCategory,
      financialYear,
      assignedAdminId,
      status,
    } = req.body;

    const patch: Partial<typeof clients.$inferInsert> = {};
    if (companyName) patch.companyName = String(companyName).trim();
    if (ownerName) patch.ownerName = String(ownerName).trim();
    if (gstin) patch.gstin = String(gstin).toUpperCase().trim();
    if (pan && !String(pan).includes('****')) patch.pan = String(pan).toUpperCase().trim();
    if (contactNumber !== undefined) patch.contactNumber = String(contactNumber).trim();
    if (email) patch.email = String(email).toLowerCase().trim();
    if (businessType) patch.businessType = String(businessType);
    if (businessCategory) patch.businessCategory = String(businessCategory);
    if (financialYear) patch.financialYear = String(financialYear);
    if (assignedAdminId !== undefined) {
      patch.assignedAdminId = assignedAdminId ? Number(assignedAdminId) : null;
    }
    if (status && ['active', 'inactive'].includes(status)) patch.status = status;

    const [updated] = await db
      .update(clients)
      .set(patch)
      .where(eq(clients.id, clientId))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Client not found.' });

    await recordAuditLog({
      user: req.appUser,
      action: 'UPDATE_CLIENT_PROFILE',
      entityType: 'client',
      entityId: updated.id,
      details: { companyName: updated.companyName, status: updated.status },
    });

    res.json({ client: updated });
  } catch (err) {
    console.error('Update client error:', err);
    res.status(500).json({ error: 'Failed to update client profile.' });
  }
});

// Client Detail Workspace (8 Modules)
router.get('/clients/:id', async (req: AuthRequest, res) => {
  try {
    const user = req.appUser!;
    const clientId = Number(req.params.id);
    const client = await verifyClientAccess(user, clientId);
    if (!client) {
      return res.status(403).json({ error: 'Forbidden or client not found.' });
    }

    const selectedFy =
      typeof req.query.financialYear === 'string' && req.query.financialYear
        ? req.query.financialYear
        : client.financialYear;

    const allAdmins = await db.select().from(users);
    const assignedAdmin = allAdmins.find((u) => u.id === client.assignedAdminId);

    const clientUploads = await db
      .select()
      .from(uploads)
      .where(eq(uploads.clientId, clientId))
      .orderBy(desc(uploads.createdAt));

    const allTx = await db
      .select()
      .from(transactions)
      .where(eq(transactions.clientId, clientId))
      .orderBy(desc(transactions.transactionDate));

    const fyTx = allTx.filter((t) => t.financialYear === selectedFy);
    const availableFys = Array.from(
      new Set([client.financialYear, ...allTx.map((t) => t.financialYear)])
    )
      .sort()
      .reverse();

    // Historical FY summaries
    const historicalFySummaries = availableFys.map((fy) => {
      const txs = allTx.filter((t) => t.financialYear === fy);
      return {
        financialYear: fy,
        summary: computeFinancialSummary(txs),
      };
    });

    let clientReports = await db
      .select()
      .from(reports)
      .where(eq(reports.clientId, clientId))
      .orderBy(desc(reports.createdAt));

    if (user.role === 'client') {
      clientReports = clientReports.filter((r) => r.status === 'approved');
    }

    const tasksAndNotes = await db
      .select()
      .from(clientNotesAndTasks)
      .where(eq(clientNotesAndTasks.clientId, clientId))
      .orderBy(desc(clientNotesAndTasks.createdAt));

    const financialSummary = computeFinancialSummary(fyTx, [], 'week');

    // Monthly breakdown inside selected FY
    const monthBuckets = new Map<string, { monthKey: string; label: string; txs: typeof fyTx }>();
    for (const tx of fyTx) {
      const m = getMonthLabel(tx.transactionDate);
      const bucket = monthBuckets.get(m.monthKey) ?? {
        monthKey: m.monthKey,
        label: m.label,
        txs: [],
      };
      bucket.txs.push(tx);
      monthBuckets.set(m.monthKey, bucket);
    }

    const sortedMonthKeys = Array.from(monthBuckets.keys()).sort();
    const monthlyTrend = sortedMonthKeys.map((key, idx) => {
      const bucket = monthBuckets.get(key)!;
      const prevTxs = idx > 0 ? monthBuckets.get(sortedMonthKeys[idx - 1])!.txs : [];
      const sum = computeFinancialSummary(bucket.txs, prevTxs, 'day');
      return {
        monthKey: key,
        label: bucket.label,
        sales: sum.totalSales,
        purchases: sum.totalPurchases,
        expenses: sum.totalExpenses,
        netProfitLoss: sum.netProfitLoss,
        outputGst: sum.outputGst,
        inputTaxCredit: sum.inputTaxCredit,
        growthPct: sum.growthPct,
      };
    });

    res.json({
      client: {
        ...client,
        pan: maskPanNumber(client.pan, false),
        canRevealPan: user.role === 'super_admin' || user.permissions.canViewPan,
        assignedAdminName: assignedAdmin?.fullName ?? 'Unassigned',
      },
      selectedFy,
      availableFys,
      financialSummary,
      monthlyTrend,
      uploads: clientUploads,
      transactions: fyTx,
      reports: clientReports,
      historicalFySummaries,
      tasksAndNotes,
    });
  } catch (err) {
    console.error('Client detail fetch error:', err);
    res.status(500).json({ error: 'Failed to load client workspace.' });
  }
});

// Restricted PAN Reveal with Audit Trail
router.post('/clients/:id/reveal-pan', async (req: AuthRequest, res) => {
  try {
    const user = req.appUser!;
    const clientId = Number(req.params.id);
    if (user.role !== 'super_admin' && !user.permissions.canViewPan) {
      return res.status(403).json({ error: 'Access denied: PAN viewing permission required.' });
    }
    const client = await verifyClientAccess(user, clientId);
    if (!client) {
      return res.status(403).json({ error: 'Forbidden or client not found.' });
    }

    await recordAuditLog({
      user,
      action: 'REVEAL_CLIENT_PAN',
      entityType: 'client',
      entityId: client.id,
      details: { clientCode: client.clientCode },
    });

    res.json({ pan: client.pan });
  } catch (err) {
    console.error('PAN reveal error:', err);
    res.status(500).json({ error: 'Unable to reveal PAN.' });
  }
});

// ==================== COLUMN MAPPING TEMPLATES ====================

router.get('/mapping-templates', async (req: AuthRequest, res) => {
  try {
    const templates = await db
      .select()
      .from(columnMappingTemplates)
      .orderBy(desc(columnMappingTemplates.createdAt));
    res.json({ templates });
  } catch (err) {
    console.error('Fetch mapping templates error:', err);
    res.status(500).json({ error: 'Failed to load column mapping templates.' });
  }
});

router.post('/mapping-templates', async (req: AuthRequest, res) => {
  try {
    const { name, clientId, mapping } = req.body;
    if (!name || !mapping) {
      return res.status(400).json({ error: 'Template name and mapping are required.' });
    }
    const [created] = await db
      .insert(columnMappingTemplates)
      .values({
        name: String(name).trim(),
        clientId: clientId ? Number(clientId) : null,
        createdById: req.appUser!.id,
        mapping: mapping as ColumnMappingConfig,
      })
      .returning();

    res.status(201).json({ template: created });
  } catch (err) {
    console.error('Save mapping template error:', err);
    res.status(500).json({ error: 'Failed to save column mapping template.' });
  }
});

router.delete('/mapping-templates/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    await db.delete(columnMappingTemplates).where(eq(columnMappingTemplates.id, id));
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete template error:', err);
    res.status(500).json({ error: 'Failed to delete mapping template.' });
  }
});

// ==================== FILE UPLOAD & VALIDATION ENGINE ====================

router.get('/uploads', async (req: AuthRequest, res) => {
  try {
    const user = req.appUser!;
    const allClients = await db.select().from(clients);
    const authorizedIds = allClients
      .filter((c) => {
        if (user.role === 'super_admin') return true;
        if (user.role === 'admin') return c.assignedAdminId === user.id;
        return false;
      })
      .map((c) => c.id);

    if (authorizedIds.length === 0) return res.json({ uploads: [] });

    const rows = await db
      .select()
      .from(uploads)
      .where(inArray(uploads.clientId, authorizedIds))
      .orderBy(desc(uploads.createdAt))
      .limit(50);

    res.json({ uploads: rows });
  } catch (err) {
    console.error('List uploads error:', err);
    res.status(500).json({ error: 'Failed to load upload history.' });
  }
});

router.post(
  '/clients/:id/uploads',
  uploadMemory.single('file'),
  async (req: AuthRequest, res) => {
    try {
      const user = req.appUser!;
      if (user.role === 'client' || (user.role === 'admin' && !user.permissions.canUpload)) {
        return res.status(403).json({ error: 'You do not have upload permission.' });
      }
      const clientId = Number(req.params.id);
      const client = await verifyClientAccess(user, clientId);
      if (!client) {
        return res.status(403).json({ error: 'Forbidden or client not found.' });
      }

      let fileName = String(req.body.fileName || 'uploaded_dataset.csv');
      let fileType = String(req.body.fileType || 'csv').toLowerCase();
      let fileSize = Number(req.body.fileSize || 0);
      const financialYear = String(req.body.financialYear || client.financialYear);

      const mapping: ColumnMappingConfig =
        typeof req.body.mapping === 'string'
          ? JSON.parse(req.body.mapping)
          : req.body.mapping || {};

      let parsedRows: Array<Record<string, unknown>> =
        typeof req.body.rows === 'string' ? JSON.parse(req.body.rows) : req.body.rows || [];

      // Also support direct multipart file upload for xlsx/csv
      if (req.file && parsedRows.length === 0) {
        fileName = req.file.originalname;
        fileSize = req.file.size;
        const ext = fileName.split('.').pop()?.toLowerCase() || 'csv';
        fileType = ext === 'xlsx' || ext === 'xls' ? 'xlsx' : ext === 'pdf' ? 'pdf' : 'csv';

        if (fileType === 'xlsx') {
          const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
          const firstSheet = wb.SheetNames[0];
          parsedRows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: '' });
        } else if (fileType === 'csv') {
          const csvRes = Papa.parse<Record<string, unknown>>(
            req.file.buffer.toString('utf8'),
            { header: true, skipEmptyLines: true }
          );
          parsedRows = csvRes.data;
        }
      }

      if (!Array.isArray(parsedRows) || parsedRows.length === 0) {
        return res.status(400).json({
          error: 'No tabular rows detected in uploaded file. Please inspect preview or mapping.',
        });
      }

      if (!mapping.transactionDate) {
        return res.status(400).json({
          error: 'Transaction Date column mapping is required before importing.',
        });
      }

      const existingRows = await db
        .select({ rowHash: transactions.rowHash })
        .from(transactions)
        .where(eq(transactions.clientId, clientId));

      const existingHashes = new Set(existingRows.map((r) => r.rowHash));

      const { validTransactions, validationErrors, duplicateRows } =
        validateAndTransformRows({
          rows: parsedRows,
          mapping,
          existingHashes,
          clientId,
          financialYear,
        });

      const status =
        validTransactions.length === 0
          ? 'failed'
          : validationErrors.length > 0
          ? 'completed_with_errors'
          : 'completed';

      const [uploadRecord] = await db
        .insert(uploads)
        .values({
          clientId,
          uploadedById: user.id,
          fileName,
          fileType,
          fileSize: fileSize || JSON.stringify(parsedRows).length,
          financialYear,
          status,
          totalRows: parsedRows.length,
          validRows: validTransactions.length,
          errorRows: validationErrors.length,
          duplicateRows,
          columnMapping: mapping,
          validationErrors,
        })
        .returning();

      if (validTransactions.length > 0) {
        await db.insert(transactions).values(
          validTransactions.map((tx) => ({
            ...tx,
            uploadId: uploadRecord.id,
          }))
        );
      }

      if (validationErrors.length > 0) {
        await db.insert(notifications).values({
          userId: user.id,
          clientId,
          category: 'upload_alert',
          title: `Validation Issues in ${fileName}`,
          message: `${validationErrors.length} rows (${duplicateRows} duplicates) were quarantined for ${client.companyName}. Download the error report for details.`,
          isRead: false,
        });
      }

      await recordAuditLog({
        user,
        action: 'UPLOAD_FINANCIAL_DATASET',
        entityType: 'upload',
        entityId: uploadRecord.id,
        details: {
          clientId,
          fileName,
          totalRows: parsedRows.length,
          validRows: validTransactions.length,
          errorRows: validationErrors.length,
          duplicateRows,
        },
      });

      res.status(201).json({ upload: uploadRecord });
    } catch (err) {
      console.error('Upload processing error:', err);
      res.status(500).json({ error: 'Failed to process financial upload.' });
    }
  }
);

router.get('/uploads/:id/errors.csv', async (req: AuthRequest, res) => {
  try {
    const uploadId = Number(req.params.id);
    const [uploadRec] = await db
      .select()
      .from(uploads)
      .where(eq(uploads.id, uploadId))
      .limit(1);

    if (!uploadRec) return res.status(404).json({ error: 'Upload not found.' });

    const client = await verifyClientAccess(req.appUser!, uploadRec.clientId);
    if (!client) return res.status(403).json({ error: 'Forbidden.' });

    const csv = Papa.unparse(
      uploadRec.validationErrors.map((e) => ({
        RowNumber: e.rowNumber,
        Field: e.field,
        RejectedValue: e.value,
        ValidationReason: e.reason,
        RawData: JSON.stringify(e.rawRow),
      }))
    );

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="validation-errors-${uploadRec.id}.csv"`
    );
    res.send(csv);
  } catch (err) {
    console.error('Error export CSV failed:', err);
    res.status(500).json({ error: 'Failed to export validation errors.' });
  }
});

// Verify / unverify GST invoice row for reconciliation
router.patch('/transactions/:id/verify-gst', async (req: AuthRequest, res) => {
  try {
    const user = req.appUser!;
    if (user.role === 'client') return res.status(403).json({ error: 'Forbidden.' });

    const txId = Number(req.params.id);
    const [existing] = await db
      .select()
      .from(transactions)
      .where(eq(transactions.id, txId))
      .limit(1);

    if (!existing) return res.status(404).json({ error: 'Transaction not found.' });

    const client = await verifyClientAccess(user, existing.clientId);
    if (!client) return res.status(403).json({ error: 'Forbidden.' });

    const [updated] = await db
      .update(transactions)
      .set({ gstVerified: Boolean(req.body.gstVerified) })
      .where(eq(transactions.id, txId))
      .returning();

    res.json({ transaction: updated });
  } catch (err) {
    console.error('GST verification toggle error:', err);
    res.status(500).json({ error: 'Failed to update GST verification status.' });
  }
});

// ==================== WEEKLY & MONTHLY REPORT GENERATION ====================

router.get('/reports', async (req: AuthRequest, res) => {
  try {
    const user = req.appUser!;
    const allClients = await db.select().from(clients);
    const authorizedIds = allClients
      .filter((c) => {
        if (user.role === 'super_admin') return true;
        if (user.role === 'admin') return c.assignedAdminId === user.id;
        if (user.role === 'client') return user.assignedClientId === c.id;
        return false;
      })
      .map((c) => c.id);

    if (authorizedIds.length === 0) return res.json({ reports: [] });

    let rows = await db
      .select()
      .from(reports)
      .where(inArray(reports.clientId, authorizedIds))
      .orderBy(desc(reports.createdAt));

    if (user.role === 'client') {
      rows = rows.filter((r) => r.status === 'approved');
    }

    const clientMap = new Map(allClients.map((c) => [c.id, c]));

    res.json({
      reports: rows.map((r) => ({
        ...r,
        companyName: clientMap.get(r.clientId)?.companyName ?? 'Unknown Client',
        clientCode: clientMap.get(r.clientId)?.clientCode ?? '',
        gstin: clientMap.get(r.clientId)?.gstin ?? '',
      })),
    });
  } catch (err) {
    console.error('List reports error:', err);
    res.status(500).json({ error: 'Failed to load financial reports.' });
  }
});

router.post('/clients/:id/reports/generate', async (req: AuthRequest, res) => {
  try {
    const user = req.appUser!;
    if (
      user.role === 'client' ||
      (user.role === 'admin' && !user.permissions.canGenerateReports)
    ) {
      return res.status(403).json({ error: 'Report generation permission required.' });
    }

    const clientId = Number(req.params.id);
    const client = await verifyClientAccess(user, clientId);
    if (!client) return res.status(403).json({ error: 'Forbidden or client not found.' });

    const { reportType, financialYear, monthKey, weekStart } = req.body;
    const fy = String(financialYear || client.financialYear);

    const fyTx = await db
      .select()
      .from(transactions)
      .where(
        and(eq(transactions.clientId, clientId), eq(transactions.financialYear, fy))
      )
      .orderBy(transactions.transactionDate);

    if (fyTx.length === 0) {
      return res.status(400).json({
        error: `No validated transactions available for FY ${fy}. Upload data first.`,
      });
    }

    const createdReports: Array<typeof reports.$inferSelect> = [];

    if (reportType === 'monthly') {
      if (monthKey) {
        const targetTx = fyTx.filter((t) => t.transactionDate.startsWith(String(monthKey)));
        if (targetTx.length === 0) {
          return res.status(400).json({
            error: `No transactions found for month ${monthKey} in FY ${fy}.`,
          });
        }
        const meta = getMonthLabel(`${monthKey}-01`);
        const [y, m] = String(monthKey).split('-').map(Number);
        const prevDate = new Date(Date.UTC(y, m - 2, 1));
        const prevKey = `${prevDate.getUTCFullYear()}-${String(
          prevDate.getUTCMonth() + 1
        ).padStart(2, '0')}`;
        const prevTx = fyTx.filter((t) => t.transactionDate.startsWith(prevKey));
        const summary = computeFinancialSummary(targetTx, prevTx, 'day');

        const [rep] = await db
          .insert(reports)
          .values({
            clientId,
            generatedById: user.id,
            reportType: 'monthly',
            financialYear: fy,
            periodLabel: meta.label,
            periodStart: meta.start,
            periodEnd: meta.end,
            status: 'awaiting_review',
            summaryData: summary,
            isAutoGenerated: false,
          })
          .returning();
        createdReports.push(rep);
      } else {
        // Generate all months present in FY
        const monthMap = new Map<string, typeof fyTx>();
        for (const tx of fyTx) {
          const mk = tx.transactionDate.slice(0, 7);
          const list = monthMap.get(mk) ?? [];
          list.push(tx);
          monthMap.set(mk, list);
        }
        const sortedKeys = Array.from(monthMap.keys()).sort();
        for (let i = 0; i < sortedKeys.length; i++) {
          const mk = sortedKeys[i];
          const meta = getMonthLabel(`${mk}-01`);
          const prevTx = i > 0 ? monthMap.get(sortedKeys[i - 1])! : [];
          const summary = computeFinancialSummary(monthMap.get(mk)!, prevTx, 'day');
          const [rep] = await db
            .insert(reports)
            .values({
              clientId,
              generatedById: user.id,
              reportType: 'monthly',
              financialYear: fy,
              periodLabel: meta.label,
              periodStart: meta.start,
              periodEnd: meta.end,
              status: 'awaiting_review',
              summaryData: summary,
              isAutoGenerated: false,
            })
            .returning();
          createdReports.push(rep);
        }
      }
    } else {
      // Weekly report(s)
      const weekMap = new Map<string, { label: string; start: string; end: string; txs: typeof fyTx }>();
      for (const tx of fyTx) {
        const wk = getIsoWeekLabel(tx.transactionDate);
        const bucket = weekMap.get(wk.start) ?? { ...wk, txs: [] };
        bucket.txs.push(tx);
        weekMap.set(wk.start, bucket);
      }

      const sortedStarts = Array.from(weekMap.keys()).sort();
      const targetStarts = weekStart
        ? sortedStarts.filter((s) => s === weekStart)
        : sortedStarts;

      if (targetStarts.length === 0) {
        return res.status(400).json({ error: 'No weekly periods found for selection.' });
      }

      for (const startKey of targetStarts) {
        const idx = sortedStarts.indexOf(startKey);
        const bucket = weekMap.get(startKey)!;
        const prevTx = idx > 0 ? weekMap.get(sortedStarts[idx - 1])!.txs : [];
        const summary = computeFinancialSummary(bucket.txs, prevTx, 'day');
        const [rep] = await db
          .insert(reports)
          .values({
            clientId,
            generatedById: user.id,
            reportType: 'weekly',
            financialYear: fy,
            periodLabel: bucket.label,
            periodStart: bucket.start,
            periodEnd: bucket.end,
            status: 'awaiting_review',
            summaryData: summary,
            isAutoGenerated: false,
          })
          .returning();
        createdReports.push(rep);
      }
    }

    await recordAuditLog({
      user,
      action: 'GENERATE_FINANCIAL_REPORTS',
      entityType: 'report',
      entityId: createdReports.map((r) => r.id).join(','),
      details: { clientId, reportType, financialYear: fy, count: createdReports.length },
    });

    res.status(201).json({ reports: createdReports });
  } catch (err) {
    console.error('Report generation error:', err);
    res.status(500).json({ error: 'Failed to generate financial report.' });
  }
});

router.patch('/reports/:id/status', async (req: AuthRequest, res) => {
  try {
    const user = req.appUser!;
    if (user.role !== 'super_admin' && !user.permissions.canApproveReports) {
      return res.status(403).json({ error: 'Approval permission required.' });
    }
    const reportId = Number(req.params.id);
    const { status } = req.body;
    if (!['awaiting_review', 'approved', 'needs_revision'].includes(status)) {
      return res.status(400).json({ error: 'Invalid report status.' });
    }

    const [existing] = await db
      .select()
      .from(reports)
      .where(eq(reports.id, reportId))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Report not found.' });

    const client = await verifyClientAccess(user, existing.clientId);
    if (!client) return res.status(403).json({ error: 'Forbidden.' });

    const [updated] = await db
      .update(reports)
      .set({ status })
      .where(eq(reports.id, reportId))
      .returning();

    await recordAuditLog({
      user,
      action: 'UPDATE_REPORT_STATUS',
      entityType: 'report',
      entityId: reportId,
      details: { status },
    });

    res.json({ report: updated });
  } catch (err) {
    console.error('Report status update error:', err);
    res.status(500).json({ error: 'Failed to update report status.' });
  }
});

// ==================== CLIENT TASKS & NOTES ====================

router.post('/clients/:id/tasks', async (req: AuthRequest, res) => {
  try {
    const user = req.appUser!;
    if (user.role === 'client') return res.status(403).json({ error: 'Forbidden.' });

    const clientId = Number(req.params.id);
    const client = await verifyClientAccess(user, clientId);
    if (!client) return res.status(403).json({ error: 'Forbidden or client not found.' });

    const { itemType, title, details, dueDate, priority } = req.body;
    if (!title) return res.status(400).json({ error: 'Title is required.' });

    const [created] = await db
      .insert(clientNotesAndTasks)
      .values({
        clientId,
        createdById: user.id,
        itemType: itemType === 'note' ? 'note' : 'task',
        title: String(title).trim(),
        details: details ? String(details).trim() : null,
        dueDate: dueDate ? String(dueDate) : null,
        priority: ['low', 'medium', 'high'].includes(priority) ? priority : 'medium',
        completed: false,
      })
      .returning();

    res.status(201).json({ item: created });
  } catch (err) {
    console.error('Create task/note error:', err);
    res.status(500).json({ error: 'Failed to add client task or note.' });
  }
});

router.patch('/tasks/:taskId', async (req: AuthRequest, res) => {
  try {
    const user = req.appUser!;
    if (user.role === 'client') return res.status(403).json({ error: 'Forbidden.' });

    const taskId = Number(req.params.taskId);
    const [existing] = await db
      .select()
      .from(clientNotesAndTasks)
      .where(eq(clientNotesAndTasks.id, taskId))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Item not found.' });

    const client = await verifyClientAccess(user, existing.clientId);
    if (!client) return res.status(403).json({ error: 'Forbidden.' });

    const [updated] = await db
      .update(clientNotesAndTasks)
      .set({ completed: Boolean(req.body.completed) })
      .where(eq(clientNotesAndTasks.id, taskId))
      .returning();

    res.json({ item: updated });
  } catch (err) {
    console.error('Update task error:', err);
    res.status(500).json({ error: 'Failed to update task.' });
  }
});

router.delete('/tasks/:taskId', async (req: AuthRequest, res) => {
  try {
    const user = req.appUser!;
    if (user.role === 'client') return res.status(403).json({ error: 'Forbidden.' });

    const taskId = Number(req.params.taskId);
    const [existing] = await db
      .select()
      .from(clientNotesAndTasks)
      .where(eq(clientNotesAndTasks.id, taskId))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Item not found.' });

    const client = await verifyClientAccess(user, existing.clientId);
    if (!client) return res.status(403).json({ error: 'Forbidden.' });

    await db.delete(clientNotesAndTasks).where(eq(clientNotesAndTasks.id, taskId));
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete task error:', err);
    res.status(500).json({ error: 'Failed to delete item.' });
  }
});

// ==================== AUTOMATION, NOTIFICATIONS, AUDIT & BACKUPS ====================

router.get('/automation/jobs', async (req: AuthRequest, res) => {
  try {
    const jobs = await db
      .select()
      .from(automationJobs)
      .orderBy(desc(automationJobs.lastRunAt))
      .limit(30);
    res.json({ jobs });
  } catch (err) {
    console.error('Fetch automation jobs error:', err);
    res.status(500).json({ error: 'Failed to fetch automation history.' });
  }
});

router.post('/automation/run', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const { jobType } = req.body;
    const validTypes: AutomationJobType[] = [
      'weekly_report',
      'monthly_report',
      'missing_upload_check',
      'pending_review_reminder',
    ];
    if (!validTypes.includes(jobType)) {
      return res.status(400).json({ error: 'Invalid automation job type.' });
    }
    const job = await runAutomationJob(jobType, req.appUser!.id);
    await recordAuditLog({
      user: req.appUser,
      action: 'RUN_AUTOMATION_JOB',
      entityType: 'automation_job',
      entityId: job.id,
      details: { jobType, status: job.status, processedCount: job.processedCount },
    });
    res.json({ job });
  } catch (err) {
    console.error('Run automation job error:', err);
    res.status(500).json({ error: 'Failed to execute automation job.' });
  }
});

router.post('/notifications/:id/read', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.id, id));
    res.json({ ok: true });
  } catch (err) {
    console.error('Notification read error:', err);
    res.status(500).json({ error: 'Failed to update notification.' });
  }
});

router.post('/notifications/read-all', async (req: AuthRequest, res) => {
  try {
    await db.update(notifications).set({ isRead: true });
    res.json({ ok: true });
  } catch (err) {
    console.error('Read all notifications error:', err);
    res.status(500).json({ error: 'Failed to clear notifications.' });
  }
});

router.get('/audit-logs', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const logs = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);
    res.json({ logs });
  } catch (err) {
    console.error('Audit logs error:', err);
    res.status(500).json({ error: 'Failed to fetch audit logs.' });
  }
});

router.get('/admin/backup', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const [allClients, allTemplates, allUploads, allTx, allReports, allTasks] =
      await Promise.all([
        db.select().from(clients),
        db.select().from(columnMappingTemplates),
        db.select().from(uploads),
        db.select().from(transactions),
        db.select().from(reports),
        db.select().from(clientNotesAndTasks),
      ]);

    await recordAuditLog({
      user: req.appUser,
      action: 'EXPORT_DATABASE_BACKUP',
      entityType: 'system',
      details: {
        clientsCount: allClients.length,
        transactionsCount: allTx.length,
        reportsCount: allReports.length,
      },
    });

    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="taxpro-backup-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.json({
      exportedAt: new Date().toISOString(),
      exportedBy: req.appUser!.email,
      data: {
        clients: allClients.map((c) => ({
          ...c,
          pan: maskPanNumber(c.pan, false),
        })),
        columnMappingTemplates: allTemplates,
        uploads: allUploads,
        transactions: allTx,
        reports: allReports,
        clientNotesAndTasks: allTasks,
      },
    });
  } catch (err) {
    console.error('Backup export error:', err);
    res.status(500).json({ error: 'Failed to generate database backup.' });
  }
});

router.post('/admin/seed-sample', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const result = await seedSamplePracticeData(req.appUser!.id);
    if (!result.alreadySeeded) {
      await recordAuditLog({
        user: req.appUser,
        action: 'SEED_SAMPLE_PRACTICE_DATA',
        entityType: 'system',
        details: result,
      });
    }
    res.json(result);
  } catch (err) {
    console.error('Seed sample data error:', err);
    res.status(500).json({ error: 'Failed to load sample practice data.' });
  }
});

export default router;
