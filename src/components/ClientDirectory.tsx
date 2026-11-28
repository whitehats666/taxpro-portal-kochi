import { useEffect, useState, useCallback } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { apiFetch } from '../lib/apiClient.ts';
import type { AppUser, ClientSummaryRow } from '../types/taxpro.ts';

interface ClientDirectoryProps {
  currentUser: AppUser;
  onOpenClient: (clientId: number) => void;
}

export function ClientDirectory({
  currentUser,
  onOpenClient,
}: ClientDirectoryProps) {
  const [clients, setClients] = useState<ClientSummaryRow[]>([]);
  const [admins, setAdmins] = useState<AppUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<ClientSummaryRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    companyName: '',
    ownerName: '',
    gstin: '',
    pan: '',
    contactNumber: '',
    email: '',
    businessType: 'Private Limited',
    businessCategory: 'Manufacturing',
    financialYear: '2026-27',
    assignedAdminId: '',
    registrationDate: new Date().toISOString().slice(0, 10),
  });

  const loadClients = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ clients: ClientSummaryRow[] }>('/api/clients');
      setClients(res.clients);
      if (currentUser.role === 'super_admin') {
        const usersRes = await apiFetch<{ users: AppUser[] }>('/api/users');
        setAdmins(usersRes.users.filter((u) => u.role === 'admin' || u.role === 'super_admin'));
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load clients');
    } finally {
      setLoading(false);
    }
  }, [currentUser.role]);

  useEffect(() => {
    loadClients();
  }, [loadClients]);

  const openCreateModal = () => {
    setEditingClient(null);
    setForm({
      companyName: '',
      ownerName: '',
      gstin: '',
      pan: '',
      contactNumber: '',
      email: '',
      businessType: 'Private Limited',
      businessCategory: 'Manufacturing',
      financialYear: '2026-27',
      assignedAdminId: String(currentUser.id),
      registrationDate: new Date().toISOString().slice(0, 10),
    });
    setModalOpen(true);
  };

  const openEditModal = (c: ClientSummaryRow) => {
    setEditingClient(c);
    setForm({
      companyName: c.companyName,
      ownerName: c.ownerName,
      gstin: c.gstin,
      pan: c.pan,
      contactNumber: c.contactNumber || '',
      email: c.email || '',
      businessType: c.businessType || 'Private Limited',
      businessCategory: c.businessCategory || 'Manufacturing',
      financialYear: c.financialYear,
      assignedAdminId: c.assignedAdminId ? String(c.assignedAdminId) : '',
      registrationDate: c.registrationDate || new Date().toISOString().slice(0, 10),
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (editingClient) {
        await apiFetch(`/api/clients/${editingClient.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ...form,
            assignedAdminId: form.assignedAdminId ? Number(form.assignedAdminId) : null,
          }),
        });
      } else {
        await apiFetch('/api/clients', {
          method: 'POST',
          body: JSON.stringify({
            ...form,
            assignedAdminId: form.assignedAdminId ? Number(form.assignedAdminId) : null,
          }),
        });
      }
      setModalOpen(false);
      await loadClients();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save client');
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (c: ClientSummaryRow) => {
    try {
      await apiFetch(`/api/clients/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: c.status === 'active' ? 'inactive' : 'active' }),
      });
      await loadClients();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update client status');
    }
  };

  const filtered = clients.filter((c) => {
    if (statusFilter !== 'all' && c.status !== statusFilter) return false;
    const q = search.toLowerCase().trim();
    if (!q) return true;
    return (
      c.companyName.toLowerCase().includes(q) ||
      c.ownerName.toLowerCase().includes(q) ||
      c.clientCode.toLowerCase().includes(q) ||
      c.gstin.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Search & Controls */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-1 items-center gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by Client ID, Company, Owner, or GSTIN..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(['all', 'active', 'inactive'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded capitalize cursor-pointer ${
                  statusFilter === st
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {currentUser.role === 'super_admin' && (
          <button
            type="button"
            onClick={openCreateModal}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Register Client</span>
          </button>
        )}
      </div>

      {/* Clients Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">Client ID</th>
                <th className="py-3 px-4">Business & Owner</th>
                <th className="py-3 px-4">GSTIN & PAN</th>
                <th className="py-3 px-4">Category & Type</th>
                <th className="py-3 px-4">FY</th>
                <th className="py-3 px-4">Assigned Admin</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    Loading client directory...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    No clients found.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="py-3.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                      {c.clientCode}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-slate-900">{c.companyName}</div>
                      <div className="text-slate-500">{c.ownerName} · {c.email}</div>
                    </td>
                    <td className="py-3.5 px-4 font-mono">
                      <div className="text-slate-800">{c.gstin}</div>
                      <div className="text-slate-500">PAN: {c.pan}</div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-700">
                      <div>{c.businessCategory}</div>
                      <div className="text-slate-500">{c.businessType}</div>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-slate-700">
                      {c.financialYear}
                    </td>
                    <td className="py-3.5 px-4 text-slate-700">
                      {c.assignedAdminName}
                    </td>
                    <td className="py-3.5 px-4">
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
                    <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-3">
                      <button
                        type="button"
                        onClick={() => onOpenClient(c.id)}
                        className="text-blue-700 hover:text-blue-900 font-medium cursor-pointer"
                      >
                        Workspace
                      </button>
                      {currentUser.role === 'super_admin' && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            className="text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleStatus(c)}
                            className="text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            {c.status === 'active' ? 'Deactivate' : 'Activate'}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Client Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editingClient ? `Edit Client — ${editingClient.clientCode}` : 'Register New Client Profile'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Business / Company Name *
                  </label>
                  <input
                    required
                    value={form.companyName}
                    onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Owner / Director Name *
                  </label>
                  <input
                    required
                    value={form.ownerName}
                    onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    GSTIN *
                  </label>
                  <input
                    required
                    value={form.gstin}
                    onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
                    placeholder="27AAACB4812K1Z5"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    PAN (Restricted Access) *
                  </label>
                  <input
                    required
                    value={form.pan}
                    onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })}
                    placeholder="AAACB4812K"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Email Address *
                  </label>
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Contact Number
                  </label>
                  <input
                    value={form.contactNumber}
                    onChange={(e) => setForm({ ...form, contactNumber: e.target.value })}
                    placeholder="+91 98200 00000"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Business Type
                  </label>
                  <select
                    value={form.businessType}
                    onChange={(e) => setForm({ ...form, businessType: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
                  >
                    <option value="Private Limited">Private Limited</option>
                    <option value="LLP">LLP</option>
                    <option value="Partnership">Partnership</option>
                    <option value="Proprietorship">Proprietorship</option>
                    <option value="Public Limited">Public Limited</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Business Category
                  </label>
                  <select
                    value={form.businessCategory}
                    onChange={(e) => setForm({ ...form, businessCategory: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
                  >
                    <option value="Manufacturing">Manufacturing</option>
                    <option value="IT & Software">IT & Software</option>
                    <option value="Retail & E-Commerce">Retail & E-Commerce</option>
                    <option value="Healthcare">Healthcare</option>
                    <option value="Wholesale & Exports">Wholesale & Exports</option>
                    <option value="Professional Services">Professional Services</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Financial Year
                  </label>
                  <select
                    value={form.financialYear}
                    onChange={(e) => setForm({ ...form, financialYear: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
                  >
                    <option value="2026-27">FY 2026-27</option>
                    <option value="2025-26">FY 2025-26</option>
                    <option value="2024-25">FY 2024-25</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Assigned Admin / Employee
                  </label>
                  <select
                    value={form.assignedAdminId}
                    onChange={(e) => setForm({ ...form, assignedAdminId: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">Unassigned</option>
                    {admins.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.fullName} ({a.role === 'super_admin' ? 'Super Admin' : 'Admin'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingClient ? 'Save Changes' : 'Create Client Profile'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
