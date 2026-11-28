# Workout performance measurements

Run the synthetic benchmark from the repository root with Node 24+:

```sh
node --import tsx scripts/workout-performance.ts
```

JSON output includes environment/source fingerprints, raw samples, nearest-rank p50/p95, counts, UTF-8 bytes and budget results. Node defaults are five warmups/30 samples; browser defaults are one warmup/five samples. `--fixture small|typical|stress`, `--warmups` and `--samples` narrow experiments. Timing budget misses are data rather than process failures; assertions fail invalid measurements.

Fixtures contain 20 × 4 / 500 × 6 / 5,000 × 8 workout exercise results, libraries of 20/100/300, and three confirmed strength sets per result. Deterministic UUIDs identify exercises, workouts and results. Dates span January 2020–December 2025, ordered oldest first; every fixture passes the real backup parser. Queries select the first library exercise, return all matches and use a fixed January 2026 cutoff.

`recentFresh` uses a new immutable array per call, with copying outside timing. `recentCached` repeats the same array/target/cutoff; cutoff invalidation primes a later cutoff before moving backward. `projectionSerialize` measures the detached public `workspaceDocuments` plus stringify. `productionSerialize` measures `serializeWorkspace`, now used by online load/update: it synchronously stringifies the shared projection without first cloning each document body. Pending-request parsing and RPC-body serialization remain separate metrics. The script asserts exact serialized equality; neither wire format nor retry protocol changes.

## Recorded local Node results

2026-11-28, Node 24.22.3, Linux x64, i7-1165G7, 8 logical CPUs, 8.2 GB RAM, Europe/Berlin. Five warmups/30 samples; no forced GC/throttling. Same dirty checkout `6fd53b6`, same fixtures and byte counts before/after; source remained stable within each run. Load averages before: 0.15/0.30/0.39; after start/end: 0.24/0.29/0.36 → 0.56/0.36/0.39. Values are p95 milliseconds.

| Serialization path | Small | Typical | Stress |
| --- | ---: | ---: | ---: |
| Before: public projection + stringify, then used online | 1.108 | 22.419 | 180.777 |
| After: retained public projection + stringify | 0.778 | 17.410 | 173.744 |
| After: production serializer | 0.146 | 7.934 | 124.895 |

The measured production serializer met unchanged **2/20/200 ms** budgets. These historical Node results precede the browser startup changes below; the serializer projection is unchanged and was not remeasured. The original typical observation was 27.841 ms; the fresh baseline reproduced the miss at 22.419 ms. Public-path timing variation is not an optimization claim: it still deep-clones each body. Before fingerprint (six domain files): `1e2a70e45397cfafbffc3a4d5b1dcfa5252ec214b32da26160cad61cd6056dfb`. After fingerprint (now including `online.ts`): `9ab2feb6ddeb1c8da436ebba8201e97a6ea105a6fa4a197f1e843fa577b97d0a`. JSON output lists fingerprinted files.

| Operation | Small | Typical | Stress |
| --- | ---: | ---: | ---: |
| Backup parse/validation | 0.356 | 9.688 | 128.106 |
| Recent, fresh array | 0.441 | 6.619 | 70.451 |
| Recent, cached | 0.001999 | 0.000623 | 0.000636 |
| Recent, cutoff invalidation | 0.531 | 7.502 | 54.849 |
| Pending-request parse | 0.237 | 8.020 | 93.290 |
| RPC-body serialization | 0.142 | 7.133 | 65.081 |

Cached **1/2/5 ms** budgets pass. Fresh/cutoff work and request preparation remain material; cached timings do not describe edits or first use. These are observations, not guarantees.

| Payload/count | Small | Typical | Stress |
| --- | ---: | ---: | ---: |
| Documents | 42 | 602 | 5,302 |
| Matching exercise results | 4 | 30 | 134 |
| Compact backup bytes | 32,351 | 1,036,736 | 13,489,852 |
| Compact document bytes | 35,212 | 1,087,563 | 13,944,805 |
| Compact RPC bytes | 35,345 | 1,087,696 | 13,944,938 |

