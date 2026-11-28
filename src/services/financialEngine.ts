import crypto from 'node:crypto';
import type {
  ColumnMappingConfig,
  ReportSummaryPayload,
  ValidationErrorRecord,
} from '../db/schema.ts';

export interface ParsedTransactionInput {
  clientId: number;
  financialYear: string;
  transactionDate: string;
  invoiceNumber: string | null;
  partyName: string | null;
  description: string | null;
  category: string | null;
  transactionType: string;
  salesAmount: string;
  purchaseAmount: string;
  expenseAmount: string;
  incomeAmount: string;
  gstAmount: string;
  taxableValue: string;
  gstDirection: string;
  gstVerified: boolean;
  rowHash: string;
}

export function normalizeDate(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;

  // Excel serial number (days since 1899-12-30)
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 80000) {
    const utcDays = Math.floor(raw - 25569);
    const date = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString().slice(0, 10);
    }
  }

  const str = String(raw).trim();
  if (!str) return null;

  // YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    if (
      dt.getUTCFullYear() === Number(y) &&
      dt.getUTCMonth() === Number(m) - 1 &&
      dt.getUTCDate() === Number(d)
    ) {
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
    return null;
  }

  // DD-MM-YYYY or DD/MM/YYYY (standard Indian format)
  const inMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (inMatch) {
    const [, d, m, y] = inMatch;
    const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    if (
      dt.getUTCFullYear() === Number(y) &&
      dt.getUTCMonth() === Number(m) - 1 &&
      dt.getUTCDate() === Number(d)
    ) {
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
    return null;
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 2000 && parsed.getFullYear() <= 2100) {
    return parsed.toISOString().slice(0, 10);
  }

  return null;
}

export function parseNumericAmount(raw: unknown): { value: number; valid: boolean } {
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return { value: 0, valid: true };
  }
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? { value: raw, valid: true } : { value: 0, valid: false };
  }
  const cleaned = String(raw)
    .replace(/[₹,\s]/g, '')
    .trim();
  if (cleaned === '' || cleaned === '-') return { value: 0, valid: true };
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return { value: 0, valid: false };
  return { value: num, valid: true };
}

export function inferFinancialYearFromDate(dateStr: string): string {
  const [yStr, mStr] = dateStr.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (m >= 4) {
    return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  }
  return `${y - 1}-${String(y % 100).padStart(2, '0')}`;
}

export function getIsoWeekLabel(dateStr: string): {
  label: string;
  start: string;
  end: string;
} {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay() || 7;
  const monday = new Date(dt);
  monday.setUTCDate(dt.getUTCDate() - day + 1);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);

  const thursday = new Date(monday);
  thursday.setUTCDate(monday.getUTCDate() + 3);
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);

  const start = monday.toISOString().slice(0, 10);
  const end = sunday.toISOString().slice(0, 10);
  return {
    label: `${thursday.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')} (${start.slice(5)} to ${end.slice(5)})`,
    start,
    end,
  };
}

