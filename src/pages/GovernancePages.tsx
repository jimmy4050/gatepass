import React, { useEffect, useState } from 'react';
import { Bell, Check, Plus, Shield } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateTimeIN } from '../lib/format.ts';
import type { MastersBundle } from '../types.ts';
import type { NotificationItem } from '../components/Layout.tsx';
import { Button, DataTableContainer, Modal, PageHeader, StatusTag } from '../components/ui.tsx';

export function MastersPage({
  masters,
  onRefreshMasters,
}: {
  masters: MastersBundle;
  onRefreshMasters: () => Promise<void>;
}) {
  const [tab, setTab] = useState<'vendors' | 'departments' | 'locations' | 'employees'>('vendors');
  const [modalOpen, setModalOpen] = useState(false);
  const [formData, setFormData] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await authFetch(`/api/masters/${tab}`, {
      method: 'POST',
      body: JSON.stringify(formData),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || 'Failed to save master record');
      return;
    }
    setModalOpen(false);
    setFormData({});
    await onRefreshMasters();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Hospital Master Data"
        subtitle="Manage Vendor Master, Department Master, Location Master, and Employee Master"
        actions={
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setFormData({});
              setError(null);
              setModalOpen(true);
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            Add {tab.slice(0, -1)}
          </Button>
        }
      />

      <div className="flex flex-wrap gap-1 bg-slate-100 p-1 rounded-lg w-fit">
        {(['vendors', 'departments', 'locations', 'employees'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
              tab === t ? 'bg-white text-[#0F294A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <DataTableContainer>
        {tab === 'vendors' && (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                <th className="py-2.5 px-4">Code</th>
                <th className="py-2.5 px-4">Vendor Name</th>
                <th className="py-2.5 px-4">Contact Person</th>
                <th className="py-2.5 px-4">Phone</th>
                <th className="py-2.5 px-4">GSTIN</th>
                <th className="py-2.5 px-4">Category</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {masters.vendors.map((v) => (
                <tr key={v.id}>
                  <td className="py-2.5 px-4 font-mono-tabular font-semibold">{v.vendorCode}</td>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{v.name}</td>
                  <td className="py-2.5 px-4">{v.contactPerson || '-'}</td>
                  <td className="py-2.5 px-4 font-mono-tabular">{v.phone || '-'}</td>
                  <td className="py-2.5 px-4 font-mono-tabular">{v.gstNumber || '-'}</td>
                  <td className="py-2.5 px-4">{v.category || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'departments' && (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                <th className="py-2.5 px-4">Code</th>
                <th className="py-2.5 px-4">Department Name</th>
                <th className="py-2.5 px-4">Head of Department (HOD)</th>
                <th className="py-2.5 px-4">Ext</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {masters.departments.map((d) => (
                <tr key={d.id}>
                  <td className="py-2.5 px-4 font-mono-tabular font-semibold">{d.code}</td>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{d.name}</td>
                  <td className="py-2.5 px-4">{d.hodName || '-'}</td>
                  <td className="py-2.5 px-4 font-mono-tabular">{d.contactExt || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'locations' && (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                <th className="py-2.5 px-4">Code</th>
                <th className="py-2.5 px-4">Location Name</th>
                <th className="py-2.5 px-4">Building</th>
                <th className="py-2.5 px-4">Floor / Wing</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {masters.locations.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 px-4 font-mono-tabular font-semibold">{l.code}</td>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{l.name}</td>
                  <td className="py-2.5 px-4">{l.building}</td>
                  <td className="py-2.5 px-4">
                    {l.floor} {l.wing ? `· ${l.wing}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'employees' && (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                <th className="py-2.5 px-4">Emp Code</th>
                <th className="py-2.5 px-4">Full Name</th>
                <th className="py-2.5 px-4">Designation</th>
                <th className="py-2.5 px-4">Email</th>
                <th className="py-2.5 px-4">Phone</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {masters.employees.map((emp) => (
                <tr key={emp.id}>
                  <td className="py-2.5 px-4 font-mono-tabular font-semibold">{emp.employeeCode}</td>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{emp.fullName}</td>
                  <td className="py-2.5 px-4">{emp.designation}</td>
                  <td className="py-2.5 px-4">{emp.email || '-'}</td>
                  <td className="py-2.5 px-4 font-mono-tabular">{emp.phone || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </DataTableContainer>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={`Add ${tab.slice(0, -1)}`}>
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          {error && (
            <div className="p-2 rounded bg-red-50 border border-red-200 text-red-800">{error}</div>
          )}
          {tab === 'vendors' && (
            <>
              <input required placeholder="Vendor Code (e.g. VND-005)" onChange={(e) => setFormData({ ...formData, vendorCode: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
              <input required placeholder="Vendor Name" onChange={(e) => setFormData({ ...formData, name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
              <input placeholder="Contact Person" onChange={(e) => setFormData({ ...formData, contactPerson: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
              <input placeholder="Phone" onChange={(e) => setFormData({ ...formData, phone: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
              <input placeholder="Address" onChange={(e) => setFormData({ ...formData, address: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
              <input placeholder="Category" onChange={(e) => setFormData({ ...formData, category: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
            </>
          )}
          {tab === 'departments' && (
            <>
              <input required placeholder="Department Code (e.g. ICU)" onChange={(e) => setFormData({ ...formData, code: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
              <input required placeholder="Department Name" onChange={(e) => setFormData({ ...formData, name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
              <input placeholder="HOD Name" onChange={(e) => setFormData({ ...formData, hodName: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
              <input placeholder="Contact Extension" onChange={(e) => setFormData({ ...formData, contactExt: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
            </>
          )}
          {tab === 'locations' && (
            <>
              <input required placeholder="Location Code (e.g. LOC-WARD-01)" onChange={(e) => setFormData({ ...formData, code: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
              <input required placeholder="Location Name" onChange={(e) => setFormData({ ...formData, name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
              <input required placeholder="Building" onChange={(e) => setFormData({ ...formData, building: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
              <input required placeholder="Floor" onChange={(e) => setFormData({ ...formData, floor: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
            </>
          )}
          {tab === 'employees' && (
            <>
              <input required placeholder="Employee Code" onChange={(e) => setFormData({ ...formData, employeeCode: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
              <input required placeholder="Full Name" onChange={(e) => setFormData({ ...formData, fullName: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
              <input required placeholder="Designation" onChange={(e) => setFormData({ ...formData, designation: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
              <input placeholder="Email" onChange={(e) => setFormData({ ...formData, email: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
            </>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Record
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function NotificationsPage({
  notifications,
  onMarkRead,
  onMarkAllRead,
}: {
  notifications: NotificationItem[];
  onMarkRead: (id: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
}) {
  return (
    <div className="space-y-5 max-w-4xl">
      <PageHeader
        title="Notification Center"
        subtitle="Alerts for outward requests, pending approvals, partial returns, overdue items, and repairs"
        actions={
          <Button variant="outline" size="sm" onClick={onMarkAllRead}>
            <Check className="w-3.5 h-3.5" />
            Mark All as Read
          </Button>
        }
      />

      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
        {notifications.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No notifications recorded.</div>
        ) : (
          notifications.map((n) => (
            <div
              key={n.id}
              className={`p-4 flex items-start justify-between gap-4 ${
                !n.isRead ? 'bg-teal-50/40' : ''
              }`}
            >
              <div className="flex items-start gap-3">
                <Bell className="w-4 h-4 text-[#0D9488] mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-[#0F294A]">{n.title}</div>
                  <div className="mt-0.5 text-xs text-slate-600">{n.message}</div>
                  <div className="mt-1 text-[11px] text-slate-400 font-mono-tabular">
                    {formatDateTimeIN(n.createdAt)} · {n.category}
                  </div>
                </div>
              </div>
              {!n.isRead && (
                <Button variant="outline" size="sm" onClick={() => onMarkRead(n.id)}>
                  Mark Read
                </Button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function AuditTrailPage() {
  const [logs, setLogs] = useState<
    Array<{
      id: string;
      userName: string;
      userRole: string;
      action: string;
      module: string;
      recordId: string;
      ipAddress: string | null;
      createdAt: string;
    }>
  >([]);
  const [search, setSearch] = useState('');

  const load = async () => {
    const qs = new URLSearchParams();
    if (search) qs.set('search', search);
    const res = await authFetch(`/api/audit-logs?${qs.toString()}`);
    const json = await res.json();
    setLogs(json.logs ?? []);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Immutable Audit Trail"
        subtitle="Tamper-evident log of every asset registration, gate movement, partial return, approval, and export"
      />

      <div className="bg-white border border-slate-200 rounded-lg p-4 flex gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by User, Action, Module, or Record ID (e.g. GP-OUT-0001)..."
          className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-md"
        />
        <Button variant="secondary" size="sm" onClick={load}>
          Search
        </Button>
      </div>

      <DataTableContainer>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <th className="py-2.5 px-4">Timestamp (IST)</th>
              <th className="py-2.5 px-4">User</th>
              <th className="py-2.5 px-4">Role</th>
              <th className="py-2.5 px-4">Module</th>
              <th className="py-2.5 px-4">Action</th>
              <th className="py-2.5 px-4">Record ID</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {logs.map((l) => (
              <tr key={l.id} className="hover:bg-slate-50">
                <td className="py-2 px-4 font-mono-tabular text-slate-500">
                  {formatDateTimeIN(l.createdAt)}
                </td>
                <td className="py-2 px-4 font-medium text-slate-900">{l.userName}</td>
                <td className="py-2 px-4 text-slate-600">{l.userRole}</td>
                <td className="py-2 px-4">{l.module}</td>
                <td className="py-2 px-4 font-mono-tabular text-[#0F294A]">{l.action}</td>
                <td className="py-2 px-4 font-mono-tabular font-semibold">{l.recordId}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTableContainer>
    </div>
  );
}

export function UsersRolesPage({
  masters,
  onRefreshMasters,
}: {
  masters: MastersBundle;
  onRefreshMasters: () => Promise<void>;
}) {
  const [users, setUsers] = useState<
    Array<{
      id: string;
      username?: string | null;
      email: string;
      fullName: string;
      roleId: string;
      roleName: string;
      departmentId: string | null;
      departmentName: string | null;
      isActive: boolean;
      hasPassword?: boolean;
      mustChangePassword?: boolean;
    }>
  >([]);
  const [selectedRoleId, setSelectedRoleId] = useState(masters.roles[0]?.id || '');
  const [newUserOpen, setNewUserOpen] = useState(false);
  const [newUser, setNewUser] = useState({
    username: '',
    email: '',
    fullName: '',
    password: '',
    mustChangePassword: true,
    roleId: masters.roles[0]?.id || '',
    departmentId: masters.departments[0]?.id || '',
  });
  const [resetTarget, setResetTarget] = useState<{ id: string; fullName: string; email: string } | null>(null);
  const [resetPw, setResetPw] = useState('');
  const [resetMustChange, setResetMustChange] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const loadUsers = async () => {
    const res = await authFetch('/api/users');
    if (res.ok) {
      const json = await res.json();
      setUsers(json.users ?? []);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const currentRolePerms = masters.rolePermissions
    .filter((rp) => rp.roleId === selectedRoleId && rp.granted)
    .map((rp) => rp.permissionId);

  const togglePerm = async (permId: string) => {
    setErrMsg(null);
    const next = currentRolePerms.includes(permId)
      ? currentRolePerms.filter((id) => id !== permId)
      : [...currentRolePerms, permId];
    const res = await authFetch(`/api/roles/${selectedRoleId}/permissions`, {
      method: 'PUT',
      body: JSON.stringify({ permissionIds: next }),
    });
    if (res.ok) {
      setMsg('Role permissions updated in database.');
      await onRefreshMasters();
    }
  };

  const handleUpdateUser = async (userId: string, patch: Record<string, unknown>) => {
    setErrMsg(null);
    const res = await authFetch(`/api/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      setMsg('User assignment updated.');
      await loadUsers();
    } else {
      setErrMsg(json.error || 'Failed to update user.');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    const res = await authFetch('/api/users', {
      method: 'POST',
      body: JSON.stringify({
        ...newUser,
        departmentId: newUser.departmentId || null,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      setNewUserOpen(false);
      setNewUser({
        username: '',
        email: '',
        fullName: '',
        password: '',
        mustChangePassword: true,
        roleId: masters.roles[0]?.id || '',
        departmentId: masters.departments[0]?.id || '',
      });
      setMsg('Local staff account created with role-based permissions.');
      await loadUsers();
    } else {
      setErrMsg(json.error || 'Failed to create staff user.');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setErrMsg(null);
    const res = await authFetch(`/api/users/${resetTarget.id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({
        newPassword: resetPw,
        mustChangePassword: resetMustChange,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      setMsg(`Password updated for ${resetTarget.fullName}.`);
      setResetTarget(null);
      setResetPw('');
      await loadUsers();
    } else {
      setErrMsg(json.error || 'Failed to reset password.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="User Management & Role Permissions"
        subtitle="Manage local hospital user accounts, passwords, the 10 hospital roles, and department-scoped access"
        actions={
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setErrMsg(null);
              setNewUserOpen(true);
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            Provision Local User
          </Button>
        }
      />

      {msg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          {msg}
        </div>
      )}
      {errMsg && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {errMsg}
        </div>
      )}

      <DataTableContainer>
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-[#0F294A]">
          Local Hospital Staff Accounts
        </div>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 text-xs font-semibold text-slate-600">
              <th className="py-2.5 px-4">Full Name</th>
              <th className="py-2.5 px-4">Username / Email</th>
              <th className="py-2.5 px-4">Assigned Role</th>
              <th className="py-2.5 px-4">Assigned Department</th>
              <th className="py-2.5 px-4">Credential</th>
              <th className="py-2.5 px-4">Status</th>
              <th className="py-2.5 px-4">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="py-2.5 px-4 font-medium text-slate-900">{u.fullName}</td>
                <td className="py-2.5 px-4">
                  {u.username && (
                    <div className="font-mono-tabular font-semibold text-[#0F294A]">
                      @{u.username}
                    </div>
                  )}
                  <div className="font-mono-tabular text-slate-600">{u.email}</div>
                </td>
                <td className="py-2.5 px-4">
                  <select
                    value={u.roleId}
                    onChange={(e) => handleUpdateUser(u.id, { roleId: e.target.value })}
                    className="px-2 py-1 border border-slate-300 rounded bg-white text-xs"
                  >
                    {masters.roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="py-2.5 px-4">
                  <select
                    value={u.departmentId || ''}
                    onChange={(e) =>
                      handleUpdateUser(u.id, { departmentId: e.target.value || null })
                    }
                    className="px-2 py-1 border border-slate-300 rounded bg-white text-xs"
                  >
                    <option value="">All / Global</option>
                    {masters.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="py-2.5 px-4">
                  <StatusTag
                    label={u.hasPassword ? 'Password Set' : 'Needs Password'}
                    tone={u.hasPassword ? 'teal' : 'yellow'}
                  />
                </td>
                <td className="py-2.5 px-4">
                  <button
                    type="button"
                    onClick={() => handleUpdateUser(u.id, { isActive: !u.isActive })}
                    className="cursor-pointer"
                  >
                    <StatusTag
                      label={u.isActive ? 'Active' : 'Disabled'}
                      tone={u.isActive ? 'green' : 'red'}
                    />
                  </button>
                </td>
                <td className="py-2.5 px-4">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setResetTarget({ id: u.id, fullName: u.fullName, email: u.email });
                      setResetPw('');
                      setResetMustChange(true);
                    }}
                  >
                    {u.hasPassword ? 'Reset Password' : 'Set Password'}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTableContainer>

      {/* Role & Permission Matrix */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0F294A]">
            <Shield className="w-4 h-4 text-[#0D9488]" />
            <span>Role Permission Configuration</span>
          </div>
          <select
            value={selectedRoleId}
            onChange={(e) => setSelectedRoleId(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
          >
            {masters.roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {masters.permissions.map((perm) => {
            const checked = currentRolePerms.includes(perm.id);
            return (
              <label
                key={perm.id}
                className="flex items-start gap-2.5 p-3 rounded-md border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => togglePerm(perm.id)}
                  className="mt-0.5"
                />
                <div>
                  <div className="font-semibold text-slate-900">{perm.name}</div>
                  <div className="text-[11px] text-slate-500">{perm.description}</div>
                </div>
              </label>
            );
          })}
        </div>
      </div>

      <Modal open={newUserOpen} onClose={() => setNewUserOpen(false)} title="Provision Local Staff Account">
        <form onSubmit={handleCreateUser} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Full Name</label>
            <input required placeholder="Full Name" value={newUser.fullName} onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Username</label>
              <input required placeholder="e.g. bme.hod" value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Official Email</label>
              <input required type="email" placeholder="staff@hariahospital.org" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Initial Password (min 8 chars)</label>
            <input required minLength={8} type="password" placeholder="Enter temporary or permanent password" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Hospital Role</label>
              <select value={newUser.roleId} onChange={(e) => setNewUser({ ...newUser, roleId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white">
                {masters.roles.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Department Scope</label>
              <select value={newUser.departmentId} onChange={(e) => setNewUser({ ...newUser, departmentId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white">
                <option value="">All / Global</option>
                {masters.departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 pt-1 text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={newUser.mustChangePassword}
              onChange={(e) => setNewUser({ ...newUser, mustChangePassword: e.target.checked })}
            />
            <span>Require staff member to change password after sign-in</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setNewUserOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Create Staff Account</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={`Set / Reset Password — ${resetTarget?.fullName ?? ''}`}
      >
        <form onSubmit={handleResetPassword} className="space-y-3 text-xs">
          <div className="text-slate-600">
            Account: <span className="font-mono-tabular font-medium text-slate-900">{resetTarget?.email}</span>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              New Password (min 8 characters)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={resetPw}
              onChange={(e) => setResetPw(e.target.value)}
              placeholder="Enter new password"
              className="w-full px-3 py-2 border border-slate-300 rounded-md"
            />
          </div>
          <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={resetMustChange}
              onChange={(e) => setResetMustChange(e.target.checked)}
            />
            <span>Require password change on next login</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setResetTarget(null)}>Cancel</Button>
            <Button type="submit" variant="primary">Save Password</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function SystemSettingsPage() {
  const [settings, setSettings] = useState<{
    hospitalName: string;
    hospitalAddress: string;
    timezone: string;
    dateFormat: string;
    currency: string;
    emailNotificationsEnabled: boolean;
    smtpHost: string;
    whatsappModuleEnabled: boolean;
    overdueAlertDays: number;
  } | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    (async () => {
      const res = await authFetch('/api/settings');
      const json = await res.json();
      if (json.settings) setSettings(json.settings);
    })();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaved(false);
    const res = await authFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    if (res.ok) setSaved(true);
  };

  if (!settings) return <div className="p-6 text-sm text-slate-500">Loading settings...</div>;

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="System Settings & Notification Integrations"
        subtitle="Hospital profile, Indian localization (DD-MM-YYYY · ₹ INR · Asia/Kolkata), and email / WhatsApp alert channels"
      />

      {saved && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          System settings updated and recorded in audit trail.
        </div>
      )}

      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-4 text-xs"
      >
        <div>
          <label className="block font-medium text-slate-700 mb-1">Hospital Name</label>
          <input
            value={settings.hospitalName}
            onChange={(e) => setSettings({ ...settings, hospitalName: e.target.value })}
            className="w-full px-3 py-2 border border-slate-300 rounded-md"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">Hospital Address</label>
          <input
            value={settings.hospitalAddress}
            onChange={(e) => setSettings({ ...settings, hospitalAddress: e.target.value })}
            className="w-full px-3 py-2 border border-slate-300 rounded-md"
          />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Timezone</label>
            <input disabled value={settings.timezone} className="w-full px-3 py-2 border border-slate-200 rounded-md bg-slate-50" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Date Format</label>
            <input disabled value={settings.dateFormat} className="w-full px-3 py-2 border border-slate-200 rounded-md bg-slate-50" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Currency</label>
            <input disabled value={settings.currency} className="w-full px-3 py-2 border border-slate-200 rounded-md bg-slate-50" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={settings.emailNotificationsEnabled}
              onChange={(e) =>
                setSettings({ ...settings, emailNotificationsEnabled: e.target.checked })
              }
            />
            <span>Enable Email Alert Notifications</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={settings.whatsappModuleEnabled}
              onChange={(e) =>
                setSettings({ ...settings, whatsappModuleEnabled: e.target.checked })
              }
            />
            <span>WhatsApp Business API Module (Optional Future Integration)</span>
          </label>
        </div>
        <div className="flex justify-end pt-2">
          <Button type="submit" variant="primary">
            Save Configuration
          </Button>
        </div>
      </form>
    </div>
  );
}
