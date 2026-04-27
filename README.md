# Website Tech Scraper - Debate Topics

## 1) Main issues in the current implementation and how to tackle them

1. Result collection is not run-scoped and does a full queue history scan.

- Current behavior: collector reads all `completed` and `failed` jobs from BullMQ, then keeps latest result per domain.
- Risk: summaries can include domains from previous runs; performance degrades as queue history grows.
- Fix:
  - Tag every job with `runId` and collect only jobs from current run.
  - Set sane retention (`removeOnComplete` / `removeOnFail` with limits or TTL).
  - Store results incrementally (append-only sink) instead of rebuilding from queue history.

2. Memory-heavy output path.

- Current behavior: all results are held in memory, then written at the end.
- Risk: high memory pressure for large batches; one crash can lose all in-memory aggregation.
- Fix:
  - Stream each finished result directly to durable storage (Parquet batches/object storage/DB).
  - Build summary with incremental counters instead of full in-memory arrays.

3. Throughput is limited by per-domain delays and expensive detector flow.

- Current behavior:
  - Random delay (1-2s) per domain in worker.
  - DNS + robots/sitemap network calls per domain.
  - Detector loop loads many regex checks for each technology.
- Risk: low domains/sec and higher cost at scale.
- Fix:
  - Make politeness delay configurable by domain reputation/segment, not globally fixed.
  - Add short-circuiting: if strong evidence is already found, skip lower-signal checks.
  - Cache DNS/robots responses for retries and repeated domains.

4. Detection quality can drift over time.

- Current behavior: mostly regex/signature based fingerprints.
- Risk: modern stacks hide signals, bundle scripts, or change CDN patterns often.
- Fix:
  - Add confidence calibration per detector source using a labeled validation set.
  - Track false positives/negatives and update fingerprint rules continuously.

## 2) How to scale to millions of domains in 1-2 months

Pragmatic target: treat this as a distributed crawl platform, not a single-run script.

1. Architecture split (week 1-2)

- Split into 3 services:
  - Scheduler/ingestion (domain batches, dedupe, prioritization).
  - Crawl workers (Playwright fetch + lightweight extraction).
  - Detection workers (rule matching on extracted artifacts).
- Keep raw crawl artifacts minimal and normalized (headers, HTML hash + sampled HTML, script URLs, meta, cookies, DNS snapshot).

2. Horizontal execution (week 2-4)

- Run many worker replicas in containers.
- Shard queues by domain hash/TLD to spread hot spots.
- Use autoscaling based on queue lag and worker saturation.
- Use browser pooling (N contexts per browser, controlled recycle policy) to reduce launch overhead.

3. Storage and data flow (week 3-5)

- Stop collecting all results in memory.
- Write results as partitioned Parquet (date/run shard) or stream to Kafka + sink.
- Maintain run metadata table (runId, start/end, success/fail counts, SLA metrics).

4. Reliability and SLA controls (week 4-6)

- Retries with reason-aware policies (DNS failures vs TLS vs timeout).
- Circuit breakers per ASN/domain group when error spikes appear.
- Idempotency keys and dedupe to avoid duplicate expensive crawls.

5. Performance guardrails (continuous)

- Define crawl budgets:
  - max requests/domain,
  - max bytes/domain,
  - timeout tiers by domain class.
- Add observability dashboards: domains/sec, p95 latency, failure taxonomy, detector hit-rate.

With this plan, millions of domains in 1-2 months is feasible if we optimize for throughput first (crawl), then quality (detection calibration) in parallel.

## 3) How to discover new technologies in the future

1. Build an "unknown signal" pipeline.

- Persist unmatched but high-frequency signals:
  - script hostnames/paths,
  - response headers,
  - cookie names,
  - meta generator values,
  - global JS keys.
- Rank by frequency growth and co-occurrence patterns.

2. Semi-automated rule mining.

- Cluster unknown script domains and URL patterns.
- Suggest candidate fingerprints automatically (regex templates + confidence proposal).
- Keep human review before promoting rules to production.

3. Continuous benchmark set.

- Maintain a labeled dataset of known domains/tech stacks.
- Every fingerprint update must pass regression checks (precision/recall by category).

4. Multi-source enrichment.

- Compare with external intelligence sources (public tech directories, CT logs, DNS/provider patterns, framework-specific markers).
- Use disagreement analysis: where our detector differs from trusted sources, inspect and improve.

5. Feedback loop from failures.

- Analyze "no tech found" and low-confidence domains weekly.
- Replay sampled pages with deeper instrumentation (network logs, DOM snapshots) to extract new signatures.

In short: keep signature detection, but evolve it with telemetry, ranking, and validation so new technologies are discovered continuously, not only through manual updates.
