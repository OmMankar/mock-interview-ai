import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { acceptInvite } from '../api/client.js';
import { envNumber } from '../app/env.js';

const MIN_INVITE_PASSWORD_CHARS = envNumber('MIN_INVITE_PASSWORD_CHARS');

/// Read invite tokens from current and older invite-link query params.
function tokenFromParams(params) {
  return params.get('invite') || params.get('accept_invite') || params.get('token') || '';
}

export function AcceptInviteScreen() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const urlToken = tokenFromParams(params);

  const [token, setToken] = useState(urlToken);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [visible, setVisible] = useState(false);
  const [success, setSuccess] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleSubmit() {
    setError('');
    setSuccess(false);
    const effectiveToken = urlToken || token.trim();
    if (!effectiveToken) {
      setError('Enter the invite token from your email.');
      return;
    }
    if (password.length < MIN_INVITE_PASSWORD_CHARS) {
      setError(`Password must be at least ${MIN_INVITE_PASSWORD_CHARS} characters.`);
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const resp = await acceptInvite({ token: effectiveToken, password });
      setSuccess(true);
      setPassword('');
      setConfirmPassword('');
      setTimeout(
        () => navigate('/login', { state: { email: resp?.email } }),
        envNumber('ACCEPT_INVITE_REDIRECT_DELAY_MS'),
      );
    } catch (e) {
      setError(e.message || 'Failed to accept invite.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card p-8 max-w-md mx-auto">
      <h2 className="text-2xl font-bold mb-4">Set up your account</h2>
      <p className="text-sm text-gray-600 mb-4">Choose a password to finish accepting your invite.</p>
      <form onSubmit={event => { event.preventDefault(); if (!busy) handleSubmit(); }}>
        <div className="mb-4">
          <label htmlFor="token" className="block text-sm font-semibold mb-2">Invite token</label>
          <input id="token" name="token"
            type={urlToken ? "password" : "text"}
            className="input"
            placeholder="Paste the token from your invite email"
            autoComplete="off"
            readOnly={!!urlToken}
            value={token}
            onChange={e => setToken(e.target.value)}
          />
        </div>
        <div className="mb-4">
          <label htmlFor="newPassword" className="block text-sm font-semibold mb-2">New Password</label>
          <input id="newPassword" name="newPassword"
            type={visible ? 'text' : 'password'} required
            className="input"
            autoComplete="new-password"
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
          <p className="text-sm text-slate-600 mt-1" role="status">
            {password.length >= MIN_INVITE_PASSWORD_CHARS ? '✓ Length requirement met' : `Use at least ${MIN_INVITE_PASSWORD_CHARS} characters.`}</p>
        </div>
        <div className="mb-4">
          <label htmlFor="confirmPassword" className="block text-sm font-semibold mb-2">Confirm Password</label>
          <input id="confirmPassword" name="confirmPassword"
            type={visible ? 'text' : 'password'} required
            className="input"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={e => setConfirmPassword(e.target.value)}
          />
          {confirmPassword && <p role="status" className={password === confirmPassword ? 'text-sm text-green-700' : 'text-sm text-amber-800'}>
            {password === confirmPassword ? 'Passwords match' : 'Passwords do not match yet'}
          </p>}
        </div>
        <label className="mb-4 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={visible} onChange={e => setVisible(e.target.checked)} /> Show passwords
        </label>
        <button className="btn-primary w-full" disabled={busy || success} type="submit">{busy ? "Setting up…" : "Accept invite"}</button>
      </form>
      {error && <p role="alert" className="text-sm text-red-600 mt-3">{error}</p>}
      {success && <p className="text-sm text-green-600 mt-3">✓ Account set up — redirecting to sign in…</p>}
      <button
        type="button"
        className="text-xs text-indigo-600 underline mt-4"
        onClick={() => navigate('/login')}
      >
        ← Back to sign in
      </button>
    </div>
  );
}
