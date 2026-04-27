import { calculateConfidence } from '../crawler/analyzer.js';

export function detect(pageData, fingerprints) {
  const matches = [];
  const html = pageData.htmlSource || '';

  if (!html) return matches;

  for (const [techName, tech] of Object.entries(fingerprints)) {
    if (!tech.html || tech.html.length === 0) continue;

    const evidence = [];
    let version = null;

    for (const pattern of tech.html) {
      try {
        const regex = new RegExp(pattern, 'i');
        const match = html.match(regex);
        if (match) {
          const extractedVersion = extractVersion(match);
          if (extractedVersion && !version) {
            version = extractedVersion;
          }

          evidence.push({
            source: 'html',
            key: pattern.substring(0, 80),
            value: (match[0] || '').substring(0, 200),
          });
        }
      } catch (e) {

      }
    }

    if (evidence.length > 0) {
      matches.push({
        name: techName,
        category: tech.category || 'Unknown',
        version,
        confidence: calculateConfidence(evidence, version),
        evidence,
      });
    }
  }


  const extraChecks = [
    {
      pattern: /<meta[^>]+name=["']generator["'][^>]+content=["']WordPress\s*([\d.]*)/i,
      tech: 'WordPress',
      category: 'CMS',
      source: 'meta_tag',
      key: 'meta[name=generator]',
    },
    {
      pattern: /<meta[^>]+name=["']generator["'][^>]+content=["']Drupal\s*([\d.]*)/i,
      tech: 'Drupal',
      category: 'CMS',
      source: 'meta_tag',
      key: 'meta[name=generator]',
    },
    {
      pattern: /<meta[^>]+name=["']generator["'][^>]+content=["']Joomla!\s*([\d.]*)/i,
      tech: 'Joomla',
      category: 'CMS',
      source: 'meta_tag',
      key: 'meta[name=generator]',
    },
    {
      pattern: /<!-- This is Squarespace -->/i,
      tech: 'Squarespace',
      category: 'Website Builder',
      source: 'html',
      key: 'html comment',
    },
    {
      pattern: /data-reactroot|data-reactid|__reactFiber|__reactProps/i,
      tech: 'React',
      category: 'JavaScript Framework',
      source: 'html',
      key: 'react data attributes',
    },
    {
      pattern: /id=["']__next["']/i,
      tech: 'Next.js',
      category: 'JavaScript Framework',
      source: 'html',
      key: 'id=__next',
    },
    {
      pattern: /id=["']__nuxt["']/i,
      tech: 'Nuxt.js',
      category: 'JavaScript Framework',
      source: 'html',
      key: 'id=__nuxt',
    },
    {
      pattern: /<link[^>]+rel=["']https:\/\/api\.w\.org\//i,
      tech: 'WordPress',
      category: 'CMS',
      source: 'html',
      key: 'link[rel=api.w.org]',
    },
    {
      pattern: /ng-version=["'][\d.]+["']/i,
      tech: 'Angular',
      category: 'JavaScript Framework',
      source: 'html',
      key: 'ng-version attribute',
    },
    {
      pattern: /data-wf-page/i,
      tech: 'Webflow',
      category: 'Website Builder',
      source: 'html',
      key: 'data-wf-page',
    },
  ];

  for (const check of extraChecks) {
    try {
      const m = html.match(check.pattern);
      if (m) {
        const version = m[1] || null;
        const ev = {
          source: check.source || 'html',
          key: check.key,
          value: (m[0] || '').substring(0, 200),
        };

        const existing = matches.find(r => r.name === check.tech);
        if (existing) {
          existing.evidence.push(ev);
          if (!existing.version && version) existing.version = version;
          existing.confidence = calculateConfidence(existing.evidence, existing.version);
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
    } catch (e) {}
  }

  const metaTags = pageData.metaTags || {};
  const generator = metaTags['generator'] || '';
  if (generator) {
    const genEv = { source: 'meta_tag', key: 'meta[name=generator]', value: generator.substring(0, 200) };
    const techFromGen = detectFromGenerator(generator);
    if (techFromGen) {
      const existing = matches.find(r => r.name === techFromGen.name);
      if (existing) {
        existing.evidence.push(genEv);
        if (!existing.version && techFromGen.version) existing.version = techFromGen.version;
        existing.confidence = calculateConfidence(existing.evidence, existing.version);
      } else {
        matches.push({
          name: techFromGen.name,
          category: techFromGen.category,
          version: techFromGen.version,
          confidence: calculateConfidence([genEv], techFromGen.version),
          evidence: [genEv],
        });
      }
    }
  }

  return matches;
}

function extractVersion(match) {
  for (let i = 1; i <= 3; i++) {
    if (match[i] && /[\d.]+/.test(match[i])) {
      return match[i].trim();
    }
  }
  return null;
}

function detectFromGenerator(generatorContent) {
  const gen = generatorContent.toLowerCase();
  if (gen.includes('wordpress')) {
    const m = generatorContent.match(/WordPress ([\d.]+)/i);
    return { name: 'WordPress', category: 'CMS', version: m ? m[1] : null };
  }
  if (gen.includes('drupal')) {
    const m = generatorContent.match(/Drupal ([\d.]+)/i);
    return { name: 'Drupal', category: 'CMS', version: m ? m[1] : null };
  }
  if (gen.includes('joomla')) {
    const m = generatorContent.match(/Joomla! ([\d.]+)/i);
    return { name: 'Joomla', category: 'CMS', version: m ? m[1] : null };
  }
  if (gen.includes('ghost')) {
    const m = generatorContent.match(/Ghost ([\d.]+)/i);
    return { name: 'Ghost', category: 'CMS', version: m ? m[1] : null };
  }
  if (gen.includes('wix')) {
    return { name: 'Wix', category: 'Website Builder', version: null };
  }
  return null;
}
