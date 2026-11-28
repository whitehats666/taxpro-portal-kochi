import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import * as pdfjsLib from 'pdfjs-dist';
import type { ColumnMappingConfig } from '../types/taxpro.ts';

// Configure pdf.js worker safely from bundled package
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

export interface ParsedFilePreview {
  fileName: string;
  fileType: 'xlsx' | 'csv' | 'pdf';
  fileSize: number;
  headers: string[];
  rows: Array<Record<string, unknown>>;
  suggestedMapping: ColumnMappingConfig;
}

export function suggestColumnMapping(headers: string[]): ColumnMappingConfig {
  const mapping: ColumnMappingConfig = {};
  const match = (patterns: RegExp[]) =>
    headers.find((h) => patterns.some((p) => p.test(h.toLowerCase().trim())));

  mapping.transactionDate = match([
    /^date$/,
    /transaction\s*date/,
    /txn\s*date/,
    /invoice\s*date/,
    /posting\s*date/,
  ]);
  mapping.invoiceNumber = match([
    /invoice\s*(no|number|#)/,
    /vch\s*no/,
    /voucher/,
    /bill\s*no/,
    /ref\s*no/,
  ]);
  mapping.partyName = match([
    /party/,
    /customer/,
    /vendor/,
    /supplier/,
    /particulars/,
    /client/,
  ]);
  mapping.description = match([/desc/, /narration/, /notes/, /remarks/]);
  mapping.category = match([/category/, /ledger/, /account/, /head/]);
  mapping.transactionType = match([/type/, /voucher\s*type/, /txn\s*type/]);
  mapping.salesAmount = match([/^sales$/, /sales\s*amt/, /sales\s*amount/, /credit/, /revenue/]);
  mapping.purchaseAmount = match([/^purchase/, /purchase\s*amt/, /purchase\s*amount/]);
  mapping.expenseAmount = match([/^expense/, /expenses/, /expense\s*amount/, /debit/]);
  mapping.incomeAmount = match([/other\s*income/, /^income$/, /income\s*amount/]);
  mapping.gstAmount = match([/^gst$/, /gst\s*amt/, /gst\s*amount/, /tax\s*amount/, /igst|cgst/]);
  mapping.taxableValue = match([/taxable/, /base\s*amount/, /net\s*amount/]);
  mapping.gstDirection = match([/gst\s*type/, /gst\s*dir/, /supply\s*type/]);

  return mapping;
}

async function parsePdfToTable(file: File): Promise<{
  headers: string[];
  rows: Array<Record<string, unknown>>;
}> {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const lines: string[] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const yBuckets = new Map<number, Array<{ x: number; text: string }>>();

    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const y = Math.round(item.transform[5] / 4) * 4;
      const x = item.transform[4];
      const arr = yBuckets.get(y) ?? [];
      arr.push({ x, text: item.str.trim() });
      yBuckets.set(y, arr);
    }

    const sortedYs = Array.from(yBuckets.keys()).sort((a, b) => b - a);
    for (const y of sortedYs) {
      const cells = yBuckets
        .get(y)!
        .sort((a, b) => a.x - b.x)
        .map((c) => c.text);
      lines.push(cells.join('\t'));
    }
  }

  // Find the first line that looks like a structured table header (has >= 3 columns)
  const splitRows = lines
    .map((l) => l.split(/\t+|\s{2,}/).map((c) => c.trim()).filter(Boolean))
    .filter((cols) => cols.length >= 3);

  if (splitRows.length < 2) {
    throw new Error(
      'Structured tabular ledger could not be detected in this PDF. Please upload an Excel (.xlsx), CSV (.csv), or tabular PDF export.'
    );
  }

  const headers = splitRows[0];
  const rows: Array<Record<string, unknown>> = [];
  for (let i = 1; i < splitRows.length; i++) {
    const vals = splitRows[i];
    if (vals.length < 2) continue;
    const obj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? '';
    });
    rows.push(obj);
  }

  return { headers, rows };
}

export async function parseFinancialFile(file: File): Promise<ParsedFilePreview> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  if (ext === 'xlsx' || ext === 'xls') {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheet = workbook.SheetNames[0];
    if (!firstSheet) throw new Error('Excel workbook has no sheets.');
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      workbook.Sheets[firstSheet],
      { defval: '' }
    );
    const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
    return {
      fileName: file.name,
      fileType: 'xlsx',
      fileSize: file.size,
      headers,
      rows,
      suggestedMapping: suggestColumnMapping(headers),
    };
  }

  if (ext === 'csv') {
    const text = await file.text();
    const parsed = Papa.parse<Record<string, unknown>>(text, {
      header: true,
      skipEmptyLines: true,
    });
    const rows = parsed.data;
    const headers = parsed.meta.fields || (rows.length > 0 ? Object.keys(rows[0]) : []);
    return {
      fileName: file.name,
      fileType: 'csv',
      fileSize: file.size,
      headers,
      rows,
      suggestedMapping: suggestColumnMapping(headers),
    };
  }

  if (ext === 'pdf') {
    const { headers, rows } = await parsePdfToTable(file);
    return {
      fileName: file.name,
      fileType: 'pdf',
      fileSize: file.size,
      headers,
      rows,
      suggestedMapping: suggestColumnMapping(headers),
    };
  }

  throw new Error('Unsupported file format. Please upload .xlsx, .csv, or structured .pdf.');
}

export function downloadSampleTemplate(format: 'xlsx' | 'csv') {
  const sampleRows = [
    {
      'Transaction Date': '2026-11-05',
      'Invoice Number': 'INV/26-27/501',
      'Party Name': 'Reliance Retail Ltd',
      Category: 'B2B Sales',
      'Sales Amount': 245000,
      'Purchase Amount': 0,
      'Expense Amount': 0,
      'GST Amount': 44100,
    },
    {
      'Transaction Date': '2026-11-08',
      'Invoice Number': 'PUR/26-27/211',
      'Party Name': 'Supreme Packaging Co.',
      Category: 'Raw Material',
      'Sales Amount': 0,
      'Purchase Amount': 98000,
      'Expense Amount': 0,
      'GST Amount': 17640,
    },
    {
      'Transaction Date': '2026-11-12',
      'Invoice Number': 'EXP/26-27/089',
      'Party Name': 'Delhivery Logistics',
      Category: 'Freight & Logistics',
      'Sales Amount': 0,
      'Purchase Amount': 0,
      'Expense Amount': 18500,
      'GST Amount': 3330,
    },
    {
      'Transaction Date': '15/11/2026',
      'Invoice Number': 'INV/26-27/509',
      'Party Name': 'DMart Avenue Supermarts',
      Category: 'B2B Sales',
      'Sales Amount': 312000,
      'Purchase Amount': 0,
      'Expense Amount': 0,
      'GST Amount': 56160,
    },
  ];

  if (format === 'csv') {
    const csv = Papa.unparse(sampleRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'TaxPro_Sample_Ledger_Template.csv';
    a.click();
    URL.revokeObjectURL(url);
  } else {
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Ledger');
    XLSX.writeFile(wb, 'TaxPro_Sample_Ledger_Template.xlsx');
  }
}
