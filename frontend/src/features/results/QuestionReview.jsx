import { useState } from 'react';
import { Button } from '../../components/ui/Controls.jsx';

export function QuestionReview({ questions }) {
  const [focusOnly, setFocusOnly] = useState(false);
  const focus = [...questions].sort((a, b) => (a.score ?? Infinity) - (b.score ?? Infinity));
  const visible = focusOnly ? focus : questions;
  if (!questions.length) return <p className="mb-5">Individual answer feedback is unavailable.</p>;
  return <section className="mb-6">
    <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
      <h3 className="font-bold text-xl">Review your answers</h3>
      {focus.length > 1 && <Button variant="secondary" className="text-sm" aria-pressed={focusOnly}
        onClick={() => setFocusOnly(!focusOnly)}>
        {focusOnly ? 'Interview order' : 'Lowest scores first'}
      </Button>}
    </div>
    {visible.map(q => (
      <details key={q.q} className="answer-review">
        <summary>
          <span className="text-sm text-indigo-700">{q.section} · {q.q}</span>
          <strong className="float-right tabular-nums">{q.score == null ? 'Unscored' : Math.round(q.score) + '%'}</strong>
          <span className="block font-medium mt-2">{q.question}</span>
        </summary>
        <p className="text-slate-600 my-3 whitespace-pre-wrap">{q.answer || 'No answer recorded.'}</p>
        {q.duration_seconds != null && <p className="text-sm mb-2">Answer time · {q.duration_seconds} seconds</p>}
        {q.feedback && <p className="rounded-lg p-4 bg-indigo-50 text-indigo-950">{q.feedback}</p>}
        <details className="mt-3">
          <summary className="text-indigo-700 font-semibold">Practice this question again</summary>
          <label className="block text-sm mt-3">Try another answer. This draft stays on this page and won’t be scored.
            <textarea className="textarea mt-2" rows={4} placeholder="Write your revised answer…" />
          </label>
        </details>
      </details>
    ))}
  </section>;
}
