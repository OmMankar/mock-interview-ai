import { LiveTranscript } from '../features/interview/LiveTranscript.jsx';
import { AudioMeter } from '../features/interview/AudioMeter.jsx';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation, Navigate } from 'react-router-dom';
import { useAppState } from '../providers/AppStateProvider.jsx';
import { useToast } from '../providers/ToastProvider.jsx';
import { isAuthenticated } from '../app/auth-store.js';
import { openInterviewSocket, sendMsg, sendBinary, closeSocket } from '../realtime/ws-client.js';
import { speak } from '../voice/speech-synthesis.js';
import { useStreamingStt } from '../hooks/useStreamingStt.js';
import { finalizeInterview, reportPdfUrl } from '../api/client.js';
import { awaitReportReady } from '../reports/report-waiting.js';
import { LoadingScreen } from './LoadingScreen.jsx';

function computePreamble(section, ordinal, candidateName, lastSection) {
  if (ordinal === 1 || section === 'Intro') {
    return `Hello ${candidateName}. Welcome to your mock interview. To get started, `;
  }
  if (section === 'Follow-up') {
    return 'One follow-up on that. ';
  }
  if (lastSection && lastSection !== section) {
    if (section === 'Behavioral') return "Great. Now let's move to the behavioral questions. ";
  }
  return '';
}

