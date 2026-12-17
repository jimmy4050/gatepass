import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type { UserProfile } from '../types.ts';
import { Button } from './ui.tsx';

interface LoginViewProps {
  errorMessage?: string | null;
  onAuthenticated: (token: string, profile: UserProfile) => void;
}

export function LoginView({ errorMessage, onAuthenticated }: LoginViewProps) {
  const [mode, setMode] = useState<'login' | 'setup-admin' | 'forgot'>('login');
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [loading, setLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(errorMessage ?? null);
  const [showPassword, setShowPassword] = useState(false);

  // Login form state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // First-run Super Admin setup form state
  const [setupFullName, setSetupFullName] = useState('Hospital IT Super Admin');
  const [setupUsername, setSetupUsername] = useState('superadmin');
  const [setupEmail, setSetupEmail] = useState('hariahospital.it@gmail.com');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');

  // Forgot password state
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/auth/status');
        if (res.ok && active) {
          const data = await res.json();
          const needs = Boolean(data.needsAdminSetup);
          setNeedsAdminSetup(needs);
          if (needs) {
            setMode('setup-admin');
          }
          if (data.adminEmailHint) {
            setSetupEmail(data.adminEmailHint);
          }
        }
      } catch {
        // Fallback to standard login if status check fails
      } finally {
        if (active) setCheckingStatus(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Invalid email/username or password.');
      }
      onAuthenticated(json.token, json.profile);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in could not be completed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSetupAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (setupPassword.length < 8) {
      setAuthError('Password must be at least 8 characters long.');
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/setup-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: setupFullName.trim(),
          username: setupUsername.trim(),
          email: setupEmail.trim(),
          password: setupPassword,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Failed to configure Super Administrator account.');
      }
      onAuthenticated(json.token, json.profile);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetIdentifier.trim()) return;
    setLoading(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: resetIdentifier.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Failed to submit recovery request.');
      }
      setResetMessage(
        json.message ||
          'A password reset notification has been sent to the Hospital Super Administrator.',
      );
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Recovery request failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Left Institutional Panel */}
      <div className="lg:w-[48%] bg-[#0B2240] text-white p-8 sm:p-12 lg:p-16 flex flex-col justify-between relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute inset-0 opacity-15 pointer-events-none"
          style={{
            backgroundImage:
              'radial-gradient(circle at 80% 20%, #0D9488 0%, transparent 45%), radial-gradient(circle at 15% 85%, #1D4ED8 0%, transparent 45%)',
          }}
        />
        <div className="relative z-10 flex items-center gap-4">
          <div className="w-14 h-14 rounded-lg bg-white p-1.5 flex items-center justify-center shrink-0">
            <img
              src="/assets/aistudio/images__1__8fb03729.jfif"
              alt="Haria Rotary Hospital Logo"
              className="w-full h-full object-contain"
            />
          </div>
          <div>
            <div className="text-lg font-semibold tracking-tight text-white">
              HARIA ROTARY HOSPITAL
            </div>
            <div className="text-xs text-teal-300 font-medium">
              Asset &amp; Gate Pass Management System
            </div>
          </div>
        </div>

        <div className="relative z-10 my-10 lg:my-0 max-w-lg">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-white text-balance leading-tight">
            Clinical Asset Accountability &amp; Gate Pass Control
          </h1>
          <p className="mt-4 text-sm sm:text-base text-slate-300 leading-relaxed">
            Centralized tracking for fixed biomedical equipment, tangible movable instruments,
            intangible software licenses, multi-level gate pass approvals, and partial vendor return reconciliation.
          </p>

          <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-6 border-t border-white/15 text-sm">
            <div>
              <div className="font-semibold text-white">Partial Return Engine</div>
              <div className="mt-1 text-xs text-slate-300">
                Real-time outward-to-inward quantity &amp; serial number reconciliation
              </div>
            </div>
            <div>
              <div className="font-semibold text-white">6-Step Gate Governance</div>
              <div className="mt-1 text-xs text-slate-300">
                Department HOD, Custodian, Admin &amp; Security Gate verification
              </div>
            </div>
            <div>
              <div className="font-semibold text-white">Role-Based Local Accounts</div>
              <div className="mt-1 text-xs text-slate-300">
                10 hospital staff roles with department-scoped access &amp; permissions
              </div>
            </div>
            <div>
              <div className="font-semibold text-white">Immutable Audit Trail</div>
              <div className="mt-1 text-xs text-slate-300">
                Indian IST timestamps, INR valuation &amp; 15 exportable reports
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-slate-400">
          GIDC Industrial Estate, Vapi, Gujarat 396195 · Timezone: Asia/Kolkata (IST)
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8 shadow-sm">
          {checkingStatus ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Checking hospital portal configuration...
            </div>
          ) : mode === 'setup-admin' ? (
            <>
              <div className="flex items-center gap-2 text-[#0D9488] text-xs font-semibold tracking-wide">
                <UserCheck className="w-4 h-4" />
                <span>FIRST-RUN SUPER ADMINISTRATOR SETUP</span>
              </div>
              <h2 className="mt-2 text-2xl font-semibold text-[#0F294A]">
                Claim Super Admin Account
              </h2>
              <p className="mt-1.5 text-xs text-slate-600">
                Create the primary local Super Administrator login for Haria Rotary Hospital. Once claimed, you can provision department and gate security accounts inside Users &amp; Permissions.
              </p>

              {(authError || errorMessage) && (
                <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {authError || errorMessage}
                </div>
              )}

              <form onSubmit={handleSetupAdminSubmit} className="mt-5 space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Administrator Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={setupFullName}
                    onChange={(e) => setSetupFullName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0D9488]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Username
                    </label>
                    <input
                      type="text"
                      required
                      value={setupUsername}
                      onChange={(e) => setSetupUsername(e.target.value)}
                      placeholder="superadmin"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0D9488]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Official Email
                    </label>
                    <input
                      type="email"
                      required
                      value={setupEmail}
                      onChange={(e) => setSetupEmail(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0D9488]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Password (min 8 characters)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder="Enter strong password"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0D9488]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Confirm Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={setupConfirmPassword}
                    onChange={(e) => setSetupConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0D9488]"
                  />
                </div>

                <Button type="submit" variant="primary" className="w-full py-2.5" disabled={loading}>
                  <KeyRound className="w-4 h-4" />
                  {loading ? 'Creating Super Admin Account...' : 'Complete Setup & Sign In'}
                </Button>

                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setMode('login');
                    }}
                    className="text-xs text-[#0D9488] hover:underline font-medium cursor-pointer"
                  >
                    Already have an account or admin passcode? Sign In
                  </button>
                </div>
              </form>
            </>
          ) : mode === 'login' ? (
            <>
              <div className="flex items-center gap-2 text-[#0D9488] text-xs font-semibold tracking-wide">
                <ShieldCheck className="w-4 h-4" />
                <span>ROLE-BASED HOSPITAL ACCESS</span>
              </div>
              <h2 className="mt-2 text-2xl font-semibold text-[#0F294A]">Sign in to HAM-GPMS</h2>
              <p className="mt-1.5 text-sm text-slate-600">
                Sign in with your local hospital username or official email and password to access your role-scoped workspace.
              </p>

              {(authError || errorMessage) && (
                <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {authError || errorMessage}
                </div>
              )}

              <form onSubmit={handleLoginSubmit} className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="login-identifier"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Username or Official Email
                  </label>
                  <input
                    id="login-identifier"
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="superadmin or name@hariahospital.org"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0D9488]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-3 pr-10 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0D9488]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  className="w-full py-2.5 text-sm"
                  disabled={loading}
                >
                  <Lock className="w-4 h-4" />
                  {loading ? 'Authenticating...' : 'Sign In to Portal'}
                </Button>

                <div className="flex items-center justify-between pt-2 text-xs text-slate-500">
                  {needsAdminSetup ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAuthError(null);
                        setMode('setup-admin');
                      }}
                      className="text-[#0D9488] hover:underline font-medium cursor-pointer"
                    >
                      First-Time Super Admin Setup
                    </button>
                  ) : (
                    <span>Account managed by IT Admin</span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setResetMessage(null);
                      setAuthError(null);
                      setMode('forgot');
                    }}
                    className="text-[#0D9488] hover:underline font-medium cursor-pointer"
                  >
                    Forgot Password?
                  </button>
                </div>
              </form>

              <div className="mt-6 pt-5 border-t border-slate-200 text-xs text-slate-500 space-y-1.5">
                <div className="font-medium text-slate-700">Role-Based Access Enforcement</div>
                <p>
                  Every sign-in, gate pass approval, partial return reconciliation, and master update is logged with user identity and timestamp in PostgreSQL.
                </p>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  setMode('login');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Sign In
              </button>
              <h2 className="mt-3 text-xl font-semibold text-[#0F294A]">
                Local Account Recovery
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                Enter your username or hospital email address to notify the Super Administrator to reset your local account password.
              </p>

              {authError && (
                <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {authError}
                </div>
              )}

              {resetMessage ? (
                <div className="mt-6 p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Reset Request Logged</div>
                    <p className="mt-1 text-xs text-emerald-800">{resetMessage}</p>
                    <p className="mt-2 text-xs text-emerald-800">
                      For urgent access, contact Hospital IT (<span className="font-mono-tabular">hariahospital.it@gmail.com</span>).
                    </p>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleForgotSubmit} className="mt-5 space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Username or Hospital Email
                    </label>
                    <input
                      type="text"
                      required
                      value={resetIdentifier}
                      onChange={(e) => setResetIdentifier(e.target.value)}
                      placeholder="username or name@hariahospital.org"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0D9488]"
                    />
                  </div>
                  <Button type="submit" variant="primary" className="w-full" disabled={loading}>
                    {loading ? 'Submitting Request...' : 'Notify IT Administrator'}
                  </Button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