export function getMonthLabel(dateStr: string): {
  label: string;
  monthKey: string;
  start: string;
  end: string;
} {
  const [y, m] = dateStr.split('-').map(Number);
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    label: `${monthNames[m - 1]} ${y}`,
    monthKey: `${y}-${String(m).padStart(2, '0')}`,
    start: `${y}-${String(m).padStart(2, '0')}-01`,
    end: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function validateAndTransformRows(params: {
  rows: Array<Record<string, unknown>>;
  mapping: ColumnMappingConfig;
  existingHashes: Set<string>;
  clientId: number;
  financialYear: string;
}): {
  validTransactions: ParsedTransactionInput[];
  validationErrors: ValidationErrorRecord[];
  duplicateRows: number;
} {
  const { rows, mapping, existingHashes, clientId, financialYear } = params;
  const validTransactions: ParsedTransactionInput[] = [];
  const validationErrors: ValidationErrorRecord[] = [];
  const seenInBatch = new Set<string>();
  let duplicateRows = 0;

  rows.forEach((rawRow, idx) => {
    const rowNumber = idx + 2; // 1-indexed header + row
    const dateRaw = mapping.transactionDate ? rawRow[mapping.transactionDate] : undefined;
    const normalizedDate = normalizeDate(dateRaw);

    if (!normalizedDate) {
      validationErrors.push({
        rowNumber,
        field: mapping.transactionDate || 'Transaction Date',
        value: String(dateRaw ?? ''),
        reason: 'Missing or invalid transaction date (expected YYYY-MM-DD or DD/MM/YYYY)',
        rawRow,
      });
      return;
    }

    const salesRes = mapping.salesAmount
      ? parseNumericAmount(rawRow[mapping.salesAmount])
      : { value: 0, valid: true };
    const purchaseRes = mapping.purchaseAmount
      ? parseNumericAmount(rawRow[mapping.purchaseAmount])
      : { value: 0, valid: true };
    const expenseRes = mapping.expenseAmount
      ? parseNumericAmount(rawRow[mapping.expenseAmount])
      : { value: 0, valid: true };
    const incomeRes = mapping.incomeAmount
      ? parseNumericAmount(rawRow[mapping.incomeAmount])
      : { value: 0, valid: true };
    const gstRes = mapping.gstAmount
      ? parseNumericAmount(rawRow[mapping.gstAmount])
      : { value: 0, valid: true };
    const taxableRes = mapping.taxableValue
      ? parseNumericAmount(rawRow[mapping.taxableValue])
      : { value: 0, valid: true };

    const numericChecks: Array<[string, { value: number; valid: boolean }, unknown]> = [
      [mapping.salesAmount || 'Sales Amount', salesRes, mapping.salesAmount ? rawRow[mapping.salesAmount] : ''],
      [mapping.purchaseAmount || 'Purchase Amount', purchaseRes, mapping.purchaseAmount ? rawRow[mapping.purchaseAmount] : ''],
      [mapping.expenseAmount || 'Expense Amount', expenseRes, mapping.expenseAmount ? rawRow[mapping.expenseAmount] : ''],
      [mapping.incomeAmount || 'Income Amount', incomeRes, mapping.incomeAmount ? rawRow[mapping.incomeAmount] : ''],
      [mapping.gstAmount || 'GST Amount', gstRes, mapping.gstAmount ? rawRow[mapping.gstAmount] : ''],
      [mapping.taxableValue || 'Taxable Value', taxableRes, mapping.taxableValue ? rawRow[mapping.taxableValue] : ''],
    ];

    const invalidNumeric = numericChecks.find(([, res]) => !res.valid || res.value < 0);
    if (invalidNumeric) {
      validationErrors.push({
        rowNumber,
        field: invalidNumeric[0],
        value: String(invalidNumeric[2] ?? ''),
        reason: invalidNumeric[1].value < 0
          ? 'Negative monetary value is not permitted in standard ledger import'
          : 'Invalid non-numeric amount format',
        rawRow,
      });
      return;
    }

    const totalMagnitude =
      salesRes.value +
      purchaseRes.value +
      expenseRes.value +
      incomeRes.value +
      taxableRes.value;

    if (totalMagnitude === 0 && gstRes.value === 0) {
      validationErrors.push({
        rowNumber,
        field: 'Amount Fields',
        value: '0',
        reason: 'Missing financial value: all mapped amount columns are empty or zero',
        rawRow,
      });
      return;
    }

    const invoiceNumber = mapping.invoiceNumber
      ? String(rawRow[mapping.invoiceNumber] ?? '').trim() || null
      : null;
    const partyName = mapping.partyName
      ? String(rawRow[mapping.partyName] ?? '').trim() || null
      : null;
    const description = mapping.description
      ? String(rawRow[mapping.description] ?? '').trim() || null
      : null;
    const category = mapping.category
      ? String(rawRow[mapping.category] ?? '').trim() || 'General Operations'
      : 'General Operations';

    const rawType = mapping.transactionType
      ? String(rawRow[mapping.transactionType] ?? '').toLowerCase().trim()
      : '';

    let transactionType = 'mixed';
    if (rawType.includes('sale') || salesRes.value > 0) transactionType = 'sale';
    else if (rawType.includes('purch') || purchaseRes.value > 0) transactionType = 'purchase';
    else if (rawType.includes('exp') || expenseRes.value > 0) transactionType = 'expense';
    else if (rawType.includes('inc') || incomeRes.value > 0) transactionType = 'income';

    const rawGstDir = mapping.gstDirection
      ? String(rawRow[mapping.gstDirection] ?? '').toLowerCase().trim()
      : '';
    let gstDirection = 'none';
    if (gstRes.value > 0) {
      if (rawGstDir.includes('out') || transactionType === 'sale') gstDirection = 'output';
      else if (rawGstDir.includes('in') || transactionType === 'purchase' || transactionType === 'expense') {
        gstDirection = 'input';
      } else {
        gstDirection = salesRes.value >= purchaseRes.value + expenseRes.value ? 'output' : 'input';
      }
    }

    const taxableValue =
      taxableRes.value > 0
        ? taxableRes.value
        : salesRes.value > 0
        ? salesRes.value
        : purchaseRes.value > 0
        ? purchaseRes.value
        : expenseRes.value;

    const hashSeed = [
      clientId,
      normalizedDate,
      invoiceNumber ?? '',
      partyName ?? '',
      salesRes.value.toFixed(2),
      purchaseRes.value.toFixed(2),
      expenseRes.value.toFixed(2),
      incomeRes.value.toFixed(2),
      gstRes.value.toFixed(2),
    ].join('|');
    const rowHash = crypto.createHash('sha256').update(hashSeed).digest('hex');

    if (existingHashes.has(rowHash) || seenInBatch.has(rowHash)) {
      duplicateRows += 1;
      validationErrors.push({
        rowNumber,
        field: mapping.invoiceNumber || 'Row Signature',
        value: invoiceNumber || normalizedDate,
        reason: 'Duplicate transaction detected (matches existing imported ledger record)',
        rawRow,
      });
      return;
    }

    seenInBatch.add(rowHash);

    validTransactions.push({
      clientId,
      financialYear: financialYear || inferFinancialYearFromDate(normalizedDate),
      transactionDate: normalizedDate,
      invoiceNumber,
      partyName,
      description,
      category,
      transactionType,
      salesAmount: salesRes.value.toFixed(2),
      purchaseAmount: purchaseRes.value.toFixed(2),
      expenseAmount: expenseRes.value.toFixed(2),
      incomeAmount: incomeRes.value.toFixed(2),
      gstAmount: gstRes.value.toFixed(2),
      taxableValue: taxableValue.toFixed(2),
      gstDirection,
      gstVerified: false,
      rowHash,
    });
  });

  return { validTransactions, validationErrors, duplicateRows };
}

export interface TransactionRowLike {
  transactionDate: string;
  transactionType: string;
  category: string | null;
  salesAmount: string | number;
  purchaseAmount: string | number;
  expenseAmount: string | number;
  incomeAmount: string | number;
  gstAmount: string | number;
  taxableValue: string | number;
  gstDirection: string;
  gstVerified: boolean;
}

export function computeFinancialSummary(
  txList: TransactionRowLike[],
  prevTxList: TransactionRowLike[] = [],
  groupBy: 'day' | 'week' = 'day'
): ReportSummaryPayload {
  let totalSales = 0;
  let totalPurchases = 0;
  let totalExpenses = 0;
  let totalIncome = 0;
  let outwardSupplies = 0;
  let inwardSupplies = 0;
  let outputGst = 0;
  let inputTaxCredit = 0;
  let verifiedOutputGst = 0;
  let verifiedInputGst = 0;

  const expenseMap = new Map<string, number>();
  const seriesMap = new Map<
    string,
    { label: string; sales: number; purchases: number; expenses: number; gst: number }
  >();

  for (const tx of txList) {
    const sales = Number(tx.salesAmount) || 0;
    const purchases = Number(tx.purchaseAmount) || 0;
    const expenses = Number(tx.expenseAmount) || 0;
    const income = Number(tx.incomeAmount) || 0;
    const gst = Number(tx.gstAmount) || 0;
    const taxable = Number(tx.taxableValue) || 0;

    totalSales += sales;
    totalPurchases += purchases;
    totalExpenses += expenses;
    totalIncome += income;

    if (tx.gstDirection === 'output' || (sales > 0 && tx.gstDirection !== 'input')) {
      outwardSupplies += taxable || sales;
      outputGst += gst;
      if (tx.gstVerified) verifiedOutputGst += gst;
    } else if (
      tx.gstDirection === 'input' ||
      purchases > 0 ||
      expenses > 0
    ) {
      inwardSupplies += taxable || purchases + expenses;
      inputTaxCredit += gst;
      if (tx.gstVerified) verifiedInputGst += gst;
    }

    if (expenses > 0 || purchases > 0) {
      const cat = tx.category || (purchases > 0 ? 'Direct Purchases' : 'Operating Expense');
      expenseMap.set(cat, (expenseMap.get(cat) ?? 0) + expenses + purchases);
    }

    const bucketKey =
      groupBy === 'week'
        ? getIsoWeekLabel(tx.transactionDate).label.split(' ')[0]
        : tx.transactionDate;
    const existing = seriesMap.get(bucketKey) ?? {
      label: bucketKey,
      sales: 0,
      purchases: 0,
      expenses: 0,
      gst: 0,
    };
    existing.sales += sales;
    existing.purchases += purchases;
    existing.expenses += expenses;
    existing.gst += gst;
    seriesMap.set(bucketKey, existing);
  }

  let prevSales = 0;
  let prevExpenses = 0;
  for (const ptx of prevTxList) {
    prevSales += Number(ptx.salesAmount) || 0;
    prevExpenses += (Number(ptx.purchaseAmount) || 0) + (Number(ptx.expenseAmount) || 0);
  }

  const hasIncomeData = totalSales > 0 || totalIncome > 0;
  const hasCostData = totalPurchases > 0 || totalExpenses > 0;
  const profitCalculable = hasIncomeData && hasCostData;
  const netProfitLoss = profitCalculable
    ? Number((totalSales + totalIncome - (totalPurchases + totalExpenses)).toFixed(2))
    : null;

  const profitabilityNote = profitCalculable
    ? 'Net Profit/Loss derived from recorded Sales + Other Income minus Purchases + Operating Expenses.'
    : !hasIncomeData
    ? 'Profit & Loss cannot be computed because no Sales or Income transactions exist for this period.'
    : 'Profit & Loss cannot be computed because no Purchase or Expense records were provided for this period.';

  const netGstLiability = Number((outputGst - inputTaxCredit).toFixed(2));
  const verifiedGstLiability = Number((verifiedOutputGst - verifiedInputGst).toFixed(2));
  const unverifiedGstEstimate = Number((netGstLiability - verifiedGstLiability).toFixed(2));

  const txCount = txList.length;
  const totalTurnoverVolume = totalSales + totalPurchases + totalExpenses + totalIncome;
  const avgTransactionValue = txCount > 0 ? Number((totalTurnoverVolume / txCount).toFixed(2)) : 0;

  const growthPct =
    prevSales > 0 ? Number((((totalSales - prevSales) / prevSales) * 100).toFixed(2)) : null;

  const observations: string[] = [];
  if (totalSales > 0) {
    observations.push(
      `Recorded ₹${totalSales.toLocaleString('en-IN', { maximumFractionDigits: 2 })} in outward sales across ${txCount} validated transactions.`
    );
  }
  if (growthPct !== null) {
    observations.push(
      `Sales ${growthPct >= 0 ? 'increased' : 'decreased'} by ${Math.abs(growthPct)}% compared to the immediately preceding period (₹${prevSales.toLocaleString('en-IN')}).`
    );
  }
  if (outputGst > 0 || inputTaxCredit > 0) {
    observations.push(
      `Estimated Output GST is ₹${outputGst.toLocaleString('en-IN', { maximumFractionDigits: 2 })} against Input Tax Credit (ITC) of ₹${inputTaxCredit.toLocaleString('en-IN', { maximumFractionDigits: 2 })}, yielding an estimated net GST position of ₹${netGstLiability.toLocaleString('en-IN', { maximumFractionDigits: 2 })}.`
    );
  }
  if (profitCalculable && netProfitLoss !== null) {
    observations.push(
      `Operating surplus/deficit stands at ₹${netProfitLoss.toLocaleString('en-IN', { maximumFractionDigits: 2 })} before depreciation and income tax provisions.`
    );
  } else {
    observations.push(profitabilityNote);
  }

  const limitations: string[] = [
    'Calculated GST figures are analytical estimates from uploaded client registers and are NOT certified GSTR-1/GSTR-3B return filings.',
    'Input Tax Credit (ITC) eligibility requires reconciliation against GSTR-2B supplier filings and Section 16(2) CGST Act conditions.',
    'Duplicate rows and invalid date/amount records flagged during upload validation were quarantined and excluded from financial totals.',
  ];

  const expenseBreakdown = Array.from(expenseMap.entries())
    .map(([category, amount]) => ({ category, amount: Number(amount.toFixed(2)) }))
    .sort((a, b) => b.amount - a.amount);

  const dailyOrWeeklySeries = Array.from(seriesMap.values()).sort((a, b) =>
    a.label.localeCompare(b.label)
  );

  return {
    totalSales: Number(totalSales.toFixed(2)),
    totalPurchases: Number(totalPurchases.toFixed(2)),
    totalExpenses: Number(totalExpenses.toFixed(2)),
    totalIncome: Number(totalIncome.toFixed(2)),
    hasIncomeData,
    hasCostData,
    netProfitLoss,
    profitCalculable,
    profitabilityNote,
    outwardSupplies: Number(outwardSupplies.toFixed(2)),
    inwardSupplies: Number(inwardSupplies.toFixed(2)),
    outputGst: Number(outputGst.toFixed(2)),
    inputTaxCredit: Number(inputTaxCredit.toFixed(2)),
    netGstLiability,
    verifiedGstLiability,
    unverifiedGstEstimate,
    transactionCount: txCount,
    avgTransactionValue,
    growthPct,
    previousPeriodSales: Number(prevSales.toFixed(2)),
    previousPeriodExpenses: Number(prevExpenses.toFixed(2)),
    expenseBreakdown,
    dailyOrWeeklySeries,
    observations,
    limitations,
  };
}
