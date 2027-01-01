import { useUnsavedWarning } from '../hooks/useUnsavedWarning.js';
import { useRef, useState } from 'react';
import { useAppState } from '../providers/AppStateProvider.jsx';
import { useToast } from '../providers/ToastProvider.jsx';
import { createInterview } from '../api/client.js';
import { PdfTextarea } from './PdfTextarea.jsx';
import { copyToClipboard } from '../utils/clipboard.js';
import { envNumber } from '../app/env.js';

const MAX_CANDIDATE_NAME_CHARS = envNumber('MAX_CANDIDATE_NAME_CHARS');
const MAX_ROLE_TITLE_CHARS = envNumber('MAX_ROLE_TITLE_CHARS');
const MIN_JD_WORDS = envNumber('MIN_JD_WORDS');
const MIN_RESUME_WORDS = envNumber('MIN_RESUME_WORDS');

function wordCount(text) {
  return text.split(/\s+/).filter(word => /[A-Za-z]/.test(word)).length;
}

function validateDocumentText(text, label, minWords) {
  if (text.includes('\uFFFD')) {
    return `${label} contains unreadable characters. Please paste cleaner text.`;
  }
  if (/pdf extraction failed|could not extract/i.test(text)) {
    return `${label} appears to contain a PDF extraction error instead of document text.`;
  }
  if (wordCount(text) < minWords) {
    return `${label} must contain at least ${minWords} words.`;
  }
  return '';
}

