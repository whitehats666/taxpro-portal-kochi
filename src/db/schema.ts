import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface AdminPermissions {
  canViewPan: boolean;
  canUpload: boolean;
  canGenerateReports: boolean;
  canApproveReports: boolean;
  canExportConsolidated: boolean;
}

export interface ValidationErrorRecord {
  rowNumber: number;
  field: string;
  value: string;
  reason: string;
  rawRow: Record<string, unknown>;
}

export interface ColumnMappingConfig {
  transactionDate?: string;
  invoiceNumber?: string;
  partyName?: string;
  description?: string;
  category?: string;
  transactionType?: string;
  salesAmount?: string;
  purchaseAmount?: string;
  expenseAmount?: string;
  incomeAmount?: string;
  gstAmount?: string;
  taxableValue?: string;
  gstDirection?: string;
}

export interface ReportSummaryPayload {
  totalSales: number;
  totalPurchases: number;
  totalExpenses: number;
  totalIncome: number;
  hasIncomeData: boolean;
  hasCostData: boolean;
  netProfitLoss: number | null;
  profitCalculable: boolean;
  profitabilityNote: string;
  outwardSupplies: number;
  inwardSupplies: number;
  outputGst: number;
  inputTaxCredit: number;
  netGstLiability: number;
  verifiedGstLiability: number;
  unverifiedGstEstimate: number;
  transactionCount: number;
  avgTransactionValue: number;
  growthPct: number | null;
  previousPeriodSales: number;
  previousPeriodExpenses: number;
  expenseBreakdown: Array<{ category: string; amount: number }>;
  dailyOrWeeklySeries: Array<{
    label: string;
    sales: number;
    purchases: number;
    expenses: number;
    gst: number;
  }>;
  observations: string[];
  limitations: string[];
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').unique(),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  role: text('role').notNull().default('admin'), // 'super_admin' | 'admin' | 'client'
  status: text('status').notNull().default('active'), // 'active' | 'inactive'
  permissions: jsonb('permissions').$type<AdminPermissions>().notNull().default({
    canViewPan: false,
    canUpload: true,
    canGenerateReports: true,
    canApproveReports: false,
    canExportConsolidated: false,
  }),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  assignedClientId: integer('assigned_client_id'),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const clients = pgTable('clients', {
  id: serial('id').primaryKey(),
  clientCode: text('client_code').notNull().unique(),
  companyName: text('company_name').notNull(),
  ownerName: text('owner_name').notNull(),
  gstin: text('gstin').notNull(),
  pan: text('pan').notNull(),
  contactNumber: text('contact_number').notNull(),
  email: text('email').notNull(),
  businessType: text('business_type').notNull(),
  businessCategory: text('business_category').notNull(),
  financialYear: text('financial_year').notNull().default('2026-27'),
  assignedAdminId: integer('assigned_admin_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  registrationDate: text('registration_date').notNull(),
  status: text('status').notNull().default('active'), // 'active' | 'inactive'
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const columnMappingTemplates = pgTable('column_mapping_templates', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  clientId: integer('client_id').references(() => clients.id, {
    onDelete: 'cascade',
  }),
  createdById: integer('created_by_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  mapping: jsonb('mapping').$type<ColumnMappingConfig>().notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const uploads = pgTable('uploads', {
  id: serial('id').primaryKey(),
  clientId: integer('client_id')
    .references(() => clients.id, { onDelete: 'cascade' })
    .notNull(),
  uploadedById: integer('uploaded_by_id')
    .references(() => users.id, { onDelete: 'set null' })
    .notNull(),
  fileName: text('file_name').notNull(),
  fileType: text('file_type').notNull(), // 'xlsx' | 'csv' | 'pdf'
  fileSize: integer('file_size').notNull(),
  financialYear: text('financial_year').notNull(),
  status: text('status').notNull().default('processing'), // 'processing' | 'completed' | 'completed_with_errors' | 'failed'
  totalRows: integer('total_rows').notNull().default(0),
  validRows: integer('valid_rows').notNull().default(0),
  errorRows: integer('error_rows').notNull().default(0),
  duplicateRows: integer('duplicate_rows').notNull().default(0),
  columnMapping: jsonb('column_mapping').$type<ColumnMappingConfig>().notNull(),
  validationErrors: jsonb('validation_errors')
    .$type<ValidationErrorRecord[]>()
    .notNull()
    .default([]),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const transactions = pgTable('transactions', {
  id: serial('id').primaryKey(),
  clientId: integer('client_id')
    .references(() => clients.id, { onDelete: 'cascade' })
    .notNull(),
  uploadId: integer('upload_id')
    .references(() => uploads.id, { onDelete: 'cascade' })
    .notNull(),
  financialYear: text('financial_year').notNull(),
  transactionDate: text('transaction_date').notNull(), // YYYY-MM-DD
  invoiceNumber: text('invoice_number'),
  partyName: text('party_name'),
  description: text('description'),
  category: text('category'),
  transactionType: text('transaction_type').notNull(), // 'sale' | 'purchase' | 'expense' | 'income' | 'mixed'
  salesAmount: numeric('sales_amount', { precision: 14, scale: 2 })
    .notNull()
    .default('0'),
  purchaseAmount: numeric('purchase_amount', { precision: 14, scale: 2 })
    .notNull()
    .default('0'),
  expenseAmount: numeric('expense_amount', { precision: 14, scale: 2 })
    .notNull()
    .default('0'),
  incomeAmount: numeric('income_amount', { precision: 14, scale: 2 })
    .notNull()
    .default('0'),
  gstAmount: numeric('gst_amount', { precision: 14, scale: 2 })
    .notNull()
    .default('0'),
  taxableValue: numeric('taxable_value', { precision: 14, scale: 2 })
    .notNull()
    .default('0'),
  gstDirection: text('gst_direction').notNull().default('none'), // 'output' | 'input' | 'none'
  gstVerified: boolean('gst_verified').notNull().default(false),
  rowHash: text('row_hash').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const reports = pgTable('reports', {
  id: serial('id').primaryKey(),
  clientId: integer('client_id')
    .references(() => clients.id, { onDelete: 'cascade' })
    .notNull(),
  generatedById: integer('generated_by_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  reportType: text('report_type').notNull(), // 'weekly' | 'monthly'
  financialYear: text('financial_year').notNull(),
  periodLabel: text('period_label').notNull(),
  periodStart: text('period_start').notNull(),
  periodEnd: text('period_end').notNull(),
  status: text('status').notNull().default('awaiting_review'), // 'awaiting_review' | 'approved' | 'needs_revision'
  summaryData: jsonb('summary_data').$type<ReportSummaryPayload>().notNull(),
  isAutoGenerated: boolean('is_auto_generated').notNull().default(false),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const clientNotesAndTasks = pgTable('client_notes_and_tasks', {
  id: serial('id').primaryKey(),
  clientId: integer('client_id')
    .references(() => clients.id, { onDelete: 'cascade' })
    .notNull(),
  createdById: integer('created_by_id')
    .references(() => users.id, { onDelete: 'set null' })
    .notNull(),
  itemType: text('item_type').notNull(), // 'task' | 'note'
  title: text('title').notNull(),
  details: text('details'),
  dueDate: text('due_date'),
  priority: text('priority').notNull().default('medium'), // 'low' | 'medium' | 'high'
  completed: boolean('completed').notNull().default(false),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const automationJobs = pgTable('automation_jobs', {
  id: serial('id').primaryKey(),
  jobType: text('job_type').notNull(), // 'weekly_report' | 'monthly_report' | 'missing_upload_check' | 'pending_review_reminder'
  status: text('status').notNull(), // 'completed' | 'failed' | 'running'
  lastRunAt: timestamp('last_run_at').notNull().defaultNow(),
  nextRunAt: timestamp('next_run_at'),
  processedCount: integer('processed_count').notNull().default(0),
  errorMessage: text('error_message'),
  details: jsonb('details').$type<Record<string, unknown>>(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
  clientId: integer('client_id').references(() => clients.id, {
    onDelete: 'cascade',
  }),
  category: text('category').notNull(), // 'missing_upload' | 'pending_report' | 'job_failure' | 'upload_alert'
  title: text('title').notNull(),
  message: text('message').notNull(),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  userEmail: text('user_email'),
  userRole: text('user_role'),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id'),
  details: jsonb('details').$type<Record<string, unknown>>(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const usersRelations = relations(users, ({ many }) => ({
  assignedClients: many(clients),
  uploads: many(uploads),
}));

export const clientsRelations = relations(clients, ({ one, many }) => ({
  assignedAdmin: one(users, {
    fields: [clients.assignedAdminId],
    references: [users.id],
  }),
  uploads: many(uploads),
  transactions: many(transactions),
  reports: many(reports),
  tasksAndNotes: many(clientNotesAndTasks),
}));
