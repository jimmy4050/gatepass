import { useEffect, useState } from 'react';
import { authFetch, logOut, onSessionCleared, setSessionToken } from './lib/firebase.ts';
import type { MastersBundle, UserProfile } from './types.ts';
import { LoginView } from './components/LoginView.tsx';
import { Layout, type NavPageId, type NotificationItem } from './components/Layout.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import {
  AddAssetPage,
  AssetDetailsPage,
  AssetRegistryPage,
  QrScannerPage,
} from './pages/AssetsPages.tsx';
import {
  CreateInwardPage,
  CreateOutwardPage,
  InwardListPage,
  OutwardListPage,
} from './pages/GatePassPages.tsx';
import { PartialReturnEntryPage, ReturnTrackerPage } from './pages/ReturnTrackerPage.tsx';
import {
  ApprovalInboxPage,
  AssetTransferPage,
  RepairManagementPage,
} from './pages/WorkflowOperationsPages.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import {
  AuditTrailPage,
  MastersPage,
  NotificationsPage,
  SystemSettingsPage,
  UsersRolesPage,
} from './pages/GovernancePages.tsx';

export default function App() {
  const [authenticated, setAuthenticated] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [masters, setMasters] = useState<MastersBundle | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loadingContext, setLoadingContext] = useState(false);

  const [activePage, setActivePage] = useState<NavPageId>('dashboard');
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [preselectedOutwardAssetId, setPreselectedOutwardAssetId] = useState<string | null>(null);
  const [selectedTrackerPassId, setSelectedTrackerPassId] = useState<string | null>(null);
  const [partialReturnOutwardId, setPartialReturnOutwardId] = useState<string | null>(null);

  useEffect(() => {
    return onSessionCleared(() => {
      setAuthenticated(false);
      setProfile(null);
      setMasters(null);
      setNotifications([]);
      setActivePage('dashboard');
    });
  }, []);

  const loadBootstrapContext = async (existingProfile?: UserProfile) => {
    setLoadingContext(true);
    setAuthError(null);
    try {
      const [meRes, mastersRes, notifRes] = await Promise.all([
        existingProfile ? Promise.resolve(null) : authFetch('/api/me'),
        authFetch('/api/masters'),
        authFetch('/api/notifications'),
      ]);
      if (meRes && !meRes.ok) {
        const errJson = await meRes.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to load user profile.');
      }
      if (!mastersRes.ok) {
        throw new Error('Failed to load hospital master data.');
      }
      const meJson = meRes ? await meRes.json() : { profile: existingProfile };
      const mastersJson = await mastersRes.json();
      const notifJson = notifRes.ok ? await notifRes.json() : { notifications: [] };

      setProfile(meJson.profile);
      setMasters(mastersJson);
      setNotifications(notifJson.notifications ?? []);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Unable to initialize hospital session.');
    } finally {
      setLoadingContext(false);
    }
  };

  const handleAuthenticated = async (token: string, nextProfile: UserProfile) => {
    setSessionToken(token);
    setAuthenticated(true);
    setProfile(nextProfile);
    await loadBootstrapContext(nextProfile);
  };

  const refreshMasters = async () => {
    const res = await authFetch('/api/masters');
    if (res.ok) setMasters(await res.json());
  };

  const refreshNotifications = async () => {
    const res = await authFetch('/api/notifications');
    if (res.ok) {
      const json = await res.json();
      setNotifications(json.notifications ?? []);
    }
  };

  const handleSwitchRole = async (roleCode: string) => {
    const res = await authFetch('/api/admin/switch-role', {
      method: 'POST',
      body: JSON.stringify({ roleCode }),
    });
    if (res.ok) {
      const json = await res.json();
      setProfile(json.profile);
      await refreshNotifications();
    }
  };

  const handleMarkRead = async (id: string) => {
    await authFetch(`/api/notifications/${id}/read`, { method: 'POST' });
    await refreshNotifications();
  };

  const handleMarkAllRead = async () => {
    await authFetch('/api/notifications/read-all', { method: 'POST' });
    await refreshNotifications();
  };

  if (!authenticated) {
    return <LoginView errorMessage={authError} onAuthenticated={handleAuthenticated} />;
  }

  if (loadingContext || !profile || !masters) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3 p-6 text-center">
        {authError ? (
          <div className="max-w-md bg-white border border-red-200 rounded-lg p-6 space-y-3">
            <div className="text-sm font-semibold text-red-800">Session Initialization Error</div>
            <p className="text-xs text-slate-600">{authError}</p>
            <div className="flex justify-center gap-2">
              <button
                type="button"
                onClick={() => loadBootstrapContext()}
                className="px-3 py-1.5 text-xs font-medium bg-[#0D9488] text-white rounded-md cursor-pointer"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => logOut()}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          </div>
        ) : (
          <div className="text-sm text-slate-600">
            Loading Haria Rotary Hospital Asset &amp; Gate Pass System...
          </div>
        )}
      </div>
    );
  }

  return (
    <Layout
      profile={profile}
      roles={masters.roles}
      activePage={activePage}
      onNavigate={(page) => {
        if (page !== 'create-outward') setPreselectedOutwardAssetId(null);
        if (page !== 'partial-return') setPartialReturnOutwardId(null);
        if (page !== 'return-tracker') setSelectedTrackerPassId(null);
        setActivePage(page);
      }}
      onSwitchRole={handleSwitchRole}
      onProfileUpdated={setProfile}
      onSignOut={() => logOut()}
      notifications={notifications}
      onMarkNotificationRead={handleMarkRead}
    >
      {activePage === 'dashboard' && (
        <DashboardPage masters={masters} onNavigate={setActivePage} />
      )}

      {activePage === 'assets' && (
        <AssetRegistryPage
          masters={masters}
          onNavigate={setActivePage}
          onSelectAsset={(id) => {
            setSelectedAssetId(id);
            setActivePage('asset-details');
          }}
        />
      )}

      {activePage === 'add-asset' && (
        <AddAssetPage
          masters={masters}
          onCancel={() => setActivePage('assets')}
          onCreated={(id) => {
            setSelectedAssetId(id);
            setActivePage('asset-details');
          }}
        />
      )}

      {activePage === 'asset-details' && selectedAssetId && (
        <AssetDetailsPage
          assetId={selectedAssetId}
          onBack={() => setActivePage('assets')}
          onStartOutward={(assetId) => {
            setPreselectedOutwardAssetId(assetId);
            setActivePage('create-outward');
          }}
        />
      )}

      {activePage === 'qr-scanner' && (
        <QrScannerPage
          profile={profile}
          onNavigate={setActivePage}
          onSelectAsset={(id) => {
            setSelectedAssetId(id);
            setActivePage('asset-details');
          }}
        />
      )}

      {activePage === 'outward-list' && (
        <OutwardListPage
          onNavigate={setActivePage}
          onOpenTrackerDetail={(passId) => {
            setSelectedTrackerPassId(passId);
            setActivePage('return-tracker');
          }}
        />
      )}

      {activePage === 'create-outward' && (
        <CreateOutwardPage
          profile={profile}
          masters={masters}
          preselectedAssetId={preselectedOutwardAssetId}
          onCancel={() => setActivePage('outward-list')}
          onCreated={() => {
            refreshNotifications();
            setActivePage('outward-list');
          }}
        />
      )}

      {activePage === 'inward-list' && <InwardListPage onNavigate={setActivePage} />}

      {activePage === 'create-inward' && (
        <CreateInwardPage
          masters={masters}
          onCancel={() => setActivePage('inward-list')}
          onCreated={() => {
            refreshNotifications();
            setActivePage('inward-list');
          }}
        />
      )}

      {(activePage === 'return-tracker' || activePage === 'pending-returns') && (
        <ReturnTrackerPage
          onlyPending={activePage === 'pending-returns'}
          initialSelectedPassId={selectedTrackerPassId}
          onStartPartialReturn={(passId) => {
            setPartialReturnOutwardId(passId);
            setActivePage('partial-return');
          }}
        />
      )}

      {activePage === 'partial-return' && (
        <PartialReturnEntryPage
          preselectedOutwardId={partialReturnOutwardId}
          onCancel={() => setActivePage('return-tracker')}
          onCompleted={() => {
            refreshNotifications();
            setActivePage('return-tracker');
          }}
        />
      )}

      {activePage === 'approvals' && <ApprovalInboxPage />}

      {activePage === 'repairs' && <RepairManagementPage masters={masters} />}

      {activePage === 'transfers' && <AssetTransferPage masters={masters} />}

      {activePage === 'reports' && <ReportsPage masters={masters} />}

      {activePage === 'masters' && (
        <MastersPage masters={masters} onRefreshMasters={refreshMasters} />
      )}

      {activePage === 'notifications' && (
        <NotificationsPage
          notifications={notifications}
          onMarkRead={handleMarkRead}
          onMarkAllRead={handleMarkAllRead}
        />
      )}

      {activePage === 'audit-trail' && <AuditTrailPage />}

      {activePage === 'users-roles' && (
        <UsersRolesPage masters={masters} onRefreshMasters={refreshMasters} />
      )}

      {activePage === 'settings' && <SystemSettingsPage />}
    </Layout>
  );
}
