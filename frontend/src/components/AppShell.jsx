import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../providers/AuthProvider.jsx';
import { logout } from '../api/client.js';

/// Page chrome: the title header + auth nav, wrapped around every screen.
/// When unauthenticated, no auth buttons render (matches `renderAuthChrome`).
export function AppShell({ children }) {
  const { isAuthenticated, principal, hasRole } = useAuth();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(search);
  const home = pathname === '/' && !['session', 'invite', 'accept_invite', 'token'].some(key => params.get(key));
  const showInvitesButton = hasRole(['admin', 'super_admin']);

  async function handleLogout() {
    try { await logout(); } catch { /* logout() clears the session in its finally */ }
    navigate('/login');
  }

  const account = ['/login', '/accept-invite'].includes(pathname);
  const workspace = isAuthenticated && ['/setup', '/invites'].includes(pathname);
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only">Skip to content</a>
      <header data-home={home} className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-5xl px-4 py-4 flex flex-wrap gap-4 items-center justify-between">
          <h1 className="flex items-center gap-3 text-xl font-bold tracking-tight">
            <img alt="" width="36" height="36" src="/interview.svg" />
            AI Mock Interview
          </h1>
          {account && <NavLink className="text-sm text-indigo-700 font-semibold" to="/">← Home</NavLink>}
          {home && (
            <nav aria-label="Account" className="text-sm font-semibold">
              <NavLink to={isAuthenticated ? '/setup' : '/login'}>
                {isAuthenticated ? 'Workspace' : 'HR sign in'} <span aria-hidden="true">↗</span>
              </NavLink>
            </nav>
          )}
          {workspace && (
            <nav className="flex flex-wrap items-center gap-4 text-sm font-medium" aria-label="Workspace">
              <NavLink to="/setup">Interviews</NavLink>
              {showInvitesButton && <NavLink to="/invites">Invites</NavLink>}
              <span className="text-slate-600">{principal?.display_name || principal?.account_id}</span>
              <button className="btn-secondary" onClick={handleLogout}>Sign out</button>
            </nav>
          )}
        </div>
      </header>
      <main id="main" tabIndex={-1} className={home ? 'landing' : 'max-w-5xl mx-auto py-6 sm:py-10 px-4'}>
        {account ? <div className="account-layout">
          <section className="prompt-panel">
            <img src="/interview.svg" alt="" width="50" height="50" />
            <h2 className="text-3xl font-bold mt-6">Your interview workspace</h2>
            <p className="mt-4 leading-relaxed text-indigo-100">Set up questions, create personal invitations and choose where to send interview reports.</p>
            <NavLink className="inline-block mt-6 text-teal-200 underline" to="/">Joining as a candidate?</NavLink>
          </section>
          {children}
        </div> : children}
      </main>
    </>
  );
}
