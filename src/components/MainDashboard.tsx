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
} from 'recharts';
import {
  ArrowRight,
  Database,
  RefreshCw,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient.ts';
import {
  formatINR,
  type AppUser,
  type AuditLogItem,
  type ClientSummaryRow,
  type NotificationItem,
  type ReportSummaryPayload,
} from '../types/taxpro.ts';

interface DashboardResponse {
  kpis: {
    totalClients: number;
    activeClients: number;
    inactiveClients: number;
    pendingUploads: number;
    reportsGenerated: number;
    reportsAwaitingReview: number;
  };
  overallSummary: ReportSummaryPayload;
  monthlyOverview: Array<{
    month: string;
    label: string;
    sales: number;
    purchases: number;
    expenses: number;
    gstCollected: number;
    gstPaid: number;
  }>;
  recentActivities: AuditLogItem[];
  notifications: NotificationItem[];
  clientsSummary: ClientSummaryRow[];
  adminsList: Array<{ id: number; fullName: string; role: string }>;
}

interface MainDashboardProps {
  currentUser: AppUser;
  onOpenClient: (clientId: number) => void;
  onNavigate: (tab: string) => void;
}

export function MainDashboard({
  currentUser,
  onOpenClient,
  onNavigate,
}: MainDashboardProps) {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [financialYear, setFinancialYear] = useState('');
  const [month, setMonth] = useState('');
  const [clientId, setClientId] = useState('');
  const [adminId, setAdminId] = useState('');
  const [reportStatus, setReportStatus] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (financialYear) qs.set('financialYear', financialYear);
      if (month) qs.set('month', month);
      if (clientId) qs.set('clientId', clientId);
      if (adminId) qs.set('adminId', adminId);
      if (reportStatus) qs.set('reportStatus', reportStatus);
      const res = await apiFetch<DashboardResponse>(`/api/dashboard?${qs.toString()}`);
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [financialYear, month, clientId, adminId, reportStatus]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleSeedSample = async () => {
    setSeeding(true);
    try {
      await apiFetch('/api/admin/seed-sample', { method: 'POST' });
      await loadDashboard();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load sample practice data');
    } finally {
      setSeeding(false);
    }
  };

  const resetFilters = () => {
    setFinancialYear('');
    setMonth('');
    setClientId('');
    setAdminId('');
    setReportStatus('');
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
        <div className="h-80 bg-white border border-slate-200 rounded-lg animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800 flex items-center justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadDashboard}
            className="text-xs font-medium underline cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Empty Practice Onboarding Banner for Super Admin */}
      {data && data.kpis.totalClients === 0 && currentUser.role === 'super_admin' && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Welcome to TaxPro Consultancy Workspace
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Your database is ready. Register your first client manually or load a sample Indian SME portfolio to explore analytics, GST reconciliation, and automated reports.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('clients')}
              className="px-4 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              Add Client Manually
            </button>
            <button
              type="button"
              onClick={handleSeedSample}
              disabled={seeding}
              className="flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{seeding ? 'Populating...' : 'Load Sample Portfolio'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Client
            </label>
            <select
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
            >
              <option value="">All Authorized Clients</option>
              {data?.clientsSummary.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.companyName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Financial Year
            </label>
            <select
              value={financialYear}
              onChange={(e) => setFinancialYear(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
            >
              <option value="">All Financial Years</option>
              <option value="2026-27">FY 2026-27</option>
              <option value="2025-26">FY 2025-26</option>
              <option value="2024-25">FY 2024-25</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Month
            </label>
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
            />
          </div>
          {currentUser.role === 'super_admin' && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Assigned Admin
              </label>
              <select
                value={adminId}
                onChange={(e) => setAdminId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
              >
                <option value="">All Admins</option>
                {data?.adminsList.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Report Status
            </label>
            <select
              value={reportStatus}
              onChange={(e) => setReportStatus(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
            >
              <option value="">All Statuses</option>
              <option value="awaiting_review">Awaiting Review</option>
              <option value="approved">Approved</option>
              <option value="needs_revision">Needs Revision</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetFilters}
              className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={loadDashboard}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </div>

      {/* 6 Primary Operational KPIs */}
      {data && (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Total Clients</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
              {data.kpis.totalClients}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Active Clients</p>
            <p className="mt-2 text-2xl font-semibold text-emerald-700 tabular-nums">
              {data.kpis.activeClients}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Inactive Clients</p>
            <p className="mt-2 text-2xl font-semibold text-slate-600 tabular-nums">
              {data.kpis.inactiveClients}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Pending Uploads</p>
            <p className="mt-2 text-2xl font-semibold text-amber-700 tabular-nums">
              {data.kpis.pendingUploads}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Reports Generated</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
              {data.kpis.reportsGenerated}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Awaiting Review</p>
            <p className="mt-2 text-2xl font-semibold text-blue-700 tabular-nums">
              {data.kpis.reportsAwaitingReview}
            </p>
          </div>
        </div>
      )}

      {/* Monthly Financial Overview & Aggregate Totals */}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Monthly Financial Overview
                </h2>
                <p className="text-xs text-slate-500">
                  Aggregated outward sales, procurement purchases, and operating expenses across authorized clients
                </p>
              </div>
              <span className="text-xs text-slate-500 tabular-nums">
                {data.overallSummary.transactionCount} validated transactions
              </span>
            </div>

            {data.monthlyOverview.length === 0 ? (
              <div className="h-72 flex flex-col items-center justify-center text-center text-slate-500">
                <p className="text-sm font-medium text-slate-700">No transaction data for selected filters</p>
                <p className="mt-1 text-xs">
                  Upload client Excel, CSV, or PDF datasets to view monthly turnover and GST charts.
                </p>
              </div>
            ) : (
              <div className="h-72 mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.monthlyOverview}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#475569' }} />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#475569' }}
                      tickFormatter={(v) => `₹${Math.round(v / 1000)}k`}
                    />
                    <Tooltip
                      formatter={(val) => formatINR(Number(val ?? 0))}
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        borderColor: '#cbd5e1',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="sales" name="Sales" fill="#0f172a" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="purchases" name="Purchases" fill="#2563eb" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="expenses" name="Expenses" fill="#64748b" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Portfolio Financial Summary Column */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900 pb-4 border-b border-slate-100">
                Portfolio Financial Snapshot
              </h2>
              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600">Total Outward Sales</dt>
                  <dd className="font-mono font-medium text-slate-900 tabular-nums">
                    {formatINR(data.overallSummary.totalSales)}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600">Total Purchases</dt>
                  <dd className="font-mono font-medium text-slate-900 tabular-nums">
                    {formatINR(data.overallSummary.totalPurchases)}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600">Total Expenses</dt>
                  <dd className="font-mono font-medium text-slate-900 tabular-nums">
                    {formatINR(data.overallSummary.totalExpenses)}
                  </dd>
                </div>
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                  <dt className="text-slate-600">Output GST (Est.)</dt>
                  <dd className="font-mono font-medium text-blue-700 tabular-nums">
                    {formatINR(data.overallSummary.outputGst)}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600">Input Tax Credit (Est.)</dt>
                  <dd className="font-mono font-medium text-emerald-700 tabular-nums">
                    {formatINR(data.overallSummary.inputTaxCredit)}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="font-medium text-slate-800">Net GST Position (Est.)</dt>
                  <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatINR(data.overallSummary.netGstLiability)}
                  </dd>
                </div>
              </dl>
            </div>
            <p className="mt-5 pt-3 border-t border-slate-100 text-[11px] leading-relaxed text-slate-500">
              GST metrics reflect analytical estimates from uploaded client registers and require GSTR-2B reconciliation prior to filing.
            </p>
          </div>
        </div>
      )}

      {/* Client Roster Preview + Recent Activity */}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Authorized Client Portfolio
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('clients')}
                className="text-xs font-medium text-blue-700 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
              >
                <span>Open Directory</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <th className="py-2.5 px-4">Client ID</th>
                    <th className="py-2.5 px-4">Company</th>
                    <th className="py-2.5 px-4">GSTIN</th>
                    <th className="py-2.5 px-4">Assigned Admin</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {data.clientsSummary.slice(0, 6).map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                        {c.clientCode}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{c.companyName}</div>
                        <div className="text-slate-500">{c.ownerName}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700">{c.gstin}</td>
                      <td className="py-3 px-4 text-slate-700">{c.assignedAdminName}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded ${
                            c.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {c.status === 'active' ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenClient(c.id)}
                          className="text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                        >
                          Open Workspace
                        </button>
                      </td>
                    </tr>
                  ))}
                  {data.clientsSummary.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        No clients match the current filter criteria.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h2 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-100">
              Recent Activity Log
            </h2>
            <div className="mt-3 space-y-3 max-h-80 overflow-y-auto">
              {data.recentActivities.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No recent activities logged yet.</p>
              ) : (
                data.recentActivities.map((act) => (
                  <div
                    key={act.id}
                    className="pb-3 border-b border-slate-100 last:border-b-0 text-xs"
                  >
                    <div className="font-medium text-slate-900">
                      {act.action.replace(/_/g, ' ')}
                    </div>
                    <div className="mt-0.5 text-slate-500">
                      {act.userEmail || 'System'} ·{' '}
                      {new Date(act.createdAt).toLocaleString('en-IN', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
