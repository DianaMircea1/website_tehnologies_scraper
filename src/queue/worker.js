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
      sslCertificate: pageData.sslCertificate || 'safe',
    };

    console.log(`[Worker] ${domain} — ${technologies.length} technologies found (${result.crawlDurationMs}ms)`);
    return result;
  } catch (err) {
    console.error(`[Worker] ${domain} — Error: ${err.message}`);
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
