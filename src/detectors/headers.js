import { calculateConfidence } from '../crawler/analyzer.js';

export function detect(pageData, fingerprints) {
  const matches = [];
  const headers = pageData.responseHeaders || {};

  const normalizedHeaders = {};
  for (const [k, v] of Object.entries(headers)) {
    normalizedHeaders[k.toLowerCase()] = String(v);
  }

  for (const [techName, tech] of Object.entries(fingerprints)) {
    if (!tech.headers || Object.keys(tech.headers).length === 0) continue;

    const evidence = [];

    for (const [headerName, pattern] of Object.entries(tech.headers)) {
      const headerValue = normalizedHeaders[headerName.toLowerCase()];
      if (!headerValue) continue;

      try {
        const regex = new RegExp(pattern, 'i');
        if (regex.test(headerValue)) {
          evidence.push({
            source: 'header',
            key: headerName,
            value: headerValue.substring(0, 200),
          });
        }
      } catch (e) {
      }
    }

    if (evidence.length > 0) {
      matches.push({
        name: techName,
        category: tech.category || 'Unknown',
        version: extractVersionFromHeader(normalizedHeaders, techName),
        confidence: calculateConfidence(evidence),
        evidence,
      });
    }
  }

  const extraChecks = [
    { header: 'x-powered-by', pattern: /PHP\/([\d.]+)/i, tech: 'PHP', category: 'Programming Language' },
    { header: 'x-powered-by', pattern: /ASP\.NET/i, tech: 'ASP.NET', category: 'Web Framework' },
    { header: 'x-powered-by', pattern: /Express/i, tech: 'Node.js', category: 'Web Server' },
    { header: 'server', pattern: /nginx\/([\d.]+)/i, tech: 'Nginx', category: 'Web Server' },
    { header: 'server', pattern: /Apache\/([\d.]+)/i, tech: 'Apache', category: 'Web Server' },
    { header: 'server', pattern: /Microsoft-IIS\/([\d.]+)/i, tech: 'IIS', category: 'Web Server' },
    { header: 'server', pattern: /cloudflare/i, tech: 'Cloudflare', category: 'CDN' },
    { header: 'server', pattern: /LiteSpeed/i, tech: 'LiteSpeed', category: 'Web Server' },
    { header: 'cf-ray', pattern: /.+/, tech: 'Cloudflare', category: 'CDN' },
    { header: 'x-vercel-id', pattern: /.+/, tech: 'Vercel', category: 'PaaS' },
    { header: 'x-amz-cf-id', pattern: /.+/, tech: 'AWS CloudFront', category: 'CDN' },
    { header: 'x-shopify-stage', pattern: /.+/, tech: 'Shopify', category: 'E-commerce' },
    { header: 'x-wix-request-id', pattern: /.+/, tech: 'Wix', category: 'Website Builder' },
    { header: 'x-drupal-cache', pattern: /.+/, tech: 'Drupal', category: 'CMS' },
    { header: 'x-wp-total', pattern: /.+/, tech: 'WordPress', category: 'CMS' },
    { header: 'x-nf-request-id', pattern: /.+/, tech: 'Netlify', category: 'PaaS' },
    { header: 'x-azure-ref', pattern: /.+/, tech: 'Azure', category: 'Cloud' },
  ];

  for (const check of extraChecks) {
    const headerValue = normalizedHeaders[check.header];
    if (!headerValue) continue;

    const m = headerValue.match(check.pattern);
    if (m) {
      const existing = matches.find(r => r.name === check.tech);
      const ev = {
        source: 'header',
        key: check.header,
        value: headerValue.substring(0, 200),
      };

      if (existing) {
        existing.evidence.push(ev);
        existing.confidence = calculateConfidence(existing.evidence, existing.version);
      } else {
        const version = m[1] || null;
        matches.push({
          name: check.tech,
          category: check.category,
          version,
          confidence: calculateConfidence([ev], version),
          evidence: [ev],
        });
      }
    }
  }

  return matches;
}

function extractVersionFromHeader(headers, techName) {
  const powered = headers['x-powered-by'] || '';
  const server = headers['server'] || '';

  switch (techName) {
    case 'PHP': {
      const m = powered.match(/PHP\/([\d.]+)/i);
      return m ? m[1] : null;
    }
    case 'Nginx': {
      const m = server.match(/nginx\/([\d.]+)/i);
      return m ? m[1] : null;
    }
    case 'Apache': {
      const m = server.match(/Apache\/([\d.]+)/i);
      return m ? m[1] : null;
    }
    case 'IIS': {
      const m = server.match(/Microsoft-IIS\/([\d.]+)/i);
      return m ? m[1] : null;
    }
    default:
      return null;
  }
}
