# Discovery query benchmark

**This is a query-design check, not a capacity estimate.** It measures one SQL query inside a local container. It says nothing about API latency, network, RDS or real user behaviour.

Reproduce: `bash infrastructure/benchmarks/discovery/run.sh` (about a minute, disposable container).

## Result, 28 December 2026
| Concurrent clients | Queries/s | p50 | p95 | p99 |
|---|---|---|---|---|
| 1 | 88 | 10.2 ms | 18.7 ms | 29.8 ms |
| 8 | 563 | 12.7 ms | 23.6 ms | 34.9 ms |
| 32 | 517 | 47.0 ms | 152.0 ms | 252.7 ms |

- Measured with the query the API really uses (milestone 3.3). The design version gave p95 54.3 ms at 8 clients on the same laptop the same day, so expect runs to differ by a factor of two.
- Run it with nothing else going on. A run next to the test suite was three times slower.
- At 32 clients throughput falls while latency climbs, so the laptop is saturated. Clients run back to back with no pause, which is far harsher than 32 real users.

## Conditions
| | |
|---|---|
| Hardware | Laptop, Intel Core i7-1355U (10 cores, 12 threads), 64 GB RAM, NVMe SSD, Windows 11 |
| Runtime | Docker Desktop; load generator on the same machine, competing for CPU |
| Database | PostgreSQL 18.6, PostGIS 3.6.4, image defaults: `shared_buffers` 128 MB, `work_mem` 4 MB, `random_page_cost` 4; JIT off |
| Data | 100,000 users, 10,000 active sessions, 598,147 swipes, 200,165 matches, 19,991 blocks |
| Distribution | 60% of sessions around 6 hotspots (about 700 m spread), the rest uniform over about 20 × 25 km |
| Radii | 20% at 250 m, 20% at 500 m, 60% at 1 km |
| Query | [query.sql](../../infrastructure/benchmarks/discovery/query.sql), first page, no served cards excluded, random viewer. Each sample includes a small lookup that picks the viewer |
| Duration | 10 seconds per level, one run, after `VACUUM ANALYZE`; cache not deliberately warmed |

## Indexes used
From the execution plan of the earlier design run:

| Step | Index |
|---|---|
| Sessions within radius | `active_sessions_cell_gix` (GiST) |
| Candidate account, profile, preferences | Primary keys |
| Blocks in both directions | `blocks_blocked_idx` |
| Already swiped | `swipes_pkey`, index-only |
| Already matched | Not visible in that plan because the table was empty; check in 3.3 |

## What it does not cover
Concurrent writes, session churn, photo and interest loading, connection pooling, later pages, replicas, or production hardware.

## Before any capacity claim
1. **Milestone 3.3:** repeat with the final query. Done; the plan with matches loaded is reviewed in 7.2.
2. **Phase 3 exit:** API-level test on staging with production-sized RDS, realistic pauses, and writes mixed in.
3. **Phase 7:** full journey (deck, swipe, chat) at the expected peak plus a safety margin.

Likely first improvement if needed: copy gender and age into `active_sessions` to avoid three joins per candidate.
