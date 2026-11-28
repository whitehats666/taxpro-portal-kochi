import { useEffect, useState, useCallback } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  AreaChart,
  Area,
} from 'recharts';
import {
  ArrowLeft,
  Eye,
  FileDown,
  Plus,
  CheckSquare,
  Square,
  Trash2,
  ShieldAlert,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient.ts';
import {
  exportReportAsCsv,
  exportReportAsExcel,
  exportReportAsPdf,
} from '../lib/reportExporter.ts';
import { UploadWorkbench } from './UploadWorkbench.tsx';
import {
  formatINR,
  type AppUser,
  type ClientSummaryRow,
  type ClientTaskOrNote,
  type FinancialReport,
  type ReportSummaryPayload,
  type TransactionRecord,
  type UploadRecord,
} from '../types/taxpro.ts';

interface ClientWorkspaceData {
  client: ClientSummaryRow & { canRevealPan?: boolean };
  selectedFy: string;
  availableFys: string[];
  financialSummary: ReportSummaryPayload;
  monthlyTrend: Array<{
    monthKey: string;
    label: string;
    sales: number;
    purchases: number;
    expenses: number;
    netProfitLoss: number | null;
    outputGst: number;
    inputTaxCredit: number;
    growthPct: number | null;
  }>;
  uploads: UploadRecord[];
  transactions: TransactionRecord[];
  reports: FinancialReport[];
  historicalFySummaries: Array<{
    financialYear: string;
    summary: ReportSummaryPayload;
  }>;
  tasksAndNotes: ClientTaskOrNote[];
}

type ClientTab =
  | 'overview'
  | 'uploads'
  | 'analytics'
  | 'weekly'
  | 'monthly'
  | 'historical'
  | 'downloads'
  | 'tasks';

interface ClientWorkspaceProps {
  clientId: number;
  currentUser: AppUser;
  onBack: () => void;
}

export function ClientWorkspace({
  clientId,
  currentUser,
  onBack,
}: ClientWorkspaceProps) {
  const [data, setData] = useState<ClientWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ClientTab>('overview');
  const [selectedFy, setSelectedFy] = useState('');
  const [revealedPan, setRevealedPan] = useState<string | null>(null);
  const [selectedMonthKey, setSelectedMonthKey] = useState('2026-11');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [newTask, setNewTask] = useState({
    itemType: 'task' as 'task' | 'note',
    title: '',
    details: '',
    dueDate: '',
    priority: 'medium' as 'low' | 'medium' | 'high',
  });

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = selectedFy ? `?financialYear=${encodeURIComponent(selectedFy)}` : '';
      const res = await apiFetch<ClientWorkspaceData>(`/api/clients/${clientId}${qs}`);
      setData(res);
      if (!selectedFy) setSelectedFy(res.selectedFy);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load client workspace');
    } finally {
      setLoading(false);
    }
  }, [clientId, selectedFy]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const handleRevealPan = async () => {
    try {
      const res = await apiFetch<{ pan: string }>(`/api/clients/${clientId}/reveal-pan`, {
        method: 'POST',
      });
      setRevealedPan(res.pan);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to reveal PAN');
    }
  };

  const handleToggleGstVerified = async (tx: TransactionRecord) => {
    try {
      await apiFetch(`/api/transactions/${tx.id}/verify-gst`, {
        method: 'PATCH',
        body: JSON.stringify({ gstVerified: !tx.gstVerified }),
      });
      await loadWorkspace();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update verification');
    }
  };

  const handleGenerateReport = async (reportType: 'weekly' | 'monthly', monthKey?: string) => {
    setGenerating(true);
    setError(null);
    try {
      await apiFetch(`/api/clients/${clientId}/reports/generate`, {
        method: 'POST',
        body: JSON.stringify({
          reportType,
          financialYear: selectedFy,
          monthKey: monthKey || undefined,
        }),
      });
      await loadWorkspace();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Report generation failed');
    } finally {
      setGenerating(false);
    }
  };

  const handleReportStatus = async (reportId: number, status: 'approved' | 'needs_revision') => {
    try {
      await apiFetch(`/api/reports/${reportId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadWorkspace();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update report status');
    }
  };

  const handleAddTaskOrNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTask.title.trim()) return;
    try {
      await apiFetch(`/api/clients/${clientId}/tasks`, {
        method: 'POST',
        body: JSON.stringify(newTask),
      });
      setNewTask({ itemType: 'task', title: '', details: '', dueDate: '', priority: 'medium' });
      await loadWorkspace();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save task/note');
    }
  };

  const handleToggleTask = async (task: ClientTaskOrNote) => {
    await apiFetch(`/api/tasks/${task.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ completed: !task.completed }),
    });
    await loadWorkspace();
  };

  const handleDeleteTask = async (taskId: number) => {
    await apiFetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
    await loadWorkspace();
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse" />
        <div className="h-96 bg-white border border-slate-200 rounded-lg animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
        <p className="text-sm text-red-700">{error || 'Client workspace unavailable.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md cursor-pointer"
        >
          Return to Client Directory
        </button>
      </div>
    );
  }

  const { client, financialSummary: fs } = data;
  const weeklyReports = data.reports.filter((r) => r.reportType === 'weekly');
  const monthlyReports = data.reports.filter((r) => r.reportType === 'monthly');

  const tabs: Array<{ id: ClientTab; label: string }> = [
    { id: 'overview', label: '1. Overview' },
    { id: 'uploads', label: '2. Datasets & Upload' },
    { id: 'analytics', label: '3. Financial & GST' },
    { id: 'weekly', label: '4. Weekly Reports' },
    { id: 'monthly', label: '5. Monthly Reports' },
    { id: 'historical', label: '6. Previous FY' },
    { id: 'downloads', label: '7. Downloads' },
    { id: 'tasks', label: '8. Tasks & Notes' },
  ];

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <button
              type="button"
              onClick={onBack}
              className="mt-0.5 p-1.5 border border-slate-300 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-50 cursor-pointer"
              title="Back to Client Directory"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-slate-900">{client.companyName}</h2>
                <span className="font-mono text-xs text-slate-500">{client.clientCode}</span>
                <span
                  className={`px-2 py-0.5 text-[11px] font-medium rounded ${
                    client.status === 'active'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {client.status === 'active' ? 'Active' : 'Inactive'}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Owner: {client.ownerName} · GSTIN: <span className="font-mono text-slate-700">{client.gstin}</span> · Assigned Admin: {client.assignedAdminName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label className="text-xs font-medium text-slate-600">Financial Year:</label>
            <select
              value={selectedFy}
              onChange={(e) => setSelectedFy(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md font-mono"
            >
              {data.availableFys.map((fy) => (
                <option key={fy} value={fy}>
                  FY {fy}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 8-Section Navigation Bar */}
        <div className="mt-5 pt-3 border-t border-slate-100 flex items-center gap-1 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === t.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
          {error}
        </div>
      )}

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 pb-3 border-b border-slate-100">
              Client Statutory Profile
            </h3>
            <dl className="space-y-3 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-500">Client ID</dt>
                <dd className="font-mono font-medium text-slate-900">{client.clientCode}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Business Type</dt>
                <dd className="text-slate-800">{client.businessType}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Category</dt>
                <dd className="text-slate-800">{client.businessCategory}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">GSTIN</dt>
                <dd className="font-mono text-slate-900">{client.gstin}</dd>
              </div>
              <div className="flex justify-between items-center">
                <dt className="text-slate-500">PAN (Restricted)</dt>
                <dd className="flex items-center gap-2 font-mono text-slate-900">
                  <span>{revealedPan || client.pan}</span>
                  {client.canRevealPan && !revealedPan && (
                    <button
                      type="button"
                      onClick={handleRevealPan}
                      className="text-[11px] text-blue-700 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3 h-3" />
                      <span>Reveal</span>
                    </button>
                  )}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Contact</dt>
                <dd className="text-slate-800">{client.contactNumber || '—'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Email</dt>
                <dd className="text-slate-800">{client.email}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Registered Date</dt>
                <dd className="font-mono text-slate-800">{client.registrationDate}</dd>
              </div>
            </dl>
          </div>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
            <h3 className="text-sm font-semibold text-slate-900 pb-3 border-b border-slate-100">
              FY {selectedFy} Performance Summary
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                <p className="text-[11px] text-slate-500">Total Sales</p>
                <p className="mt-1 text-base font-semibold font-mono text-slate-900 tabular-nums">
                  {formatINR(fs.totalSales)}
                </p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                <p className="text-[11px] text-slate-500">Purchases & Expenses</p>
                <p className="mt-1 text-base font-semibold font-mono text-slate-900 tabular-nums">
                  {formatINR(fs.totalPurchases + fs.totalExpenses)}
                </p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                <p className="text-[11px] text-slate-500">Net GST Est.</p>
                <p className="mt-1 text-base font-semibold font-mono text-blue-700 tabular-nums">
                  {formatINR(fs.netGstLiability)}
                </p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                <p className="text-[11px] text-slate-500">Net Profit / Loss</p>
                <p className="mt-1 text-base font-semibold font-mono text-emerald-700 tabular-nums">
                  {fs.profitCalculable ? formatINR(fs.netProfitLoss) : 'Incomplete Data'}
                </p>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-700 mb-2">
                Analytical Observations
              </h4>
              <ul className="space-y-1.5 text-xs text-slate-600 list-disc pl-4">
                {fs.observations.map((obs, idx) => (
                  <li key={idx}>{obs}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: UPLOAD & DATASETS */}
      {activeTab === 'uploads' && (
        <UploadWorkbench
          clients={[client]}
          fixedClientId={client.id}
          uploadsHistory={data.uploads}
          onUploadComplete={loadWorkspace}
        />
      )}

      {/* TAB 3: FINANCIAL SUMMARIES & GST RECONCILIATION */}
      {activeTab === 'analytics' && (
        <div className="space-y-6">
          {/* Core Financial Metrics */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Total Sales</p>
              <p className="mt-1.5 text-xl font-semibold font-mono text-slate-900 tabular-nums">
                {formatINR(fs.totalSales)}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Total Purchases</p>
              <p className="mt-1.5 text-xl font-semibold font-mono text-slate-900 tabular-nums">
                {formatINR(fs.totalPurchases)}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Total Expenses</p>
              <p className="mt-1.5 text-xl font-semibold font-mono text-slate-900 tabular-nums">
                {formatINR(fs.totalExpenses)}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Net Profit / Loss</p>
              <p className="mt-1.5 text-xl font-semibold font-mono text-slate-900 tabular-nums">
                {fs.profitCalculable ? formatINR(fs.netProfitLoss) : 'Not Calculable'}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">{fs.profitabilityNote}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Other Income</p>
              <p className="mt-1 text-lg font-semibold font-mono text-slate-900 tabular-nums">
                {formatINR(fs.totalIncome)}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Transactions</p>
              <p className="mt-1 text-lg font-semibold font-mono text-slate-900 tabular-nums">
                {fs.transactionCount}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Avg Transaction Value</p>
              <p className="mt-1 text-lg font-semibold font-mono text-slate-900 tabular-nums">
                {formatINR(fs.avgTransactionValue)}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Latest MoM Growth</p>
              <p className="mt-1 text-lg font-semibold font-mono text-slate-900 tabular-nums">
                {data.monthlyTrend.length > 0 &&
                data.monthlyTrend[data.monthlyTrend.length - 1].growthPct !== null
                  ? `${data.monthlyTrend[data.monthlyTrend.length - 1].growthPct}%`
                  : 'N/A'}
              </p>
            </div>
          </div>

          {/* Dedicated GST Reconciliation Module */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  GST Analysis & Reconciliation View
                </h3>
                <p className="text-xs text-slate-500">
                  Separate breakdown of Outward Supplies, Inward Supplies, ITC, and Estimated vs Verified Liabilities
                </p>
              </div>
            </div>

            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-md flex items-start gap-2.5 text-xs text-amber-900">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Compliance Notice:</span> Figures below distinguish{' '}
                <span className="font-medium">Calculated Estimates</span> (from uploaded client books) from{' '}
                <span className="font-medium">Verified GST Entries</span>. Do not file GSTR-1 or GSTR-3B returns without invoice-level GSTR-2B reconciliation and statutory tax rule verification.
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-6 gap-4 text-xs">
              <div className="p-3 border border-slate-200 rounded-md">
                <p className="text-slate-500">Outward Supplies</p>
                <p className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                  {formatINR(fs.outwardSupplies)}
                </p>
              </div>
              <div className="p-3 border border-slate-200 rounded-md">
                <p className="text-slate-500">Inward Supplies</p>
                <p className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                  {formatINR(fs.inwardSupplies)}
                </p>
              </div>
              <div className="p-3 border border-slate-200 rounded-md">
                <p className="text-slate-500">Output GST (Total)</p>
                <p className="mt-1 font-mono font-semibold text-blue-700 tabular-nums">
                  {formatINR(fs.outputGst)}
                </p>
              </div>
              <div className="p-3 border border-slate-200 rounded-md">
                <p className="text-slate-500">Input Tax Credit</p>
                <p className="mt-1 font-mono font-semibold text-emerald-700 tabular-nums">
                  {formatINR(fs.inputTaxCredit)}
                </p>
              </div>
              <div className="p-3 border border-slate-200 rounded-md bg-slate-50">
                <p className="text-slate-600 font-medium">Net GST Est.</p>
                <p className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                  {formatINR(fs.netGstLiability)}
                </p>
              </div>
              <div className="p-3 border border-slate-200 rounded-md bg-slate-50">
                <p className="text-slate-600 font-medium">Verified vs Unverified</p>
                <p className="mt-1 font-mono text-[11px] text-emerald-700 tabular-nums">
                  Verified: {formatINR(fs.verifiedGstLiability)}
                </p>
                <p className="font-mono text-[11px] text-amber-700 tabular-nums">
                  Est.: {formatINR(fs.unverifiedGstEstimate)}
                </p>
              </div>
            </div>

            {/* Transaction Ledger with GST Verification Toggle */}
            <div className="overflow-x-auto max-h-80 border border-slate-200 rounded-md">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Invoice</th>
                    <th className="py-2.5 px-3">Party</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3 text-right">Taxable Value</th>
                    <th className="py-2.5 px-3 text-right">GST</th>
                    <th className="py-2.5 px-3">Direction</th>
                    <th className="py-2.5 px-3 text-right">Reconciliation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.transactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-mono whitespace-nowrap">{tx.transactionDate}</td>
                      <td className="py-2 px-3 font-mono">{tx.invoiceNumber || '—'}</td>
                      <td className="py-2 px-3">{tx.partyName || tx.description || '—'}</td>
                      <td className="py-2 px-3 capitalize">{tx.transactionType}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {formatINR(tx.taxableValue)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {formatINR(tx.gstAmount)}
                      </td>
                      <td className="py-2 px-3 capitalize">{tx.gstDirection}</td>
                      <td className="py-2 px-3 text-right">
                        {currentUser.role !== 'client' ? (
                          <button
                            type="button"
                            onClick={() => handleToggleGstVerified(tx)}
                            className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                              tx.gstVerified
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {tx.gstVerified ? 'Verified' : 'Estimate'}
                          </button>
                        ) : (
                          <span>{tx.gstVerified ? 'Verified' : 'Estimate'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {data.transactions.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-500">
                        No validated transactions for FY {selectedFy}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Monthly Trend & Expense Breakdown Charts */}
          {data.monthlyTrend.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <h4 className="text-sm font-semibold text-slate-900 mb-4">
                  Monthly Sales, Purchases & Expenses
                </h4>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.monthlyTrend}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis
                        tick={{ fontSize: 11 }}
                        tickFormatter={(v) => `₹${Math.round(v / 1000)}k`}
                      />
                      <Tooltip formatter={(val) => formatINR(Number(val ?? 0))} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="sales" name="Sales" fill="#0f172a" />
                      <Bar dataKey="purchases" name="Purchases" fill="#2563eb" />
                      <Bar dataKey="expenses" name="Expenses" fill="#64748b" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <h4 className="text-sm font-semibold text-slate-900 mb-4">
                  Expense & Procurement Category Breakdown
                </h4>
                <div className="space-y-3">
                  {fs.expenseBreakdown.map((item) => {
                    const max = fs.expenseBreakdown[0]?.amount || 1;
                    const pct = Math.round((item.amount / max) * 100);
                    return (
                      <div key={item.category} className="text-xs">
                        <div className="flex justify-between mb-1">
                          <span className="font-medium text-slate-700">{item.category}</span>
                          <span className="font-mono text-slate-900 tabular-nums">
                            {formatINR(item.amount)}
                          </span>
                        </div>
                        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-slate-800 rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                  {fs.expenseBreakdown.length === 0 && (
                    <p className="text-xs text-slate-500">No expense categories recorded.</p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: WEEKLY REPORTS */}
      {activeTab === 'weekly' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Weekly Financial & GST Reports (FY {selectedFy})
              </h3>
              <p className="text-xs text-slate-500">
                Automatically grouped by ISO week from uploaded transaction dates with Week-on-Week comparisons
              </p>
            </div>
            {currentUser.role !== 'client' && (
              <button
                type="button"
                onClick={() => handleGenerateReport('weekly')}
                disabled={generating}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {generating ? 'Generating...' : 'Generate Weekly Reports'}
              </button>
            )}
          </div>

          {weeklyReports.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h4 className="text-xs font-semibold text-slate-700 mb-3">
                Weekly Sales vs Expenses Trajectory
              </h4>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={[...weeklyReports].reverse().map((r) => ({
                      week: r.periodLabel.split(' ')[0],
                      sales: r.summaryData.totalSales,
                      purchases: r.summaryData.totalPurchases,
                      expenses: r.summaryData.totalExpenses,
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="week" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                    <Tooltip formatter={(val) => formatINR(Number(val ?? 0))} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar dataKey="sales" name="Sales" fill="#0f172a" />
                    <Bar dataKey="purchases" name="Purchases" fill="#2563eb" />
                    <Bar dataKey="expenses" name="Expenses" fill="#94a3b8" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="space-y-4">
            {weeklyReports.map((rep) => (
              <ReportDetailCard
                key={rep.id}
                report={rep}
                clientName={client.companyName}
                gstin={client.gstin}
                transactions={data.transactions}
                canApprove={
                  currentUser.role === 'super_admin' || currentUser.permissions.canApproveReports
                }
                onStatusChange={handleReportStatus}
              />
            ))}
            {weeklyReports.length === 0 && (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
                No weekly reports generated for FY {selectedFy} yet. Click "Generate Weekly Reports" above.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: MONTHLY REPORTS */}
      {activeTab === 'monthly' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Monthly Financial & P&L Reports (FY {selectedFy})
              </h3>
              <p className="text-xs text-slate-500">
                Select any month or generate all active months in the selected Financial Year
              </p>
            </div>
            {currentUser.role !== 'client' && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="month"
                  value={selectedMonthKey}
                  onChange={(e) => setSelectedMonthKey(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <button
                  type="button"
                  onClick={() => handleGenerateReport('monthly', selectedMonthKey)}
                  disabled={generating}
                  className="px-3 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                >
                  Generate Selected Month
                </button>
                <button
                  type="button"
                  onClick={() => handleGenerateReport('monthly')}
                  disabled={generating}
                  className="px-3 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                >
                  Generate All FY Months
                </button>
              </div>
            )}
          </div>

          {monthlyReports.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h4 className="text-xs font-semibold text-slate-700 mb-3">
                Monthly Sales & Net GST Trend
              </h4>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={[...monthlyReports].reverse().map((r) => ({
                      month: r.periodLabel,
                      sales: r.summaryData.totalSales,
                      gst: r.summaryData.netGstLiability,
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                    <Tooltip formatter={(val) => formatINR(Number(val ?? 0))} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Area type="monotone" dataKey="sales" name="Monthly Sales" stroke="#0f172a" fill="#e2e8f0" />
                    <Area type="monotone" dataKey="gst" name="Net GST Est." stroke="#2563eb" fill="#dbeafe" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="space-y-4">
            {monthlyReports.map((rep) => (
              <ReportDetailCard
                key={rep.id}
                report={rep}
                clientName={client.companyName}
                gstin={client.gstin}
                transactions={data.transactions}
                canApprove={
                  currentUser.role === 'super_admin' || currentUser.permissions.canApproveReports
                }
                onStatusChange={handleReportStatus}
              />
            ))}
            {monthlyReports.length === 0 && (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
                No monthly reports generated for FY {selectedFy} yet.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 6: PREVIOUS FINANCIAL YEAR RECORDS */}
      {activeTab === 'historical' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h3 className="text-sm font-semibold text-slate-900">
              Historical Financial Year Comparison
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-3 px-4">Financial Year</th>
                  <th className="py-3 px-4 text-right">Transactions</th>
                  <th className="py-3 px-4 text-right">Total Sales</th>
                  <th className="py-3 px-4 text-right">Total Purchases</th>
                  <th className="py-3 px-4 text-right">Total Expenses</th>
                  <th className="py-3 px-4 text-right">Net P&L</th>
                  <th className="py-3 px-4 text-right">Net GST Est.</th>
                  <th className="py-3 px-4 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.historicalFySummaries.map((h) => (
                  <tr key={h.financialYear} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                      FY {h.financialYear}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {h.summary.transactionCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatINR(h.summary.totalSales)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatINR(h.summary.totalPurchases)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatINR(h.summary.totalExpenses)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {h.summary.profitCalculable
                        ? formatINR(h.summary.netProfitLoss)
                        : 'Incomplete'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatINR(h.summary.netGstLiability)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFy(h.financialYear);
                          setActiveTab('analytics');
                        }}
                        className="text-blue-700 hover:underline font-medium cursor-pointer"
                      >
                        View FY
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 7: DOWNLOADABLE REPORTS */}
      {activeTab === 'downloads' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h3 className="text-sm font-semibold text-slate-900">
              Downloadable Report Vault — {client.companyName}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Export branded consultancy PDF reports, multi-sheet Excel workbooks, or processed CSV ledgers
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Period</th>
                  <th className="py-3 px-4">FY</th>
                  <th className="py-3 px-4 text-right">Sales</th>
                  <th className="py-3 px-4 text-right">Net GST Est.</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Download Formats</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.reports.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 uppercase font-medium text-slate-800">
                      {r.reportType}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">{r.periodLabel}</td>
                    <td className="py-3 px-4 font-mono">{r.financialYear}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatINR(r.summaryData.totalSales)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatINR(r.summaryData.netGstLiability)}
                    </td>
                    <td className="py-3 px-4 capitalize">{r.status.replace('_', ' ')}</td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => exportReportAsPdf(r, client.companyName, client.gstin)}
                        className="px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-100 font-medium cursor-pointer"
                      >
                        PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => exportReportAsExcel(r, client.companyName, data.transactions)}
                        className="px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-100 font-medium cursor-pointer"
                      >
                        Excel
                      </button>
                      <button
                        type="button"
                        onClick={() => exportReportAsCsv(r, client.companyName, data.transactions)}
                        className="px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-100 font-medium cursor-pointer"
                      >
                        CSV
                      </button>
                    </td>
                  </tr>
                ))}
                {data.reports.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      No downloadable reports generated yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 8: PENDING TASKS & NOTES */}
      {activeTab === 'tasks' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {currentUser.role !== 'client' && (
            <form
              onSubmit={handleAddTaskOrNote}
              className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs h-fit"
            >
              <h3 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-100">
                Add Task or Audit Note
              </h3>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Type</label>
                <select
                  value={newTask.itemType}
                  onChange={(e) =>
                    setNewTask({ ...newTask, itemType: e.target.value as 'task' | 'note' })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
                >
                  <option value="task">Pending Compliance Task</option>
                  <option value="note">Working Paper Note</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Title *</label>
                <input
                  required
                  value={newTask.title}
                  onChange={(e) => setNewTask({ ...newTask, title: e.target.value })}
                  placeholder="e.g., Follow up on missing October purchase invoices"
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Details</label>
                <textarea
                  rows={3}
                  value={newTask.details}
                  onChange={(e) => setNewTask({ ...newTask, details: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={newTask.dueDate}
                    onChange={(e) => setNewTask({ ...newTask, dueDate: e.target.value })}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Priority</label>
                  <select
                    value={newTask.priority}
                    onChange={(e) =>
                      setNewTask({
                        ...newTask,
                        priority: e.target.value as 'low' | 'medium' | 'high',
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </div>
              </div>
              <button
                type="submit"
                className="w-full flex items-center justify-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Save Item</span>
              </button>
            </form>
          )}

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-100">
              Client Tasks & Working Notes ({data.tasksAndNotes.length})
            </h3>
            {data.tasksAndNotes.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No pending tasks or audit notes recorded for this client.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.tasksAndNotes.map((item) => (
                  <div
                    key={item.id}
                    className="py-3 flex items-start justify-between gap-4 text-xs"
                  >
                    <div className="flex items-start gap-3">
                      {item.itemType === 'task' && (
                        <button
                          type="button"
                          onClick={() => handleToggleTask(item)}
                          className="mt-0.5 text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          {item.completed ? (
                            <CheckSquare className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      )}
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-medium ${
                              item.completed ? 'line-through text-slate-400' : 'text-slate-900'
                            }`}
                          >
                            {item.title}
                          </span>
                          <span className="text-[11px] text-slate-500 uppercase">
                            · {item.itemType} · {item.priority}
                          </span>
                        </div>
                        {item.details && (
                          <p className="mt-1 text-slate-600">{item.details}</p>
                        )}
                        {item.dueDate && (
                          <p className="mt-1 font-mono text-[11px] text-slate-500">
                            Due: {item.dueDate}
                          </p>
                        )}
                      </div>
                    </div>
                    {currentUser.role !== 'client' && (
                      <button
                        type="button"
                        onClick={() => handleDeleteTask(item.id)}
                        className="text-slate-400 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ReportDetailCard({
  report,
  clientName,
  gstin,
  transactions,
  canApprove,
  onStatusChange,
}: {
  report: FinancialReport;
  clientName: string;
  gstin?: string;
  transactions: TransactionRecord[];
  canApprove: boolean;
  onStatusChange: (id: number, status: 'approved' | 'needs_revision') => void;
}) {
  const s = report.summaryData;
  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2.5">
            <h4 className="text-sm font-semibold text-slate-900">{report.periodLabel}</h4>
            <span
              className={`px-2 py-0.5 text-[11px] font-medium rounded ${
                report.status === 'approved'
                  ? 'bg-emerald-50 text-emerald-700'
                  : report.status === 'needs_revision'
                  ? 'bg-red-50 text-red-700'
                  : 'bg-blue-50 text-blue-700'
              }`}
            >
              {report.status.replace('_', ' ')}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 font-mono">
            {report.periodStart} to {report.periodEnd} · {s.transactionCount} transactions
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportReportAsPdf(report, clientName, gstin)}
            className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={() => exportReportAsExcel(report, clientName, transactions)}
            className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
          >
            Excel
          </button>
          <button
            type="button"
            onClick={() => exportReportAsCsv(report, clientName, transactions)}
            className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
          >
            CSV
          </button>
          {canApprove && report.status !== 'approved' && (
            <button
              type="button"
              onClick={() => onStatusChange(report.id, 'approved')}
              className="px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded hover:bg-emerald-800 cursor-pointer"
            >
              Approve
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
        <div>
          <p className="text-slate-500">Sales</p>
          <p className="font-mono font-semibold text-slate-900 tabular-nums">
            {formatINR(s.totalSales)}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Purchases</p>
          <p className="font-mono font-semibold text-slate-900 tabular-nums">
            {formatINR(s.totalPurchases)}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Expenses</p>
          <p className="font-mono font-semibold text-slate-900 tabular-nums">
            {formatINR(s.totalExpenses)}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Output GST</p>
          <p className="font-mono font-semibold text-blue-700 tabular-nums">
            {formatINR(s.outputGst)}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Input ITC</p>
          <p className="font-mono font-semibold text-emerald-700 tabular-nums">
            {formatINR(s.inputTaxCredit)}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Growth vs Prior</p>
          <p className="font-mono font-semibold text-slate-900 tabular-nums">
            {s.growthPct !== null ? `${s.growthPct > 0 ? '+' : ''}${s.growthPct}%` : 'N/A'}
          </p>
        </div>
      </div>

      <div className="text-xs text-slate-600 space-y-1 pt-2 border-t border-slate-100">
        {s.observations.map((o, i) => (
          <p key={i}>• {o}</p>
        ))}
      </div>
    </div>
  );
}
