import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import type { FinancialReport, TransactionRecord } from '../types/taxpro.ts';

function formatPdfCurrency(num: number | null): string {
  if (num === null) return 'Not Calculable';
  return `INR ${num.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function exportReportAsPdf(
  report: FinancialReport,
  clientName: string,
  gstin?: string
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const s = report.summaryData;

  // Consultancy Header Banner
  doc.setFillColor(15, 23, 42); // Deep Navy
  doc.rect(0, 0, 210, 32, 'F');

  // Drawn Brand Emblem
  doc.setFillColor(29, 78, 216);
  doc.roundedRect(14, 7, 12, 12, 2, 2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('TP', 16.8, 15);

  doc.setFontSize(15);
  doc.text('TAXPRO CONSULTANCY & ASSOCIATES', 30, 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text('Chartered Financial Analytics, GST Advisory & Statutory Reporting', 30, 19);
  doc.text(`Generated: ${new Date().toLocaleString('en-IN')}`, 30, 25);

  // Client & Period Metadata
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(
    `${report.reportType === 'weekly' ? 'Weekly' : 'Monthly'} Financial & GST Report`,
    14,
    43
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Client: ${clientName}`, 14, 50);
  if (gstin) doc.text(`GSTIN: ${gstin}`, 120, 50);
  doc.text(
    `Reporting Period: ${report.periodLabel} (${report.periodStart} to ${report.periodEnd})`,
    14,
    56
  );
  doc.text(`Financial Year: FY ${report.financialYear}   |   Status: ${report.status.replace('_', ' ').toUpperCase()}`, 14, 62);

  // Financial Summary Table
  autoTable(doc, {
    startY: 68,
    head: [['Financial Metric', 'Calculated Value', 'Analytical Context']],
    body: [
      ['Total Sales (Outward Supplies)', formatPdfCurrency(s.totalSales), `${s.transactionCount} total transactions`],
      ['Total Purchases', formatPdfCurrency(s.totalPurchases), 'Direct procurement & stock'],
      ['Total Operating Expenses', formatPdfCurrency(s.totalExpenses), 'Overheads & operating costs'],
      ['Other Income', formatPdfCurrency(s.totalIncome), s.hasIncomeData ? 'Included in operating income' : 'None recorded'],
      ['Net Profit / Loss (Operating)', formatPdfCurrency(s.netProfitLoss), s.profitCalculable ? 'Sales + Income - Costs' : 'Requires both income & cost data'],
      ['Output GST Collected (Est.)', formatPdfCurrency(s.outputGst), `On outward supplies ${formatPdfCurrency(s.outwardSupplies)}`],
      ['Input Tax Credit (Est.)', formatPdfCurrency(s.inputTaxCredit), `On inward supplies ${formatPdfCurrency(s.inwardSupplies)}`],
      ['Net GST Liability (Est.)', formatPdfCurrency(s.netGstLiability), `Verified: ${formatPdfCurrency(s.verifiedGstLiability)}`],
      ['Period Growth vs Prior', s.growthPct !== null ? `${s.growthPct}%` : 'N/A', `Prior period sales: ${formatPdfCurrency(s.previousPeriodSales)}`],
    ],
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 9 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 14, right: 14 },
  });

  // Visual Bar Chart Snapshot inside PDF
  const afterTableY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Financial Distribution Chart', 14, afterTableY);

  const chartItems = [
    { label: 'Total Sales', value: s.totalSales, color: [15, 23, 42] as [number, number, number] },
    { label: 'Purchases', value: s.totalPurchases, color: [51, 65, 85] as [number, number, number] },
    { label: 'Expenses', value: s.totalExpenses, color: [100, 116, 139] as [number, number, number] },
    { label: 'Output GST', value: s.outputGst, color: [37, 99, 235] as [number, number, number] },
    { label: 'Input ITC', value: s.inputTaxCredit, color: [14, 116, 144] as [number, number, number] },
  ];
  const maxVal = Math.max(...chartItems.map((i) => i.value), 1);
  let barY = afterTableY + 6;
  for (const item of chartItems) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(item.label, 14, barY + 3.5);
    const barWidth = Math.max((item.value / maxVal) * 115, 2);
    doc.setFillColor(...item.color);
    doc.rect(48, barY, barWidth, 4.5, 'F');
    doc.text(formatPdfCurrency(item.value), 166, barY + 3.5);
    barY += 7;
  }

  // Observations
  let cursorY = barY + 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Key Observations', 14, cursorY);
  cursorY += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  for (const obs of s.observations) {
    const wrapped = doc.splitTextToSize(`• ${obs}`, 180);
    doc.text(wrapped, 14, cursorY);
    cursorY += wrapped.length * 4.2;
  }

  // Data Limitations & Assumptions
  cursorY += 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Data Limitations & Compliance Disclaimer', 14, cursorY);
  cursorY += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  for (const lim of s.limitations) {
    const wrapped = doc.splitTextToSize(`• ${lim}`, 180);
    doc.text(wrapped, 14, cursorY);
    cursorY += wrapped.length * 4;
  }

  const safeClient = clientName.replace(/[^a-z0-9]/gi, '_');
  doc.save(`TaxPro_${report.reportType}_${safeClient}_${report.periodStart}.pdf`);
}

