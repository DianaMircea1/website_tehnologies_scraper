import 'dotenv/config';
import { readDomains, addDomainsToQueue } from './src/queue/producer.js';
import { startWorker, getQueue } from './src/queue/worker.js';
import { initCollector } from './src/output/collector.js';
import { writeResults } from './src/output/writer.js';

const INPUT_FILE = process.env.INPUT_FILE;
const POLL_INTERVAL_MS = 5000;
const RESULT_SETTLE_DELAY_MS = 3000;

async function waitForQueueDrain(queue, total, startTime, initialCounts) {
  return new Promise((resolve) => {
    const interval = setInterval(async () => {
      try {
        const [waiting, active, completed, failed] = await Promise.all([
          queue.getWaitingCount(),
          queue.getActiveCount(),
          queue.getCompletedCount(),
          queue.getFailedCount(),
        ]);

        const completedThisRun = Math.max(0, completed - initialCounts.completed);
        const failedThisRun = Math.max(0, failed - initialCounts.failed);
        const done = completedThisRun + failedThisRun;
        const elapsed = Math.round((Date.now() - startTime) / 1000);
        const rate = done > 0 ? (done / elapsed).toFixed(1) : 0;

        console.log(
          `[Progress] ${new Date().toISOString()} | ` +
          `Waiting: ${waiting} | Active: ${active} | ` +
          `Done: ${done}/${total} | Failed: ${failedThisRun} | ` +
          `Elapsed: ${elapsed}s | Rate: ${rate} domains/s`
        );

        if (done >= total && waiting === 0 && active === 0) {
          clearInterval(interval);
          resolve({ completed: completedThisRun, failed: failedThisRun });
        }
      } catch (err) {
        console.error(`[Progress] Poll error: ${err.message}`);
      }
    }, POLL_INTERVAL_MS);
  });
}

async function main() {
  console.log('       Website Technology Scraper          ');
  console.log(`[Main] Starting at ${new Date().toISOString()}`);

  console.log('\n[Main] Step 1: Reading domains from Parquet...');
  let domains;
  try {
    domains = await readDomains(INPUT_FILE);
  } catch (err) {
    console.error(`[Main] Fatal: Could not read input file "${INPUT_FILE}": ${err.message}`);
    console.error('[Main] Make sure domains.parquet exists in the project root.');
    console.error('[Main] Use: node src/utils/inspectParquet.js domains.parquet to inspect your file.');
    process.exit(1);
  }

  console.log(`[Main] Loaded ${domains.length} domains from ${INPUT_FILE}`);

  if (domains.length === 0) {
    console.error('[Main] No domains found in input file. Exiting.');
    process.exit(1);
  }

  console.log('\n[Main] Step 2: Initializing result collector...');
  const collector = initCollector(domains.length);

  console.log('\n[Main] Step 3: Starting workers...');
  const worker = await startWorker();

  console.log('\n[Main] Step 4: Queueing domains...');

  const initialCounts = {
    completed: await getQueue().getCompletedCount(),
    failed: await getQueue().getFailedCount(),
  };

  await addDomainsToQueue(domains);
  console.log('[Main] All jobs queued, waiting for workers...');

  console.log('\n[Main] Step 5: Monitoring progress...');
  const startTime = Date.now();
  const queue = getQueue();

  await waitForQueueDrain(queue, domains.length, startTime, initialCounts);

  console.log('[Main] Waiting for result collection to finalize...');
  await new Promise((resolve) => setTimeout(resolve, RESULT_SETTLE_DELAY_MS));

  await collector.fetchResults();

  const finalResults = collector.getResults();

  console.log('\n[Main] Step 6: Writing results...');
  const { jsonPath, parquetPath, summaryPath, failedReportPath, summary } = await writeResults(finalResults);

  const totalTime = Math.round((Date.now() - startTime) / 1000);
  console.log('                   FINAL SUMMARY                   ');
  console.log(`Total domains:        ${summary.totalDomains}`);
  console.log(`Successful:           ${summary.successful}`);
  console.log(`Failed:               ${summary.failed}`);
  console.log(`Total technologies:   ${summary.totalTechnologies}`);
  console.log(`Unique technologies:  ${summary.uniqueTechnologies}`);
  console.log(`Total time:           ${totalTime}s`);

  console.log('\nOutput files:');
  console.log(`  JSON:    ${jsonPath}`);
  console.log(`  Parquet: ${parquetPath}`);
  console.log(`  Summary: ${summaryPath}`);
  console.log(`  Failed:  ${failedReportPath}`);

  try {
    await worker.close();
    collector.close();
    await queue.close();
  } catch (e) {}

  console.log('[Main] Scraping finished.');
}

process.on('unhandledRejection', (err) => {
  console.error(`[Main] Unhandled rejection: ${err.message}`);
  console.error(err.stack);
});

process.on('uncaughtException', (err) => {
  console.error(`[Main] Uncaught exception: ${err.message}`);
  console.error(err.stack);
  process.exit(1);
});

main();
