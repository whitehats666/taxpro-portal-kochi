import { useEffect, useState, useCallback } from 'react';
import { UserPlus, Download, Shield, Trash2 } from 'lucide-react';
import { apiDownload, apiFetch } from '../lib/apiClient.ts';
import type {
  AdminPermissions,
  AppUser,
  AuditLogItem,
  ClientSummaryRow,
  UserRole,
} from '../types/taxpro.ts';

interface AdminSecurityConsoleProps {
  currentUser: AppUser;
}

export function AdminSecurityConsole({ currentUser }: AdminSecurityConsoleProps) {
  const [users, setUsers] = useState<AppUser[]>([]);
  const [clients, setClients] = useState<ClientSummaryRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newUser, setNewUser] = useState({
    email: '',
    fullName: '',
    role: 'admin' as UserRole,
    assignedClientId: '',
    mfaEnabled: true,
    permissions: {
      canViewPan: false,
      canUpload: true,
      canGenerateReports: true,
      canApproveReports: false,
      canExportConsolidated: false,
    } as AdminPermissions,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, cRes, aRes] = await Promise.all([
        apiFetch<{ users: AppUser[] }>('/api/users'),
        apiFetch<{ clients: ClientSummaryRow[] }>('/api/clients'),
        apiFetch<{ logs: AuditLogItem[] }>('/api/audit-logs'),
      ]);
      setUsers(uRes.users);
      setClients(cRes.clients);
      setAuditLogs(aRes.logs);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load security console');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          ...newUser,
          assignedClientId: newUser.assignedClientId
            ? Number(newUser.assignedClientId)
            : null,
        }),
      });
      setNewUser({
        email: '',
        fullName: '',
        role: 'admin',
        assignedClientId: '',
        mfaEnabled: true,
        permissions: {
          canViewPan: false,
          canUpload: true,
          canGenerateReports: true,
          canApproveReports: false,
          canExportConsolidated: false,
        },
      });
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create user');
    }
  };

  const handleToggleStatus = async (u: AppUser) => {
    await apiFetch(`/api/users/${u.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: u.status === 'active' ? 'inactive' : 'active' }),
    });
    await loadData();
  };

  const handleTogglePermission = async (
    u: AppUser,
    permKey: keyof AdminPermissions
  ) => {
    const updatedPerms: AdminPermissions = {
      ...u.permissions,
      [permKey]: !u.permissions[permKey],
    };
    await apiFetch(`/api/users/${u.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ permissions: updatedPerms }),
    });
    await loadData();
  };

  const handleDeleteUser = async (id: number) => {
    try {
      await apiFetch(`/api/users/${id}`, { method: 'DELETE' });
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to delete user');
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Security Policy & Database Backup Banner */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Shield className="w-5 h-5 text-slate-800 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Practice Security Governance & Database Backups
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Automatic 30-minute inactivity session expiry is active. PAN numbers are masked by default and logged on reveal. Google Workspace MFA enforcement is managed via organization identity policy.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() =>
            apiDownload(
              '/api/admin/backup',
              `taxpro-backup-${new Date().toISOString().slice(0, 10)}.json`
            )
          }
          className="flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>Export Full DB Snapshot (JSON)</span>
        </button>
      </div>

      {/* Add Admin / Client Portal User */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleCreateUser}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs h-fit"
        >
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
            <UserPlus className="w-4 h-4 text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              Provision Admin or Client Account
            </h3>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Full Name *</label>
            <input
              required
              value={newUser.fullName}
              onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })}
              placeholder="CA Neha Kulkarni"
              className="w-full px-3 py-2 border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Google Workspace Email *
            </label>
            <input
              type="email"
              required
              value={newUser.email}
              onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
              placeholder="neha.k@taxpro-firm.in"
              className="w-full px-3 py-2 border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Role</label>
            <select
              value={newUser.role}
              onChange={(e) =>
                setNewUser({ ...newUser, role: e.target.value as UserRole })
              }
              className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
            >
              <option value="admin">Admin / Employee</option>
              <option value="super_admin">Super Admin</option>
              <option value="client">Client (Read-Only Portal)</option>
            </select>
          </div>

          {newUser.role === 'client' && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Linked Client Profile
              </label>
              <select
                value={newUser.assignedClientId}
                onChange={(e) =>
                  setNewUser({ ...newUser, assignedClientId: e.target.value })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
              >
                <option value="">Select Client...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.companyName}
                  </option>
                ))}
              </select>
            </div>
          )}

          {newUser.role !== 'client' && (
            <div className="space-y-1.5 pt-2">
              <p className="font-medium text-slate-700">Granular Permissions</p>
              {(
                [
                  ['canViewPan', 'Reveal Unmasked PAN'],
                  ['canUpload', 'Upload Financial Datasets'],
                  ['canGenerateReports', 'Generate Reports'],
                  ['canApproveReports', 'Approve Reports'],
                  ['canExportConsolidated', 'Consolidated Exports'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-slate-700">
                  <input
                    type="checkbox"
                    checked={newUser.permissions[key]}
                    onChange={(e) =>
                      setNewUser({
                        ...newUser,
                        permissions: {
                          ...newUser.permissions,
                          [key]: e.target.checked,
                        },
                      })
                    }
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          )}

          <button
            type="submit"
            className="w-full px-4 py-2 bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
          >
            Create Account
          </button>
        </form>

        {/* User Accounts & Permission Matrix */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100">
            <h3 className="text-sm font-semibold text-slate-900">
              User Accounts & Permission Control ({users.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-4">User</th>
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">Permissions</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      Loading users...
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{u.fullName}</div>
                        <div className="text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-3 px-4 uppercase font-mono text-[11px]">
                        {u.role.replace('_', ' ')}
                      </td>
                      <td className="py-3 px-4">
                        {u.role === 'super_admin' ? (
                          <span className="text-slate-600">Full Control</span>
                        ) : u.role === 'client' ? (
                          <span className="text-slate-500">Approved Reports Only</span>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {(
                              [
                                ['canViewPan', 'PAN'],
                                ['canUpload', 'Upload'],
                                ['canGenerateReports', 'Reports'],
                                ['canApproveReports', 'Approve'],
                              ] as const
                            ).map(([k, lbl]) => (
                              <label
                                key={k}
                                className="flex items-center gap-1 text-[11px] text-slate-700 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={u.permissions[k]}
                                  onChange={() => handleTogglePermission(u, k)}
                                />
                                <span>{lbl}</span>
                              </label>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          disabled={u.id === currentUser.id}
                          onClick={() => handleToggleStatus(u)}
                          className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                            u.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {u.status}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {u.id !== currentUser.id && (
                          <button
                            type="button"
                            onClick={() => handleDeleteUser(u.id)}
                            className="text-slate-400 hover:text-red-700 cursor-pointer"
                            title="Delete Account"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Immutable Audit Trail */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100">
          <h3 className="text-sm font-semibold text-slate-900">
            Security & Admin Activity Audit Trail
          </h3>
        </div>
        <div className="overflow-x-auto max-h-80">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-4">Timestamp</th>
                <th className="py-2.5 px-4">Actor</th>
                <th className="py-2.5 px-4">Role</th>
                <th className="py-2.5 px-4">Action</th>
                <th className="py-2.5 px-4">Entity</th>
                <th className="py-2.5 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50">
                  <td className="py-2 px-4 font-mono whitespace-nowrap text-slate-600">
                    {new Date(log.createdAt).toLocaleString('en-IN')}
                  </td>
                  <td className="py-2 px-4 text-slate-900">{log.userEmail || 'system'}</td>
                  <td className="py-2 px-4 uppercase font-mono text-[11px] text-slate-600">
                    {log.userRole || '—'}
                  </td>
                  <td className="py-2 px-4 font-medium text-slate-900">{log.action}</td>
                  <td className="py-2 px-4 font-mono text-slate-600">
                    {log.entityType} {log.entityId ? `#${log.entityId}` : ''}
                  </td>
                  <td className="py-2 px-4 font-mono text-[11px] text-slate-500 max-w-xs truncate">
                    {JSON.stringify(log.details || {})}
                  </td>
                </tr>
              ))}
              {auditLogs.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No audit events logged yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
