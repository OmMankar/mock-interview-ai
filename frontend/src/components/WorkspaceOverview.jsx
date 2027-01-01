import { Link } from 'react-router-dom';
import { useRef, useState } from 'react';
import { useAppState } from '../providers/AppStateProvider.jsx';
import { Button, Panel, Skeleton } from './ui/Controls.jsx';
import { copyToClipboard } from '../utils/clipboard.js';

function RecentLink({ entry }) {
  const input = useRef(null);
  const [notice, setNotice] = useState('Copy link');
  const expired = Date.parse(entry.expires_at) <= Date.now();
  return <li className="recent-link">
    <div><strong>{entry.name}</strong><p className="text-sm text-slate-600">{entry.role}</p></div>
    <span className="text-sm">{expired ? 'Expired' : 'Expires ' + new Date(entry.expires_at).toLocaleString()}</span>
    {!expired && <>
      <input readOnly className="sr-only" aria-label={entry.name + ' interview link'} ref={input} value={entry.share_url} />
      <Button variant="secondary" onClick={async () => setNotice(await copyToClipboard(input.current) ? 'Copied' : 'Copy failed')}>{notice}</Button>
    </>}
  </li>;
}

export function WorkspaceOverview() {
  const { config, configStatus, hasSavedConfig, recentLinks, loadConfig } = useAppState();
  if (['idle','loading'].includes(configStatus)) return <Skeleton label="Loading your workspace" />;
  return <>
    <section className="workspace-summary">
      <div className="flex flex-wrap gap-4 items-center justify-between">
        <h2 className="text-2xl font-bold">Interview workspace</h2>
        <Link className="workspace-action" to={hasSavedConfig ? '/setup?view=link' : '/setup?view=config'}>
          {hasSavedConfig ? '+ Create interview' : 'Set up interviews →'}
        </Link>
      </div>
      {configStatus === 'error' ? <p role="alert">Settings unavailable. <button className="underline" onClick={() => loadConfig().catch(() => {})}>Retry</button></p>
        : hasSavedConfig ? (
          <dl>
            <div><dt>Technical questions</dt><dd>{config.techCount}</dd></div>
            <div><dt>Behavioral sections</dt><dd>{config.nonTechCount}</dd></div>
            <div><dt>Time per answer</dt><dd>{Math.ceil(config.answerTimeLimitMs / 1000)} sec</dd></div>
            <div><dt>Passing score</dt><dd>{config.passThreshold}%</dd></div>
          </dl>
        ) : <p className="mt-3 text-indigo-100">Choose where to send reports and add your behavioral questions.</p>}
    </section>
    <Panel>
      <h3 className="font-bold text-xl">Candidate links</h3>
      <p className="text-sm text-slate-600 mt-1 mb-5">Links created in this tab since sign-in. This list clears on refresh or sign-out.</p>
      {recentLinks.length ? <ul>{recentLinks.map(entry => <RecentLink key={entry.shortcode} entry={entry} />)}</ul>
        : <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center">
          <h4 className="font-semibold mb-2">No invitations created yet</h4>
          <p className="text-slate-600 mb-4">Use a résumé and job description to prepare a personalized interview.</p>
          <Link className="text-indigo-700 font-semibold" to="/setup?view=help">Read the interview guide →</Link>
        </div>}
    </Panel>
  </>;
}