export function exportReportAsExcel(
  report: FinancialReport,
  clientName: string,
  txList: TransactionRecord[] = []
) {
  const s = report.summaryData;
  const summaryRows = [
    { Metric: 'Client Name', Value: clientName },
    { Metric: 'Report Type', Value: report.reportType.toUpperCase() },
    { Metric: 'Period', Value: `${report.periodLabel} (${report.periodStart} to ${report.periodEnd})` },
    { Metric: 'Financial Year', Value: report.financialYear },
    { Metric: 'Total Sales (INR)', Value: s.totalSales },
    { Metric: 'Total Purchases (INR)', Value: s.totalPurchases },
    { Metric: 'Total Expenses (INR)', Value: s.totalExpenses },
    { Metric: 'Other Income (INR)', Value: s.totalIncome },
    { Metric: 'Net Profit / Loss (INR)', Value: s.netProfitLoss ?? 'Not Calculable' },
    { Metric: 'Output GST (Estimate) (INR)', Value: s.outputGst },
    { Metric: 'Input Tax Credit (Estimate) (INR)', Value: s.inputTaxCredit },
    { Metric: 'Net GST Liability (Estimate) (INR)', Value: s.netGstLiability },
    { Metric: 'Verified GST Liability (INR)', Value: s.verifiedGstLiability },
    { Metric: 'Transaction Count', Value: s.transactionCount },
    { Metric: 'Average Transaction Value (INR)', Value: s.avgTransactionValue },
    { Metric: 'Growth % vs Prior Period', Value: s.growthPct ?? 'N/A' },
  ];

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Financial Summary');

  if (s.expenseBreakdown.length > 0) {
    const wsExp = XLSX.utils.json_to_sheet(s.expenseBreakdown);
    XLSX.utils.book_append_sheet(wb, wsExp, 'Expense Breakdown');
  }

  const filteredTx = txList.filter(
    (t) => t.transactionDate >= report.periodStart && t.transactionDate <= report.periodEnd
  );
  if (filteredTx.length > 0) {
    const wsTx = XLSX.utils.json_to_sheet(
      filteredTx.map((t) => ({
        Date: t.transactionDate,
        InvoiceNo: t.invoiceNumber || '',
        Party: t.partyName || '',
        Category: t.category || '',
        Type: t.transactionType,
        Sales: Number(t.salesAmount),
        Purchases: Number(t.purchaseAmount),
        Expenses: Number(t.expenseAmount),
        OtherIncome: Number(t.incomeAmount),
        GST: Number(t.gstAmount),
        GSTDirection: t.gstDirection,
        GSTVerified: t.gstVerified ? 'Yes' : 'Estimate',
      }))
    );
    XLSX.utils.book_append_sheet(wb, wsTx, 'Transactions');
  }

  const safeClient = clientName.replace(/[^a-z0-9]/gi, '_');
  XLSX.writeFile(wb, `TaxPro_${report.reportType}_${safeClient}_${report.periodStart}.xlsx`);
}

