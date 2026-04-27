import { calculateConfidence } from '../crawler/analyzer.js';

export function detect(pageData, fingerprints) {
  const matches = [];
  const cookies = pageData.cookies || [];

  if (cookies.length === 0) return matches;

  const cookieMap = {};
  for (const cookie of cookies) {
    if (cookie.name) {
      cookieMap[cookie.name] = cookie.value || '';
    }
  }

  for (const [techName, tech] of Object.entries(fingerprints)) {
    if (!tech.cookies || Object.keys(tech.cookies).length === 0) continue;

    const evidence = [];

    for (const [cookiePattern, valuePattern] of Object.entries(tech.cookies)) {
      try {
        const nameRegex = new RegExp(cookiePattern, 'i');

        for (const [name, value] of Object.entries(cookieMap)) {
          if (nameRegex.test(name)) {
            if (valuePattern) {
              const valRegex = new RegExp(valuePattern, 'i');
              if (!valRegex.test(value)) continue;
            }

            evidence.push({
              source: 'cookie',
              key: name,
              value: `${name}=${value.substring(0, 100)}`,
            });
            break;
          }
        }
      } catch (e) {}
    }

    if (evidence.length > 0) {
      const existing = matches.find(r => r.name === techName);
      if (existing) {
        existing.evidence.push(...evidence);
        existing.confidence = calculateConfidence(existing.evidence, existing.version);
      } else {
        matches.push({
          name: techName,
          category: tech.category || 'Unknown',
          version: null,
          confidence: calculateConfidence(evidence),
          evidence,
        });
      }
    }
  }

  const cookieChecks = [
    { pattern: /^wordpress_/i, tech: 'WordPress', category: 'CMS' },
    { pattern: /^wp-settings-/i, tech: 'WordPress', category: 'CMS' },
    { pattern: /^wordpress_logged_in/i, tech: 'WordPress', category: 'CMS' },
    { pattern: /^_shopify_/i, tech: 'Shopify', category: 'E-commerce' },
    { pattern: /^cart_currency$/i, tech: 'Shopify', category: 'E-commerce' },
    { pattern: /^PHPSESSID$/i, tech: 'PHP', category: 'Programming Language' },
    { pattern: /^ASP\.NET_SessionId$/i, tech: 'ASP.NET', category: 'Web Framework' },
    { pattern: /^__cfduid$|^cf_clearance$|^__cf_bm$/i, tech: 'Cloudflare', category: 'CDN' },
    { pattern: /^_ga$|^_gid$|^_gat/, tech: 'Google Analytics', category: 'Analytics' },
    { pattern: /^_fbp$/, tech: 'Facebook Pixel', category: 'Analytics' },
    { pattern: /^hubspotutk$|^__hstc$|^__hssc$|^__hssrc$/, tech: 'HubSpot', category: 'CRM' },
    { pattern: /^intercom-id-|^intercom-session-|^intercom-device-id-/i, tech: 'Intercom', category: 'Customer Support' },
    { pattern: /^__stripe_mid$|^__stripe_sid$/i, tech: 'Stripe', category: 'Payment' },
    { pattern: /^SS_MID$|^SS_CVREF$/i, tech: 'Squarespace', category: 'Website Builder' },
    { pattern: /^wixCIDX$|^_wix_browser_sess$/i, tech: 'Wix', category: 'Website Builder' },
    { pattern: /^laravel_session$|^XSRF-TOKEN$/i, tech: 'Laravel', category: 'Web Framework' },
    { pattern: /^csrftoken$/i, tech: 'Django', category: 'Web Framework' },
    { pattern: /^connect\.sid$/i, tech: 'Node.js', category: 'Web Server' },
    { pattern: /^wpengine_cache/i, tech: 'WP Engine', category: 'Hosting' },
    { pattern: /^_[a-z]+_session$/i, tech: 'Ruby on Rails', category: 'Web Framework' },
  ];

  for (const check of cookieChecks) {
    for (const [name, value] of Object.entries(cookieMap)) {
      if (check.pattern.test(name)) {
        const ev = {
          source: 'cookie',
          key: name,
          value: `${name}=${value.substring(0, 100)}`,
        };

        const existing = matches.find(r => r.name === check.tech);
        if (existing) {
          const alreadyHas = existing.evidence.some(e => e.key === name);
          if (!alreadyHas) {
            existing.evidence.push(ev);
            existing.confidence = calculateConfidence(existing.evidence, existing.version);
          }
        } else {
          matches.push({
            name: check.tech,
            category: check.category,
            version: null,
            confidence: calculateConfidence([ev]),
            evidence: [ev],
          });
        }
        break;
      }
    }
  }

  return matches;
}
