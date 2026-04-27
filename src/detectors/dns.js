import dns from 'dns/promises';
import { calculateConfidence } from '../crawler/analyzer.js';

export async function detect(pageData, fingerprints) {
  const matches = [];
  const domain = extractDomain(pageData.url || '');

  if (!domain) return matches;

  let mxRecords = [];
  let nsRecords = [];
  let cnames = [];

  try {
    [mxRecords, nsRecords] = await Promise.all([
      dns.resolveMx(domain).catch(() => []),
      dns.resolveNs(domain).catch(() => []),
    ]);
  } catch (e) {}

  try {
    cnames = await dns.resolveCname(`www.${domain}`).catch(() => []);
  } catch (e) {}

  for (const [techName, tech] of Object.entries(fingerprints)) {
    if (!tech.dns) continue;
    const { ns: nsPatterns = [], mx: mxPatterns = [], cname: cnamePatterns = [] } = tech.dns;

    const evidence = [];

    for (const pattern of nsPatterns) {
      try {
        const regex = new RegExp(pattern, 'i');
        for (const ns of nsRecords) {
          if (regex.test(ns)) {
            evidence.push({
              source: 'dns',
              key: 'NS',
              value: ns,
            });
            break;
          }
        }
      } catch (e) {}
    }

    for (const pattern of mxPatterns) {
      try {
        const regex = new RegExp(pattern, 'i');
        for (const mx of mxRecords) {
          const exchange = mx.exchange || '';
          if (regex.test(exchange)) {
            evidence.push({
              source: 'dns',
              key: 'MX',
              value: exchange,
            });
            break;
          }
        }
      } catch (e) {}
    }

    for (const pattern of cnamePatterns) {
      try {
        const regex = new RegExp(pattern, 'i');
        for (const cname of cnames) {
          if (regex.test(cname)) {
            evidence.push({
              source: 'dns',
              key: 'CNAME',
              value: cname,
            });
            break;
          }
        }
      } catch (e) {}
    }

    if (evidence.length > 0) {
      matches.push({
        name: techName,
        category: tech.category || 'Unknown',
        version: null,
        confidence: calculateConfidence(evidence),
        evidence,
      });
    }
  }

  const nsStr = nsRecords.join(' ').toLowerCase();
  const mxStr = mxRecords.map(r => r.exchange || '').join(' ').toLowerCase();
  const cnameStr = cnames.join(' ').toLowerCase();

  const dnsChecks = [
    { pattern: /cloudflare\.com/i, value: nsStr, source: 'NS', tech: 'Cloudflare', category: 'CDN', key: 'NS' },
    { pattern: /awsdns/i, value: nsStr, source: 'NS', tech: 'AWS Route53', category: 'DNS', key: 'NS' },
    { pattern: /vercel-dns\.com/i, value: nsStr, source: 'NS', tech: 'Vercel', category: 'PaaS', key: 'NS' },
    { pattern: /squarespace\.com/i, value: nsStr, source: 'NS', tech: 'Squarespace', category: 'Website Builder', key: 'NS' },
    { pattern: /netlify/i, value: nsStr, source: 'NS', tech: 'Netlify', category: 'PaaS', key: 'NS' },

    { pattern: /google\.com|googlemail\.com/i, value: mxStr, source: 'MX', tech: 'Google Workspace', category: 'Email', key: 'MX' },
    { pattern: /outlook\.com|protection\.outlook\.com/i, value: mxStr, source: 'MX', tech: 'Microsoft 365', category: 'Email', key: 'MX' },
    { pattern: /mailchimp\.com/i, value: mxStr, source: 'MX', tech: 'Mailchimp', category: 'Email Marketing', key: 'MX' },
    { pattern: /amazonses\.com/i, value: mxStr, source: 'MX', tech: 'Amazon SES', category: 'Email', key: 'MX' },

    { pattern: /wpengine\.com/i, value: cnameStr, source: 'CNAME', tech: 'WP Engine', category: 'Hosting', key: 'CNAME' },
    { pattern: /pantheonsite\.io/i, value: cnameStr, source: 'CNAME', tech: 'Pantheon', category: 'Hosting', key: 'CNAME' },
    { pattern: /netlify\.app/i, value: cnameStr, source: 'CNAME', tech: 'Netlify', category: 'PaaS', key: 'CNAME' },
    { pattern: /vercel\.app|now\.sh/i, value: cnameStr, source: 'CNAME', tech: 'Vercel', category: 'PaaS', key: 'CNAME' },
    { pattern: /cloudfront\.net/i, value: cnameStr, source: 'CNAME', tech: 'AWS CloudFront', category: 'CDN', key: 'CNAME' },
  ];

  for (const check of dnsChecks) {
    if (!check.value) continue;
    try {
      if (check.pattern.test(check.value)) {
        let matchedValue = check.value;
        if (check.source === 'NS') matchedValue = nsRecords.find(ns => check.pattern.test(ns)) || check.value;
        if (check.source === 'MX') matchedValue = mxRecords.map(r => r.exchange).find(mx => check.pattern.test(mx)) || check.value;
        if (check.source === 'CNAME') matchedValue = cnames.find(c => check.pattern.test(c)) || check.value;

        const ev = {
          source: 'dns',
          key: check.key,
          value: String(matchedValue).substring(0, 200),
        };

        const existing = matches.find(r => r.name === check.tech);
        if (existing) {
          const alreadyHas = existing.evidence.some(e => e.key === check.key && e.value === ev.value);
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

function extractDomain(url) {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, '');
  } catch (e) {
    return url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0];
  }
}
