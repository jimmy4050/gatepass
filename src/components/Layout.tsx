import React, { useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  Bell,
  Boxes,
  CheckSquare,
  ClipboardList,
  Database,
  FileBarChart2,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageCheck,
  PackageMinus,
  PackagePlus,
  QrCode,
  Settings,
  ShieldAlert,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { Button, Modal, cn } from './ui.tsx';
import type { RoleItem, UserProfile } from '../types.ts';
import { formatDateTimeIN } from '../lib/format.ts';
import { authFetch } from '../lib/firebase.ts';

export type NavPageId =
  | 'dashboard'
  | 'return-tracker'
  | 'partial-return'
  | 'pending-returns'
  | 'assets'
  | 'add-asset'
  | 'asset-details'
  | 'outward-list'
  | 'create-outward'
  | 'inward-list'
  | 'create-inward'
  | 'approvals'
  | 'repairs'
  | 'transfers'
  | 'qr-scanner'
  | 'reports'
  | 'masters'
  | 'notifications'
  | 'audit-trail'
  | 'users-roles'
  | 'settings';

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  category: string;
  isRead: boolean;
  createdAt: string;
}

interface LayoutProps {
  profile: UserProfile;
  roles: RoleItem[];
  activePage: NavPageId;
  onNavigate: (page: NavPageId) => void;
  onSwitchRole: (roleCode: string) => Promise<void>;
  onProfileUpdated: (profile: UserProfile) => void;
  onSignOut: () => Promise<void>;
  notifications: NotificationItem[];
  onMarkNotificationRead: (id: string) => Promise<void>;
  children: React.ReactNode;
}

interface NavGroup {
  label: string;
  items: { id: NavPageId; label: string; icon: React.ComponentType<{ className?: string }> }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Command & Tracking',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'return-tracker', label: 'Outward Return Tracker', icon: Activity },
      { id: 'pending-returns', label: 'Pending Returns', icon: ShieldAlert },
      { id: 'approvals', label: 'Approval Inbox', icon: CheckSquare },
    ],
  },
  {
    label: 'Asset Management',
    items: [
      { id: 'assets', label: 'Asset Registry', icon: Boxes },
      { id: 'add-asset', label: 'Add New Asset', icon: PackagePlus },
      { id: 'qr-scanner', label: 'QR Code Scanner', icon: QrCode },
    ],
  },
  {
    label: 'Gate Movements',
    items: [
      { id: 'outward-list', label: 'Outward Gate Passes', icon: PackageMinus },
      { id: 'create-outward', label: 'Create Outward Request', icon: ClipboardList },
      { id: 'inward-list', label: 'Inward Gate Passes', icon: PackageCheck },
      { id: 'partial-return', label: 'Partial Return Entry', icon: ArrowLeftRight },
    ],
  },
  {
    label: 'Operations & Reports',
    items: [
      { id: 'repairs', label: 'Repair & AMC', icon: Wrench },
      { id: 'transfers', label: 'Asset Transfers', icon: ArrowLeftRight },
      { id: 'reports', label: 'Reports (15)', icon: FileBarChart2 },
    ],
  },
  {
    label: 'Governance & Masters',
    items: [
      { id: 'masters', label: 'Hospital Masters', icon: Database },
      { id: 'notifications', label: 'Notifications', icon: Bell },
      { id: 'audit-trail', label: 'Audit Trail', icon: History },
      { id: 'users-roles', label: 'Users & Permissions', icon: Users },
      { id: 'settings', label: 'System Settings', icon: Settings },
    ],
  },
];

const PAGE_TITLES: Record<NavPageId, string> = {
  dashboard: 'Executive Dashboard',
  'return-tracker': 'Outward Asset Return Tracker',
  'partial-return': 'Partial Return Entry',
  'pending-returns': 'Pending Return Dashboard',
  assets: 'Asset Registry',
  'add-asset': 'Register New Asset',
  'asset-details': 'Asset Profile & History',
  'outward-list': 'Outward Gate Pass Register',
  'create-outward': 'Create Outward Gate Pass',
  'inward-list': 'Inward Gate Pass Register',
  'create-inward': 'Create Inward Gate Pass',
  approvals: 'Approval Inbox',
  repairs: 'Repair & AMC Management',
  transfers: 'Asset Transfer Management',
  'qr-scanner': 'Asset QR Code Lookup',
  reports: 'Enterprise Reports',
  masters: 'Master Data Configuration',
  notifications: 'Notification Center',
  'audit-trail': 'Immutable Audit Trail',
  'users-roles': 'User & Role Management',
  settings: 'System Settings',
};

