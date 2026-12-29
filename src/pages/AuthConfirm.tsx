
import React, { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import i18n from '@/i18n';
import { supabase } from '@/integrations/supabase/client';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Loader2, CheckCircle, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import AuthShell from '@/components/auth/AuthShell';
import { checkEntitlement, signOutNoPurchase } from '@/lib/entitlement';
import { takePendingAccessCode, type PendingAccessCode } from '@/lib/pendingAccessCode';
import { takePostAuthRedirect } from '@/lib/postAuthRedirect';
import { isAdminEmail } from '@/lib/admins';
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;

/**
 * Shows the UI in the language the profile holds after a claim.
 *
 * An OAuth account starts with an 'en' profile and useLanguage switches the UI
 * to that right after login. claim-access-code then sets the link's language on
 * a new account, but the move to /dashboard is not a page load, so nothing
 * re-read the profile: a Dutch candidate got the whole survey in English.
 * Reading the profile (not the link) keeps an existing user's own choice.
 */
async function applyProfileLanguage(): Promise<void> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const { data } = await supabase
      .from('profiles')
      .select('preferred_language')
      .eq('id', session.user.id)
      .maybeSingle();
    if (data?.preferred_language && data.preferred_language !== i18n.language) {
      await i18n.changeLanguage(data.preferred_language);
    }
  } catch (err) {
    // Language only; never block the sign-in over it.
    console.error('Applying the profile language failed:', err);
  }
}

/**
 * Binds the access code the person arrived with (remembered by
 * SocialAuthButtons before the Google/LinkedIn redirect) to their account.
 * Returns the user-facing error when the code could not be claimed, null when
 * it was claimed or there was nothing to claim.
 */
