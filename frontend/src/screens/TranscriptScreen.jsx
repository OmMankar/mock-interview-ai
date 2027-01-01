import { SearchField, Button } from '../components/ui/Controls.jsx';
import { useEffect, useState } from 'react';
import { useNavigate, useLocation, Navigate } from 'react-router-dom';
import { getTranscript } from '../api/client.js';
import { useAppState } from '../providers/AppStateProvider.jsx';

export function TranscriptScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const { interview } = useAppState();
  const sid = interview.sessionId;

  const [query, setQuery] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!sid) return undefined;
    let active = true;
    setError('');
    setLoading(true);
    getTranscript(sid)
      .then(t => { if (active) { setData(t); setLoading(false); } })
      .catch(e => { if (active) { setError(e.message || 'Failed to load transcript.'); setLoading(false); } });
    return () => { active = false; };
  }, [sid, attempt]);

  if (!sid) return <Navigate to={`/${location.search}`} replace />;

  const chunks = data?.chunks || [];
  const term = query.trim().toLowerCase();
  const questions = interview.results?.per_question || [];
  // The report has the paired dialogue. Signed chunks have separate IDs and
  // can include partial recognition updates, so keep them in their own view.
  const entries = questions.length ? questions : chunks.map(chunk => ({
    q: chunk.seq,
    section: chunk.is_final ? 'Final segment' : 'Interim segment',
    answer: chunk.text,
  }));
  const matches = entries.filter(entry =>
    [entry.question, entry.answer, entry.section].some(value => value?.toLowerCase().includes(term))
  );
  const checkpoints = data?.checkpoints || [];

  function downloadText() {
    const text = entries.map(entry => [
      entry.section + ' · ' + entry.q, entry.question, entry.answer || 'No answer recorded.',
    ].filter(Boolean).join('\n')).join('\n\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'interview-transcript.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function highlight(text = '') {
    if (!term) return text;
    const parts = [];
    const lower = text.toLowerCase();
    let from = 0;
    let at;
    while ((at = lower.indexOf(term, from)) >= 0) {
      parts.push(text.slice(from, at), <mark key={at}>{text.slice(at, at + term.length)}</mark>);
      from = at + term.length;
    }
    return [...parts, text.slice(from)];
  }

  return (
    <article className="card p-8 max-w-3xl mx-auto">
      <button className="text-sm font-semibold text-indigo-700 mb-4" onClick={() => navigate(`/results${location.search}`)}>← Back to results</button>
      <h2 className="text-3xl font-bold">Interview transcript</h2>
      <p className="text-slate-600 mt-2 mb-6">{interview.candidateName} · {interview.role}</p>
      <div className="flex flex-wrap gap-3 mb-4">
        <div className="flex-1 min-w-48">
          <SearchField label="Search transcript" value={query} onChange={event => setQuery(event.target.value)} />
        </div>
        <Button variant="secondary" disabled={!entries.length} onClick={downloadText}>Download text</Button>
      </div>
      {entries.length > 0 && !matches.length && <p role="status">No matches. Try another word.</p>}
      {data && !entries.length && <p role="status">No transcript entries yet.</p>}
      {matches.map(entry => (
        <section key={entry.q} className="py-5 border-b border-slate-200">
          <p className="text-sm text-indigo-700 font-semibold mb-2">{highlight(entry.section)} · {entry.q}</p>
          {entry.question && <h3 className="font-semibold text-lg">{highlight(entry.question)}</h3>}
          <p className="mt-3 ml-4 bg-indigo-50 rounded-xl rounded-br-none p-4 whitespace-pre-wrap leading-relaxed">
            {highlight(entry.answer || 'No answer recorded.')}
          </p>
        </section>
      ))}
      {loading && <p role="status" className="mt-5">Loading signed records…</p>}
      {error && <div role="alert" className="mt-5">Signed records unavailable. <button className="btn-secondary" onClick={() => setAttempt(attempt + 1)}>Retry</button></div>}
      {data && <details className="mt-6">
        <summary className="font-semibold">Signed records ({chunks.length})</summary>
        <div className="mt-4 space-y-4 text-xs font-mono text-slate-600">
          <p>Session {sid}</p>
          <p>Public key {data.public_key_b64}</p>
          {chunks.map(c => <div key={c.seq}>
            <strong>Segment {c.seq} · {c.is_final ? 'Final' : 'Interim'}</strong>
            <p>{c.text}</p><p>Row hash {c.row_hash_hex}</p>
          </div>)}
          {checkpoints.map(cp => <div key={cp.last_seq}>
            <strong>Checkpoint {cp.last_seq} · {new Date(cp.created_at).toLocaleString()}</strong>
            <p>Row hash {cp.row_hash_hex}</p><p>Signature {cp.signature_b64}</p>
          </div>)}
        </div>
      </details>}
    </article>
  );
}
