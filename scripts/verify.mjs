import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const origin = process.env.VERIFY_URL || 'http://127.0.0.1:8787';
const expectedSite = 'https://danilostoletovic.com';
const publications = await (await fetch(origin + '/publications.json')).json();
const publicationPaths = publications.map(work => new URL(work.url).pathname);
const destinations = ['/', '/commerce/', '/academia/', ...publicationPaths, '/side-projects/', '/side-projects/smart-vehicle/', '/case/', '/case/secretary/', '/cv/', '/news/', '/links/', '/mcp-info/'];
const checks = [];
await mkdir('.research/screenshots', { recursive: true });
const browser = await chromium.launch();
try {
  for (const [mode, width, height, colorScheme] of [
    ['desktop-light', 1440, 900, 'light'], ['mobile-dark', 390, 844, 'dark'], ['small-light', 320, 740, 'light'],
  ]) {
    const context = await browser.newContext({ viewport: { width, height }, colorScheme, reducedMotion: 'reduce' });
    await context.route('https://cloud.umami.is/**', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    await context.addInitScript(() => {
      window.cspViolations = [];
      document.addEventListener('securitypolicyviolation', event => window.cspViolations.push(event.violatedDirective));
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Audits.enable');
    const errors = [];
    cdp.on('Audits.issueAdded', ({ issue }) => errors.push(`${page.url()} DevTools issue ${issue.code} ${JSON.stringify(issue.details)}`));
    const linked = new Map();
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('requestfailed', request => errors.push(`${request.url()} ${request.failure()?.errorText}`));
    for (const path of mode === 'small-light' ? ['/', '/commerce/'] : destinations) {
      await page.goto(origin + path, { waitUntil: 'load' });
      const result = await page.evaluate(({ origin, expectedSite }) => {
        const links = [...document.querySelectorAll('a[href]')]
          .map(link => new URL(link.href))
          .filter(url => url.origin === origin || url.origin === expectedSite)
          .map(url => url.pathname + url.hash);
        return {
          overflow: document.documentElement.scrollWidth > innerWidth,
          brokenImages: [...document.images].filter(img => img.complete && img.naturalWidth === 0).map(img => img.src),
          headings: document.querySelectorAll('h1').length,
          language: document.documentElement.lang,
          csp: window.cspViolations,
          links,
        };
      }, { origin, expectedSite });
      assert.equal(result.overflow, false, `${mode} ${path} has horizontal overflow`);
      assert.deepEqual(result.brokenImages, [], `${mode} ${path} image errors`);
      assert.equal(result.headings, 1, path);
      assert.equal(result.language, 'en');
      assert.deepEqual(result.csp, [], `${mode} ${path} CSP`);
      if (mode === 'desktop-light') for (const url of result.links) linked.set(url, path);
      const report = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      checks.push({ mode, path, passed: report.passes.length, violations: report.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) })) });
      if (path === '/' || path === '/commerce/' || publicationPaths.includes(path) || (path === '/side-projects/smart-vehicle/' && mode === 'desktop-light')) {
        await page.screenshot({ path: `.research/screenshots/${mode}-${path.split('/').filter(Boolean).join('-') || 'home'}.png`, fullPage: true });
      }
    }
    if (mode === 'desktop-light') {
      for (const [href, source] of linked) {
        const [path, hash] = href.split('#');
        const response = await context.request.get(origin + path, { maxRedirects: 0 });
        assert.equal(response.status(), 200, `${source} links to ${href}`);
        if (hash) assert.ok((await response.text()).includes(`id="${decodeURIComponent(hash)}"`), `${href} anchor missing`);
        await response.dispose();
      }
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
  const context = await browser.newContext({ colorScheme: 'dark' });
  await context.route('https://cloud.umami.is/**', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await context.addInitScript(() => {
    window.analyticsEvents = [];
    window.umami = { track: (name, properties) => window.analyticsEvents.push({ name, properties }) };
  });
  let chats = 0;
  await context.route('https://secretary.danilostoletovic.com/chat', async route => {
    const replyHeaders = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: replyHeaders });
    const payload = route.request().postDataJSON();
    assert.equal(payload.history.length, chats ? 2 : 0);
    chats++;
    return route.fulfill({
      status: chats === 1 ? 200 : 503,
      headers: replyHeaders,
      json: { reply: 'Danilo offers web development and deployment. https://danilostoletovic.com/#offers' },
    });
  });
  const page = await context.newPage();
  await page.goto(origin);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Skip to content');
  assert.equal(await page.locator('html').evaluate(node => getComputedStyle(node).colorScheme), 'dark');
  await page.getByRole('button', { name: 'Theme: system. Switch to light.' }).click();
  await page.getByRole('link', { name: 'Commerce', exact: true }).click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  await page.reload();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  const tracker = await page.evaluate(() => {
    const payload = window.umamiConfig.beforeSend('event', {
      url: '/commerce/?secret=hidden#private', referrer: 'https://example.com/private?secret=hidden',
    });
    return { payload, loaders: document.querySelectorAll('script[src="https://cloud.umami.is/script.js"]').length };
  });
  assert.deepEqual(tracker, { payload: { url: '/commerce/', referrer: 'https://example.com' }, loaders: 1 });
  await page.locator('#budget').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => window.analyticsEvents.some(event => event.name === 'budget_estimator_view'));
  await page.locator('#project-budget').fill('1000');
  assert.match(await page.locator('#budget-example').textContent(), /€1,000 planning budget/);
  assert.match(decodeURIComponent(await page.locator('#budget-inquiry').getAttribute('href')), /Planning budget: €1,000/);
  await page.locator('#project-budget').fill('1');
  assert.match(await page.locator('#budget-example').textContent(), /Enter a budget/);

  await page.getByLabel('Your question').fill('What services are available?');
  await page.getByRole('button', { name: 'Ask Ana' }).click();
  await page.getByText('Danilo offers web development and deployment.').waitFor();
  assert.equal(await page.getByRole('link', { name: 'https://danilostoletovic.com/#offers' }).getAttribute('href'), origin + '/commerce/');
  await page.getByLabel('Your question').fill('Can you share an example?');
  await page.getByRole('button', { name: 'Ask Ana' }).click();
  await page.getByRole('status').filter({ hasText: 'Ana is unavailable' }).waitFor();
  assert.equal(chats, 2);
  await page.locator('#budget-inquiry').click();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForFunction(() => window.analyticsEvents.filter(event => event.name === 'scroll_depth').length === 3);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const events = await page.evaluate(() => window.analyticsEvents);
  const properties = name => events.filter(event => event.name === name).map(event => event.properties);
  assert.deepEqual(properties('form_start'), [{ page: '/commerce/', form_name: 'ask_ana' }]);
  assert.deepEqual(properties('form_submit'), [{ page: '/commerce/', form_name: 'ask_ana' }]);
  assert.deepEqual(properties('budget_estimate_generated'), [{ page: '/commerce/', tool_name: 'budget_estimator' }]);
  assert.deepEqual(properties('budget_estimator_view'), [{ page: '/commerce/', section: 'budget' }]);
  assert.deepEqual(properties('contact_click'), [{
    page: '/commerce/', location: 'budget_estimator', cta_priority: 'secondary',
    label: 'email_project_brief', contact_method: 'email',
  }]);
  assert.deepEqual(properties('scroll_depth').map(event => event.percentage), [50, 75, 90]);
  for (const [path, selector, expected] of [
    ['/', 'a[data-analytics-label="view_cv"]', { name: 'cta_click', properties: {
      page: '/', location: 'home_intro', label: 'view_cv', cta_priority: 'secondary', destination: '/cv/',
    } }],
    ['/case/', 'main a[href="/case/smart-vehicle/"]', { name: 'project_click', properties: {
      page: '/case/', location: 'content', project: 'smart-vehicle', destination_type: 'case_study',
    } }],
    ['/cv/', 'main a[href="/cv.pdf"]', { name: 'cv_download_click', properties: {
      page: '/cv/', location: 'content', cta_priority: 'primary', file_format: 'pdf',
    } }],
    ['/links/', 'a[data-analytics-label="linkedin"]', { name: 'outbound_click', properties: {
      page: '/links/', location: 'public_profiles', label: 'linkedin', destination: 'www.linkedin.com',
    } }],
    [publicationPaths[0], 'a[download$=".bib"]', { name: 'citation_download_click', properties: {
      page: publicationPaths[0], location: 'content', publication: publicationPaths[0].split('/')[2], file_format: 'bibtex',
    } }],
  ]) {
    await page.goto(origin + path);
    await page.evaluate(() => {
      // Cancel navigation after the tracking listener sees the real click.
      document.addEventListener('click', event => event.preventDefault(), { once: true });
    });
    await page.locator(selector).first().click();
    const actual = await page.evaluate(name => window.analyticsEvents.filter(event => event.name === name), expected.name);
    assert.deepEqual(actual, [expected]);
  }
  await context.close();

  const plainContext = await browser.newContext({ javaScriptEnabled: false });
  const plainPage = await plainContext.newPage();
  await plainPage.goto(origin);
  await plainPage.getByRole('link', { name: 'Commerce', exact: true }).click();
  assert.equal(await plainPage.locator('h1').textContent(), 'Commercial work');
  assert.ok(await plainPage.getByRole('link', { name: 'Discuss a project' }).isVisible());
  await plainContext.close();
} finally {
  await browser.close();
  await writeFile('.research/accessibility.json', JSON.stringify(checks, null, 2));
}
const failures = checks.filter(check => check.violations.length);
assert.deepEqual(failures, []);
console.log(`${checks.length} accessibility and layout checks passed. Navigation, links, themes, budget, and mocked Ana checked.`);
