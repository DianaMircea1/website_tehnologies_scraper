import { Queue } from 'bullmq';
import connection from '../queue/connection.js';

const QUEUE_NAME = 'domain-scraper';

let results = [];
let totalExpected = 0;
let _onAllDone = null;
let queue = null;

function extractDomainFromJob(job) {
  return job.data?.domain || String(job.id || '').replace('domain:', '');
}

function buildFailedResult(job, finishedAt) {
  const domain = extractDomainFromJob(job);
  const url = job.data?.url || `https://${domain}`;

  return {
    domain,
    url,
    finalUrl: url,
    crawledAt: new Date(finishedAt || Date.now()).toISOString(),
    statusCode: null,
    crawlDurationMs: null,
    technologiesCount: 0,
    technologies: [],
    error: job.failedReason || 'failed',
    errorCode: 'QUEUE_JOB_FAILED',
    errorStage: 'queue',
    attemptedUrls: [url],
    remediation: 'Inspect worker logs for this job and retry the domain. Consider increasing timeout/backoff.',
    sslCertificate: /CERT|SSL|TLS/i.test(String(job.failedReason || '')) ? 'unsafe' : 'safe',
  };
}

export function initCollector(totalDomains) {
  totalExpected = totalDomains;
  results = [];

  queue = new Queue(QUEUE_NAME, { connection });

  console.log(`[Collector] Listening for results (expecting ${totalDomains} domains)...`);

  return {
    getResults: () => results,
    getStats: () => ({ total: totalExpected, completed: results.length, pending: totalExpected - results.length }),
    fetchResults: async () => {
      const completedJobs = await queue.getJobs(['completed']);
      const failedJobs = await queue.getJobs(['failed']);
      const latestByDomain = new Map();

      for (const job of completedJobs) {
        const rv = job.returnvalue;
        let res;
        try {
          res = typeof rv === 'string' ? JSON.parse(rv) : rv;
        } catch {
          continue;
        }
        if (!res?.domain) continue;

        const finishedAt = job.finishedOn || 0;
        const existing = latestByDomain.get(res.domain);
        if (!existing || finishedAt > existing.finishedAt) {
          latestByDomain.set(res.domain, { finishedAt, payload: res });
        }
      }

      for (const job of failedJobs) {
        const domain = extractDomainFromJob(job);
        if (!domain) continue;

        const finishedAt = job.finishedOn || 0;
        const existing = latestByDomain.get(domain);
        if (!existing || finishedAt > existing.finishedAt) {
          latestByDomain.set(domain, { finishedAt, payload: buildFailedResult(job, finishedAt) });
        }
      }

      results = Array.from(latestByDomain.values(), (entry) => entry.payload);
    },
    onAllDone: (cb) => { _onAllDone = cb; },
    close: async () => { if (queue) await queue.close(); },
  };
}

export function getCollectedResults() { return results; }
