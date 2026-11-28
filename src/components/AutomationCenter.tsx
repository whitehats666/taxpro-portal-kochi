import { useEffect, useState, useCallback } from 'react';
import { Play, RotateCcw, BellOff } from 'lucide-react';
import { apiFetch } from '../lib/apiClient.ts';
import type { AppUser, AutomationJobItem, NotificationItem } from '../types/taxpro.ts';

interface AutomationCenterProps {
  currentUser: AppUser;
  notifications: NotificationItem[];
  onRefreshNotifications: () => void;
}

const JOB_DEFINITIONS = [
  {
    jobType: 'weekly_report',
    title: 'Weekly Report Generator',
    description: 'Scans active client ledgers and generates missing ISO weekly performance & GST summaries.',
  },
  {
    jobType: 'monthly_report',
    title: 'Monthly Report Generator',
    description: 'Compiles monthly P&L, MoM growth percentages, and GST summaries across all active clients.',
  },
  {
    jobType: 'missing_upload_check',
    title: 'Missing Upload Monitor',
    description: 'Alerts assigned admins when an active client has no uploaded ledger for the current month.',
  },
  {
    jobType: 'pending_review_reminder',
    title: 'Pending Report Reminders',
    description: 'Dispatches review reminders for generated financial reports awaiting partner approval.',
  },
] as const;

export function AutomationCenter({
  currentUser,
  notifications,
  onRefreshNotifications,
}: AutomationCenterProps) {
  const [jobs, setJobs] = useState<AutomationJobItem[]>([]);
  const [runningType, setRunningType] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    try {
      const res = await apiFetch<{ jobs: AutomationJobItem[] }>('/api/automation/jobs');
      setJobs(res.jobs);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load automation history');
    }
  }, []);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const handleRunJob = async (jobType: string) => {
    setRunningType(jobType);
    setError(null);
    try {
      await apiFetch('/api/automation/run', {
        method: 'POST',
        body: JSON.stringify({ jobType }),
      });
      await loadJobs();
      onRefreshNotifications();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Job execution failed');
    } finally {
      setRunningType(null);
    }
  };

  const handleMarkAllRead = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    onRefreshNotifications();
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Scheduled Job Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {JOB_DEFINITIONS.map((def) => (
          <div
            key={def.jobType}
            className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4"
          >
            <div>
              <h3 className="text-sm font-semibold text-slate-900">{def.title}</h3>
              <p className="mt-1 text-xs text-slate-600">{def.description}</p>
            </div>
            {currentUser.role === 'super_admin' && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => handleRunJob(def.jobType)}
                  disabled={runningType === def.jobType}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>
                    {runningType === def.jobType ? 'Running...' : 'Run Now'}
                  </span>
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Job Execution History & Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100">
            <h3 className="text-sm font-semibold text-slate-900">
              Automation Job Execution History
            </h3>
          </div>
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-4">Job Type</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Processed</th>
                  <th className="py-2.5 px-4">Run Time</th>
                  <th className="py-2.5 px-4 text-right">Retry</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobs.map((j) => (
                  <tr key={j.id}>
                    <td className="py-2.5 px-4 font-medium text-slate-800">
                      {j.jobType.replace(/_/g, ' ')}
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`px-2 py-0.5 text-[11px] font-medium rounded ${
                          j.status === 'completed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : j.status === 'failed'
                            ? 'bg-red-50 text-red-700'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {j.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {j.processedCount}
                    </td>
                    <td className="py-2.5 px-4 text-slate-500">
                      {new Date(j.lastRunAt).toLocaleString('en-IN', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {currentUser.role === 'super_admin' && j.status === 'failed' && (
                        <button
                          type="button"
                          onClick={() => handleRunJob(j.jobType)}
                          className="inline-flex items-center gap-1 text-blue-700 hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Retry</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {jobs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      No scheduled jobs executed yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Notifications & Reminders */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Alerts & Reminders ({notifications.filter((n) => !n.isRead).length} unread)
            </h3>
            {notifications.length > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <BellOff className="w-3.5 h-3.5" />
                <span>Mark all read</span>
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
            {notifications.map((n) => (
              <div
                key={n.id}
                className={`p-4 text-xs ${n.isRead ? 'bg-white' : 'bg-blue-50/40'}`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">{n.title}</span>
                  <span className="text-[11px] text-slate-400">
                    {new Date(n.createdAt).toLocaleDateString('en-IN')}
                  </span>
                </div>
                <p className="mt-1 text-slate-600">{n.message}</p>
              </div>
            ))}
            {notifications.length === 0 && (
              <div className="p-8 text-center text-xs text-slate-500">
                No alerts or reminders right now.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
