import { calculateConfidence } from '../crawler/analyzer.js';


export function detect(pageData, fingerprints) {
  const matches = [];
  const scriptUrls = pageData.scriptUrls || [];
  const inlineScripts = pageData.inlineScripts || [];
  const loadedUrls = pageData.loadedUrls || [];

  const allUrls = [...new Set([...scriptUrls, ...loadedUrls])];

  for (const [techName, tech] of Object.entries(fingerprints)) {
    if (!tech.scriptSrc || tech.scriptSrc.length === 0) continue;

    const evidence = [];
    let version = null;

    for (const pattern of tech.scriptSrc) {
      try {
        const regex = new RegExp(pattern, 'i');
        for (const url of allUrls) {
          const m = url.match(regex);
          if (m) {
            const extractedVersion = extractVersionFromUrl(url, techName);
            if (extractedVersion && !version) version = extractedVersion;

            evidence.push({
              source: 'script_url',
              key: 'scriptSrc',
              value: url.substring(0, 300),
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

  const scriptChecks = [
    {
      pattern: /jquery[.-]([\d.]+)(\.min)?\.js/i,
      tech: 'jQuery',
      category: 'JavaScript Library',
      extractVersion: (m) => m[1],
    },
    {
      pattern: /react\.development\.js|react\.production\.min\.js/i,
      tech: 'React',
      category: 'JavaScript Framework',
    },
    {
      pattern: /vue(?:\.runtime)?(?:\.min)?\.js/i,
      tech: 'Vue.js',
      category: 'JavaScript Framework',
    },
    {
      pattern: /angular(?:\.min)?\.js/i,
      tech: 'Angular',
      category: 'JavaScript Framework',
    },
    {
      pattern: /bootstrap(?:\.bundle)?(?:\.min)?\.js/i,
      tech: 'Bootstrap',
      category: 'CSS Framework',
    },
    {
      pattern: /gtm\.js\?id=|googletagmanager\.com\/gtm\.js/i,
      tech: 'Google Tag Manager',
      category: 'Tag Manager',
    },
    {
      pattern: /google-analytics\.com\/analytics\.js|googletagmanager\.com\/gtag\/js/i,
      tech: 'Google Analytics',
      category: 'Analytics',
    },
    {
      pattern: /connect\.facebook\.net.*fbevents\.js/i,
      tech: 'Facebook Pixel',
      category: 'Analytics',
    },
    {
      pattern: /cdn\.shopify\.com/i,
      tech: 'Shopify',
      category: 'E-commerce',
    },
    {
      pattern: /static\.cloudflareinsights\.com/i,
      tech: 'Cloudflare',
      category: 'CDN',
    },
    {
      pattern: /widget\.intercom\.io|js\.intercomcdn\.com/i,
      tech: 'Intercom',
      category: 'Customer Support',
    },
    {
      pattern: /js\.stripe\.com/i,
      tech: 'Stripe',
      category: 'Payment',
    },
    {
      pattern: /js\.hsforms\.net|js\.hs-scripts\.com|js\.hs-analytics\.net/i,
      tech: 'HubSpot',
      category: 'CRM',
    },
    {
      pattern: /browser\.sentry-cdn\.com|js\.sentry-cdn\.com/i,
      tech: 'Sentry',
      category: 'Error Monitoring',
    },
    {
      pattern: /\/wp-includes\/|\/wp-content\//i,
      tech: 'WordPress',
      category: 'CMS',
    },
    {
      pattern: /\/_next\/static\//i,
      tech: 'Next.js',
      category: 'JavaScript Framework',
    },
    {
      pattern: /\/_nuxt\//i,
      tech: 'Nuxt.js',
      category: 'JavaScript Framework',
    },
    {
      pattern: /uploads-ssl\.webflow\.com|global\.webflow\.com/i,
      tech: 'Webflow',
      category: 'Website Builder',
    },
    {
      pattern: /static1?\.squarespace\.com/i,
      tech: 'Squarespace',
      category: 'Website Builder',
    },
    {
      pattern: /static\.parastorage\.com|static\.wixstatic\.com/i,
      tech: 'Wix',
      category: 'Website Builder',
    },
  ];

  for (const check of scriptChecks) {
    for (const url of allUrls) {
      try {
        const m = url.match(check.pattern);
        if (m) {
          const version = check.extractVersion ? check.extractVersion(m) : extractVersionFromUrl(url, check.tech);
          const ev = {
            source: 'script_url',
            key: 'scriptSrc',
            value: url.substring(0, 300),
          };

          const existing = matches.find(r => r.name === check.tech);
          if (existing) {
            const alreadyHas = existing.evidence.some(e => e.value === ev.value);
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
          break;
        }
      } catch (e) {}
    }
  }

  const inlineChecks = [
    { pattern: /GTM-[A-Z0-9]+/i, tech: 'Google Tag Manager', category: 'Tag Manager', key: 'inline GTM ID' },
    { pattern: /UA-\d+-\d+|G-[A-Z0-9]+/i, tech: 'Google Analytics', category: 'Analytics', key: 'inline GA ID' },
    { pattern: /fbq\s*\(/i, tech: 'Facebook Pixel', category: 'Analytics', key: 'inline fbq call' },
    { pattern: /Sentry\.init\s*\(/i, tech: 'Sentry', category: 'Error Monitoring', key: 'inline Sentry.init' },
    { pattern: /Intercom\s*\(/i, tech: 'Intercom', category: 'Customer Support', key: 'inline Intercom call' },
  ];

  const allInlineText = inlineScripts.join('\n');
  for (const check of inlineChecks) {
    try {
      const m = allInlineText.match(check.pattern);
      if (m) {
        const ev = {
          source: 'script_url',
          key: check.key,
          value: (m[0] || '').substring(0, 200),
        };

        const existing = matches.find(r => r.name === check.tech);
        if (existing) {
          const alreadyHas = existing.evidence.some(e => e.key === check.key);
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
      }
    } catch (e) {}
  }

  return matches;
}

function extractVersionFromUrl(url, techName) {
  const patterns = [
    /@([\d]+\.[\d]+\.[\d]+)/,
    /[/-]([\d]+\.[\d]+\.[\d]+)/,
    /[/-]([\d]+\.[\d]+)/,
  ];

  for (const p of patterns) {
    const m = url.match(p);
    if (m) return m[1];
  }
  return null;
}
