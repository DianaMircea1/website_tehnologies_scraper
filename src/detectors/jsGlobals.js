import { calculateConfidence } from '../crawler/analyzer.js';

export function detect(pageData, fingerprints) {
  const matches = [];
  const globals = pageData.jsGlobals || {};

  if (Object.keys(globals).length === 0) return matches;

  for (const [techName, tech] of Object.entries(fingerprints)) {
    if (!tech.js || Object.keys(tech.js).length === 0) continue;

    const evidence = [];
    let version = null;

    for (const [globalKey, pattern] of Object.entries(tech.js)) {
      const propName = globalKey.replace(/^window\./, '');
      const globalValue = globals[propName];

      if (globalValue === undefined || globalValue === null) continue;

      try {
        const valueStr = String(globalValue);
        if (!pattern || new RegExp(pattern || '.*', 'i').test(valueStr)) {
          if (/^\d[\d.]*$/.test(valueStr)) {
            version = valueStr;
          }

          evidence.push({
            source: 'js_global',
            key: globalKey,
            value: valueStr.substring(0, 200),
          });
        }
      } catch (e) {}
    }

    if (evidence.length > 0) {
      const existing = matches.find(r => r.name === techName);
      if (existing) {
        existing.evidence.push(...evidence);
        if (!existing.version && version) existing.version = version;
        existing.confidence = calculateConfidence(existing.evidence, existing.version);
      } else {
        matches.push({
          name: techName,
          category: tech.category || 'Unknown',
          version,
          confidence: calculateConfidence(evidence, version),
          evidence,
        });
      }
    }
  }

  const globalChecks = [
    { key: 'React', tech: 'React', category: 'JavaScript Framework', versionKey: 'React' },
    { key: 'ReactDOM', tech: 'React', category: 'JavaScript Framework' },
    { key: 'Vue', tech: 'Vue.js', category: 'JavaScript Framework', versionKey: 'Vue' },
    { key: '__vue__', tech: 'Vue.js', category: 'JavaScript Framework' },
    { key: 'angular', tech: 'Angular', category: 'JavaScript Framework' },
    { key: 'jQuery', tech: 'jQuery', category: 'JavaScript Library' },
    { key: '$', tech: 'jQuery', category: 'JavaScript Library' },
    { key: '__NEXT_DATA__', tech: 'Next.js', category: 'JavaScript Framework' },
    { key: 'next', tech: 'Next.js', category: 'JavaScript Framework' },
    { key: '__nuxt', tech: 'Nuxt.js', category: 'JavaScript Framework' },
    { key: 'nuxt', tech: 'Nuxt.js', category: 'JavaScript Framework' },
    { key: 'svelte', tech: 'Svelte', category: 'JavaScript Framework' },
    { key: 'Shopify', tech: 'Shopify', category: 'E-commerce' },
    { key: 'Webflow', tech: 'Webflow', category: 'Website Builder' },
    { key: 'dataLayer', tech: 'Google Tag Manager', category: 'Tag Manager' },
    { key: 'ga', tech: 'Google Analytics', category: 'Analytics' },
    { key: 'gtag', tech: 'Google Analytics', category: 'Analytics' },
    { key: '__gaTracker', tech: 'Google Analytics', category: 'Analytics' },
    { key: 'fbq', tech: 'Facebook Pixel', category: 'Analytics' },
    { key: '_fbq', tech: 'Facebook Pixel', category: 'Analytics' },
    { key: 'Stripe', tech: 'Stripe', category: 'Payment' },
    { key: 'Intercom', tech: 'Intercom', category: 'Customer Support' },
    { key: 'HubSpotConversations', tech: 'HubSpot', category: 'CRM' },
    { key: 'Sentry', tech: 'Sentry', category: 'Error Monitoring' },
    { key: 'DD_RUM', tech: 'Datadog RUM', category: 'Monitoring' },
    { key: 'bootstrap', tech: 'Bootstrap', category: 'CSS Framework' },
  ];

  for (const check of globalChecks) {
    const val = globals[check.key];
    if (val === undefined || val === null) continue;

    const valueStr = String(val);
    const version = /^\d[\d.]*$/.test(valueStr) ? valueStr : null;

    const ev = {
      source: 'js_global',
      key: `window.${check.key}`,
      value: valueStr.substring(0, 200),
    };

    const existing = matches.find(r => r.name === check.tech);
    if (existing) {
      const alreadyHas = existing.evidence.some(e => e.key === ev.key);
      if (!alreadyHas) {
        existing.evidence.push(ev);
        if (!existing.version && version) existing.version = version;
        existing.confidence = calculateConfidence(existing.evidence, existing.version);
      }
    } else {
      matches.push({
        name: check.tech,
        category: check.category,
        version,
        confidence: calculateConfidence([ev], version),
        evidence: [ev],
      });
    }
  }

  return matches;
}
