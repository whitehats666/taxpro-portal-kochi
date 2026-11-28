import { useEffect, useState, useCallback, useRef } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  LayoutDashboard,
  Building2,
  UploadCloud,
  FileText,
  Clock,
  ShieldCheck,
  Bell,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { auth, googleAuthProvider } from './lib/firebase.ts';
import { apiFetch, setInMemoryToken } from './lib/apiClient.ts';
import { BrandMark } from './components/BrandMark.tsx';
import { LoginScreen } from './components/LoginScreen.tsx';
import { MainDashboard } from './components/MainDashboard.tsx';
import { ClientDirectory } from './components/ClientDirectory.tsx';
import { ClientWorkspace } from './components/ClientWorkspace.tsx';
import { UploadWorkbench } from './components/UploadWorkbench.tsx';
import { ReportsHub } from './components/ReportsHub.tsx';
import { AutomationCenter } from './components/AutomationCenter.tsx';
import { AdminSecurityConsole } from './components/AdminSecurityConsole.tsx';
import type {
  AppUser,
  ClientSummaryRow,
  NotificationItem,
  UploadRecord,
} from './types/taxpro.ts';

type NavTab =
  | 'dashboard'
  | 'clients'
  | 'upload'
  | 'reports'
  | 'automation'
  | 'security';

const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes

export default function App() {
  const [authLoading, setAuthLoading] = useState(true);
  const [signInBusy, setSignInBusy] = useState(false);
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);

  const [activeNav, setActiveNav] = useState<NavTab>('dashboard');
  const [selectedClientId, setSelectedClientId] = useState<number | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [clientsList, setClientsList] = useState<ClientSummaryRow[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [allUploads, setAllUploads] = useState<UploadRecord[]>([]);

  const inactivityTimerRef = useRef<number | null>(null);

  const handleSignOut = useCallback(async (reason?: string) => {
    setInMemoryToken(null);
    await signOut(auth);
    setCurrentUser(null);
    setSelectedClientId(null);
    if (reason) setAuthError(reason);
  }, []);

  // Automatic 30-min inactivity session expiry
  useEffect(() => {
    if (!currentUser) return;
    const resetTimer = () => {
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = window.setTimeout(() => {
        handleSignOut('Session expired due to 30 minutes of inactivity. Please sign in again.');
      }, INACTIVITY_TIMEOUT_MS);
    };
    resetTimer();
    const events = ['mousedown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    return () => {
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [currentUser, handleSignOut]);

  const loadAuxiliaryData = useCallback(async () => {
    try {
      const [dashRes, clientsRes, uploadsRes] = await Promise.all([
        apiFetch<{ notifications: NotificationItem[] }>('/api/dashboard'),
        apiFetch<{ clients: ClientSummaryRow[] }>('/api/clients'),
        apiFetch<{ uploads: UploadRecord[] }>('/api/uploads'),
      ]);
      setNotifications(dashRes.notifications);
      setClientsList(clientsRes.clients);
      setAllUploads(uploadsRes.uploads);
    } catch {
      // Auxiliary refresh failure handled in views
    }
  }, []);

  const syncUserSession = useCallback(async () => {
    try {
      const res = await apiFetch<{ user: AppUser }>('/api/me');
      setCurrentUser(res.user);
      setAuthError(null);
      setPendingEmail(null);
      if (res.user.role === 'client') {
        setActiveNav('reports');
        if (res.user.assignedClientId) setSelectedClientId(res.user.assignedClientId);
      }
      await loadAuxiliaryData();
    } catch (err: unknown) {
      const e = err as Error & { pendingActivation?: boolean };
      if (e.pendingActivation) {
        setPendingEmail(auth.currentUser?.email || 'your account');
        setCurrentUser(null);
      } else {
        setAuthError(e.message || 'Authentication failed');
        setCurrentUser(null);
      }
    }
  }, [loadAuxiliaryData]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setInMemoryToken(null);
        setCurrentUser(null);
        setAuthLoading(false);
        return;
      }
      try {
        const token = await fbUser.getIdToken();
        setInMemoryToken(token);
        await syncUserSession();
      } catch (err: unknown) {
        setAuthError(err instanceof Error ? err.message : 'Unable to verify session');
      } finally {
        setAuthLoading(false);
      }
    });
    return () => unsub();
  }, [syncUserSession]);

  const handleGoogleSignIn = async () => {
    setSignInBusy(true);
    setAuthError(null);
    setPendingEmail(null);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const token = await cred.user.getIdToken();
      setInMemoryToken(token);
      await syncUserSession();
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.'
      );
    } finally {
      setSignInBusy(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center space-y-2">
          <BrandMark />
          <p className="text-xs text-slate-500">Verifying secure workspace session...</p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <LoginScreen
        onSignIn={handleGoogleSignIn}
        loading={signInBusy}
        errorMessage={authError}
        pendingEmail={pendingEmail}
      />
    );
  }

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: typeof LayoutDashboard;
    visible: boolean;
  }> = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard,
      visible: currentUser.role !== 'client',
    },
    {
      id: 'clients',
      label: 'Clients',
      icon: Building2,
      visible: currentUser.role !== 'client',
    },
    {
      id: 'upload',
      label: 'Data Upload',
      icon: UploadCloud,
      visible:
        currentUser.role === 'super_admin' ||
        (currentUser.role === 'admin' && currentUser.permissions.canUpload),
    },
    {
      id: 'reports',
      label: 'Reports & Exports',
      icon: FileText,
      visible: true,
    },
    {
      id: 'automation',
      label: 'Automation & Alerts',
      icon: Clock,
      visible: currentUser.role !== 'client',
    },
    {
      id: 'security',
      label: 'Admin & Security',
      icon: ShieldCheck,
      visible: currentUser.role === 'super_admin',
    },
  ];

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const openClientWorkspace = (id: number) => {
    setSelectedClientId(id);
    setActiveNav('clients');
    setMobileMenuOpen(false);
  };

  const navigateTo = (tab: string) => {
    setSelectedClientId(null);
    setActiveNav(tab as NavTab);
    setMobileMenuOpen(false);
  };

  const currentSectionLabel = selectedClientId
    ? `Clients / ${
        clientsList.find((c) => c.id === selectedClientId)?.companyName || 'Workspace'
      }`
    : navItems.find((n) => n.id === activeNav)?.label || 'Dashboard';

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-slate-900 text-slate-300 shrink-0">
        <div className="h-16 px-5 flex items-center border-b border-slate-800">
          <BrandMark light />
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1">
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id && !selectedClientId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
        </nav>

        <div className="p-4 border-t border-slate-800 text-xs">
          <p className="font-medium text-white truncate">{currentUser.fullName}</p>
          <p className="text-slate-400 truncate">{currentUser.email}</p>
          <p className="mt-1 text-[11px] uppercase tracking-wide text-sky-400 font-mono">
            {currentUser.role.replace('_', ' ')}
          </p>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 bg-slate-900 text-slate-300 flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
              <BrandMark light />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {navItems
                .filter((item) => item.visible)
                .map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateTo(item.id)}
                      className="w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium rounded-md text-slate-200 hover:bg-slate-800 cursor-pointer"
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left, concise utility controls on right */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
              aria-label="Open Navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs sm:text-sm text-slate-500 truncate">
              <span>TaxPro</span>
              <span className="mx-2">/</span>
              <span className="font-semibold text-slate-900">{currentSectionLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            {currentUser.role !== 'client' && (
              <button
                type="button"
                onClick={() => navigateTo('automation')}
                className="flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                <span>Alerts</span>
                {unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[11px] font-mono bg-blue-50 text-blue-700 rounded">
                    {unreadCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => handleSignOut()}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1400px] w-full mx-auto">
          {selectedClientId ? (
            <ClientWorkspace
              clientId={selectedClientId}
              currentUser={currentUser}
              onBack={() => {
                setSelectedClientId(null);
                loadAuxiliaryData();
              }}
            />
          ) : activeNav === 'dashboard' && currentUser.role !== 'client' ? (
            <MainDashboard
              currentUser={currentUser}
              onOpenClient={openClientWorkspace}
              onNavigate={navigateTo}
            />
          ) : activeNav === 'clients' && currentUser.role !== 'client' ? (
            <ClientDirectory
              currentUser={currentUser}
              onOpenClient={openClientWorkspace}
            />
          ) : activeNav === 'upload' && currentUser.role !== 'client' ? (
            <UploadWorkbench
              clients={clientsList}
              uploadsHistory={allUploads}
              onUploadComplete={loadAuxiliaryData}
            />
          ) : activeNav === 'reports' ? (
            <ReportsHub
              currentUser={currentUser}
              onOpenClient={openClientWorkspace}
            />
          ) : activeNav === 'automation' && currentUser.role !== 'client' ? (
            <AutomationCenter
              currentUser={currentUser}
              notifications={notifications}
              onRefreshNotifications={loadAuxiliaryData}
            />
          ) : activeNav === 'security' && currentUser.role === 'super_admin' ? (
            <AdminSecurityConsole currentUser={currentUser} />
          ) : (
            <ReportsHub
              currentUser={currentUser}
              onOpenClient={openClientWorkspace}
            />
          )}
        </main>
      </div>
    </div>
  );
}
