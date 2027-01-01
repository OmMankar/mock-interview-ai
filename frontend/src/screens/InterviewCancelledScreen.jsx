import { Link } from 'react-router-dom';

export function InterviewCancelledScreen() {
  return (
    <section className="card max-w-lg mx-auto p-8">
      <h2 className="text-2xl font-bold">Interview cancelled</h2>
      <p className="my-4 leading-relaxed text-slate-600">
        You left before completing the interview. No final report was generated.
        To try again, reopen your invitation. If the link no longer works, ask your recruiter for a new one.
      </p>
      <Link className="btn-primary inline-block" to="/" replace>Return home</Link>
    </section>
  );
}