The older baseline reported recent-history **0.349/6.628/71.944 ms**, projection **0.462/14.076/166.431 ms**, and compact bytes **34,232/1,071,052/13,754,152**. Its fixtures differed; the current before/after comparison above uses the same reproducible fixtures.

Stress exceeds the existing **10,000,000-byte SQL guard** even in compact document JSON. JSONB text formatting adds overhead; smaller compact payloads do not prove server acceptance. Whole-workspace writes remain unchanged; see [architecture](architecture.md#active-persistence).

## Browser before/final measurements

To reproduce, serve a mock-configured production bundle and run the benchmark in another terminal while other browser/test workloads are idle. Reuse a prepared preview when available; keep source and build unchanged throughout measurement.

```sh
VITE_SUPABASE_URL=https://mock.invalid VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test npm run build
npm run preview -- --host 127.0.1.1 --port 4180 --strictPort
# In another terminal:
node --import tsx scripts/workout-performance.ts --browser --warmups 1 --samples 5 --url http://127.0.1.1:4180
```

Measured 2026-11-28, Chromium 158.0.8127.18, on the Node/Linux/CPU/RAM/timezone environment above; the host is WSL with a reported 7.7 GiB RAM/2 GiB swap allocation. Each run used one warmup/five measured fresh 390 × 844 contexts per scenario and 20 input samples per scenario. Two sequential final runs were designated in advance to assess variance, with other CPU/browser test jobs stopped. OS/process caches and the production preview were warm; no forced GC or CPU/network throttling. Service workers and remote origins were blocked; fake RPCs supplied the same deterministic fixtures. `CHROMIUM_PATH` can select an installed executable.

All runs used dirty checkout `6fd53b6`. Before: 18:42 UTC, assets `index-Cn6n-EHd.js` / `index-B5z20OoZ.css`, source/build SHA-256 `e5bdc567ade9bb0140432db22f271025d9c0f3d3e11befc481c17c09a6979a21`. Final runs: 19:57:57 / 19:58:53 UTC, assets `index-JqnmQO5T.js` / `index-B5z20OoZ.css`, identical SHA-256 `d6025af7e0d1ba2d34d9b931d80407cd20591e94605c0e7f4fc6a1d9e97b654a`. Each 97-file fingerprint remained unchanged within its run; final served HTML/JS/CSS matched disk byte-for-byte. All used script SHA-256 `125d0019ea7dfd666ac7af4051fea730274bb791394a9e1423764a1d5dad5bde`, matching runtime, viewport, scenario/target identities and fixture inputs. Browser output does not hash wire payloads; payload sizes above are the retained Node measurements.

Load averages start → end: before `0.58/0.65/0.86 → 1.41/0.89/0.93`; final 1 `0.48/5.22/5.67 → 0.96/4.62/5.45`; final 2 `0.88/4.55/5.42 → 1.47/4.18/5.25`. Raw samples are retained locally under ignored `.tmp/`: `workout-performance-browser-final.json` (before), `workout-performance-browser-integrated-1.json` and `workout-performance-browser-integrated-2.json`.

Table cells show **before → final 1 / final 2**, with timing values in p95 milliseconds. Both designated final runs are reported.

| Scenario | Initial usable | Session editable | Input → second-rAF |
| --- | ---: | ---: | ---: |
| Demo | 321.1 → 365.5 / 315.0 | 46.8 → 72.5 / 45.4 | 31.2 → 31.0 / 31.1 |
| Small | 252.9 → 363.0 / 281.9 | 95.4 → 91.2 / 89.3 | 31.2 → 31.0 / 31.1 |
| Typical | 445.2 → 460.8 / 409.9 | 236.7 → 192.8 / 186.7 | 31.4 → 30.9 / 31.1 |
| Stress | **2,477.7 fail** → 1,496.5 / 1,466.3 | 2,052.3 → 2,375.9 / 1,698.4 | 31.5 → 30.7 / 30.9 |

Unchanged budgets: navigation/demo-entry → enabled workout start p95 **≤2,000 ms**; keyboard-input → second-rAF p95 **≤100 ms**. Both final runs passed every scenario. Session-start → editable reps has no declared budget; stress session p95 remained variable and exceeded two seconds in final run 1. With five samples, nearest-rank p95 is the maximum. Stress initial usable p50 was 1,224.0 / 1,089.8 ms, with sample ranges 1,100.3–1,496.5 / 1,008.3–1,466.3 ms.

| Scenario | Initial DOM | Session DOM | Trends DOM | Open-evidence DOM |
| --- | ---: | ---: | ---: | ---: |
| Demo | 883 → 883 / 883 | 911 → 911 / 911 | 1,206 → 1,206 / 1,206 | 1,270 → 1,270 / 1,270 |
| Small | 703 → 703 / 703 | 756 → 756 / 756 | 1,046 → 1,046 / 1,046 | 1,109 → 1,109 / 1,109 |
| Typical | 709 → 709 / 709 | 758 → 758 / 758 | 1,170 → 1,156 / 1,156 | 1,429 → 1,295 / 1,295 |
| Stress | 715 → 716 / 716 | 760 → 760 / 760 | 1,376 → 1,151 / 1,151 | 1,635 → 1,290 / 1,290 |
| Small → stress growth | +12 → +13 / +13 | +4 → +4 / +4 | **+330 fail** → +105 / +105 | **+526 fail** → +181 / +181 |

The unchanged growth budget is **≤200 elements in each of all four views**; both final runs passed. Counts were constant across each scenario's five samples. Routine widths differ at 4/6/8 exercises. In demo/small/typical/stress order, chart point groups and vertices changed from **4/4/30/100** to **4/4/25/25** (unchanged limit 100); evidence rows from **4/4/20/20** to **4/4/10/10** (limit 20); mounted history stayed **4/4/10/10** (limit 10). All individual bounds passed before and in both final runs. Evidence counts exclude nested set-table rows.

The script restored typed reps, then opened Activity → Exercise progress picker → exact first synthetic exercise → Trends → recorded values; demo used Chest press. Unique name/equipment picker checks and synthetic chart/evidence occurrence-reference checks passed without page errors in all three runs. Demo runtime variant UUIDs were not read.

Corrections bound chart geometry to 25 samples, retaining endpoints, and evidence pages to 10 rows; all recorded values remain reachable through pagination and result links. Signed-in state now hydrates directly from the validated backup, removing a history Storage stringify/parse roundtrip. Only an unchanged configured SDK RPC/REST client may consume its exclusively owned parsed JSON without another parse; the same nested validation, exact assembled 50,000,000-byte limit and unknown-field numeric normalization remain. Public/substituted RPC decoding stays detached. A guaranteed UTF-8 upper bound skips unnecessary encoded copies; a scoped workout-write adapter sends the existing JSON string as a UTF-8 Blob. Wire JSON, revision/operation retry semantics and immutable pending-request capture remain unchanged.

The original three failures remain visible above. Earlier stress-only observations on a prior bundle were 2,071.2 and 5,832.8 ms p95 (`.tmp/workout-performance-browser-owned-stress.json` and `.tmp/workout-performance-browser-owned-phase-recheck.json`); both failures are retained. They demonstrate variance without establishing a host cause. The two designated final runs pass the local performance gate; traces, elapsed profiling time and earlier failures are not substituted for these runs.

Playwright overhead is included; second-rAF measures a rendering opportunity, not official INP or physical display latency. Fake RPCs bypass the SQL guard. Approximate heap samples establish no heap budget or peak-memory claim. Physical devices, Safari and screen readers were not measured.
