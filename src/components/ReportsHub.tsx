import { useEffect, useState, useCallback } from 'react';
import { FileDown, CheckCircle } from 'lucide-react';
import { apiFetch } from '../lib/apiClient.ts';
import {
  exportConsolidatedReports,
  exportReportAsCsv,
  exportReportAsExcel,
  exportReportAsPdf,
} from '../lib/reportExporter.ts';
import { formatINR, type AppUser, type FinancialReport } from '../types/taxpro.ts';

interface ReportsHubProps {
  currentUser: AppUser;
  onOpenClient: (clientId: number) => void;
}

export function ReportsHub({ currentUser, onOpenClient }: ReportsHubProps) {
  const [reports, setReports] = useState<FinancialReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<'all' | 'weekly' | 'monthly'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'awaiting_review' | 'approved' | 'needs_revision'>('all');
  const [fyFilter, setFyFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ reports: FinancialReport[] }>('/api/reports');
      setReports(res.reports);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load reports');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const handleStatusChange = async (id: number, status: 'approved' | 'needs_revision') => {
    try {
      await apiFetch(`/api/reports/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadReports();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update report status');
    }
  };

  const filtered = reports.filter((r) => {
    if (typeFilter !== 'all' && r.reportType !== typeFilter) return false;
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (fyFilter && r.financialYear !== fyFilter) return false;
    return true;
  });

  const canConsolidated =
    currentUser.role === 'super_admin' || currentUser.permissions.canExportConsolidated;
  const canApprove =
    currentUser.role === 'super_admin' || currentUser.permissions.canApproveReports;

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Filter & Consolidated Export Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(['all', 'weekly', 'monthly'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-3 py-1.5 text-xs font-medium rounded capitalize cursor-pointer ${
                  typeFilter === t
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
          >
            <option value="all">All Statuses</option>
            <option value="awaiting_review">Awaiting Review</option>
            <option value="approved">Approved</option>
            <option value="needs_revision">Needs Revision</option>
          </select>

          <select
            value={fyFilter}
            onChange={(e) => setFyFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
          >
            <option value="">All Financial Years</option>
            <option value="2026-27">FY 2026-27</option>
            <option value="2025-26">FY 2025-26</option>
            <option value="2024-25">FY 2024-25</option>
          </select>
        </div>

        {canConsolidated && filtered.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500">Consolidated Export:</span>
            <button
              type="button"
              onClick={() => exportConsolidatedReports(filtered, 'pdf')}
              className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={() => exportConsolidatedReports(filtered, 'xlsx')}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Excel
            </button>
            <button
              type="button"
              onClick={() => exportConsolidatedReports(filtered, 'csv')}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              CSV
            </button>
          </div>
        )}
      </div>

      {/* Reports Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-3 px-4">Client</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Period</th>
                <th className="py-3 px-4">FY</th>
                <th className="py-3 px-4 text-right">Sales</th>
                <th className="py-3 px-4 text-right">Net GST Est.</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions & Exports</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    Loading reports...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    No reports found matching current filters.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => onOpenClient(r.clientId)}
                        className="font-medium text-blue-700 hover:underline text-left cursor-pointer"
                      >
                        {r.companyName || `Client #${r.clientId}`}
                      </button>
                      <div className="text-[11px] font-mono text-slate-500">{r.clientCode}</div>
                    </td>
                    <td className="py-3 px-4 uppercase font-medium text-slate-700">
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
                    <td className="py-3 px-4">
                      <span
                        className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded ${
                          r.status === 'approved'
                            ? 'bg-emerald-50 text-emerald-700'
                            : r.status === 'needs_revision'
                            ? 'bg-red-50 text-red-700'
                            : 'bg-blue-50 text-blue-700'
                        }`}
                      >
                        {r.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      {canApprove && r.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(r.id, 'approved')}
                          className="inline-flex items-center gap-1 px-2 py-1 bg-emerald-50 text-emerald-700 rounded hover:bg-emerald-100 cursor-pointer"
                        >
                          <CheckCircle className="w-3 h-3" />
                          <span>Approve</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          exportReportAsPdf(r, r.companyName || 'Client', r.gstin)
                        }
                        className="px-2 py-1 border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                      >
                        PDF
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          exportReportAsExcel(r, r.companyName || 'Client')
                        }
                        className="px-2 py-1 border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                      >
                        Excel
                      </button>
                      <button
                        type="button"
                        onClick={() => exportReportAsCsv(r, r.companyName || 'Client')}
                        className="px-2 py-1 border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                      >
                        CSV
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