function formatRemainingTime(totalSeconds) {
  const safeSeconds = Math.max(0, totalSeconds);
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function InterviewScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const { interview, config, updateInterview } = useAppState();
  const toast = useToast();
  const answerTimeLimitMs = Math.max(
    1000,
    Number(interview.answerTimeLimitMs || config.answerTimeLimitMs) || 180000,
  );

  // Mount snapshots of interview context — set once before this screen mounts.
  const candidateNameRef = useRef(interview.candidateName);
  const sessionIdRef = useRef(interview.sessionId);
  const shortcodeRef = useRef(interview.shortcode);
  const searchRef = useRef(location.search);

  const playback = useRef(null);
  const meter = useRef(null);
  const [connected, setConnected] = useState(false);
  const cancelDialog = useRef(null);
  const [phase, setPhase] = useState('interview');
  const [sectionLabel, setSectionLabel] = useState('Section: —');
  const [progressText, setProgressText] = useState('Connecting…');
  const [progressPct, setProgressPct] = useState(0);
  const [question, setQuestion] = useState('Connecting to interviewer…');
  const [micStatus, setMicStatus] = useState('');
  const [micEnabled, setMicEnabled] = useState(false);
  const [micStartedForQuestion, setMicStartedForQuestion] = useState(false);
  const [submitEnabled, setSubmitEnabled] = useState(false);
  const [followupThinking, setFollowupThinking] = useState(false);
  const [questionDictating, setQuestionDictating] = useState(false);
  const [answerTimeRemainingSeconds, setAnswerTimeRemainingSeconds] = useState(null);
  // Transcript text now comes from the backend STT proxy (ServerMsg `transcript`),
  // not from a local speech engine.
  const [transcriptFinal, setTranscriptFinal] = useState('');
  const [transcriptInterim, setTranscriptInterim] = useState('');

  const socketRef = useRef(null);
  const currentOrdinalRef = useRef(null);
  const questionStartedAtRef = useRef(0);
  const totalQuestionsRef = useRef(0);
  const lastSectionRef = useRef(null);
  const currentQuestionRef = useRef('');
  const finalizedRef = useRef(false);
  const answerTimerDeadlineRef = useRef(0);
  const answerTimeoutRef = useRef(null);
  const answerIntervalRef = useRef(null);
  const submittedOrdinalRef = useRef(null);
  const latestFinalTranscriptRef = useRef('');
  const latestInterimTranscriptRef = useRef('');

  const stt = useStreamingStt({
    deviceId: interview.microphoneId,
    onStart: () => {
      setSubmitEnabled(true);
      setMicStatus('Recording your answer. Submit when you are done.');
      if (socketRef.current && currentOrdinalRef.current != null) {
        sendMsg(socketRef.current, { t: 'audio_start', ordinal: currentOrdinalRef.current });
      }
    },
    onChunk: (buffer) => {
      meter.current?.pcm(buffer);
      if (socketRef.current && !sendBinary(socketRef.current, buffer)) handleSocketClose();
    },
    onStop: () => {
      if (socketRef.current && currentOrdinalRef.current != null) {
        sendMsg(socketRef.current, { t: 'audio_end', ordinal: currentOrdinalRef.current });
      }
    },
    onError: (err) => {
      if (err === 'unsupported') {
        toast.error("Your browser doesn't support microphone capture. Please use a recent Chrome, Edge, Firefox, or Safari.");
      } else if (err === 'not-allowed') {
        setMicStatus('Microphone permission denied. Allow access in browser settings, then try again.');
      } else {
        setMicStatus('Could not start the microphone. Check your audio device and try again.');
      }
      // Capture failed before we got audio — let the candidate click to retry.
      setMicStartedForQuestion(false);
      setSubmitEnabled(false);
    },
  });

  function resetTranscript() {
    latestFinalTranscriptRef.current = '';
    latestInterimTranscriptRef.current = '';
    setTranscriptFinal('');
    setTranscriptInterim('');
  }

  // Apply a transcript fragment streamed back from the backend STT proxy:
  // finals accumulate, interims overwrite the current segment.
  function applyTranscript(msg) {
    if (msg.ordinal != null && currentOrdinalRef.current != null && msg.ordinal !== currentOrdinalRef.current) {
      return;
    }
    if (msg.is_final) {
      const piece = (msg.text || '').trim();
      if (piece) {
        latestFinalTranscriptRef.current = (latestFinalTranscriptRef.current
          ? `${latestFinalTranscriptRef.current} ${piece}`
          : piece);
        setTranscriptFinal(latestFinalTranscriptRef.current);
      }
      latestInterimTranscriptRef.current = '';
      setTranscriptInterim('');
    } else {
      latestInterimTranscriptRef.current = msg.text || '';
      setTranscriptInterim(latestInterimTranscriptRef.current);
    }
  }

  function clearAnswerTimer() {
    if (answerTimeoutRef.current) {
      window.clearTimeout(answerTimeoutRef.current);
      answerTimeoutRef.current = null;
    }
    if (answerIntervalRef.current) {
      window.clearInterval(answerIntervalRef.current);
      answerIntervalRef.current = null;
    }
    answerTimerDeadlineRef.current = 0;
    setAnswerTimeRemainingSeconds(null);
  }

  function updateAnswerTimeRemaining() {
    if (!answerTimerDeadlineRef.current) return;
    const remainingMs = answerTimerDeadlineRef.current - Date.now();
    if (remainingMs <= 0) {
      setAnswerTimeRemainingSeconds(0);
      submitAnswer({ allowEmpty: true, timeout: true });
      return;
    }
    setAnswerTimeRemainingSeconds(Math.ceil(remainingMs / 1000));
  }

  function startAnswerTimer() {
    clearAnswerTimer();
    answerTimerDeadlineRef.current = Date.now() + answerTimeLimitMs;
    setAnswerTimeRemainingSeconds(Math.ceil(answerTimeLimitMs / 1000));
    answerIntervalRef.current = window.setInterval(updateAnswerTimeRemaining, 250);
    answerTimeoutRef.current = window.setTimeout(() => {
      setAnswerTimeRemainingSeconds(0);
      submitAnswer({ allowEmpty: true, timeout: true });
    }, answerTimeLimitMs);
  }

  useEffect(() => () => clearAnswerTimer(), []);

  async function renderQuestionFromServer(msg) {
    clearAnswerTimer();
    const ordinal = msg.ordinal;
    currentOrdinalRef.current = ordinal;
    submittedOrdinalRef.current = null;

    const section = msg.t === 'followup'
      ? 'Follow-up'
      : (msg.kind === 'intro' ? 'Intro' : msg.kind === 'technical' ? 'Technical' : 'Behavioral');

    const questionNumber = msg.question_number || ordinal;
    const total = Math.max(msg.total_questions || 0, totalQuestionsRef.current, questionNumber);
    totalQuestionsRef.current = total;
    setSectionLabel('Section: ' + section);
    setProgressText(`Question ${questionNumber} of ${total}`);
    setProgressPct((questionNumber / total) * 100);
    setQuestion(msg.text);
    currentQuestionRef.current = msg.text;
    setSubmitEnabled(false);
    setMicEnabled(false);
    setMicStartedForQuestion(false);
    setFollowupThinking(false);
    setQuestionDictating(true);
    setMicStatus('Listen to the question…');
    window.scrollTo({ top: 0, behavior: 'instant' });
    stt.stop();
    resetTranscript();

    const preamble = computePreamble(section, ordinal, candidateNameRef.current, lastSectionRef.current);
    lastSectionRef.current = section;

    playback.current?.abort();
    const controller = new AbortController();
    playback.current = controller;
    try {
      await speak(preamble + msg.text, controller.signal);
    } catch {
      toast.warning('Audio unavailable. Read the question on screen.');
    }
    if (playback.current !== controller) return;
    setQuestionDictating(false);

    if (!socketRef.current || finalizedRef.current) return;
    questionStartedAtRef.current = Date.now();
    startAnswerTimer();
    setMicEnabled(true);
    setMicStatus('Select Start recording when you’re ready.');
  }

  function handleStateChange(value) {
    if (value === 'thinking') {
      clearAnswerTimer();
      setMicStatus('Interviewer is preparing a follow-up...');
      setMicEnabled(false);
      setMicStartedForQuestion(false);
      setSubmitEnabled(false);
      setFollowupThinking(true);
      setQuestionDictating(false);
    }
  }

  async function finalizeAndShow() {
    if (finalizedRef.current) return;
    clearAnswerTimer();
    stt.stop();
    finalizedRef.current = true;
    setPhase('finalizing');
    try {
      const sessionId = sessionIdRef.current;
      if (!sessionId) throw new Error('Session id is missing — cannot finalize.');
      const { report } = await finalizeInterview(sessionId);
      const results = {
        overall_percentage: report.overall_percentage,
        technical_score: report.technical_score,
        behavioral_score: report.behavioral_score,
        passed: report.passed,
        summary: report.summary,
        strengths: report.strengths,
        weaknesses: report.weaknesses,
        action_items: report.action_items,
        per_question: report.per_question,
      };

      let reportPdfUrl = '';
      let reportPdfError = '';
      try {
        reportPdfUrl = await awaitReportReady(sessionId);
      } catch (e) {
        reportPdfError = e?.message || 'PDF report generation failed.';
      }

      closeSocket(socketRef.current);
      socketRef.current = null;
      updateInterview({ results, reportPdfUrl, reportPdfError });
      navigate(`/results${searchRef.current}`, { replace: true });
    } catch (e) {
      setPhase('score-error');
    }
  }

  async function handleServerMsg(msg) {
    switch (msg.t) {
      case 'hello':
        totalQuestionsRef.current = msg.total_questions || 0;
        break;
      case 'question':
      case 'followup':
        await renderQuestionFromServer(msg);
        break;
      case 'transcript':
        applyTranscript(msg);
        break;
      case 'state':
        handleStateChange(msg.value);
        break;
      case 'results_ready':
        await finalizeAndShow();
        break;
      case 'error':
        console.error('Server error frame', msg);
        toast.error(`Backend error: ${msg.message || msg.code || 'unknown'}`);
        if (msg.terminal) {
          closeSocket(socketRef.current);
          socketRef.current = null;
          if (!isAuthenticated() && shortcodeRef.current) {
            navigate(`/welcome${searchRef.current}`);
          } else if (!isAuthenticated()) {
            navigate('/login');
          } else {
            navigate('/setup');
          }
        }
        break;
      default:
        break;
    }
  }

  function handleSocketClose() {
    if (finalizedRef.current) return; // expected close after results
    if (!socketRef.current) return;
    closeSocket(socketRef.current);
    socketRef.current = null;
    playback.current?.abort();
    clearAnswerTimer();
    stt.stop();
    window.speechSynthesis?.cancel();
    setPhase('disconnected');
  }

  useEffect(() => {
    if (phase !== 'interview') return;
    function warnOnExit(event) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', warnOnExit);
    return () => window.removeEventListener('beforeunload', warnOnExit);
  }, [phase]);

  // Open the interview WebSocket once. The single-use join nonce means this must
  // not run twice — the app intentionally does not use React StrictMode.
  useEffect(() => {
    const joinNonce = interview.joinNonce;
    if (!joinNonce) return undefined;
    const socket = openInterviewSocket({
      joinNonce,
      wsPath: interview.wsPath,
      onOpen: (sock) => { setConnected(true); sendMsg(sock, { t: 'hello', client_version: 'web/phase4' }); },
      onMessage: handleServerMsg,
      onClose: handleSocketClose,
      onError: (e) => console.error('WS error', e),
    });
    socketRef.current = socket;
    return () => {
      closeSocket(socketRef.current);
      socketRef.current = null;
      playback.current?.abort();
      window.speechSynthesis?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleMicToggle() {
    if (!micEnabled || micStartedForQuestion || stt.isListening) return;
    if (!stt.supported) { stt.toggle(); return; } // toggle() alerts via onError
    stt.toggle();
    setMicStartedForQuestion(true);
    setMicStatus('Starting microphone…');
  }

  function submitAnswer({ allowEmpty = false, timeout = false } = {}) {
    playback.current?.abort();
    // Stop capture first so the backend receives `audio_end` and flushes the
    // final transcript before the `submit` frame is processed.
    stt.stop();
    const answer = (latestFinalTranscriptRef.current + ' ' + latestInterimTranscriptRef.current).trim();
    if (!allowEmpty && !answer && !micStartedForQuestion) {
      toast.warning('Please record an answer first.');
      return;
    }

    const ordinal = currentOrdinalRef.current;
    if (ordinal == null) return;
    if (submittedOrdinalRef.current === ordinal) return;
    submittedOrdinalRef.current = ordinal;
    clearAnswerTimer();

    const duration = Math.max(0, Date.now() - questionStartedAtRef.current);
    if (!sendMsg(socketRef.current, { t: 'submit', ordinal, duration_ms: duration })) {
      handleSocketClose();
      return;
    }

    setSubmitEnabled(false);
    setMicEnabled(false);
    setMicStatus(timeout ? 'Time is up. Submitting…' : 'Submitting…');
  }

  function handleSubmit() {
    submitAnswer();
  }

  function handleAbort() {
    if (cancelDialog.current?.open) {
      clearAnswerTimer();
      stt.stop();
      playback.current?.abort();
      window.speechSynthesis?.cancel();
      closeSocket(socketRef.current);
      socketRef.current = null;
      navigate(`/interview-cancelled${searchRef.current}`, { replace: true });
    }
  }

  if (!interview.joinNonce) {
    return <Navigate to={`/${location.search}`} replace />;
  }

  if (phase === 'disconnected' || phase === 'score-error') {
    const disconnected = phase === 'disconnected';
    return (
      <div className="card p-8 max-w-xl mx-auto" role="alert">
        <h2 className="text-2xl font-bold">{disconnected ? 'Connection lost' : 'Results unavailable'}</h2>
        <p className="my-4">{disconnected
          ? 'Recording stopped. Your last answer may be incomplete. Check your connection and reopen the link. If you cannot rejoin, contact the person who invited you.'
          : 'We couldn’t confirm your score. Check for a saved PDF. If unavailable, contact the person who invited you.'}</p>
        {disconnected
          ? <a className="btn-primary inline-block" href={`/${location.search}`}>Reopen interview link</a>
          : <a className="btn-primary inline-block" href={reportPdfUrl(interview.sessionId)} target="_blank" rel="noopener noreferrer">Check for PDF report</a>}
      </div>
    );
  }

  if (phase === 'finalizing') {
    return (
      <LoadingScreen
        title="Scoring your interview..."
        subtitle="Preparing your feedback and report…"
      />
    );
  }

  const live = `${transcriptFinal} ${transcriptInterim}`.trim();
  const timerValue = answerTimeRemainingSeconds == null
    ? '—'
    : formatRemainingTime(answerTimeRemainingSeconds);
  const answerLimitSeconds = Math.max(1, Math.ceil(answerTimeLimitMs / 1000));
  const timerPercent = answerTimeRemainingSeconds == null
    ? 0
    : Math.min(100, Math.max(0, (answerTimeRemainingSeconds / answerLimitSeconds) * 100));
  const readyToAnswer = !questionDictating && micEnabled && !micStartedForQuestion && !stt.isListening;
  const answerSubmitted = currentOrdinalRef.current != null
    && submittedOrdinalRef.current === currentOrdinalRef.current;
  const recording = stt.isListening && !answerSubmitted && !followupThinking;
  const endingSoon = answerTimeRemainingSeconds != null && answerTimeRemainingSeconds <= 10;
  const showRepeat = readyToAnswer && question;
  const status = followupThinking ? 'Preparing your follow-up…' : micStatus;
  return (
    <div className="studio">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold">Live interview</h2>
          <span className="text-sm font-medium text-teal-800" role="status">{connected ? '● Connected' : 'Connecting…'}</span>
          <p className="text-gray-600 text-sm">
            {interview.candidateName} · {interview.role}
          </p>
        </div>
        <button className="btn-secondary text-sm" onClick={() => cancelDialog.current.showModal()}>Leave</button>
        <dialog ref={cancelDialog} aria-labelledby="cancel-title" className="card m-auto p-6 max-w-sm">
          <h3 id="cancel-title" className="text-xl font-bold">Leave this interview?</h3>
          <p className="my-4">You may lose your progress. The timer continues while this window is open.</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary" onClick={() => cancelDialog.current.close()}>Keep going</button>
            <button className="btn-danger" onClick={handleAbort}>Leave interview</button>
          </div>
        </dialog>
      </div>

      <section className="prompt-panel" key={progressText + question}>
        <div className="flex flex-wrap justify-between gap-2 text-sm font-medium">
          <span>{sectionLabel}</span><span>{progressText}</span>
        </div>
        <div className="mt-3 h-1 rounded-full bg-white/20">
          <div className="h-full rounded-full bg-teal-200" style={{ width: `${progressPct}%` }} />
        </div>
        <h3 aria-live="polite" className="my-6 text-xl sm:text-3xl font-medium leading-snug">{question || 'Connecting to your interviewer…'}</h3>
        {questionDictating && (
          <button className="text-sm text-indigo-100 underline underline-offset-4" onClick={() => playback.current?.abort()}>
            Skip playback and start timer
          </button>
        )}
        {showRepeat && (
          <button className="text-sm text-indigo-100 underline underline-offset-4"
            onClick={() => {
              playback.current?.abort();
              playback.current = new AbortController();
              speak(currentQuestionRef.current, playback.current.signal);
            }}>Repeat question</button>
        )}
      </section>
      <LiveTranscript key={progressText + question} live={live} recording={recording} />
      <div className="studio-controls">
        <div className={`time-track ${endingSoon ? 'urgent' : ''}`} aria-hidden="true">
          <div style={{width: `${timerPercent}%`}} />
        </div>
        <div className="flex items-center justify-between flex-wrap gap-3">
          <span role="timer" className={`tabular-nums font-bold text-xl ${endingSoon ? 'text-red-700' : ''}`}>
            {timerValue} <span className="text-sm font-normal">left</span>
          </span>
          {recording && <AudioMeter ref={meter} />}
          {readyToAnswer
            ? <button className="btn-primary" onClick={() => { playback.current?.abort(); handleMicToggle(); }}>Start recording</button>
            : <button className="btn-primary" disabled={!submitEnabled || answerSubmitted} onClick={handleSubmit}>
                {answerSubmitted ? 'Submitting…' : endingSoon ? 'Submit now' : 'Submit answer'}
              </button>}
        </div>
        <p role="status" className="mt-2 text-sm text-slate-600">
          {status} {endingSoon && <strong className="text-red-700">Your answer submits automatically at zero.</strong>}
        </p>
      </div>
    </div>
  );
}
