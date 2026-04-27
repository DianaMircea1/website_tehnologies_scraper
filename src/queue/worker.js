import { Worker, Queue } from 'bullmq';
import 'dotenv/config';
import connection from './connection.js';
import { crawlPage, initBrowser, closeBrowser } from '../crawler/playwright.js';
import { analyzePageData } from '../crawler/analyzer.js';

const QUEUE_NAME = 'domain-scraper';
const CONCURRENCY = Math.max(
  1,
  Number.parseInt(process.env.WORKER_CONCURRENCY, 10)
);
const PAGE_RESTART_INTERVAL = 50;

let browser = null;

function buildRemediation(code = '', message = '') {
  const c = String(code || '').toUpperCase();
  const m = String(message || '').toUpperCase();

  if (c.includes('NAME_NOT_RESOLVED') || c.includes('ENOTFOUND') || c.includes('EAI_AGAIN')) {
    return 'DNS/domain issue: verify domain spelling and DNS records; retry later for temporary DNS resolution failures.';
  }
  if (c.includes('CERT') || c.includes('SSL') || c.includes('TLS') || m.includes('CERT') || m.includes('SSL') || m.includes('TLS')) {
    return 'HTTPS certificate/TLS issue: fix certificate on target site or allow HTTP fallback; for diagnostics you can run with ignoreHTTPSErrors=true.';
  }
  if (c.includes('TIMEOUT') || c.includes('TIMEDOUT')) {
    return 'Connection timeout: increase PLAYWRIGHT_TIMEOUT, lower concurrency, and retry domain with backoff.';
  }
  if (c.includes('ECONNREFUSED')) {
    return 'Connection refused: site/server may be down or port blocked; retry later and validate that HTTPS endpoint is listening.';
  }
  if (m.includes('BROWSER IS NOT CONNECTED')) {
    return 'Worker/browser instability: restart worker, reduce concurrency, and ensure the browser process is not being killed by the OS.';
  }
  return 'General navigation failure: retry domain, inspect raw error logs, and run one-off debug crawl for this URL.';
}

async function processDomain({ domain, url }) {
  const startTime = Date.now();
  console.log(`[Worker] ${new Date().toISOString()} Processing: ${domain}`);

  const delay = 1000 + Math.random() * 1000;
  await new Promise((resolve) => setTimeout(resolve, delay));

  try {
    const pageData = await crawlPage(url, browser);

    if (!pageData || pageData.__crawlError) {
      const technicalMessage = pageData?.message || 'Failed to load page (navigation error)';
      const technicalCode = pageData?.code || 'NAVIGATION_ERROR';
      return {
        domain,
        url,
        finalUrl: pageData?.finalUrl || url,
        crawledAt: new Date().toISOString(),
        statusCode: null,
        crawlDurationMs: Date.now() - startTime,
        technologiesCount: 0,
        technologies: [],
        error: technicalMessage,
        errorCode: technicalCode,
        errorStage: pageData?.stage || 'navigation',
        attemptedUrls: pageData?.attemptedUrls || [url],
        remediation: buildRemediation(technicalCode, technicalMessage),
        sslCertificate: pageData?.sslCertificate || 'safe',
      };
    }

    const technologies = await analyzePageData(pageData);

    const result = {
      domain,
      url,
      finalUrl: pageData.finalUrl || url,
      crawledAt: new Date().toISOString(),
      statusCode: pageData.statusCode || null,
      crawlDurationMs: Date.now() - startTime,
      technologiesCount: technologies.length,
      technologies,
      error: null,
      errorCode: null,
      errorStage: null,
      attemptedUrls: [url],
      remediation: null,
      sslCertificate: pageData.sslCertificate || 'safe',
    };

    console.log(`[Worker] ✓ ${domain} — ${technologies.length} technologies found (${result.crawlDurationMs}ms)`);
    return result;
  } catch (err) {
    console.error(`[Worker] ✗ ${domain} — Error: ${err.message}`);
    return {
      domain,
      url,
      finalUrl: url,
      crawledAt: new Date().toISOString(),
      statusCode: null,
      crawlDurationMs: Date.now() - startTime,
      technologiesCount: 0,
      technologies: [],
      error: err.message,
      errorCode: 'UNEXPECTED_WORKER_ERROR',
      errorStage: 'worker',
      attemptedUrls: [url],
      remediation: buildRemediation('UNEXPECTED_WORKER_ERROR', err.message),
      sslCertificate: /CERT|SSL|TLS/i.test(String(err.message || '')) ? 'unsafe' : 'safe',
    };
  }
}

export async function startWorker() {
  browser = await initBrowser();
  console.log(`[Worker] Starting with concurrency=${CONCURRENCY}`);

  let pageCount = 0;

  const worker = new Worker(
    QUEUE_NAME,
    async (job) => {
      pageCount++;
      if (pageCount % PAGE_RESTART_INTERVAL === 0) {
        console.log(`[Worker] Restarting browser after ${pageCount} pages...`);
        await closeBrowser(browser);
        browser = await initBrowser();
      }
      return processDomain(job.data);
    },
    {
      connection,
      concurrency: CONCURRENCY,
    }
  );

  worker.on('completed', (job, result) => {
  });

  worker.on('failed', (job, err) => {
    console.error(`[Worker] Job failed for ${job?.data?.domain}: ${err.message}`);
  });

  worker.on('error', (err) => {
    console.error(`[Worker] Worker error: ${err.message}`);
  });

  const shutdown = async () => {
    console.log('[Worker] Shutting down...');
    try {
      await worker.close();
      await closeBrowser(browser);
    } finally {
      process.exit(0);
    }
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  return worker;
}

export function getQueue() {
  return new Queue(QUEUE_NAME, { connection });
}

if (process.argv[1].endsWith('worker.js')) {
  await startWorker();
  console.log('[Worker] Worker started, waiting for jobs...');
}
