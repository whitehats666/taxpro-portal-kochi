import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  clients,
  clientNotesAndTasks,
  columnMappingTemplates,
  notifications,
  reports,
  transactions,
  uploads,
  users,
} from '../db/schema.ts';
import {
  computeFinancialSummary,
  getIsoWeekLabel,
  getMonthLabel,
} from './financialEngine.ts';

export async function seedSamplePracticeData(superAdminId: number) {
  const existingClients = await db.select().from(clients).limit(1);
  if (existingClients.length > 0) {
    return { alreadySeeded: true, message: 'Clients already exist in the database.' };
  }

  // Create a sample CA Associate / Admin account
  const [associateAdmin] = await db
    .insert(users)
    .values({
      email: 'priya.sharma@taxpro-firm.in',
      fullName: 'CA Priya Sharma',
      role: 'admin',
      status: 'active',
      permissions: {
        canViewPan: true,
        canUpload: true,
        canGenerateReports: true,
        canApproveReports: false,
        canExportConsolidated: false,
      },
      mfaEnabled: true,
    })
    .onConflictDoUpdate({
      target: users.email,
      set: { status: 'active' },
    })
    .returning();

  const [secondAdmin] = await db
    .insert(users)
    .values({
      email: 'rohan.mehta@taxpro-firm.in',
      fullName: 'Rohan Mehta (Tax Analyst)',
      role: 'admin',
      status: 'active',
      permissions: {
        canViewPan: false,
        canUpload: true,
        canGenerateReports: true,
        canApproveReports: false,
        canExportConsolidated: false,
      },
      mfaEnabled: false,
    })
    .onConflictDoUpdate({
      target: users.email,
      set: { status: 'active' },
    })
    .returning();

  const insertedClients = await db
    .insert(clients)
    .values([
      {
        clientCode: 'TXP-2627-0001',
        companyName: 'Bharat Precision Gears Pvt Ltd',
        ownerName: 'Vikramaditya Deshmukh',
        gstin: '27AAACB4812K1Z5',
        pan: 'AAACB4812K',
        contactNumber: '+91 98204 51290',
        email: 'accounts@bharatgears.in',
        businessType: 'Private Limited',
        businessCategory: 'Manufacturing',
        financialYear: '2026-27',
        assignedAdminId: superAdminId,
        registrationDate: '2024-04-12',
        status: 'active',
      },
      {
        clientCode: 'TXP-2627-0002',
        companyName: 'Veda MedTech Diagnostics LLP',
        ownerName: 'Dr. Ananya Kulkarni',
        gstin: '29AABFV9102M1Z2',
        pan: 'AABFV9102M',
        contactNumber: '+91 99001 77823',
        email: 'finance@vedamedtech.co.in',
        businessType: 'LLP',
        businessCategory: 'Healthcare',
        financialYear: '2026-27',
        assignedAdminId: associateAdmin.id,
        registrationDate: '2025-01-18',
        status: 'active',
      },
      {
        clientCode: 'TXP-2627-0003',
        companyName: 'Kaveri Agro Exports',
        ownerName: 'Suresh Narayanan',
        gstin: '33AAEFK7391P1Z8',
        pan: 'AAEFK7391P',
        contactNumber: '+91 94431 20884',
        email: 'gst@kaveriexports.com',
        businessType: 'Partnership',
        businessCategory: 'Wholesale & Exports',
        financialYear: '2026-27',
        assignedAdminId: secondAdmin.id,
        registrationDate: '2023-07-04',
        status: 'active',
      },
      {
        clientCode: 'TXP-2526-0004',
        companyName: 'Narmada Cloud Solutions Pvt Ltd',
        ownerName: 'Siddharth Joshi',
        gstin: '24AADCN3018R1Z9',
        pan: 'AADCN3018R',
        contactNumber: '+91 97250 11904',
        email: 'billing@narmadacloud.io',
        businessType: 'Private Limited',
        businessCategory: 'IT & Software',
        financialYear: '2026-27',
        assignedAdminId: superAdminId,
        registrationDate: '2024-09-22',
        status: 'inactive',
      },
    ])
    .returning();

  // Mapping Templates
  await db.insert(columnMappingTemplates).values([
    {
      name: 'Standard TallyPrime GST Register',
      clientId: null,
      createdById: superAdminId,
      mapping: {
        transactionDate: 'Date',
        invoiceNumber: 'Vch No.',
        partyName: 'Particulars',
        category: 'Ledger Group',
        salesAmount: 'Sales',
        purchaseAmount: 'Purchase',
        expenseAmount: 'Expenses',
        gstAmount: 'GST Amount',
        taxableValue: 'Taxable Value',
      },
    },
    {
      name: 'Zoho Books Multi-Column Export',
      clientId: null,
      createdById: superAdminId,
      mapping: {
        transactionDate: 'Transaction Date',
        invoiceNumber: 'Invoice Number',
        partyName: 'Customer/Vendor',
        description: 'Notes',
        category: 'Account',
        salesAmount: 'Sales Amount',
        purchaseAmount: 'Purchase Amount',
        expenseAmount: 'Expense Amount',
        incomeAmount: 'Other Income',
        gstAmount: 'GST',
      },
    },
  ]);

  // Seed transactions across Oct & Nov 2026 + FY 2025-26 historical records for client 1 & 2
  const primaryClient = insertedClients[0];
  const secondaryClient = insertedClients[1];

  const [upload1] = await db
    .insert(uploads)
    .values({
      clientId: primaryClient.id,
      uploadedById: superAdminId,
      fileName: 'BharatGears_Oct_Nov_2026_Ledger.xlsx',
      fileType: 'xlsx',
      fileSize: 48210,
      financialYear: '2026-27',
      status: 'completed',
      totalRows: 18,
      validRows: 18,
      errorRows: 0,
      duplicateRows: 0,
      columnMapping: {
        transactionDate: 'Transaction Date',
        invoiceNumber: 'Invoice Number',
        salesAmount: 'Sales Amount',
        purchaseAmount: 'Purchase Amount',
        expenseAmount: 'Expense Amount',
        gstAmount: 'GST Amount',
      },
      validationErrors: [],
    })
    .returning();

  const [uploadHist] = await db
    .insert(uploads)
    .values({
      clientId: primaryClient.id,
      uploadedById: superAdminId,
      fileName: 'BharatGears_FY2025_26_Annual_Summary.csv',
      fileType: 'csv',
      fileSize: 19400,
      financialYear: '2025-26',
      status: 'completed',
      totalRows: 4,
      validRows: 4,
      errorRows: 0,
      duplicateRows: 0,
      columnMapping: {
        transactionDate: 'Date',
        invoiceNumber: 'Invoice No',
        salesAmount: 'Sales',
        purchaseAmount: 'Purchase',
        expenseAmount: 'Expenses',
        gstAmount: 'GST',
      },
      validationErrors: [],
    })
    .returning();

  const sampleTxRows = [
    // Oct 2026
    { date: '2026-10-03', inv: 'BG/26-27/401', party: 'Tata AutoComp Systems', cat: 'OEM Sales', type: 'sale', sales: 425000, purch: 0, exp: 0, inc: 0, gst: 76500, dir: 'output', ver: true },
    { date: '2026-10-06', inv: 'PUR/1092', party: 'Jindal Alloy Steels', cat: 'Raw Material', type: 'purchase', sales: 0, purch: 210000, exp: 0, inc: 0, gst: 37800, dir: 'input', ver: true },
    { date: '2026-10-10', inv: 'EXP/881', party: 'MSEDCL Industrial Power', cat: 'Factory Utilities', type: 'expense', sales: 0, purch: 0, exp: 48500, inc: 0, gst: 8730, dir: 'input', ver: false },
    { date: '2026-10-14', inv: 'BG/26-27/409', party: 'Mahindra Gear Assemblies', cat: 'OEM Sales', type: 'sale', sales: 380000, purch: 0, exp: 0, inc: 0, gst: 68400, dir: 'output', ver: true },
    { date: '2026-10-19', inv: 'PUR/1108', party: 'SKF Bearings India', cat: 'Components', type: 'purchase', sales: 0, purch: 115000, exp: 0, inc: 0, gst: 20700, dir: 'input', ver: true },
    { date: '2026-10-24', inv: 'BG/26-27/418', party: 'Bosch Chassis Pune', cat: 'Export / OEM', type: 'sale', sales: 295000, purch: 0, exp: 0, inc: 0, gst: 53100, dir: 'output', ver: false },
    { date: '2026-10-28', inv: 'EXP/904', party: 'BlueDart Freight', cat: 'Logistics & Freight', type: 'expense', sales: 0, purch: 0, exp: 32000, inc: 0, gst: 5760, dir: 'input', ver: false },
    // Nov 2026 (multiple weeks)
    { date: '2026-11-02', inv: 'BG/26-27/425', party: 'Tata AutoComp Systems', cat: 'OEM Sales', type: 'sale', sales: 510000, purch: 0, exp: 0, inc: 0, gst: 91800, dir: 'output', ver: true },
    { date: '2026-11-04', inv: 'PUR/1129', party: 'Jindal Alloy Steels', cat: 'Raw Material', type: 'purchase', sales: 0, purch: 245000, exp: 0, inc: 0, gst: 44100, dir: 'input', ver: true },
    { date: '2026-11-07', inv: 'EXP/921', party: 'Pune CNC Maintenance', cat: 'Plant Maintenance', type: 'expense', sales: 0, purch: 0, exp: 39000, inc: 0, gst: 7020, dir: 'input', ver: false },
    { date: '2026-11-10', inv: 'BG/26-27/432', party: 'Kirloskar Oil Engines', cat: 'OEM Sales', type: 'sale', sales: 465000, purch: 0, exp: 0, inc: 0, gst: 83700, dir: 'output', ver: true },
    { date: '2026-11-12', inv: 'INC/041', party: 'Scrap Metal Realisation', cat: 'Other Operating Income', type: 'income', sales: 0, purch: 0, exp: 0, inc: 28000, gst: 5040, dir: 'output', ver: false },
    { date: '2026-11-14', inv: 'PUR/1144', party: 'Bharat Forge Castings', cat: 'Raw Material', type: 'purchase', sales: 0, purch: 192000, exp: 0, inc: 0, gst: 34560, dir: 'input', ver: true },
    { date: '2026-11-18', inv: 'BG/26-27/441', party: 'Ashok Leyland Chennai', cat: 'OEM Sales', type: 'sale', sales: 590000, purch: 0, exp: 0, inc: 0, gst: 106200, dir: 'output', ver: true },
    { date: '2026-11-20', inv: 'EXP/950', party: 'MSEDCL Industrial Power', cat: 'Factory Utilities', type: 'expense', sales: 0, purch: 0, exp: 52000, inc: 0, gst: 9360, dir: 'input', ver: false },
    { date: '2026-11-23', inv: 'BG/26-27/449', party: 'Eicher Motors Dewas', cat: 'OEM Sales', type: 'sale', sales: 340000, purch: 0, exp: 0, inc: 0, gst: 61200, dir: 'output', ver: false },
    { date: '2026-11-25', inv: 'PUR/1160', party: 'SKF Bearings India', cat: 'Components', type: 'purchase', sales: 0, purch: 138000, exp: 0, inc: 0, gst: 24840, dir: 'input', ver: true },
    { date: '2026-11-26', inv: 'EXP/968', party: 'Staff Welfare & Payroll Outsourcing', cat: 'Admin & Payroll', type: 'expense', sales: 0, purch: 0, exp: 64000, inc: 0, gst: 11520, dir: 'input', ver: false },
  ];

  await db.insert(transactions).values(
    sampleTxRows.map((r) => ({
      clientId: primaryClient.id,
      uploadId: upload1.id,
      financialYear: '2026-27',
      transactionDate: r.date,
      invoiceNumber: r.inv,
      partyName: r.party,
      description: `${r.cat} — ${r.party}`,
      category: r.cat,
      transactionType: r.type,
      salesAmount: r.sales.toFixed(2),
      purchaseAmount: r.purch.toFixed(2),
      expenseAmount: r.exp.toFixed(2),
      incomeAmount: r.inc.toFixed(2),
      gstAmount: r.gst.toFixed(2),
      taxableValue: (r.sales || r.purch || r.exp || r.inc).toFixed(2),
      gstDirection: r.dir,
      gstVerified: r.ver,
      rowHash: crypto
        .createHash('sha256')
        .update(`${primaryClient.id}|${r.date}|${r.inv}|${r.sales}|${r.purch}`)
        .digest('hex'),
    }))
  );

  // Historical FY 2025-26 records
  await db.insert(transactions).values([
    {
      clientId: primaryClient.id,
      uploadId: uploadHist.id,
      financialYear: '2025-26',
      transactionDate: '2026-01-15',
      invoiceNumber: 'BG/25-26/880',
      partyName: 'Tata AutoComp Systems',
      description: 'Q4 FY25-26 Consolidated OEM Supply',
      category: 'OEM Sales',
      transactionType: 'sale',
      salesAmount: '1480000.00',
      purchaseAmount: '0.00',
      expenseAmount: '0.00',
      incomeAmount: '0.00',
      gstAmount: '266400.00',
      taxableValue: '1480000.00',
      gstDirection: 'output',
      gstVerified: true,
      rowHash: crypto.createHash('sha256').update('hist-1').digest('hex'),
    },
    {
      clientId: primaryClient.id,
      uploadId: uploadHist.id,
      financialYear: '2025-26',
      transactionDate: '2026-02-10',
      invoiceNumber: 'PUR/25-26/412',
      partyName: 'Jindal Alloy Steels',
      description: 'Q4 Alloy Bar Stock',
      category: 'Raw Material',
      transactionType: 'purchase',
      salesAmount: '0.00',
      purchaseAmount: '820000.00',
      expenseAmount: '0.00',
      incomeAmount: '0.00',
      gstAmount: '147600.00',
      taxableValue: '820000.00',
      gstDirection: 'input',
      gstVerified: true,
      rowHash: crypto.createHash('sha256').update('hist-2').digest('hex'),
    },
    {
      clientId: primaryClient.id,
      uploadId: uploadHist.id,
      financialYear: '2025-26',
      transactionDate: '2026-03-18',
      invoiceNumber: 'EXP/25-26/199',
      partyName: 'Factory Operations & Utilities',
      description: 'Annual Maintenance & Power',
      category: 'Factory Utilities',
      transactionType: 'expense',
      salesAmount: '0.00',
      purchaseAmount: '0.00',
      expenseAmount: '195000.00',
      incomeAmount: '0.00',
      gstAmount: '35100.00',
      taxableValue: '195000.00',
      gstDirection: 'input',
      gstVerified: true,
      rowHash: crypto.createHash('sha256').update('hist-3').digest('hex'),
    },
  ]);

  // Seed transactions for secondary client (Veda MedTech)
  const [upload2] = await db
    .insert(uploads)
    .values({
      clientId: secondaryClient.id,
      uploadedById: associateAdmin.id,
      fileName: 'VedaMedTech_Nov2026_Billing.csv',
      fileType: 'csv',
      fileSize: 15200,
      financialYear: '2026-27',
      status: 'completed_with_errors',
      totalRows: 6,
      validRows: 5,
      errorRows: 1,
      duplicateRows: 0,
      columnMapping: {
        transactionDate: 'Date',
        invoiceNumber: 'Invoice No',
        salesAmount: 'Sales',
        purchaseAmount: 'Purchase',
        expenseAmount: 'Expenses',
        gstAmount: 'GST',
      },
      validationErrors: [
        {
          rowNumber: 6,
          field: 'Date',
          value: '31/02/2026',
          reason: 'Missing or invalid transaction date (expected YYYY-MM-DD or DD/MM/YYYY)',
          rawRow: { Date: '31/02/2026', 'Invoice No': 'VM/1109', Sales: '42000' },
        },
      ],
    })
    .returning();

  await db.insert(transactions).values([
    {
      clientId: secondaryClient.id,
      uploadId: upload2.id,
      financialYear: '2026-27',
      transactionDate: '2026-11-03',
      invoiceNumber: 'VM/26-27/101',
      partyName: 'Manipal Hospitals Group',
      description: 'Diagnostic Reagent Kits',
      category: 'Medical Supplies',
      transactionType: 'sale',
      salesAmount: '310000.00',
      purchaseAmount: '0.00',
      expenseAmount: '0.00',
      incomeAmount: '0.00',
      gstAmount: '37200.00',
      taxableValue: '310000.00',
      gstDirection: 'output',
      gstVerified: true,
      rowHash: crypto.createHash('sha256').update('vm-1').digest('hex'),
    },
    {
      clientId: secondaryClient.id,
      uploadId: upload2.id,
      financialYear: '2026-27',
      transactionDate: '2026-11-11',
      invoiceNumber: 'VM-PUR/402',
      partyName: 'Siemens Healthineers India',
      description: 'Lab Calibration Sensors',
      category: 'Equipment Purchase',
      transactionType: 'purchase',
      salesAmount: '0.00',
      purchaseAmount: '145000.00',
      expenseAmount: '0.00',
      incomeAmount: '0.00',
      gstAmount: '26100.00',
      taxableValue: '145000.00',
      gstDirection: 'input',
      gstVerified: true,
      rowHash: crypto.createHash('sha256').update('vm-2').digest('hex'),
    },
    {
      clientId: secondaryClient.id,
      uploadId: upload2.id,
      financialYear: '2026-27',
      transactionDate: '2026-11-19',
      invoiceNumber: 'VM/26-27/114',
      partyName: 'Apollo Diagnostics Network',
      description: 'Analyzer Lease & Consumables',
      category: 'Medical Supplies',
      transactionType: 'sale',
      salesAmount: '275000.00',
      purchaseAmount: '0.00',
      expenseAmount: '0.00',
      incomeAmount: '0.00',
      gstAmount: '33000.00',
      taxableValue: '275000.00',
      gstDirection: 'output',
      gstVerified: false,
      rowHash: crypto.createHash('sha256').update('vm-3').digest('hex'),
    },
  ]);

  // Generate real monthly & weekly reports from the inserted transactions for Client 1
  const allPrimaryTx = await db
    .select()
    .from(transactions)
    .where(eq(transactions.clientId, primaryClient.id));

  const octTx = allPrimaryTx.filter((t) => t.transactionDate.startsWith('2026-10'));
  const novTx = allPrimaryTx.filter((t) => t.transactionDate.startsWith('2026-11'));

  const octMeta = getMonthLabel('2026-10-01');
  const novMeta = getMonthLabel('2026-11-01');

  await db.insert(reports).values([
    {
      clientId: primaryClient.id,
      generatedById: superAdminId,
      reportType: 'monthly',
      financialYear: '2026-27',
      periodLabel: octMeta.label,
      periodStart: octMeta.start,
      periodEnd: octMeta.end,
      status: 'approved',
      summaryData: computeFinancialSummary(octTx, [], 'day'),
      isAutoGenerated: true,
    },
    {
      clientId: primaryClient.id,
      generatedById: superAdminId,
      reportType: 'monthly',
      financialYear: '2026-27',
      periodLabel: novMeta.label,
      periodStart: novMeta.start,
      periodEnd: novMeta.end,
      status: 'awaiting_review',
      summaryData: computeFinancialSummary(novTx, octTx, 'day'),
      isAutoGenerated: true,
    },
  ]);

  // Generate weekly reports for Nov 2026
  const weekBuckets = new Map<string, { start: string; end: string; txs: typeof novTx }>();
  for (const tx of novTx) {
    const wk = getIsoWeekLabel(tx.transactionDate);
    const entry = weekBuckets.get(wk.label) ?? { start: wk.start, end: wk.end, txs: [] };
    entry.txs.push(tx);
    weekBuckets.set(wk.label, entry);
  }
  const sortedWeeks = Array.from(weekBuckets.entries()).sort((a, b) =>
    a[1].start.localeCompare(b[1].start)
  );
  for (let i = 0; i < sortedWeeks.length; i++) {
    const [label, bucket] = sortedWeeks[i];
    const prevTxs = i > 0 ? sortedWeeks[i - 1][1].txs : [];
    await db.insert(reports).values({
      clientId: primaryClient.id,
      generatedById: superAdminId,
      reportType: 'weekly',
      financialYear: '2026-27',
      periodLabel: label,
      periodStart: bucket.start,
      periodEnd: bucket.end,
      status: i === sortedWeeks.length - 1 ? 'awaiting_review' : 'approved',
      summaryData: computeFinancialSummary(bucket.txs, prevTxs, 'day'),
      isAutoGenerated: true,
    });
  }

  // Tasks & Notes
  await db.insert(clientNotesAndTasks).values([
    {
      clientId: primaryClient.id,
      createdById: superAdminId,
      itemType: 'task',
      title: 'Reconcile GSTR-2B ITC for November 2026',
      details: 'Verify MSEDCL and BlueDart GST invoices before finalizing monthly summary.',
      dueDate: '2026-12-10',
      priority: 'high',
      completed: false,
    },
    {
      clientId: primaryClient.id,
      createdById: superAdminId,
      itemType: 'note',
      title: 'FY 2026-27 Capital Equipment Depreciation Schedule',
      details: 'Client added 2 CNC milling units in Q2; ensure WDV depreciation note is attached to annual audit file.',
      priority: 'medium',
      completed: false,
    },
    {
      clientId: secondaryClient.id,
      createdById: associateAdmin.id,
      itemType: 'task',
      title: 'Request corrected CSV row for invalid date 31/02/2026',
      details: 'Invoice VM/1109 rejected by validation engine; follow up with Dr. Ananya accounts desk.',
      dueDate: '2026-12-02',
      priority: 'high',
      completed: false,
    },
  ]);

  // Notifications
  await db.insert(notifications).values([
    {
      userId: null,
      clientId: insertedClients[2].id,
      category: 'missing_upload',
      title: 'Missing November 2026 Upload',
      message: 'Kaveri Agro Exports has no financial dataset uploaded for November 2026.',
      isRead: false,
    },
    {
      userId: null,
      clientId: primaryClient.id,
      category: 'pending_report',
      title: 'Monthly Report Awaiting Review',
      message: 'November 2026 Monthly Financial Report for Bharat Precision Gears Pvt Ltd is awaiting partner sign-off.',
      isRead: false,
    },
    {
      userId: null,
      clientId: secondaryClient.id,
      category: 'upload_alert',
      title: 'Upload Validation Flagged 1 Row',
      message: 'VedaMedTech_Nov2026_Billing.csv completed with 1 quarantined date error.',
      isRead: false,
    },
  ]);

  return {
    alreadySeeded: false,
    clientsCreated: insertedClients.length,
    message: 'Sample Indian consultancy portfolio loaded successfully.',
  };
}
