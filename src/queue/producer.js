import { Queue } from 'bullmq';
import { DuckDBInstance } from '@duckdb/node-api';
import 'dotenv/config';
import connection from './connection.js';

const INPUT_FILE = process.env.INPUT_FILE;
const QUEUE_NAME = 'domain-scraper';

function pickDomainColumn(schemaRows) {
  const preferredNames = ['domain', 'url', 'hostname', 'website', 'host', 'site'];
  const columns = schemaRows.map((row) => String(row.column_name || '').toLowerCase());

  for (const candidate of preferredNames) {
    const index = columns.indexOf(candidate);
    if (index !== -1) {
      return schemaRows[index].column_name;
    }
  }

  return schemaRows[0]?.column_name || null;
}

export async function readDomains(filePath = INPUT_FILE) {
  const instance = await DuckDBInstance.create(':memory:');
  const conn = await instance.connect();

  try {
    const schemaResult = await conn.run(
      `DESCRIBE SELECT * FROM read_parquet('${filePath}') LIMIT 0`
    );
    const schemaRows = await schemaResult.getRowObjects();

    const domainCol = pickDomainColumn(schemaRows);
    if (!domainCol) {
      throw new Error('Could not determine a domain column in the input parquet file');
    }

    console.log(`[Producer] Using domain column "${domainCol}" from ${filePath}`);

    const dataResult = await conn.run(
      `SELECT CAST("${domainCol}" AS VARCHAR) as domain FROM read_parquet('${filePath}') WHERE "${domainCol}" IS NOT NULL`
    );
    const dataRows = await dataResult.getRows();

    const domains = [];
    for (const row of dataRows) {
      const normalized = normalizeDomain(String(row[0] ?? ''));
      if (normalized) domains.push(normalized);
    }
    return domains;
  } finally {
    conn.disconnectSync();
    instance.closeSync();
  }
}

function normalizeDomain(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .split('/')[0]
    .split(':')[0]
    .split('?')[0]
    .toLowerCase();

  if (!cleaned || cleaned.length < 3 || !cleaned.includes('.')) {
    return null;
  }

  return cleaned;
}

export async function addDomainsToQueue(domains) {
  const queue = new Queue(QUEUE_NAME, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: false,
      removeOnFail: false,
    },
  });

  console.log(`[Producer] Adding ${domains.length} domains to queue...`);
  const batchSize = 100;
  for (let i = 0; i < domains.length; i += batchSize) {
    const batch = domains.slice(i, i + batchSize);
    const jobs = batch.map(domain => ({
      name: domain,
      data: { domain, url: `https://${domain}` },
      opts: { timeout: 30000 },
    }));
    await queue.addBulk(jobs);
    if (i + batchSize >= domains.length || (i + batchSize) % 500 === 0) {
      console.log(`[Producer] Queued ${Math.min(i + batchSize, domains.length)}/${domains.length}`);
    }
  }
  console.log(`[Producer] All ${domains.length} jobs added`);
  await queue.close();
  return domains.length;
}

if (process.argv[1]?.endsWith('producer.js')) {
  try {
    const domains = await readDomains();
    console.log(`[Producer] Loaded ${domains.length} domains from ${INPUT_FILE}`);
    await addDomainsToQueue(domains);
    process.exit(0);
  } catch (err) {
    console.error(`[Producer] Fatal: ${err.message}`);
    process.exit(1);
  }
}
