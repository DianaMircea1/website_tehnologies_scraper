import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';
import { DuckDBInstance } from '@duckdb/node-api';
import 'dotenv/config';

const OUTPUT_DIR = process.env.OUTPUT_DIR;

export async function writeResults(results) {
  if (!existsSync(OUTPUT_DIR)) mkdirSync(OUTPUT_DIR, { recursive: true });

  const jsonPath = join(OUTPUT_DIR, 'results.json');
  writeFileSync(jsonPath, JSON.stringify(results, null, 2), 'utf-8');
  console.log(`[Writer] Wrote ${results.length} results to ${jsonPath}`);

  const summary = buildSummary(results);
  const summaryPath = join(OUTPUT_DIR, 'summary.json');
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf-8');
  console.log(`[Writer] Wrote summary to ${summaryPath}`);

  const failedReport = buildFailedReport(results);
  const failedReportPath = join(OUTPUT_DIR, 'failed_report.json');
  writeFileSync(failedReportPath, JSON.stringify(failedReport, null, 2), 'utf-8');
  console.log(`[Writer] Wrote failed report to ${failedReportPath}`);

  const parquetPath = join(OUTPUT_DIR, 'results.parquet');
  await writeParquet(results, jsonPath, parquetPath);

  return { jsonPath, parquetPath, summaryPath, failedReportPath, summary };
}

async function writeParquet(results, jsonPath, parquetPath) {
  try {
    const flat = results.map(toFlatResultRow);

    const flatPath = jsonPath.replace(/\.json$/, '_flat.json');
    writeFileSync(flatPath, JSON.stringify(flat), 'utf-8');

    const instance = await DuckDBInstance.create(':memory:');
    const conn = await instance.connect();
    try {
      await conn.run(`COPY (SELECT * FROM read_json_auto('${flatPath}')) TO '${parquetPath}' (FORMAT PARQUET)`);
      console.log(`[Writer] Wrote Parquet to ${parquetPath}`);
    } finally {
      conn.disconnectSync();
      instance.closeSync();
    }
  } catch (err) {
    console.error(`[Writer] Parquet write failed (JSON still available): ${err.message}`);
  }
}

function toFlatResultRow(result) {
  return {
    domain: result.domain || '',
    url: result.url || '',
    finalUrl: result.finalUrl || '',
    crawledAt: result.crawledAt || '',
    sslCertificate: result.sslCertificate || 'safe',
    statusCode: result.statusCode ?? null,
    crawlDurationMs: result.crawlDurationMs ?? null,
    technologiesCount: result.technologiesCount || 0,
    technologies: JSON.stringify(result.technologies || []),
    error: result.error || null,
    errorCode: result.errorCode || null,
    errorStage: result.errorStage || null,
    remediation: result.remediation || null,
    attemptedUrls: JSON.stringify(result.attemptedUrls || []),
  };
}

function buildSummary(results) {
  const successful = results.filter((result) => !result.error).length;
  const failed = results.length - successful;
  const techCounts = countTechnologies(results);
  const topTechnologies = Object.entries(techCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([name, count]) => ({ name, count }));

  return {
    generatedAt: new Date().toISOString(),
    totalDomains: results.length,
    successful,
    failed,
    totalTechnologies: Object.values(techCounts).reduce((a, b) => a + b, 0),
    uniqueTechnologies: Object.keys(techCounts).length,
    topTechnologies,
    categoryBreakdown: buildCategoryBreakdown(results),
  };
}

function buildFailedReport(results) {
  const failures = results
    .filter((result) => Boolean(result.error))
    .map((result) => ({
      domain: result.domain || '',
      url: result.url || '',
      finalUrl: result.finalUrl || '',
      statusCode: result.statusCode ?? null,
      crawledAt: result.crawledAt || null,
      sslCertificate: result.sslCertificate || 'safe',
      reason: String(result.error),
      technicalCode: result.errorCode || null,
      stage: result.errorStage || null,
      attemptedUrls: result.attemptedUrls || [],
      remediation: result.remediation || 'Retry with debug logs to identify the exact navigation failure.',
    }));

  const reasonCounts = {};
  for (const item of failures) {
    reasonCounts[item.reason] = (reasonCounts[item.reason] || 0) + 1;
  }

  const groupedReasons = Object.entries(reasonCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([reason, count]) => ({ reason, count }));

  const codeCounts = {};
  for (const item of failures) {
    const key = item.technicalCode || 'UNKNOWN';
    codeCounts[key] = (codeCounts[key] || 0) + 1;
  }

  const groupedTechnicalCodes = Object.entries(codeCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([technicalCode, count]) => ({ technicalCode, count }));

  return {
    generatedAt: new Date().toISOString(),
    totalFailed: failures.length,
    groupedReasons,
    groupedTechnicalCodes,
    failures,
  };
}

function buildCategoryBreakdown(results) {
  const cats = {};
  for (const result of results) {
    for (const technology of (result.technologies || [])) {
      const category = technology.category || 'Unknown';
      cats[category] = cats[category] || {};
      cats[category][technology.name] = (cats[category][technology.name] || 0) + 1;
    }
  }
  return Object.fromEntries(
    Object.entries(cats).sort((a, b) =>
      sumCounts(b[1]) - sumCounts(a[1])
    )
  );
}

function countTechnologies(results) {
  const counts = {};

  for (const result of results) {
    for (const technology of (result.technologies || [])) {
      counts[technology.name] = (counts[technology.name] || 0) + 1;
    }
  }

  return counts;
}

function sumCounts(group) {
  return Object.values(group).reduce((total, count) => total + count, 0);
}