export function GenerateLinkTab({ onConfigure }) {
  const { addLink, config, configStatus, hasSavedConfig } = useAppState();
  const toast = useToast();
  const configLoading = configStatus === 'loading' || configStatus === 'idle';
  const [step, setStep] = useState(0);
  const [reading, setReading] = useState(0);
  const [error, setError] = useState('');
  const heading = useRef(null);
  const linkRef = useRef(null);
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [jd, setJd] = useState('');
  const [resume, setResume] = useState('');
  const [showBox, setShowBox] = useState(false);
  const [linkValue, setLinkValue] = useState('');
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copyLabel, setCopyLabel] = useState('Copy link');

  useUnsavedWarning(Boolean(name || role || jd || resume) && info?.tone !== 'green');

  function editField(setValue, value) {
    setError('');
    setShowBox(false);
    setCopyLabel('Copy link');
    setValue(value);
  }

  function goTo(next) {
    setError('');
    setShowBox(false);
    setStep(next);
    requestAnimationFrame(() => heading.current?.focus());
  }

  function trackReading(started) {
    setReading(count => count + (started ? 1 : -1));
  }

  async function advance() {
    const n = name.trim();
    const r = role.trim();
    const j = jd.trim();
    const res = resume.trim();
    if (!n || !r) {
      setError('Enter the candidate’s name and role.');
      document.getElementById(n ? 'roleTitle' : 'candidateName')?.focus();
      return;
    }
    if (step === 0) return goTo(1);
    const issue = validateDocumentText(j, 'Job description', MIN_JD_WORDS)
      || validateDocumentText(res, 'Résumé', MIN_RESUME_WORDS);
    if (issue) return setError(issue);
    if (step === 1) return goTo(2);
    if (configLoading) {
      toast.info('HR configuration is still loading. Please wait a moment and try again.');
      return;
    }
    if (!hasSavedConfig) {
      toast.warning('Please set up HR Configuration (recipient email and behavioral questions) before generating a link.');
      return;
    }

    setShowBox(true);
    setLinkValue('');
    setInfo({ tone: 'gray', text: 'Preparing the invitation. Keep this page open.' });
    setBusy(true);
    try {
      const created = await createInterview({
        candidate_name: n,
        role_title: r,
        jd_text: j,
        resume_text: res,
        include_intro: true,
      });
      addLink({ name: n, role: r, share_url: created.share_url, expires_at: created.expires_at, shortcode: created.shortcode });
      setLinkValue(created.share_url);
      setInfo({ tone: 'green', shortcode: created.shortcode, expiresAt: created.expires_at });
    } catch (e) {
      setInfo({ tone: 'red', text: `✗ Failed to create session: ${e.message}` });
      setLinkValue('');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopy() {
    const ok = await copyToClipboard(linkRef.current);
    setCopyLabel(ok ? '✓ Copied!' : 'Copy failed');
    setTimeout(() => setCopyLabel('Copy link'), envNumber('COPY_FEEDBACK_RESET_MS'));
  }

  return (
    <div>
      <h2 ref={heading} tabIndex={-1} className="text-2xl font-bold mb-2">Create an interview</h2>
      <p className="text-sm text-gray-600 mb-4">
        Add the job description and résumé to personalize the interview. Share the link only with this candidate.
      </p>
      {!configLoading && !hasSavedConfig && (
        <div role="status" className="mb-5 rounded-lg bg-indigo-50 p-4 text-sm text-indigo-950">
          Set up report delivery and behavioral questions before creating your first link.{' '}
          <button className="font-semibold underline" onClick={onConfigure}>Open HR configuration</button>
        </div>
      )}

      <ol className="wizard-steps">
        {['Candidate', 'Documents', 'Review'].map((title, index) => (
          <li key={title} aria-current={step === index ? 'step' : undefined}>
            <button type="button" disabled={index >= step || busy || reading > 0 || (showBox && info?.tone === 'green')} onClick={() => goTo(index)}>
              <span>{index < step ? '✓' : index + 1}</span>{title}
            </button>
          </li>
        ))}
      </ol>
      <fieldset hidden={step !== 0} disabled={busy}>
        <div className="grid md:grid-cols-2 gap-4 mb-4">
          <div>
            <label htmlFor="candidateName" className="block text-sm font-semibold mb-2">Candidate Name</label>
            <input id="candidateName" name="candidateName" className="input" maxLength={MAX_CANDIDATE_NAME_CHARS} placeholder="e.g., Priya Sharma" value={name} onChange={e => editField(setName, e.target.value)} />
          </div>
          <div>
            <label htmlFor="roleTitle" className="block text-sm font-semibold mb-2">Role / Position</label>
            <input id="roleTitle" name="roleTitle" className="input" maxLength={MAX_ROLE_TITLE_CHARS} placeholder="e.g., Senior Backend Engineer" value={role} onChange={e => editField(setRole, e.target.value)} />
          </div>
        </div>
      </fieldset>
      {step === 1 && <fieldset>
        <PdfTextarea
          className="mb-4"
          onReading={trackReading}
          label="Job description"
          value={jd}
          onChange={value => editField(setJd, value)}
          rows={5}
          placeholder={`Paste at least ${MIN_JD_WORDS} words or upload a PDF…`}
        />
        <PdfTextarea
          className="mb-4"
          onReading={trackReading}
          label="Candidate résumé"
          value={resume}
          onChange={value => editField(setResume, value)}
          rows={5}
          placeholder={`Paste at least ${MIN_RESUME_WORDS} words or upload a PDF…`}
        />
      </fieldset>}
      {step === 2 && (
        <section className="rounded-xl bg-slate-50 p-5 mb-5">
          <h3 className="font-bold text-xl">{name.trim()}</h3>
          <p className="mb-4 text-slate-600">{role.trim()}</p>
          {hasSavedConfig && <p className="text-sm mb-3">Reports go to <strong>{config.hrEmail}</strong> · {config.techCount} technical questions · {Math.ceil(config.answerTimeLimitMs / 1000)} seconds per answer</p>}
          {[['Job description', jd], ['Résumé', resume]].map(([title, text]) => (
            <details key={title} className="border-t border-slate-200 py-2">
              <summary className="font-medium">{title} · {wordCount(text)} words</summary>
              <p className="text-sm mt-2 whitespace-pre-wrap">{text}</p>
            </details>
          ))}
        </section>
      )}
      {error && <p className="text-red-700 mb-3" role="alert">{error}</p>}
      {info?.tone === 'green' && showBox ? (
        <button className="btn-secondary" onClick={() => {
          setName(''); setRole(''); setJd(''); setResume(''); setInfo(null); setLinkValue('');
          setCopyLabel('Copy link'); goTo(0);
        }}>Create another interview</button>
      ) : (
        <div className="flex flex-wrap gap-3">
          {step > 0 && <button className="btn-secondary" disabled={busy || reading > 0} onClick={() => goTo(step - 1)}>Back</button>}
          {step === 2 && !hasSavedConfig
            ? <button className="btn-primary" disabled={configLoading} onClick={onConfigure}>Set up HR configuration</button>
            : <button className="btn-primary" disabled={busy || reading > 0 || (step === 2 && configStatus !== 'ready')} onClick={advance}>
                {busy ? 'Creating link…' : reading ? 'Reading PDF…' : ['Add documents', 'Review interview', 'Generate link'][step]}
              </button>}
        </div>
      )}

      {showBox && info?.tone !== 'green' && (
        <p role="status" className={busy ? 'mt-4 text-gray-600' : 'mt-4 text-red-700'}>{info?.text}</p>
      )}
      {showBox && info?.tone === 'green' && (
        <div className="mt-6 p-4 bg-green-50 border border-green-200 rounded-lg">
          <div role="status" className="text-sm font-semibold text-green-900 mb-2">Link ready for {name.trim()}</div>
          <div className="flex gap-2 mb-2">
            <input aria-label="Candidate interview link" ref={linkRef} className="input bg-white text-xs" readOnly value={linkValue} />
            <button className="btn-secondary whitespace-nowrap" onClick={handleCopy}>{copyLabel}</button>
          </div>
          <a className="inline-block text-sm font-semibold underline mb-2" href={`mailto:?subject=Interview%20invitation&body=${encodeURIComponent('Your interview link: ' + linkValue)}`}>Open email draft</a>
          <p className="text-sm text-green-900">
            Expires {new Date(info.expiresAt).toLocaleString()} · Code <code>{info.shortcode}</code>
          </p>
        </div>
      )}
    </div>
  );
}
