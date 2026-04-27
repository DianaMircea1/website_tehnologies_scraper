import axios from 'axios';
import { calculateConfidence } from '../crawler/analyzer.js';

export async function detect(pageData, fingerprints) {
  const matches = [];
  const baseUrl = extractBaseUrl(pageData.finalUrl || pageData.url || '');

  if (!baseUrl) return matches;

  let robotsTxt = '';
  let sitemapContent = '';

  try {
    const response = await axios.get(`${baseUrl}/robots.txt`, {
      timeout: 5000,
      maxRedirects: 3,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TechScraper/1.0)' },
      validateStatus: (status) => status < 500,
    });
    if (response.status === 200 && typeof response.data === 'string') {
      robotsTxt = response.data;
    }
  } catch (e) {}

  const sitemapUrls = extractSitemapUrls(robotsTxt, baseUrl);
  if (sitemapUrls.length > 0) {
    try {
      const response = await axios.get(sitemapUrls[0], {
        timeout: 5000,
        maxRedirects: 2,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TechScraper/1.0)' },
        validateStatus: (status) => status < 500,
      });
      if (response.status === 200) {
        sitemapContent = typeof response.data === 'string' ? response.data : '';
      }
    } catch (e) {}
  }

  if (!robotsTxt && !sitemapContent) return matches;

  const combined = `${robotsTxt}\n${sitemapContent}`;

  const robotsChecks = [
    {
      pattern: /Disallow:\s*\/wp-admin|Disallow:\s*\/wp-content/i,
      tech: 'WordPress',
      category: 'CMS',
      key: 'robots.txt Disallow /wp-admin',
    },
    {
      pattern: /Sitemap:.*wp-sitemap/i,
      tech: 'WordPress',
      category: 'CMS',
      key: 'robots.txt Sitemap wp-sitemap',
    },
    {
      pattern: /Disallow:\s*\/administrator/i,
      tech: 'Joomla',
      category: 'CMS',
      key: 'robots.txt Disallow /administrator',
    },
    {
      pattern: /User-agent:\s*Squarespace-Router/i,
      tech: 'Squarespace',
      category: 'Website Builder',
      key: 'robots.txt Squarespace-Router',
    },
    {
      pattern: /Disallow:\s*\/wp-json/i,
      tech: 'WordPress',
      category: 'CMS',
      key: 'robots.txt Disallow /wp-json',
    },
    {
      pattern: /drupal/i,
      tech: 'Drupal',
      category: 'CMS',
      key: 'robots.txt drupal mention',
    },
    {
      pattern: /shopify/i,
      tech: 'Shopify',
      category: 'E-commerce',
      key: 'robots.txt shopify mention',
    },
    {
      pattern: /\/_nuxt\//i,
      tech: 'Nuxt.js',
      category: 'JavaScript Framework',
      key: 'robots.txt /_nuxt/ path',
    },
    {
      pattern: /\/_next\//i,
      tech: 'Next.js',
      category: 'JavaScript Framework',
      key: 'robots.txt /_next/ path',
    },
    {
      pattern: /webflow/i,
      tech: 'Webflow',
      category: 'Website Builder',
      key: 'robots.txt webflow mention',
    },
  ];

  for (const check of robotsChecks) {
    try {
      const m = robotsTxt.match(check.pattern);
      if (m) {
        const ev = {
          source: 'robots',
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

  if (sitemapContent) {
    const sitemapChecks = [
      { pattern: /wp-sitemap|wordpress/i, tech: 'WordPress', category: 'CMS', key: 'sitemap.xml WordPress' },
      { pattern: /shopify/i, tech: 'Shopify', category: 'E-commerce', key: 'sitemap.xml Shopify' },
      { pattern: /squarespace/i, tech: 'Squarespace', category: 'Website Builder', key: 'sitemap.xml Squarespace' },
    ];

    for (const check of sitemapChecks) {
      try {
        const m = sitemapContent.match(check.pattern);
        if (m) {
          const ev = {
            source: 'robots',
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
  }

  return matches;
}

function extractBaseUrl(url) {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`;
  } catch (e) {
    if (url.startsWith('http')) {
      const parts = url.split('/');
      return parts.slice(0, 3).join('/');
    }
    return null;
  }
}

function extractSitemapUrls(robotsTxt, baseUrl) {
  const urls = [];
  const sitemapLines = robotsTxt.match(/^Sitemap:\s*(.+)$/gim) || [];

  for (const line of sitemapLines) {
    const url = line.replace(/^Sitemap:\s*/i, '').trim();
    if (url.startsWith('http')) urls.push(url);
  }

  if (urls.length === 0 && baseUrl) {
    urls.push(`${baseUrl}/sitemap.xml`);
  }

  return urls;
}
