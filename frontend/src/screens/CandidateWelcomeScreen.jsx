import { AudioMeter } from '../features/interview/AudioMeter.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useLocation, Navigate } from 'react-router-dom';
import { useAppState } from '../providers/AppStateProvider.jsx';
import { useToast } from '../providers/ToastProvider.jsx';
import { PRE_INTERVIEW_CHECKS } from '../system/pre-interview-checks.js';
import { issueJoinNonce, reportSystemIncompatible } from '../api/client.js';

const initialChecks = PRE_INTERVIEW_CHECKS.map(check => ({
  id: check.id,
  label: check.label,
  status: 'idle',
  detail: 'Not checked yet.',
  retryable: false,
}));

function statusGlyph(status) {
  if (status === 'running') return '…';
  if (status === 'confirming') return '?';
  if (status === 'passed') return '✓';
  if (status === 'failed') return '!';
  return '•';
}

function statusLabel(status) {
  if (status === 'running') return 'Checking';
  if (status === 'confirming') return 'Confirm';
  if (status === 'passed') return 'Ready';
  if (status === 'failed') return 'Needs attention';
  return 'Pending';
}

function PreInterviewCheckPanel({ shortcode, onStart }) {
  const { updateInterview } = useAppState();
  const [running, setRunning] = useState(false);
  const meter = useRef(null);
  const [consent, setConsent] = useState(false);
  const [deviceId, setDeviceId] = useState('');
  const [devices, setDevices] = useState([]);
  useEffect(() => {
    if (running || !navigator.mediaDevices?.enumerateDevices) return;
    let active = true;
    navigator.mediaDevices.enumerateDevices().then(items => {
      if (active) setDevices(items.filter(d => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default'));
    }).catch(() => { /* The system default remains available. */ });
    return () => { active = false; };
  }, [running]);
  const [checks, setChecks] = useState(initialChecks);
  const [starting, setStarting] = useState(false);
  const [incompatNotice, setIncompatNotice] = useState('');
  const [confirmingCheckId, setConfirmingCheckId] = useState('');
  const confirmationResolveRef = useRef(null);
  const allPassed = useMemo(() => checks.every(check => check.status === 'passed'), [checks]);

  function patchCheck(id, patch) {
    setChecks(prev => prev.map(check => (
      check.id === id ? { ...check, ...patch } : check
    )));
  }

  /// Tell the backend a system check failed so it can count incompatibility
  /// attempts and expire the link once the limit is hit. Best-effort — a
  /// reporting failure must not block the candidate from retrying.
  async function reportIncompatibility(failure) {
    try {
      const res = await reportSystemIncompatible(shortcode, {
        check: failure.id,
        detail: failure.detail,
      });
      if (res?.expired) {
        updateInterview({ linkExpired: true });
        return;
      }
      const remaining = Number(res?.attempts_remaining);
      if (Number.isFinite(remaining) && remaining > 0) {
        setIncompatNotice(
          `This device failed a system check. ${remaining} more failed `
          + `${remaining === 1 ? 'attempt' : 'attempts'} will expire this `
          + `interview link, and you'll need a new one from HR.`
        );
      }
    } catch (e) {
      console.error('Failed to report system incompatibility:', e);
    }
  }

  async function runSingleCheck(check) {
    patchCheck(check.id, { status: 'running', detail: 'Checking…', retryable: false });
    try {
      const result = await check.run({
        shortcode,
        deviceId,
        onLevel: value => meter.current?.level(value),
        onProgress: detail => patchCheck(check.id, { detail }),
      });
      if (result.needsConfirmation) {
        patchCheck(check.id, {
          status: 'confirming',
          detail: result.needsConfirmation.question,
          retryable: false,
        });
        const confirmed = await new Promise(resolve => {
          confirmationResolveRef.current = resolve;
          setConfirmingCheckId(check.id);
        });
        confirmationResolveRef.current = null;
        setConfirmingCheckId('');
        const detail = confirmed
          ? result.needsConfirmation.passDetail
          : result.needsConfirmation.failDetail;
        patchCheck(check.id, {
          status: confirmed ? 'passed' : 'failed',
          detail,
          retryable: !confirmed,
        });
        return confirmed
          ? null
          : { id: check.id, systemCheck: check.systemCheck, detail, retryable: true };
      }

      patchCheck(check.id, {
        status: result.ok ? 'passed' : 'failed',
        detail: result.detail,
        retryable: Boolean(result.retryable),
      });
      return result.ok
        ? null
        : {
            id: check.id,
            systemCheck: check.systemCheck,
            detail: result.detail,
            retryable: Boolean(result.retryable),
          };
    } catch (e) {
      const detail = e?.message || 'Check failed.';
      patchCheck(check.id, { status: 'failed', detail, retryable: true });
      return { id: check.id, systemCheck: check.systemCheck, detail, retryable: true };
    }
  }

  async function runChecksFrom(startIndex, resetChecks) {
    setRunning(true);
    setConfirmingCheckId('');
    setIncompatNotice('');
    confirmationResolveRef.current = null;
    if (resetChecks) {
      setChecks(initialChecks.map(check => ({ ...check, status: 'idle', detail: 'Waiting…' })));
    } else {
      setChecks(prev => prev.map((check, index) => (
        index >= startIndex
          ? { ...check, status: 'idle', detail: 'Waiting…', retryable: false }
          : check
      )));
    }

    let failure = null;
    for (const check of PRE_INTERVIEW_CHECKS.slice(startIndex)) {
      failure = await runSingleCheck(check);
      if (failure) break;
    }

    setRunning(false);

    if (failure && failure.systemCheck && !failure.retryable) {
      await reportIncompatibility(failure);
    }
  }

  async function runChecks() {
    await runChecksFrom(0, true);
  }

  async function retryCheck(id) {
    const startIndex = PRE_INTERVIEW_CHECKS.findIndex(check => check.id === id);
    if (startIndex >= 0) {
      await runChecksFrom(startIndex, false);
    }
  }

  function resolveConfirmation(confirmed) {
    confirmationResolveRef.current?.(confirmed);
  }

  async function handleStartClick() {
    setStarting(true);
    try {
      await onStart(deviceId);
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="card p-6 text-left">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-4">
        <div>
          <h3 className="font-bold text-gray-900">Device check</h3>
          <p className="text-sm text-gray-600"><span role="status">{checks.filter(check => check.status === 'passed').length} of {checks.length} checks passed</span> · Allow microphone access when prompted.</p>
        </div>
        <button className={allPassed ? 'btn-secondary' : 'btn-primary'} disabled={running || starting} onClick={runChecks}>
          {running ? 'Checking…' : allPassed ? 'Run again' : 'Check my setup'}
        </button>
      </div>

      {devices.length > 0 && <label className="block text-sm mb-4">Microphone
        <select className="input mt-1" disabled={running || starting} value={deviceId}
          onChange={event => { setDeviceId(event.target.value); setChecks(initialChecks); }}>
          <option value="">System default</option>
          {devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'Microphone ' + (i + 1)}</option>)}
        </select>
      </label>}
      {incompatNotice && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {incompatNotice}
        </div>
      )}

      <div className="space-y-2">
        {checks.map(check => (
          <div key={check.id} className="flex gap-3 rounded-lg border border-gray-100 bg-gray-50 p-3">
            <div className={`check-glyph check-${check.status}`}>{statusGlyph(check.status)}</div>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-1">
                <span className="font-semibold text-sm text-gray-900">{check.label}</span>
                <span className="text-xs uppercase text-gray-500">{statusLabel(check.status)}</span>
              </div>
              {check.status !== 'idle' && <p className="text-sm text-gray-600 mt-1">{check.detail}</p>}
              {check.id === 'microphone' && check.status === 'running' && <AudioMeter ref={meter} />}
              {confirmingCheckId === check.id && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button className="btn-primary text-sm" onClick={() => resolveConfirmation(true)}>
                    Yes, I heard it
                  </button>
                  <button className="btn-secondary text-sm" onClick={() => resolveConfirmation(false)}>
                    No, retry needed
                  </button>
                </div>
              )}
              {check.status === 'failed' && check.retryable && (
                <button
                  className="btn-secondary text-sm mt-3"
                  disabled={running}
                  onClick={() => retryCheck(check.id)}
                >
                  Retry {check.label}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <label className="mt-4 flex items-start gap-3 text-sm">
        <input className="mt-1 size-4 shrink-0" type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />
        I agree to have my spoken answers transcribed and evaluated for this interview.
      </label>
      <button
        className="btn-primary w-full text-lg mt-5"
        disabled={!consent || !allPassed || running || starting}
        onClick={handleStartClick}
      >
        {starting ? 'Starting…' : 'Start interview'}
      </button>
    </div>
  );
}

function ExpiredLinkPanel() {
  return (
    <div className="card p-10 text-center">
      <div className="text-6xl mb-4">⛔</div>
      <h2 className="text-3xl font-bold mb-2">This interview link has expired</h2>
      <p className="text-gray-600 mb-2 max-w-2xl mx-auto">
        The interview could not be started on this device after several attempts,
        so the link is no longer valid.
      </p>
      <p className="text-gray-600 max-w-2xl mx-auto">
        Please contact your HR or recruiter to request a new interview link.
      </p>
    </div>
  );
}

export function CandidateWelcomeScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const { interview, updateInterview } = useAppState();
  const toast = useToast();

  // Reached without a loaded session (e.g. a refresh) — restart from the boot
  // dispatcher, preserving ?session= so it re-loads.
  if (!interview.shortcode) {
    return <Navigate to={`/${location.search}`} replace />;
  }

  if (interview.linkExpired) {
    return <ExpiredLinkPanel />;
  }

  // Mint the single-use join nonce only now that the candidate is actually
  // starting — a failed pre-interview check never consumes the link.
  async function handleStart(deviceId) {
    try {
      const nonceInfo = await issueJoinNonce(interview.shortcode);
      updateInterview({
        microphoneId: deviceId,
        joinNonce: nonceInfo.join_nonce,
        wsPath: nonceInfo.ws_path || '/v1/ws/interview',
        answerTimeLimitMs: Number(nonceInfo.answer_time_limit_ms) || interview.answerTimeLimitMs,
      });
      navigate(`/interview${location.search}`);
    } catch (e) {
      console.error('Failed to start interview:', e);
      toast.error(
        'This interview link can no longer be used to start the interview. '
        + 'Please contact your HR or recruiter for a new link.'
      );
    }
  }

  return (
    <div className="welcome-layout">
      <section className="prompt-panel">
        <h2 className="text-3xl font-bold">Welcome, {interview.candidateName || 'Candidate'}</h2>
        <p className="mt-2 text-teal-200 font-medium">{interview.role}</p>
        <ol className="mt-6 space-y-4 text-sm leading-relaxed list-decimal pl-5">
          <li>Find a quiet spot. You’ll need a microphone and speakers.</li>
          <li>Listen to each question. The timer starts when the question ends.</li>
          <li>Select Start recording and wait for “Recording” before speaking. Submit when you finish, or your answer will submit at zero.</li>
        </ol>
        <p className="border-t border-white/20 mt-5 pt-4 text-sm text-indigo-100">Your answers are transcribed. You can download your feedback after the interview.</p>
      </section>
      <PreInterviewCheckPanel shortcode={interview.shortcode} onStart={handleStart} />
    </div>
  );
}
