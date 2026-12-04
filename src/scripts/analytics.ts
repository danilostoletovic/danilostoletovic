import { site } from '../config/site';

type Page = { page: string };
type Click = { location: string; label?: string; cta_priority?: 'primary' | 'secondary' };
type Events = {
  cta_click: Click & { destination: string };
  contact_click: Click & { contact_method: 'email' | 'phone' };
  project_click: Click & { project: string; destination_type: 'project' | 'case_study' };
  outbound_click: Click & { destination: string };
  cv_download_click: Click & { file_format: 'pdf' };
  citation_download_click: Click & { file_format: 'bibtex' | 'ris'; publication: string };
  form_start: { form_name: 'ask_ana' };
  form_submit: { form_name: 'ask_ana' };
  budget_estimator_view: { section: 'budget' };
  budget_estimate_generated: { tool_name: 'budget_estimator' };
  scroll_depth: { percentage: 50 | 75 | 90 };
};

type Tracker = {
  track: <Name extends keyof Events>(name: Name, properties: Events[Name] & Page) => unknown;
};

export function track<Name extends keyof Events>(name: Name, properties: Events[Name]) {
  if (typeof window === 'undefined') return;
  const page = document.querySelector<HTMLElement>('main[data-analytics-page]')?.dataset.analyticsPage;
  const tracker = (window as Window & { umami?: Tracker }).umami;
  if (!page || typeof tracker?.track !== 'function') return;
  try {
    void Promise.resolve(tracker.track(name, { ...properties, page })).catch(() => {});
  } catch {
    // Analytics must never interrupt an interaction.
  }
}

function trackLink(event: MouseEvent) {
  if (!event.isTrusted || event.defaultPrevented || !(event.target instanceof Element)) return;
  const link = event.target.closest<HTMLAnchorElement>('a[href]');
  if (!link || link.closest('nav[aria-label="Main navigation"], .breadcrumb, #ana-log')) return;
  const destination = new URL(link.href, document.baseURI);
  const local = destination.origin === location.origin || destination.origin === site;
  const priority = link.classList.contains('primary') ? 'primary'
    : link.classList.contains('secondary') || link.dataset.analyticsCta ? 'secondary' : undefined;
  const context: Click = {
    location: link.closest<HTMLElement>('[data-analytics-location]')?.dataset.analyticsLocation ?? 'content',
    ...(priority && { cta_priority: priority }),
    ...(link.dataset.analyticsLabel && { label: link.dataset.analyticsLabel }),
  };
  if (destination.protocol === 'mailto:' || destination.protocol === 'tel:') {
    track('contact_click', { ...context, contact_method: destination.protocol === 'mailto:' ? 'email' : 'phone' });
    return;
  }
  if (!['https:', 'http:'].includes(destination.protocol) || destination.username || destination.password) return;
  if (!local) {
    track('outbound_click', { ...context, destination: destination.hostname });
    return;
  }
  const project = destination.pathname.match(/^\/(side-projects|case)\/([a-z0-9-]+)\/$/);
  const citation = destination.pathname.match(/^\/academia\/([a-z0-9-]+)\/citation\.(bib|ris)$/);
  if (project) {
    track('project_click', { ...context, project: link.dataset.analyticsProject ?? project[2], destination_type: project[1] === 'case' ? 'case_study' : 'project' });
  } else if (link.hasAttribute('download') && destination.pathname === '/cv.pdf') {
    track('cv_download_click', { ...context, file_format: 'pdf' });
  } else if (link.hasAttribute('download') && citation) {
    track('citation_download_click', { ...context, publication: citation[1], file_format: citation[2] === 'bib' ? 'bibtex' : 'ris' });
  } else if (priority) {
    const section = destination.hash === '#budget' || destination.hash === '#ana' ? destination.hash : '';
    track('cta_click', { ...context, destination: destination.pathname + section });
  }
}

let visit: { content: HTMLElement; page: string; dispose: () => void } | undefined;

function observeVisit() {
  const content = document.querySelector<HTMLElement>('main[data-analytics-page]');
  const page = content?.dataset.analyticsPage;
  if (visit && visit.content === content && visit.page === page) return;
  visit?.dispose();
  visit = undefined;
  if (!content || !page) return;

  const seen = new Set<number>();
  let frame = 0;
  const scroll = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const root = document.scrollingElement;
      if (!root) return;
      const distance = root.scrollHeight - root.clientHeight;
      if (distance < 1) return;
      for (const percentage of [50, 75, 90] as const) {
        if (!seen.has(percentage) && root.scrollTop >= distance * percentage / 100) {
          seen.add(percentage);
          track('scroll_depth', { percentage });
        }
      }
      if (seen.size === 3) window.removeEventListener('scroll', scroll);
    });
  };
  window.addEventListener('scroll', scroll, { passive: true });

  const estimator = content.querySelector('#budget');
  let timer: number | undefined;
  let visible = false;
  const cancelTimer = () => {
    window.clearTimeout(timer);
    timer = undefined;
  };
  const updateView = () => {
    cancelTimer();
    if (!visible || document.hidden) return;
    timer = window.setTimeout(() => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', updateView);
      track('budget_estimator_view', { section: 'budget' });
    }, 1000);
  };
  const observer = estimator && typeof IntersectionObserver === 'function'
    ? new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.5;
      updateView();
    }, { threshold: 0.5 })
    : undefined;
  if (observer && estimator) {
    observer.observe(estimator);
    document.addEventListener('visibilitychange', updateView);
  }
  visit = {
    content, page,
    dispose() {
      window.removeEventListener('scroll', scroll);
      cancelAnimationFrame(frame);
      observer?.disconnect();
      cancelTimer();
      document.removeEventListener('visibilitychange', updateView);
    },
  };
}

if (typeof window !== 'undefined') {
  document.addEventListener('click', event => { if (event.button === 0) trackLink(event); });
  document.addEventListener('auxclick', event => { if (event.button === 1) trackLink(event); });
  document.addEventListener('astro:page-load', observeVisit);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', observeVisit, { once: true });
  else observeVisit();
}
