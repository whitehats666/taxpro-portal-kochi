import { ShieldCheck, Lock, FileSpreadsheet, BarChart3 } from 'lucide-react';
import { BrandMark } from './BrandMark.tsx';

interface LoginScreenProps {
  onSignIn: () => Promise<void>;
  loading: boolean;
  errorMessage: string | null;
  pendingEmail: string | null;
}

export function LoginScreen({
  onSignIn,
  loading,
  errorMessage,
  pendingEmail,
}: LoginScreenProps) {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Left Brand & Enterprise Capabilities Panel */}
      <div className="lg:w-[46%] bg-slate-900 text-white p-8 lg:p-14 flex flex-col justify-between">
        <div>
          <BrandMark light />
          <div className="mt-14 max-w-md">
            <p className="text-xs font-medium tracking-wider text-slate-400 uppercase">
              Practice Management & Financial Analytics
            </p>
            <h1 className="mt-3 text-3xl lg:text-4xl font-semibold tracking-tight text-white [text-wrap:balance]">
              Precision tax operations for modern Indian consultancies
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-slate-300">
              Manage multi-admin client assignments, validate heterogeneous Excel, CSV, and tabular PDF ledgers, reconcile GST estimates, and publish audit-ready weekly and monthly financial reports.
            </p>
          </div>
        </div>

        <div className="mt-12 grid grid-cols-1 sm:grid-cols-2 gap-6 border-t border-slate-800 pt-8">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-medium text-white">Role-Isolated Access</h2>
              <p className="mt-1 text-xs text-slate-400">
                Strict Super Admin, Employee Admin, and Client Portal separation with PAN masking.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <FileSpreadsheet className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-medium text-white">Custom Column Mapping</h2>
              <p className="mt-1 text-xs text-slate-400">
                Reusable client mapping templates with duplicate and date validation.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <BarChart3 className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-medium text-white">GST & Weekly Reporting</h2>
              <p className="mt-1 text-xs text-slate-400">
                Output GST vs ITC estimates alongside automated weekly and monthly PDF/Excel exports.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-medium text-white">Immutable Audit Logs</h2>
              <p className="mt-1 text-xs text-slate-400">
                30-minute inactivity session lock and full activity tracking across all datasets.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sign-In Card */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8">
          <h2 className="text-xl font-semibold text-slate-900">
            Sign in to TaxPro Portal
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Authenticate with your firm Google Workspace account to access your authorized clients and financial workspace.
          </p>

          {pendingEmail && (
            <div className="mt-5 p-4 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-900">
              <p className="font-medium">Account Awaiting Activation</p>
              <p className="mt-1 text-xs text-amber-800">
                Your account ({pendingEmail}) has been registered and is pending Super Admin approval. Contact your firm administrator to activate access.
              </p>
            </div>
          )}

          {errorMessage && !pendingEmail && (
            <div className="mt-5 p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              {errorMessage}
            </div>
          )}

          <button
            type="button"
            onClick={onSignIn}
            disabled={loading}
            className="mt-6 w-full flex items-center justify-center gap-3 px-4 py-3 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
              />
            </svg>
            <span>{loading ? 'Verifying Credentials...' : 'Continue with Google Sign-In'}</span>
          </button>

          <div className="mt-6 pt-5 border-t border-slate-100 text-xs text-slate-500 space-y-1.5">
            <p>Access Levels Supported:</p>
            <p className="text-slate-600">
              Super Admin · Assigned Admin / Analyst · Client Portal (Read-Only Approved Reports)
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
