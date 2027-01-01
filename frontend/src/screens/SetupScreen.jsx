import { Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { WorkspaceOverview } from '../components/WorkspaceOverview.jsx';
import { GenerateLinkTab } from '../components/GenerateLinkTab.jsx';
import { HrConfigTab } from '../components/HrConfigTab.jsx';

function HelpTab() {
  const topics = [
    ['Set up your first interview', 'Open HR configuration. Add a report recipient, choose the technical question count and create a behavioral section with at least one question. Save your settings.'],
    ['Invite a candidate', 'Open Candidate link. Enter the name and role, then add the job description and résumé. Review the documents and report recipient before selecting Generate link. Share the resulting link only with the intended candidate.'],
    ['Prepare for audio checks', 'Candidates need a working microphone and speakers. They can run the checks before starting, confirm the audio and retry failed checks. If microphone access is blocked, allow it in the browser’s site settings.'],
    ['Answer a question', 'The countdown begins when the interviewer finishes reading. Select Start recording and wait for the recording indicator. Select Submit answer before the timer reaches zero, or the answer will submit automatically.'],
    ['Review feedback', 'Candidates can review their responses, read feedback and download a PDF from the results page. Download the report before closing the page.'],
  ];
  return (
    <section>
      <h2 className="text-2xl font-bold mb-4">Interview guide</h2>
      {topics.map(([title, body], index) => (
        <details key={title} open={index === 0} className="border-t border-slate-200 py-4">
          <summary className="font-semibold">{title}</summary>
          <p className="mt-3 text-slate-600 max-w-prose leading-relaxed">{body}</p>
        </details>
      ))}
    </section>
  );
}

export function SetupScreen() {
  const team = useLocation().pathname === '/invites';
  const [params, setParams] = useSearchParams();
  const view = params.get('view');
  const active = ['link', 'config', 'help'].includes(view) ? view : 'overview';

  return (
    <div>
      {team && <Outlet />}
      {!team && active === 'overview' && <WorkspaceOverview />}
      <div className="card p-8" hidden={team || active === 'overview'}>
        <div hidden={active !== 'link'}>
          <GenerateLinkTab onConfigure={() => setParams({ view: 'config' })} />
        </div>
        <div hidden={active !== 'config'}>
          <HrConfigTab />
        </div>
        {active === 'help' && <HelpTab />}
      </div>
    </div>
  );
}
