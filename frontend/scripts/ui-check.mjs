// Local UI regression checks. No backend, credentials, microphone or AI calls.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium, firefox, webkit } from 'playwright';

delete process.env.ANTHROPIC_API_KEY;
delete process.env.CLAUDE_API_KEY;
const out = process.env.UI_SCREENSHOTS;
if (out) mkdirSync(out, { recursive: true });
const interview = {
  sessionId: 'demo', shortcode: 'abcd1234', joinNonce: 'mock',
  candidateName: 'Mira Patel', role: 'Product Engineer',
  results: {
    overall_percentage: 82, passed: true, technical_score: 89, behavioral_score: 75,
    summary: 'Clear reasoning. Include measurable results.',
    strengths: ['Clear explanations'], weaknesses: ['Limited examples'], action_items: ['Quantify your impact'],
    per_question: [{ q: 1, section: 'Behavioral', answer: 'I led four engineers.',
      question: 'Describe your last project.', score: 85, feedback: 'Good detail.' }],
  },
};
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{
    name: 'ui-fixture', enforce: 'pre',
    transform(code, id) {
      if (id.includes('/AppStateProvider.jsx')) {
        return code.replace('useState(emptyInterview)', 'useState(' + JSON.stringify(interview) + ')');
      }
    },
  }],
});
await server.listen();
const base = server.resolvedUrls.local[0];

async function check(engine, width) {
  const browser = await engine.launch(engine === chromium && !existsSync(chromium.executablePath()) ? { channel: 'chrome' } : {});
  try {
    const errors = [];
    const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => { console.error(e.message); errors.push(e.message); });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/v1/auth/refresh') return route.fulfill({ status: 401, json: {} });
      if (url.pathname.startsWith('/v1/')) return route.fulfill({ json: {
        access_token: 'mock', expires_in: 3600, account_id: 'test', role: 'admin', display_name: 'Mira',
        saved: true, config: { hr_email: 'test@example.org', tech_count: 5, pass_threshold: 80 },
        share_url: base + '?session=abcd1234', shortcode: 'abcd1234', expires_at: '2099-01-01',
        chunks: [{ seq: 1, text: 'I led four engineers.', is_final: true, row_hash_hex: 'samplehash' }],
        invites: Array.from({ length: 12 }, (_, id) => ({ id, role: 'hr', account_id: String(id),
          email: 'alex' + id + '@example.org', status: 'active', expires_at: '2099-01-01' })),
      } });
      if (url.origin === new URL(base).origin) return route.continue();
      errors.push('Unexpected external request: ' + url.origin);
      return route.abort();
    });
    await page.routeWebSocket('**/*', ws => ws.onMessage(message => {
      if (typeof message !== 'string') return;
      const { t } = JSON.parse(message);
      if (t === 'hello') ws.send(JSON.stringify({ t: 'question', ordinal: 1, total_questions: 6,
        text: 'Describe a decision you made with limited information.' }));
      if (t === 'audio_start') ws.send(JSON.stringify({ t: 'transcript', text: 'Long answer '.repeat(180), ordinal: 1, is_final: true }));
    }));
    await page.addInitScript(() => {
      Object.defineProperty(window, 'speechSynthesis', { value: Object.assign(new EventTarget(), {
        cancel() {}, getVoices: () => [{ name: 'Mock', lang: 'en-US', localService: true }],
        speak: utterance => utterance.onend(),
      }) });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class {} });
      if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () =>
        new AudioContext().createMediaStreamDestination().stream;
    });
    async function inspect(name) {
      await page.locator('main h2:visible').first().waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, name + ' overflow');
      if (out) await page.screenshot({ path: out + '/' + engine.name() + '-' + width + '-' + name + '.png', fullPage: true });
    }
    const click = label => page.getByText(label, { exact: true }).first().click();
    await page.goto(base);
    await page.locator('#invitation').waitFor();
    await click('Show answer tip');
    await page.getByRole('button', { name: 'Next question' }).click();
    await page.getByRole('link', { name: 'HR sign in' }).click();
    await inspect('login');
    await page.fill('#email','test@example.org');
    await page.fill('#password','mock');
    await page.press('#password','Enter');
    await page.getByText('Interview workspace', { exact: true }).waitFor();
    await inspect('dashboard');
    await click('Candidate link');
    await page.fill('#candidateName','Mira Patel');
    await page.fill('#roleTitle','Product Engineer');
    await click('Team invites');
    await page.locator('.invite-table').waitFor();
    await click('Candidate link');
    assert.equal(await page.inputValue('#candidateName'), 'Mira Patel');
    await click('Add documents');
    await inspect('documents');
    for (const field of await page.locator('textarea:visible').all()) await field.fill('sample '.repeat(40));
    await click('Review interview');
    await click('Generate link');
    await page.getByText('Link ready for Mira Patel').waitFor();
    await click('Overview');
    await page.locator('.recent-link').waitFor();
    await click('HR configuration');
    await click('Edit');
    await inspect('config');
    await click('Team invites');
    await click('Next');
    await page.fill('input[type=search]', 'alex11@');
    assert.equal(await page.locator('tbody tr').count(), 1);
    await click('Disable account');
    await click('Cancel');
    await inspect('invites');
    for (const screen of ['accept-invite','welcome','results','transcript','interview-cancelled','interview']) {
      await page.goto(base + screen + '?session=abcd1234');
      await inspect(screen);
      if (screen === 'results') {
        await click('Describe your last project.');
        await click('Practice this question again');
        await page.locator('textarea').fill('A better example');
      }
      if (screen === 'transcript') {
        await page.fill('input[type=search]', 'engineers');
        await page.locator('mark').waitFor();
      }
    }
    await page.getByText('Start recording', { exact: true }).waitFor();
    if (engine === chromium) {
      await click('Start recording');
      await page.getByText(/Long answer/).waitFor();
      const submit = page.getByText('Submit answer', { exact: true });
      const box = await submit.boundingBox();
      assert.ok(box.y >= 0 && box.y + box.height <= 800);
      await submit.click();
      await page.getByText('Submitting…').first().waitFor();
    }
    assert.deepEqual(errors, []);
    console.log(engine.name(), width, 'passed');
  } finally { await browser.close(); }
}
try {
  for (const engine of [chromium, firefox, webkit]) {
    for (const width of [360, 1280]) await check(engine, width);
  }
} finally { await server.close(); }