async function claimPendingCode(pending: PendingAccessCode, accessToken?: string): Promise<string | null> {
  try {
    const token = accessToken ?? (await supabase.auth.getSession()).data.session?.access_token;
    const { data, error } = await supabase.functions.invoke('claim-access-code', {
      body: { code: pending.code, lang: pending.lang },
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (!error && data?.claimed) {
      await applyProfileLanguage();
      return null;
    }
    return (data?.error as string | undefined) ?? 'We could not activate your access code.';
  } catch (err) {
    console.error('Claiming the access code failed:', err);
    return 'We could not activate your access code.';
  }
}

// Decide where to send the user after a successful auth handshake.
// Returns null if the caller has already signed the user out (not entitled).
async function resolvePostAuthRedirect(
  userId: string,
  userEmail: string | null | undefined,
  accessToken?: string,
): Promise<string | null> {
  // Claim first: a bound code is what makes a code-link signup entitled.
  const pending = takePendingAccessCode();
  const claimError = pending ? await claimPendingCode(pending, accessToken) : null;

  // Admins (the /ops allowlist) never bought anything as such, and the gate
  // used to sign them out as "no purchase". This only decides routing: every
  // ops call is still checked server-side against the same allowlist.
  const { entitled } = isAdminEmail(userEmail) ? { entitled: true } : await checkEntitlement();
  if (!entitled) {
    if (pending && claimError) {
      // Back to the sign-up page they came from, code still filled in, with
      // the real reason (used, expired, …) instead of "no purchase".
      try { await supabase.auth.signOut(); } catch { /* hard navigation below resets state anyway */ }
      const params = new URLSearchParams({ flow: 'signup', code: pending.code, lang: pending.lang, code_error: claimError });
      window.location.href = `/auth?${params.toString()}`;
      return null;
    }
    await signOutNoPurchase(userEmail);
    return null;
  }
  // A page that sent them to log in (/ops) gets them back.
  const next = takePostAuthRedirect();
  if (next) return next;

  // Entitled — keep existing behavior: new vs returning is based on whether a
  // profile row exists. (The profile trigger runs synchronously on auth user
  // insert, so by this point a profile always exists; returning users hit
  // /dashboard.)
  const { data } = await supabase
    .from('profiles')
    .select('id')
    .eq('id', userId)
    .maybeSingle();
  return data ? '/dashboard' : '/payment';
}

const AuthConfirm = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { t } = useTranslation('auth');
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const handleAuthConfirm = async () => {
      // Check for error in query params (from Edge Function)
      const errorParam = searchParams.get('error');
      if (errorParam) {
        setStatus('error');
        setMessage(errorParam);
        return;
      }

      // Read hash fragment params (used for both Edge Function session and OAuth implicit flow)
      // SECURITY: Session data is passed in the hash fragment, not query string.
      // Hash fragments are never sent to servers or in referrer headers.
      const hashParams = new URLSearchParams(window.location.hash.substring(1));

      // Check for session data from Edge Function (base64 encoded in hash fragment)
      const sessionParam = hashParams.get('session');
      if (sessionParam) {
        try {
          console.log('Found session from Edge Function');

          // Decode the base64 session data
          const sessionData = JSON.parse(atob(decodeURIComponent(sessionParam)));
          console.log('Session decoded for user:', sessionData.user?.email);

          // Store the complete session in localStorage (Supabase format)
          const storageKey = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
          localStorage.setItem(storageKey, JSON.stringify(sessionData));
          console.log('Full session stored in localStorage');

          // Clear the hash from URL
          window.history.replaceState(null, '', window.location.pathname);

          setStatus('success');
          setMessage(t('confirm.signedIn'));

          // Route new users to /payment, returning users to /dashboard
          const dest = await resolvePostAuthRedirect(sessionData.user?.id, sessionData.user?.email, sessionData.access_token);
          if (dest === null) return; // signOutNoPurchase already navigated away
          setTimeout(() => {
            window.location.href = dest;
          }, 1000);
          return;
        } catch (err) {
          console.error('Error parsing session:', err);
          setStatus('error');
          setMessage(t('confirm.signInFailed'));
          return;
        }
      }

      // Handle implicit OAuth flow (tokens in URL hash) - this is what Supabase returns
      const accessToken = hashParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token');
      const expiresAt = hashParams.get('expires_at');
      const expiresIn = hashParams.get('expires_in');

      if (accessToken && refreshToken) {
        try {
          console.log('Found OAuth tokens in hash (implicit flow)');

          // Decode the JWT to get user data (no API call needed!)
          const payload = JSON.parse(atob(accessToken.split('.')[1]));
          console.log('JWT decoded for user:', payload.email);

          // Build user object from JWT payload
          const user = {
            id: payload.sub,
            email: payload.email,
            phone: payload.phone || '',
            app_metadata: payload.app_metadata || {},
            user_metadata: payload.user_metadata || {},
            aud: payload.aud,
            role: payload.role,
            created_at: '',
            updated_at: '',
          };

          // Build complete session
          const sessionData = {
            access_token: accessToken,
            refresh_token: refreshToken,
            expires_at: parseInt(expiresAt || '0') || Math.floor(Date.now() / 1000) + parseInt(expiresIn || '3600'),
            expires_in: parseInt(expiresIn || '3600'),
            token_type: 'bearer',
            user: user,
          };

          // Store in localStorage
          const storageKey = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
          localStorage.setItem(storageKey, JSON.stringify(sessionData));
          console.log('Full session stored in localStorage');

          // Clear the hash from URL
          window.history.replaceState(null, '', window.location.pathname);

          setStatus('success');
          setMessage(t('confirm.signedIn'));

          // Route new users to /payment, returning users to /dashboard
          const dest = await resolvePostAuthRedirect(user.id, user.email, accessToken);
          if (dest === null) return;
          setTimeout(() => {
            window.location.href = dest;
          }, 1000);
          return;
        } catch (err) {
          console.error('Error processing OAuth tokens:', err);
          setStatus('error');
          setMessage(t('confirm.signInFailed'));
          return;
        }
      }

      // Handle PKCE code flow (if coming directly from Supabase, not Edge Function)
      const hasCode = searchParams.has('code');
      if (hasCode) {
        // This path shouldn't happen with the Edge Function approach
        // but keep as fallback
        console.log('Code param detected - redirecting through edge function');
        setStatus('error');
        setMessage(t('confirm.useSocial'));
        return;
      }

      // Handle email confirmation and password reset
      const token = searchParams.get('token');
      const type = searchParams.get('type');

      if (!token || !type) {
        // Check if user is already logged in
        const { data: { session } } = await supabase.auth.getSession();
        if (session) {
          const dest = await resolvePostAuthRedirect(session.user.id, session.user.email, session.access_token);
          if (dest === null) return;
          navigate(dest);
          return;
        }

        setStatus('error');
        setMessage(t('confirm.invalidLink'));
        return;
      }

      try {
        const { data, error } = await supabase.auth.verifyOtp({
          token_hash: token,
          type: type as any,
        });

        if (error) {
          console.error('Confirmation error:', error);
          setStatus('error');
          setMessage(error.message || t('confirm.confirmFailed'));
          return;
        }

        if (data.user) {
          // If this is a password reset (recovery), redirect to reset password page
          if (type === 'recovery') {
            navigate('/reset-password');
            return;
          }

          // Regular email confirmation
          setStatus('success');
          setMessage(t('confirm.confirmed'));

          // Route new users to /payment, returning users to /dashboard
          const dest = await resolvePostAuthRedirect(data.user.id, data.user.email, data.session?.access_token);
          if (dest === null) return;
          setTimeout(() => {
            navigate(dest);
          }, 2000);
        }
      } catch (error) {
        console.error('Unexpected error during confirmation:', error);
        setStatus('error');
        setMessage(t('confirm.unexpected'));
      }
    };

    handleAuthConfirm();
  }, [searchParams, navigate]);

  const titleByStatus =
    status === 'loading'
      ? t('confirm.loading')
      : status === 'success'
        ? t('confirm.successTitle')
        : t('confirm.errorTitle');

  const iconCircleStyles =
    status === 'success'
      ? { bg: 'rgba(34,197,94,0.12)', border: 'rgba(34,197,94,0.32)', color: '#16A34A' }
      : status === 'error'
        ? { bg: 'rgba(220,38,38,0.10)', border: 'rgba(220,38,38,0.28)', color: '#DC2626' }
        : { bg: 'rgba(39,161,161,0.10)', border: 'rgba(39,161,161,0.30)', color: '#1F8282' };

  return (
    <AuthShell eyebrow={t('confirm.eyebrow')} title={titleByStatus}>
      <div className="text-center space-y-4">
        <div className="flex justify-center">
          <div
            className="h-[72px] w-[72px] rounded-full flex items-center justify-center border"
            style={{ background: iconCircleStyles.bg, borderColor: iconCircleStyles.border }}
          >
            {status === 'loading' && (
              <Loader2 className="h-8 w-8 animate-spin" style={{ color: iconCircleStyles.color }} />
            )}
            {status === 'success' && (
              <CheckCircle className="h-8 w-8" style={{ color: iconCircleStyles.color }} />
            )}
            {status === 'error' && (
              <XCircle className="h-8 w-8" style={{ color: iconCircleStyles.color }} />
            )}
          </div>
        </div>

        <Alert variant={status === 'error' ? 'destructive' : 'default'} className="bg-transparent">
          <AlertDescription className="text-center" style={{ color: '#1F2937' }}>
            {message}
          </AlertDescription>
        </Alert>

        {status === 'success' && (
          <p className="text-sm" style={{ color: '#4B6373' }}>
            {t('confirm.redirecting')}
          </p>
        )}

        {status === 'error' && (
          <div className="mt-2 space-y-2">
            <Button
              onClick={() => navigate('/auth')}
              className="w-full rounded-full bg-atlas-teal text-white hover:bg-atlas-teal/90 font-bold text-[14.5px] py-[13px] shadow-[0_10px_24px_-8px_rgba(39,161,161,0.55)]"
            >
              {t('confirm.tryAgain')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => navigate('/')}
              className="w-full rounded-full border bg-transparent font-bold"
              style={{ color: '#1F8282', borderColor: 'rgba(31,130,130,0.32)' }}
            >
              {t('confirm.home')}
            </Button>
          </div>
        )}
      </div>
    </AuthShell>
  );
};

export default AuthConfirm;
