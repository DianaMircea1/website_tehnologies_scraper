import { calculateConfidence } from '../crawler/analyzer.js';

export function detect(pageData, fingerprints) {
  const matches = [];
  const cssClasses = pageData.cssClasses || [];

  if (cssClasses.length === 0) return matches;

  const classSet = new Set(cssClasses);
  const classString = cssClasses.join(' ');

  for (const [techName, tech] of Object.entries(fingerprints)) {
    if (!tech.css || tech.css.length === 0) continue;

    const evidence = [];

    for (const pattern of tech.css) {
      try {
        const regex = new RegExp(pattern, 'i');
        for (const cls of cssClasses) {
          if (regex.test(cls)) {
            evidence.push({
              source: 'css_class',
              key: pattern,
              value: cls,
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

  const cssChecks = [
    {
      patterns: [/^wp-block-/, /^wp-site-blocks$/, /^wp-/, /^entry-content$/, /^site-header$/],
      minMatches: 2,
      tech: 'WordPress',
      category: 'CMS',
    },
    {
      patterns: [/^elementor-/, /^elementor-widget-/, /^elementor-section$/],
      minMatches: 1,
      tech: 'Elementor',
      category: 'WordPress Plugin',
    },
    {
      patterns: [/^et_pb_/, /^et_pb_section$/, /^et_pb_row$/],
      minMatches: 1,
      tech: 'Divi Builder',
      category: 'WordPress Plugin',
    },
    {
      patterns: [/^col-(?:xs|sm|md|lg|xl|xxl)-?\d+$/, /^container$/, /^container-fluid$/, /^navbar/, /^btn-/],
      minMatches: 2,
      tech: 'Bootstrap',
      category: 'CSS Framework',
    },
    {
      patterns: [
        /^(?:p|m|px|py|mx|my|pt|pb|pl|pr|mt|mb|ml|mr)-\d+$/,
        /^text-(?:sm|base|lg|xl|2xl|3xl)$/,
        /^(?:bg|text|border)-(?:gray|blue|red|green|yellow|purple|pink|indigo)-\d+$/,
        /^flex$|^grid$|^block$|^inline-flex$/,
        /^font-(?:bold|semibold|medium|normal|light)$/,
        /^rounded(?:-\w+)?$/,
        /^shadow(?:-\w+)?$/,
        /^w-\d+|^h-\d+/,
      ],
      minMatches: 3,
      tech: 'Tailwind CSS',
      category: 'CSS Framework',
    },
    {
      patterns: [/^sqs-/, /^sqsPageSection$/, /^sqs-block-/],
      minMatches: 1,
      tech: 'Squarespace',
      category: 'Website Builder',
    },
    {
      patterns: [/^w-nav/, /^w-container$/, /^w-section$/, /^w-layout-/],
      minMatches: 1,
      tech: 'Webflow',
      category: 'Website Builder',
    },
    {
      patterns: [/^drupal-/, /^node-type-/, /^view-dom-id-/],
      minMatches: 1,
      tech: 'Drupal',
      category: 'CMS',
    },
    {
      patterns: [/^waves-effect$/, /^waves-light$/, /^collection-item$/],
      minMatches: 1,
      tech: 'Materialize',
      category: 'CSS Framework',
    },
  ];

  for (const check of cssChecks) {
    const matchedClasses = [];

    for (const pattern of check.patterns) {
      for (const cls of cssClasses) {
        if (pattern.test(cls)) {
          matchedClasses.push({ pattern: pattern.toString(), cls });
          break;
        }
      }
    }

    if (matchedClasses.length >= (check.minMatches || 1)) {
      const evidence = matchedClasses.slice(0, 3).map(({ pattern, cls }) => ({
        source: 'css_class',
        key: pattern,
        value: cls,
      }));

      const existing = matches.find(r => r.name === check.tech);
      if (existing) {
        for (const ev of evidence) {
          const alreadyHas = existing.evidence.some(e => e.value === ev.value);
          if (!alreadyHas) existing.evidence.push(ev);
        }
        existing.confidence = calculateConfidence(existing.evidence, existing.version);
      } else {
        matches.push({
          name: check.tech,
          category: check.category,
          version: null,
          confidence: calculateConfidence(evidence),
          evidence,
        });
      }
    }
  }

  return matches;
}
