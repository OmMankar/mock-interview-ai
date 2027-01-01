import { Button } from '../components/ui/Controls.jsx';
import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { login } from '../api/client.js';
import { isValidEmail } from '../utils/validation.js';

export function LoginScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState(location.state?.email || '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleSubmit() {
    setError('');
    if (!email || !password) {
      setError('Email and password are required.');
      return;
    }
    if (!isValidEmail(email)) {
      setError('Enter a valid email.');
      return;
    }
    setBusy(true);
    try {
      await login(email, password);
      navigate('/setup');
    } catch (e) {
      const detail = e?.status === 429 && e.retryAfter
        ? `Too many attempts. Try again in ${e.retryAfter}s.`
        : (e?.status === 401 ? 'Invalid email or password.' : e.message);
      setError(detail);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card p-8 max-w-md mx-auto">
      <h2 className="text-2xl font-bold mb-4">Sign in to your workspace</h2>
      <p className="text-sm text-gray-600 mb-6">For HR teams and administrators. Candidates can open their personal interview link directly.</p>
      <form onSubmit={event => { event.preventDefault(); if (!busy) handleSubmit(); }}>
        <div className="mb-4">
          <label htmlFor="email" className="block text-sm font-semibold mb-2">Email</label>
          <input id="email" name="email"
            required spellCheck={false} type="email"
            className="input"
            autoComplete="username"
            value={email}
            onChange={e => setEmail(e.target.value)}
          />
        </div>
        <div className="mb-4">
          <label htmlFor="password" className="block text-sm font-semibold mb-2">Password</label>
          <input id="password" name="password"
            required type={visible ? 'text' : 'password'}
            className="input"
            autoComplete="current-password"
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
          <button type="button" className="mt-2 text-sm font-medium text-indigo-700" onClick={() => setVisible(!visible)}>
            {visible ? 'Hide password' : 'Show password'}
          </button>
        </div>
        <Button className="w-full" busy={busy} type="submit">{busy ? "Signing in…" : "Sign in"}</Button>
      </form>
      {error && <p role="alert" className="text-sm text-red-600 mt-3">{error}</p>}
      <details className="mt-4 text-sm">
        <summary className="font-medium text-indigo-700">Trouble signing in?</summary>
        <p className="text-slate-600 mt-2">Use the email address that received your invite. If you’ve forgotten your password, contact your workspace administrator.</p>
      </details>
      <p className="text-sm text-gray-600 mt-4">
        Have an invite?{' '}
        <button
          type="button"
          className="text-indigo-600 underline"
          onClick={() => navigate('/accept-invite')}
        >
          Set up your account →
        </button>
      </p>
    </div>
  );
}
