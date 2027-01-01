import { useState } from 'react';
import { Link, useLocation, Navigate } from 'react-router-dom';
import { ENV, envNumber } from '../app/env.js';
import { useAppState } from '../providers/AppStateProvider.jsx';

export function ResultsScreen() {
  const location = useLocation();
  const { interview, config } = useAppState();
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const r = interview.results;

  // No results in context (e.g. a direct visit or refresh) — restart.
  if (!r) return <Navigate to={`/${location.search}`} replace />;

  const passed = r.passed ?? (r.overall_percentage >= config.passThreshold);
  const ringColor = passed
    ? ENV.RESULT_PASS_COLOR
    : (r.overall_percentage >= envNumber('RESULT_WARNING_SCORE_THRESHOLD')
        ? ENV.RESULT_WARNING_COLOR
        : ENV.RESULT_FAIL_COLOR);
  const radius = envNumber('RESULT_RING_RADIUS');
  const circ = 2 * Math.PI * radius;
  const offset = circ - (r.overall_percentage / 100) * circ;
  const pdfReady = Boolean(interview.reportPdfUrl);
  const pdfError = interview.reportPdfError;

  async function handleDownload() {
    setDownloading(true);
    setDownloadError('');
    try {
      const response = await fetch(interview.reportPdfUrl);
      if (!response.ok || !response.headers.get('content-type')?.includes('application/pdf')) {
        throw new Error('Report unavailable');
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'interview-report.pdf';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      setDownloadError('The PDF couldn’t be downloaded. Check your connection and try again.');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="card p-8">
      <div className="report-overview">
        <div className="relative w-fit">
          <svg width="180" height="180" className="score-ring" aria-hidden="true">
            <circle cx="90" cy="90" r={radius} stroke="#e5e7eb" strokeWidth="14" fill="none" />
            <circle cx="90" cy="90" r={radius} stroke={ringColor} strokeWidth="14" fill="none"
              strokeDasharray={circ} strokeDashoffset={offset} strokeLinecap="round" />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <strong className="text-4xl">{Math.round(r.overall_percentage)}%</strong>
            <span className="text-sm text-slate-600">Overall score</span>
          </div>
        </div>
        <div>
          <h2 className="text-3xl font-bold">Interview feedback</h2>
          <p className="text-slate-600 mt-1">{interview.candidateName} · {interview.role}</p>
          <span className={`inline-block px-3 py-1 rounded-full font-semibold text-sm my-3 ${passed ? 'badge-pass' : 'badge-fail'}`}>
            {passed ? 'Passed' : 'Below the passing score'}
          </span>
          {['Technical', 'Behavioral'].map(label => {
            const score = r[label.toLowerCase() + '_score'];
            return <div key={label} className="score-row">
              <span>{label}</span>
              <progress value={score ?? 0} max="100" aria-label={label} />
              <strong>{score == null ? 'N/A' : Math.round(score) + '%'}</strong>
            </div>;
          })}
        </div>
      </div>
      {r.summary && <p className="my-6 leading-relaxed text-slate-700">{r.summary}</p>}
      <div className="grid md:grid-cols-3 gap-4 mb-6">
        {[['Practice next', r.action_items], ['Strengths', r.strengths], ['Areas to improve', r.weaknesses]].map(([title, items], index) => (
          <section key={title} className={index === 0 ? 'rounded-xl p-5 bg-indigo-50 text-indigo-950' : 'rounded-xl p-5 border border-slate-200'}>
            <h3 className="font-bold mb-2">{title}</h3>
            {items?.length ? <ul className="text-sm leading-relaxed space-y-2 list-disc pl-4">
              {items.map((item, i) => <li key={i}>{item}</li>)}
            </ul> : <p className="text-sm">No comments for this section.</p>}
          </section>
        ))}
      </div>

      <details className="mb-6 bg-gray-50 rounded-lg p-4">
        <summary className="font-semibold cursor-pointer">Review individual answers</summary>
        <div className="mt-4 space-y-3">
          {(r.per_question || []).map((pq, i) => (
            <div key={i} className="bg-white rounded-lg p-3 border border-gray-200">
              <div className="flex justify-between items-start mb-1">
                <span className="text-xs uppercase font-bold text-gray-500">{pq.section} • Q{pq.q}</span>
                <span className={`text-sm font-bold ${pq.score == null ? 'text-slate-600' : pq.score >= 85 ? 'text-green-600' : pq.score >= 65 ? 'text-amber-600' : 'text-red-600'}`}>
                  {pq.score == null ? 'Unscored' : Math.round(pq.score) + '%'}
                </span>
              </div>
              <div className="text-sm font-medium mb-1">{pq.question || ''}</div>
              <p className="text-sm text-slate-600 my-2">{pq.answer || 'No answer recorded.'}</p>
              {pq.feedback && <p className="text-sm text-indigo-900"><strong>Feedback</strong> · {pq.feedback}</p>}
            </div>
          ))}
        </div>
      </details>

      <div className="flex flex-wrap gap-3 justify-center">
        <button className="btn-primary" disabled={!pdfReady || downloading} onClick={handleDownload}>
          {downloading ? 'Downloading…' : downloadError ? 'Retry download' : 'Download PDF report'}
        </button>
        <Link className="btn-secondary" to={`/transcript${location.search}`}>View transcript</Link>
        {downloadError && <p role="alert" className="basis-full text-center text-red-700">{downloadError}</p>}
        {!pdfReady && (
          <p className={`basis-full text-center text-sm ${pdfError ? 'text-red-600' : 'text-gray-500'}`}>
            {pdfError || 'PDF report is still being generated.'}
          </p>
        )}
      </div>
    </div>
  );
}
