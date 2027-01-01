import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../providers/AuthProvider.jsx';

const pages = [
  ['overview', 'Overview', 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'],
  ['link', 'Candidate link', 'M12 5v14M5 12h14 M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0'],
  ['config', 'HR configuration', 'M3 7h5m4 0h9M3 17h10m4 0h4M8 4h4v6H8zM13 14h4v6h-4z'],
  ['invites', 'Team invites', 'M3 5h18v14H3z M3 6l9 7 9-7'],
  ['help', 'Guide', 'M12 17v.1 M9 9a3 3 0 1 1 4 2.8q-1 .4-1 2 M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0'],
];

export function WorkspaceNav() {
  const { pathname, search } = useLocation();
  const { hasRole } = useAuth();
  const current = pathname === '/invites' ? 'invites' : new URLSearchParams(search).get('view') || 'overview';
  return (
    <nav className="workspace-nav" aria-label="Workspace">
      {pages.map(([id, label, path]) => {
        if (id === 'invites' && !hasRole(['admin', 'super_admin'])) return null;
        const to = id === 'invites' ? '/invites' : id === 'overview' ? '/setup' : '/setup?view=' + id;
        return <Link key={id} to={to} aria-current={current === id ? 'page' : undefined}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
          {label}
        </Link>;
      })}
    </nav>
  );
}