export function Layout({
  profile,
  roles,
  activePage,
  onNavigate,
  onSwitchRole,
  onProfileUpdated,
  onSignOut,
  notifications,
  onMarkNotificationRead,
  children,
}: LayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [switchingRole, setSwitchingRole] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);
  const [pwSaving, setPwSaving] = useState(false);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const canSwitchRole =
    profile.roleCode === 'SUPER_ADMIN' ||
    profile.email.toLowerCase() === 'hariahospital.it@gmail.com';

  const handleRoleChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSwitchingRole(true);
    try {
      await onSwitchRole(e.target.value);
    } finally {
      setSwitchingRole(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);
    if (newPassword.length < 8) {
      setPwError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('New password and confirmation do not match.');
      return;
    }
    setPwSaving(true);
    try {
      const res = await authFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: currentPassword || undefined,
          newPassword,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Failed to update password.');
      }
      if (json.profile) {
        onProfileUpdated(json.profile);
      }
      setPwSuccess('Password updated successfully.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => {
        setPwOpen(false);
        setPwSuccess(null);
      }, 900);
    } catch (err: unknown) {
      setPwError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden no-print"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 w-64 bg-[#0B2240] text-slate-200 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 shrink-0 no-print',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-md bg-white p-1 flex items-center justify-center shrink-0">
              <img
                src="/assets/aistudio/images__1__8fb03729.jfif"
                alt="Haria Rotary Hospital"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold tracking-wide text-white leading-tight truncate">
                HARIA ROTARY HOSPITAL
              </div>
              <div className="text-[11px] text-teal-300 truncate">HAM-GPMS</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden text-slate-300 hover:text-white p-1 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              <div className="px-3 mb-1.5 text-[11px] font-semibold text-slate-400 tracking-wide">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active =
                    activePage === item.id ||
                    (item.id === 'assets' && activePage === 'asset-details') ||
                    (item.id === 'inward-list' && activePage === 'create-inward');

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onNavigate(item.id);
                        setSidebarOpen(false);
                      }}
                      className={cn(
                        'w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors text-left cursor-pointer',
                        active
                          ? 'bg-[#0D9488] text-white'
                          : 'text-slate-300 hover:bg-white/10 hover:text-white',
                      )}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-white/10 text-xs text-slate-300">
          <div className="truncate font-medium text-white">{profile.fullName}</div>
          <div className="truncate text-[11px] text-teal-300">{profile.roleName}</div>
          {profile.departmentName && (
            <div className="truncate text-[11px] text-slate-400">
              Dept: {profile.departmentName}
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-semibold text-[#0F294A] truncate">
                {PAGE_TITLES[activePage]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {canSwitchRole && roles.length > 0 && (
              <div className="hidden xl:flex items-center gap-1.5">
                <label htmlFor="role-eval-select" className="text-xs text-slate-500 whitespace-nowrap">
                  Role View:
                </label>
                <select
                  id="role-eval-select"
                  value={profile.roleCode}
                  disabled={switchingRole}
                  onChange={handleRoleChange}
                  className="text-xs border border-slate-300 rounded-md px-2 py-1.5 bg-white text-slate-800 focus:outline-none focus:border-[#0D9488]"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.code}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-lg z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
                    <span className="text-xs font-semibold text-[#0F294A]">
                      Notifications ({unreadCount} unread)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        onNavigate('notifications');
                      }}
                      className="text-xs text-[#0D9488] hover:underline cursor-pointer"
                    >
                      View all
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500 text-center">
                        No notifications right now.
                      </div>
                    ) : (
                      notifications.slice(0, 6).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={async () => {
                            if (!n.isRead) await onMarkNotificationRead(n.id);
                          }}
                          className={cn(
                            'w-full text-left p-3 hover:bg-slate-50 transition-colors cursor-pointer',
                            !n.isRead && 'bg-teal-50/40',
                          )}
                        >
                          <div className="text-xs font-semibold text-slate-900">{n.title}</div>
                          <div className="mt-0.5 text-xs text-slate-600 line-clamp-2">
                            {n.message}
                          </div>
                          <div className="mt-1 text-[11px] text-slate-400">
                            {formatDateTimeIN(n.createdAt)}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setPwError(null);
                setPwSuccess(null);
                setPwOpen(true);
              }}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              title="Change Password"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Password</span>
            </button>

            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>

            {/* Top-Right Hospital Brand Identity */}
            <div className="hidden md:flex items-center gap-2 pl-3 border-l border-slate-200">
              <img
                src="/assets/aistudio/images__1__8fb03729.jfif"
                alt="Haria Rotary Hospital"
                className="w-7 h-7 object-contain rounded"
              />
              <div className="text-right leading-tight">
                <div className="text-xs font-bold tracking-wide text-[#0F294A] whitespace-nowrap">
                  HARIA ROTARY HOSPITAL
                </div>
                <div className="text-[11px] text-[#0D9488] font-medium whitespace-nowrap">
                  {profile.roleName}
                </div>
              </div>
            </div>
          </div>
        </header>

        {profile.mustChangePassword && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-900 no-print">
            <span>
              Security notice: Your account is using an administrator-issued temporary password. Please set your personal password now.
            </span>
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => setPwOpen(true)}
            >
              Update Password
            </Button>
          </div>
        )}

        {/* Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Change Password Modal */}
      <Modal
        open={pwOpen}
        onClose={() => setPwOpen(false)}
        title="Update Account Password"
      >
        <form onSubmit={handleChangePassword} className="space-y-3 text-xs">
          {pwError && (
            <div className="p-2.5 rounded-md bg-red-50 border border-red-200 text-red-800">
              {pwError}
            </div>
          )}
          {pwSuccess && (
            <div className="p-2.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900">
              {pwSuccess}
            </div>
          )}
          <div>
            <label className="block font-medium text-slate-700 mb-1">Current Password</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              New Password (min 8 characters)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Confirm New Password</label>
            <input
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPwOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={pwSaving}>
              {pwSaving ? 'Saving...' : 'Update Password'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
