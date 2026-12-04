export const analytics = {
  script: 'https://cloud.umami.is/script.js',
  collector: 'https://gateway.umami.is',
  websiteId: '8c68e0ff-ff80-47a4-af13-323857a79549',
} as const;

// Installed before the deferred tracker so it also sanitizes automatic page views.
export const analyticsPrivacyScript = `window.umamiConfig = {
  beforeSend(type, payload) {
    const canonical = document.querySelector('link[rel="canonical"]');
    payload.url = canonical ? new URL(canonical.href).pathname : '/404/';
    if (payload.referrer) {
      try {
        const referrer = new URL(payload.referrer);
        payload.referrer = /^https?:$/.test(referrer.protocol) ? referrer.origin : '';
      } catch {
        payload.referrer = '';
      }
    }
    return payload;
  }
};`;

export const ana = { endpoint: 'https://secretary.danilostoletovic.com/chat' } as const;
const cloudflareBeacon = 'https://static.cloudflareinsights.com/beacon.min.js';

export function securityHeaders(...inlineScriptHashes: string[]) {
  const directives = {
    'default-src': ["'none'"],
    'base-uri': ["'none'"],
    'frame-ancestors': ["'none'"],
    'form-action': ["'self'", 'mailto:'],
    'script-src': ["'self'", ...inlineScriptHashes.map(hash => `'sha256-${hash}'`), analytics.script, cloudflareBeacon, cloudflareBeacon + '/'],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:'],
    'font-src': ["'self'"],
    'manifest-src': ["'self'"],
    'connect-src': ["'self'", analytics.collector, new URL(ana.endpoint).origin],
  } satisfies Record<string, readonly string[]>;

  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Strict-Transport-Security': 'max-age=31536000',
    'Content-Security-Policy': Object.entries(directives).map(([key, sources]) => `${key} ${sources.join(' ')}`).join('; '),
  } as const;
}
