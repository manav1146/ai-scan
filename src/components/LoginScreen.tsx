import { useState, type FormEvent } from 'react';
import {
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import { ArrowLeft, Lock, Mail, Moon, ShieldCheck, Sun, UserCheck } from 'lucide-react';
import { auth, googleProvider } from '../firebase/config';
import type { UserRole } from '../types/models';
import { APP_ASSETS } from '../utils/assets';

interface LoginScreenProps {
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onEnterSandbox: (role: UserRole) => void;
}

export function LoginScreen({
  darkMode,
  onToggleDarkMode,
  onEnterSandbox,
}: LoginScreenProps) {
  const [mode, setMode] = useState<'signin' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sandboxRole, setSandboxRole] = useState<UserRole>('admin');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function handleGoogleLogin() {
    setError('');
    setNotice('');
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (msg.includes('popup-closed-by-user')) {
        setError('Sign-in popup was closed before completing authentication.');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleEmailSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!email.trim()) {
      setError('Enter your college email address.');
      return;
    }

    if (mode === 'reset') {
      setLoading(true);
      try {
        await sendPasswordResetEmail(auth, email.trim());
        setNotice('Password reset link sent if an account exists for this email.');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to send reset email.';
        setError(
          msg.includes('operation-not-allowed')
            ? 'Email/Password sign-in is not enabled yet in Firebase Console. Use Google Sign-In or enable Email/Password under Authentication > Sign-in method.'
            : msg
        );
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!password) {
      setError('Enter your password.');
      return;
    }

    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed.';
      if (msg.includes('operation-not-allowed')) {
        setError(
          'Email/Password authentication is not enabled yet in Firebase Console. Use Google Sign-In, or enable Email/Password in Firebase Console > Authentication.'
        );
      } else if (msg.includes('invalid-credential') || msg.includes('wrong-password')) {
        setError('Invalid email or password. Please verify your credentials.');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12 bg-slate-50 dark:bg-slate-950">
      {/* Left Institutional Panel */}
      <section className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between p-12 overflow-hidden bg-[#091b3b]">
        <img
          src={APP_ASSETS.campusHero}
          alt="Campus courtyard and main academic building"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-45"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#091b3b]/95 via-[#0f2b5b]/72 to-[#091b3b]/65"
        />

        <div className="relative z-10 flex items-center gap-3.5">
          <img
            src={APP_ASSETS.collegeCrest}
            alt="College crest"
            referrerPolicy="no-referrer"
            className="w-11 h-11 rounded-xl border border-white/20 object-cover"
          />
          <span className="text-lg font-bold tracking-tight text-white">
            Smart College ID Finder
          </span>
        </div>

        <div className="relative z-10 max-w-xl">
          <h1 className="text-4xl xl:text-5xl font-bold text-white leading-[1.12] tracking-tight mb-5">
            Secure student identification built on consent and clear accountability.
          </h1>
          <p className="text-base text-sky-100/85 leading-relaxed mb-8">
            Authorized staff capture or upload photographs for quality checks, search enrolled records by enrollment number, and maintain auditable verification logs under strict role-based controls.
          </p>

          <div className="grid grid-cols-3 gap-6 pt-6 border-t border-white/15">
            <div>
              <p className="text-sm font-semibold text-white">Role-Gated</p>
              <p className="text-xs text-sky-200/75 mt-1">Admin and staff permissions</p>
            </div>
            <div>
              <p className="text-sm font-semibold text-white">Consent-First</p>
              <p className="text-xs text-sky-200/75 mt-1">Manual ID fallback always ready</p>
            </div>
            <div>
              <p className="text-sm font-semibold text-white">Audit Logged</p>
              <p className="text-xs text-sky-200/75 mt-1">Every lookup recorded safely</p>
            </div>
          </div>
        </div>

        <p className="relative z-10 text-xs text-sky-200/65">
          Authorized campus personnel only · Privacy & biometric retention policies enforced
        </p>
      </section>

      {/* Right Authentication Panel */}
      <main className="lg:col-span-6 xl:col-span-5 flex flex-col justify-between p-6 sm:p-10 lg:p-12 bg-white dark:bg-slate-900">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 lg:hidden">
            <img
              src={APP_ASSETS.collegeCrest}
              alt="College crest"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-lg object-cover"
            />
            <span className="text-base font-bold text-[#0F2B5B] dark:text-white whitespace-nowrap">
              Smart College ID Finder
            </span>
          </div>
          <div className="hidden lg:block" />
          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <div className="w-full max-w-md mx-auto py-8">
          <div className="mb-7">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              {mode === 'signin' ? 'Sign in to campus portal' : 'Reset your password'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-2">
              {mode === 'signin'
                ? 'Authenticate with your verified college account to access student records.'
                : 'Enter your registered email address to receive a Firebase password reset link.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="mb-5 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300"
            >
              {notice}
            </div>
          )}

          {mode === 'signin' && (
            <>
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleLogin}
                className="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] dark:bg-sky-500 dark:hover:bg-sky-400 dark:text-slate-950 text-white text-sm font-semibold transition-colors disabled:opacity-60"
              >
                <ShieldCheck className="w-4 h-4" />
                {loading ? 'Connecting…' : 'Continue with Google Sign-In'}
              </button>

              <div className="relative my-6">
                <div className="absolute inset-0 flex items-center" aria-hidden="true">
                  <div className="w-full border-t border-slate-200 dark:border-slate-800" />
                </div>
                <div className="relative flex justify-center text-xs text-slate-500 dark:text-slate-400">
                  <span className="bg-white dark:bg-slate-900 px-3">or use institutional email</span>
                </div>
              </div>
            </>
          )}

          <form onSubmit={handleEmailSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Email address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@college.edu"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#0284C7]"
                />
              </div>
            </div>

            {mode === 'signin' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="login-password"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setError('');
                      setNotice('');
                    }}
                    className="text-xs font-medium text-[#0284C7] dark:text-sky-400 hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#0284C7]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-sm font-semibold transition-colors disabled:opacity-60"
            >
              {mode === 'signin' ? 'Sign In with Email' : 'Send Reset Link'}
            </button>

            {mode === 'reset' && (
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError('');
                  setNotice('');
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Sign In
              </button>
            )}
          </form>

          {/* Local Sandbox Option for immediate evaluation */}
          <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-3">
              Preview workspace locally (stored in this browser only, separate from Cloud Firestore)
            </p>
            <div className="flex items-center gap-2 mb-3">
              <div className="flex-1 grid grid-cols-2 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setSandboxRole('admin')}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    sandboxRole === 'admin'
                      ? 'bg-white dark:bg-slate-900 text-[#0F2B5B] dark:text-sky-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Admin Role
                </button>
                <button
                  type="button"
                  onClick={() => setSandboxRole('staff')}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    sandboxRole === 'staff'
                      ? 'bg-white dark:bg-slate-900 text-[#0F2B5B] dark:text-sky-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Staff Role
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onEnterSandbox(sandboxRole)}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 dark:hover:bg-sky-950/70 text-[#0F2B5B] dark:text-sky-300 text-sm font-medium transition-colors"
            >
              <UserCheck className="w-4 h-4" />
              Open Local Sandbox as {sandboxRole === 'admin' ? 'Admin' : 'Staff'}
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400 text-center lg:text-left">
          Note: Enable Email/Password inside Firebase Console Authentication to use password logins. Google Sign-In works immediately.
        </p>
      </main>
    </div>
  );
}
