import { useState } from 'react';
import '../styles/landing.css';

const samples = [
  ['Problem solving', 'Tell me about a time you solved a problem with limited information.', 'What did you know at the time? Explain how you tested your assumptions and what changed as a result.'],
  ['Collaboration', 'How did you handle a disagreement with a teammate?', 'Explain both perspectives, how you reached a decision and what you learned from the other person.'],
  ['Communication', 'How would you explain your last project to someone outside your field?', 'Start with the problem it solved. Use one example to show how your work helped someone.'],
];

function SampleQuestion() {
  const [index, setIndex] = useState(0);
  const [showTip, setShowTip] = useState(false);
  const [topic, question, tip] = samples[index];
  return (
    <section className="sample" aria-label="Practice questions">
      <div className="sample-top">
        <span>Sample question</span>
        <span className="tabular-nums">0{index + 1} / 0{samples.length}</span>
      </div>
      <svg className="voice-print" viewBox="0 0 420 100" aria-hidden="true">
        {Array.from({ length: 83 }, (_, i) => {
          const x = i * 5 + 5;
          const peak = Math.sin(i * Math.PI / 82) ** 2;
          const height = 2 + peak * (9 + 37 * Math.sin(i * .21 + index) ** 2) * (.7 + .3 * Math.cos(i * 1.9));
          return <path key={i} d={`M${x} ${50 - height}v${2 * height}`} stroke={i < 44 ? '#b7afff' : '#88e6cd'} strokeWidth="2.8" strokeLinecap="round" />;
        })}
      </svg>
      <div aria-live="polite" aria-atomic="true">
        <p className="sample-topic">{topic}</p>
        <h3>{question}</h3>
        {showTip && <p className="tip">{tip}</p>}
      </div>
      <div className="sample-actions">
        <button aria-expanded={showTip} onClick={() => setShowTip(!showTip)}>
          {showTip ? 'Hide tip' : 'Show answer tip'}
        </button>
        <button onClick={() => { setIndex((index + 1) % samples.length); setShowTip(false); }}>
          Next question <span aria-hidden="true">→</span>
        </button>
      </div>
    </section>
  );
}

export function LandingScreen() {
  const [error, setError] = useState(false);

  function openInvitation(event) {
    event.preventDefault();
    const field = event.currentTarget.elements.invitation;
    const value = field.value.trim();
    let code = value;
    try {
      code = new URL(value).searchParams.get('session') || '';
    } catch { /* A standalone interview code is also accepted. */ }
    if (!/^[a-zA-Z0-9]{8}$/.test(code)) {
      setError(true);
      field.focus();
      return;
    }
    // Always resolve on this site. Boot reads the query once per page load.
    window.location.assign('/?session=' + encodeURIComponent(code));
  }

  return (
    <>
      <div className="intro">
        <section>
          <h2>Practice your answers out loud.</h2>
          <p className="intro-copy">Try a sample question here, or join your personalized AI interview for feedback on the answers you give.</p>
          <form onSubmit={openInvitation}>
            <label htmlFor="invitation">Interview link or code</label>
            <div className="join-field">
              <input id="invitation" name="invitation" placeholder="Paste your link or 8-character code"
                autoComplete="off" autoCapitalize="none" spellCheck={false}
                aria-invalid={error} aria-describedby="join-help" onChange={() => setError(false)} />
              <button type="submit">Join interview <span aria-hidden="true">→</span></button>
            </div>
            <p id="join-help" role="status" className={error ? 'text-red-700' : 'text-slate-600'}>
              {error ? 'Enter the full invitation link or the 8 letters and numbers from your invitation.' : 'You’ll check your audio before the interview starts.'}
            </p>
          </form>
        </section>
        <SampleQuestion />
      </div>
      <section className="steps" aria-label="How the interview works">
        {[
          ['Check your setup', 'Test your microphone, speakers and connection.'],
          ['Answer by voice', 'Listen to each question and submit your spoken answer before time runs out.'],
          ['Review your feedback', 'See your scores, strengths and areas to practice in a downloadable report.'],
        ].map(([title, text], i) => (
          <div key={title}>
            <span aria-hidden="true">0{i + 1}</span>
            <div><h3>{title}</h3><p>{text}</p></div>
          </div>
        ))}
      </section>
    </>
  );
}
