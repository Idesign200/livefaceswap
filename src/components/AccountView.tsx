import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  LogOut,
  Mail,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { updateUserProfileDisplay } from '../lib/userDataService';

interface AccountViewProps {
  user: User | null;
  authLoading: boolean;
  onRefreshUser: () => void;
}

export const AccountView: React.FC<AccountViewProps> = ({
  user,
  authLoading,
  onRefreshUser,
}) => {
  const [authTab, setAuthTab] = useState<'login' | 'signup' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const [editName, setEditName] = useState(user?.displayName || '');

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setSubmitting(true);

    try {
      if (authTab === 'login') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else if (authTab === 'signup') {
        const cred = await createUserWithEmailAndPassword(
          auth,
          email.trim(),
          password
        );
        if (displayName.trim()) {
          await updateProfile(cred.user, { displayName: displayName.trim() });
        }
        await sendEmailVerification(cred.user);
        setInfoMsg(
          'Account created. Check your inbox for a verification email to enable private cloud sync.'
        );
      } else if (authTab === 'reset') {
        await sendPasswordResetEmail(auth, email.trim());
        setInfoMsg('Password reset link sent to your email address.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.includes('operation-not-allowed')) {
        setErrorMsg(
          'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method). Use Google Sign-In above or enable Email/Password in Firebase Console.'
        );
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !editName.trim()) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      await updateProfile(user, { displayName: editName.trim() });
      await updateUserProfileDisplay(user, editName.trim());
      onRefreshUser();
      setInfoMsg('Profile name updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (!user) return;
    setErrorMsg(null);
    try {
      await sendEmailVerification(user);
      setInfoMsg('Verification email sent. Click Refresh Status after confirming.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not resend verification email.');
    }
  };

  const handleCheckVerification = async () => {
    if (!user) return;
    await reload(user);
    onRefreshUser();
  };

  if (authLoading) {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-8 text-center text-xs text-zinc-500">
          Checking session status...
        </div>
      </div>
    );
  }

  if (user) {
    return (
      <div className="p-6 max-w-2xl mx-auto space-y-6">
        <div>
          <h2 className="text-xl font-display font-bold text-zinc-900 dark:text-white">
            Account & Private Storage
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Your reference portraits, full-body subjects, recording history, and studio settings sync across Windows, Mac, and iPhone 15 Plus via Firebase security rules.
          </p>
        </div>

        {!user.emailVerified && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-500">
              <Mail className="w-4 h-4" />
              Email Verification Required for Cloud Sync
            </div>
            <p className="text-xs text-zinc-700 dark:text-zinc-300">
              Please click the verification link sent to <strong>{user.email}</strong> to sync private face references and settings across devices.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleResendVerification()}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-500 text-black hover:bg-amber-400"
              >
                Resend Verification Email
              </button>
              <button
                type="button"
                onClick={() => void handleCheckVerification()}
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-zinc-300 dark:border-white/15 text-zinc-800 dark:text-zinc-200"
              >
                Refresh Status
              </button>
            </div>
          </div>
        )}

        <section className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-6 space-y-5">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-white/[0.08]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-full bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center text-white font-display font-bold shrink-0">
                {(user.displayName || user.email || 'U').charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                  {user.displayName || 'FaceStudio User'}
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                  {user.email} · {user.emailVerified ? 'Verified' : 'Unverified'}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-zinc-300 dark:border-white/15 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Log Out
            </button>
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-3">
            <label
              htmlFor="account-display-name"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Display Name
            </label>
            <div className="flex gap-2">
              <input
                id="account-display-name"
                type="text"
                maxLength={100}
                value={editName || user.displayName || ''}
                onChange={(e) => setEditName(e.target.value)}
                className="flex-1 px-3 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
              />
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white"
              >
                Save Name
              </button>
            </div>
          </form>

          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
          {infoMsg && (
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-500 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{infoMsg}</span>
            </div>
          )}

          <div className="pt-3 border-t border-zinc-200 dark:border-white/[0.06] flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            <ShieldCheck className="w-4 h-4 text-violet-500 shrink-0" />
            <span>
              Private collections isolate your face references and recording metadata strictly to your verified user ID.
            </span>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-md mx-auto space-y-6">
      <div className="text-center space-y-1.5">
        <h2 className="text-xl font-display font-bold text-zinc-900 dark:text-white">
          Sign in to FaceStudio AI
        </h2>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Upload a full-body subject on iPhone 15 Plus and sync immediately to Windows or Mac.
        </p>
      </div>

      <section className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-6 space-y-5">
        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleGoogleSignIn()}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 hover:opacity-90 transition-opacity"
        >
          <UserCheck className="w-4 h-4" />
          Continue with Google
        </button>

        <div className="relative flex items-center justify-center">
          <div className="border-t border-zinc-200 dark:border-white/[0.08] w-full" />
          <span className="px-3 text-[11px] text-zinc-400 bg-white dark:bg-[#131620] whitespace-nowrap">
            or with email
          </span>
          <div className="border-t border-zinc-200 dark:border-white/[0.08] w-full" />
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#0D0F16] border border-zinc-200 dark:border-white/[0.08]">
          {(
            [
              { id: 'login', label: 'Login' },
              { id: 'signup', label: 'Sign Up' },
              { id: 'reset', label: 'Reset' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setAuthTab(t.id);
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={`py-1.5 rounded-md text-xs font-medium transition-colors ${
                authTab === t.id
                  ? 'bg-white dark:bg-violet-600 text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleEmailAuth} className="space-y-3">
          {authTab === 'signup' && (
            <div className="space-y-1">
              <label
                htmlFor="auth-name"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Full Name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Alex Rivera"
                className="w-full px-3 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
              />
            </div>
          )}

          <div className="space-y-1">
            <label
              htmlFor="auth-email"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full px-3 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
            />
          </div>

          {authTab !== 'reset' && (
            <div className="space-y-1">
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white disabled:opacity-50"
          >
            <KeyRound className="w-3.5 h-3.5" />
            {authTab === 'login'
              ? 'Sign In'
              : authTab === 'signup'
                ? 'Create Account'
                : 'Send Password Reset Email'}
          </button>
        </form>

        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
        {infoMsg && (
          <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-500 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{infoMsg}</span>
          </div>
        )}
      </section>
    </div>
  );
};
