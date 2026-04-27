import { loadFingerprints } from '../fingerprints/loader.js';
import { detectors } from './types.js';

export async function analyzePageData(pageData) {
  const analysisStart = Date.now();
  console.log(`[Analyzer] Detection started at ${new Date(analysisStart).toISOString()}`);

  const fingerprints = loadFingerprints();
  const allMatches = new Map();

  for (const { name: detectorName, fn } of detectors) {
    try {
      const matches = await Promise.resolve(fn(pageData, fingerprints)) || [];

      for (const match of matches) {
        if (!match || !match.name) continue;

        const existing = allMatches.get(match.name);
        if (existing) {
          existing.evidence.push(...match.evidence);
          existing.confidence = calculateConfidence(existing.evidence, existing.version || match.version);
          if (!existing.version && match.version) {
            existing.version = match.version;
          }
        } else {
          allMatches.set(match.name, { ...match });
        }
      }
    } catch (err) {
      console.error(`[Analyzer] Detector "${detectorName}" failed: ${err.message}`);
    }
  }

  const result = Array.from(allMatches.values())
    .sort((a, b) => b.confidence - a.confidence);

  const analysisEnd = Date.now();
  const totalDurationMs = analysisEnd - analysisStart;
  console.log(
    `[Analyzer] Detection finished in ${totalDurationMs}ms (${(totalDurationMs / 1000).toFixed(2)}s)`
  );

  return result;
}

export function calculateConfidence(evidence, version = null) {
  const sources = new Set(evidence.map(e => e.source));
  let confidence;

  if (sources.size >= 3) {
    confidence = 95;
  } else if (sources.size === 2) {
    confidence = 80;
  } else {
    confidence = 60;
  }

  if (version) confidence += 5;
  return Math.min(100, confidence);
}
