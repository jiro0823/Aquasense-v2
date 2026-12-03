import { FormEvent, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AuthShell from '../components/AuthShell';
import { Notice } from '../components/WaterQuality/Console';
import { apiClient, getApiErrorMessage } from '../services/apiClient';

const flowCopy = {
  forgot: {
    title: 'Forgot your password?',
    description: 'Enter your account email to request a password reset link.',
    action: 'Send reset link',
    endpoint: '/auth/forgot-password',
  },
  resend: {
    title: 'Resend verification email',
    description: 'Enter your account email to request a new verification link.',
    action: 'Send verification email',
    endpoint: '/auth/resend-verification',
  },
  verify: {
    title: 'Verify your email',
    description: 'Confirm this email address to activate your account.',
    action: 'Verify email',
    endpoint: '/auth/verify-email',
  },
  reset: {
    title: 'Reset your password',
    description: 'Choose a new password for your AquaSense account.',
    action: 'Save new password',
    endpoint: '/auth/reset-password',
  },
  invite: {
    title: 'Accept your invitation',
    description: 'Enter the temporary password from your invitation email, then choose your own password.',
    action: 'Activate account',
    endpoint: '/auth/accept-invite',
  },
};

export default function EmailAccountPage({ flow }: { flow: keyof typeof flowCopy }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState((location.state as { email?: string } | null)?.email ?? '');
  const [password, setPassword] = useState('');
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const copy = flowCopy[flow];
  const requestsEmail = flow === 'forgot' || flow === 'resend';
  const setsPassword = flow === 'reset' || flow === 'invite';
  const token = new URLSearchParams(location.hash.slice(1)).get('token') ?? '';
  const missingLink = !requestsEmail && !token;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    if (setsPassword && password !== confirmation) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const payload = requestsEmail ? { email: email.trim() }
        : flow === 'invite' ? { token, temporaryPassword, password }
        : setsPassword ? { token, password } : { token };
      const response = await apiClient.post(copy.endpoint, payload);
      if (requestsEmail) {
        setMessage(response.message);
        return;
      }
      navigate('/login', { replace: true, state: { notice: response.message } });
    } catch (cause) {
      setError(getApiErrorMessage(cause, 'Unable to complete this request. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell enterFrom="right" aside={<p className="text-3xl font-semibold leading-tight text-white">AquaSense account access</p>}>
      <h1 className="text-[28px] font-semibold leading-tight">{copy.title}</h1>
      <p className="mt-2 text-[15px] text-ink-2">{copy.description}</p>
      {error && <div className="mt-6"><Notice tone="alarm" title="Request failed">{error}</Notice></div>}
      {message && <div className="mt-6"><Notice tone="ok" title="Request received">{message}</Notice></div>}
      {missingLink && <div className="mt-6"><Notice tone="alarm" title="Link missing">Open the full link from your email.</Notice></div>}

      {!missingLink && !message && (
        <form onSubmit={submit} className="mt-8 space-y-5">
          {requestsEmail && (
            <div>
              <label className="field-label" htmlFor="account-email">Email</label>
              <input id="account-email" type="email" required maxLength={255} autoComplete="email" className="field h-11"
                value={email} onChange={(event) => setEmail(event.target.value)} />
            </div>
          )}
          {flow === 'invite' && (
            <div>
              <label className="field-label" htmlFor="temporary-password">Temporary password</label>
              <input id="temporary-password" type="password" required maxLength={72} autoComplete="current-password"
                className="field h-11" value={temporaryPassword} onChange={(event) => setTemporaryPassword(event.target.value)} />
            </div>
          )}
          {setsPassword && (
            <>
              <div>
                <label className="field-label" htmlFor="account-password">New password</label>
                <input id="account-password" type="password" required minLength={12} maxLength={72} autoComplete="new-password"
                  aria-describedby="account-password-help" className="field h-11"
                  value={password} onChange={(event) => setPassword(event.target.value)} />
                <p className="field-hint" id="account-password-help">At least 12 characters, with upper and lower case, a number and a symbol.</p>
              </div>
              <div>
                <label className="field-label" htmlFor="account-password-confirmation">Confirm new password</label>
                <input id="account-password-confirmation" type="password" required maxLength={72} autoComplete="new-password"
                  className="field h-11" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
              </div>
            </>
          )}
          <button type="submit" disabled={busy} className="btn-primary btn-lg w-full">{busy ? 'Please wait…' : copy.action}</button>
        </form>
      )}

      {(flow === 'verify' || flow === 'invite') && (
        <Link to="/resend-verification" className="link mt-6 text-sm">Request a new verification email</Link>
      )}
      {flow === 'reset' && <Link to="/forgot-password" className="link mt-6 text-sm">Request a new reset link</Link>}
      <Link to="/login" className="link mt-6 text-sm">Back to sign in</Link>
    </AuthShell>
  );
}