export function exportReportAsCsv(
  report: FinancialReport,
  clientName: string,
  txList: TransactionRecord[] = []
) {
  const filteredTx = txList.filter(
    (t) => t.transactionDate >= report.periodStart && t.transactionDate <= report.periodEnd
  );

  const rows: Array<Record<string, unknown>> =
    filteredTx.length > 0
      ? filteredTx.map((t) => ({
          Client: clientName,
          Period: report.periodLabel,
          Date: t.transactionDate,
          InvoiceNo: t.invoiceNumber || '',
          Party: t.partyName || '',
          Category: t.category || '',
          Type: t.transactionType,
          Sales: t.salesAmount,
          Purchases: t.purchaseAmount,
          Expenses: t.expenseAmount,
          GST: t.gstAmount,
          GSTVerified: t.gstVerified ? 'Verified' : 'Estimate',
        }))
      : [
          {
            Client: clientName,
            Period: report.periodLabel,
            TotalSales: report.summaryData.totalSales,
            TotalPurchases: report.summaryData.totalPurchases,
            TotalExpenses: report.summaryData.totalExpenses,
            OutputGST: report.summaryData.outputGst,
            InputTaxCredit: report.summaryData.inputTaxCredit,
            NetGSTEstimate: report.summaryData.netGstLiability,
          },
        ];

  const csv = Papa.unparse(rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `TaxPro_${report.reportType}_${clientName.replace(/[^a-z0-9]/gi, '_')}_${report.periodStart}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportConsolidatedReports(
  reports: FinancialReport[],
  format: 'pdf' | 'xlsx' | 'csv'
) {
  if (reports.length === 0) return;

  if (format === 'csv') {
    const csv = Papa.unparse(
      reports.map((r) => ({
        ClientCode: r.clientCode || '',
        ClientName: r.companyName || `Client #${r.clientId}`,
        GSTIN: r.gstin || '',
        ReportType: r.reportType,
        Period: r.periodLabel,
        FinancialYear: r.financialYear,
        Status: r.status,
        Sales: r.summaryData.totalSales,
        Purchases: r.summaryData.totalPurchases,
        Expenses: r.summaryData.totalExpenses,
        NetProfitLoss: r.summaryData.netProfitLoss ?? 'Not Calculable',
        OutputGST: r.summaryData.outputGst,
        InputTaxCredit: r.summaryData.inputTaxCredit,
        NetGSTEstimate: r.summaryData.netGstLiability,
      }))
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TaxPro_Consolidated_Reports_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }

  if (format === 'xlsx') {
    const ws = XLSX.utils.json_to_sheet(
      reports.map((r) => ({
        ClientCode: r.clientCode || '',
        ClientName: r.companyName || `Client #${r.clientId}`,
        GSTIN: r.gstin || '',
        Type: r.reportType.toUpperCase(),
        Period: r.periodLabel,
        FY: r.financialYear,
        Status: r.status,
        TotalSales: r.summaryData.totalSales,
        TotalPurchases: r.summaryData.totalPurchases,
        TotalExpenses: r.summaryData.totalExpenses,
        NetProfitLoss: r.summaryData.netProfitLoss ?? 'Not Calculable',
        OutputGST: r.summaryData.outputGst,
        InputTaxCredit: r.summaryData.inputTaxCredit,
        NetGSTEstimate: r.summaryData.netGstLiability,
      }))
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Consolidated Reports');
    XLSX.writeFile(
      wb,
      `TaxPro_Consolidated_Reports_${new Date().toISOString().slice(0, 10)}.xlsx`
    );
    return;
  }

  // Consolidated PDF
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 297, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('TAXPRO CONSULTANCY — CONSOLIDATED CLIENT FINANCIAL SUMMARY', 14, 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Generated: ${new Date().toLocaleString('en-IN')} | Authorized Reports: ${reports.length}`, 14, 20);

  autoTable(doc, {
    startY: 32,
    head: [
      [
        'Client',
        'GSTIN',
        'Type',
        'Period',
        'Sales (INR)',
        'Purchases (INR)',
        'Expenses (INR)',
        'Output GST',
        'Input ITC',
        'Net GST Est.',
        'Status',
      ],
    ],
    body: reports.map((r) => [
      r.companyName || `Client #${r.clientId}`,
      r.gstin || '-',
      r.reportType.toUpperCase(),
      r.periodLabel,
      r.summaryData.totalSales.toLocaleString('en-IN'),
      r.summaryData.totalPurchases.toLocaleString('en-IN'),
      r.summaryData.totalExpenses.toLocaleString('en-IN'),
      r.summaryData.outputGst.toLocaleString('en-IN'),
      r.summaryData.inputTaxCredit.toLocaleString('en-IN'),
      r.summaryData.netGstLiability.toLocaleString('en-IN'),
      r.status.replace('_', ' '),
    ]),
    headStyles: { fillColor: [15, 23, 42], fontSize: 8 },
    bodyStyles: { fontSize: 7.5 },
  });

  doc.save(`TaxPro_Consolidated_Reports_${new Date().toISOString().slice(0, 10)}.pdf`);
}
