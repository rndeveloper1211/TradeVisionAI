# Phase 1 — INDmoney / Angel One integration audit

**Base:** `feature/advanced-strategy-engine` at `8b325121835e03f1592b545a79258e7269cc1655`

**Scope:** Existing paper-analysis integration only. No broker orders, UI redesign, new trading strategies, credential persistence, or Phase 2 implementation.

The branch head matched the supplied reference at the start of the audit. The local verification snapshot included the branch's source, tests and dependency/configuration files; their Git blob hashes matched the reference tree. Generated directories (`node_modules`, `dist`, `build`, `release`, and `.tools`) were not explored.

## Bugs found and fixes implemented

| Area | Confirmed finding at the reference | Fix |
| --- | --- | --- |
| Historical candles | The direct candle watch and scanner applied different validation. The watch accepted duplicate/conflicting timestamps and non-positive OHLC. A malformed row/instrument could invalidate an entire otherwise usable REST batch. Millisecond timestamps were not normalized. | Share a closed-candle normalizer; convert epoch milliseconds to seconds, check aligned session timestamps, positive finite OHLC and optional volume, exclude weekends/forming bars, collapse exact duplicates, discard conflicting timestamps and ignore unrequested instruments. Invalid/missing instruments never become substitute history. |
| Interior gaps and corrections | Tail polling was driven by the latest timestamp; an older missing minute with a current latest candle was not repaired by the five-minute overlap. A corrected closed candle could retain the old primary-close analysis marker. | Detect interior gaps and reread from session open, with the existing request throttle. Clear the analysis marker when the overlapping history changes, and when the current primary close is unavailable. Retry failed reads instead of retaining an apparently current cache indefinitely. |
| WebSocket reconnection / REST fallback | Synchronous connection, subscription or termination errors could escape `Stream.sync` and abort the scanner before REST analysis. The silent-connection path reset the failure counter. Bare IDs could be ambiguous across configured exchanges even with only one of them subscribed. | Detach and clear failed sockets, back off exponentially (bounded to 120 seconds), reject events from the detached socket, subscribe again on recovery, and keep REST independent. Require unambiguous bare IDs or explicit exchange-qualified subscribed IDs. Stream ticks remain developing-only; they never enter the closed-candle strategy tape. |
| REST instrument identity | Research could finish using an obsolete configuration during an asynchronous ID lookup. Direct manual premium history did not validate the spot ID against the index master or the option IDs against strike, side and expiry. | Capture the connection/configuration generation and the session's feed/service; reject changed sessions. Validate spot through the index master and manual CE/PE through the selected option chain before reading history. Reject zero/invalid option IDs and mismatched legs. No fallback to a different symbol. |
| Angel One / INDmoney reconciliation | The direct research path subtracted the two-second close settlement twice; Angel chart export and REST also used different cutoff boundaries. Research could return/draw a snapshot after a new 1m close or settings change while awaiting enrichment/draw completion. | Pass the wall-clock timestamp to REST exactly once and reconcile settled closed bars at the same cutoff. Recheck session completeness, elapsed snapshot age and generation before selection/drawing; clear invalidated overlays. Retain the existing timestamp/OHLC comparison tolerances, explicit source identities and closed-bar-only evaluation. |
| Daily Best Trade ownership | The existing in-process synchronous selection plus exclusive `wx` file already prevented a second persisted same-day pick in the normal app instance. However, the index scan and chart/research scan could race to submit unrelated candidate batches; an already-constructed second scanner did not reread a lock created by the other. | The running Index Scanner owns automatic daily selection; chart/research still analyzes and draws, but may select only while Index Scanner is Idle/Paused. Reread the shared day's lock immediately before selection, adopt a winner after an exclusive-write race, and fail closed on an unreadable/wrong-day lock. Persist before notifying; notification failure must not unlock or retry the selection. Keep the 70/100 threshold, weights and deterministic ranking; skip malformed/nonfinite candidates and apply the same enabled-index/alert eligibility filter to both submission paths. |
| Stale/duplicate signals | A previous live signal could remain visible while a newer minute was missing or the provider request failed. Daily candidate enrichment could finish after the input minute session had become stale. | Suppress stale current-scan signals in snapshots, revalidate the minute tape immediately before paper selection, retain deduplicated historical records as historical observations, and preserve silence for manual/imported history. |
| API quota, race and token errors | Concurrent history calls used a key without authentication scope; repeated same-minute reads refetched successful identical batches. A failed shared master request could be repeated separately for every selected index. A slow option request could outlive its cache TTL before completing and be duplicated. | Isolate history coalescing and backoff by in-memory token digest, reuse successful nonempty exact batches for five seconds, avoid empty requests, and share pending option/master requests even beyond their TTL. Stop a failed master batch on a provider/auth/rate-limit error and apply retry delay. Skip liquidity enrichment when volume already provides the same scoring points. Report generic response parsing errors, not raw provider bodies. |
| Existing strategies | The chart-level fallback could label a full but non-adjacent historical day as the preceding trading day's PDH/PDL/PDC. | Require the complete immediately preceding weekday session at aligned timestamps before drawing fallback levels. Existing strategies, risk settings, chart ownership and paper-only data flow remain intact. |

## Daily selection and alert invariants

- One persisted pick per IST date, even when the chosen setup changes score or another supported scanner submits a better candidate later. The first eligible batch's highest-ranked candidate wins; this is not an end-of-day global ranking.
- While Index Scanner is in the Scanning state it owns the selection (including scheduled/temporarily unavailable periods). Pause or stop it to allow chart/research to own paper selection. Chart/research requests remain serialized by the existing main-process plotting guard.
- Imported/historical data cannot create a live paper pick; missing/ambiguous IDs, incomplete current candles, stale snapshots and mismatching Hybrid OHLC withhold selection. REST may produce a verified analysis with the socket disconnected.
- Persist the schema-validated pick with the existing exclusive file create before sending any alert. Corrupt/inaccessible locks fail closed. No token is written to the daily lock, settings, audit document, Git or logs. Test tokens are synthetic placeholders.

## Tests performed

All tests used local mocked broker responses / synthetic historical fixtures. No broker credentials, live trades or real-money actions were used.

- `corepack yarn install --frozen-lockfile --ignore-scripts --non-interactive` — dependencies installed from the original lockfile; Electron binary/post-install scripts were intentionally not run.
- `corepack yarn typecheck` — **PASS** (strict TypeScript, no emit).
- Focused regression suite — **PASS: 9 files, 73 tests**. Covered index scanner, Daily Best Trade, INDmoney watch, research sources, live chart, option chain, existing advanced strategies, phase integration and new audit tests.
- `corepack yarn test` — **PASS: 41 test files, 540 tests**.
- Added 15 regression scenarios (12 in `tests/phase1-integration-audit.test.ts`, three appended to `tests/research-sources.test.ts`). Existing test expectations were not removed or weakened.
- `git diff --check` — whitespace/diff validation.

Key new assertions: mixed timestamp units and duplicate conflicts; wrong/malformed response instruments; authentication-scoped request reuse; failed and recovered sockets; ambiguous cross-exchange IDs; gap repair outside the normal tail; no live signal during a missing new minute; REST analysis with no socket; invalid index/option IDs; one rejected master request for six configured indices; competing scanner/lock race; malformed scoring candidate; previous-day level validation; single settlement cutoff and stale/reconfigured chart research.

## Remaining limitations

- Actual INDmoney REST/WebSocket credentials, the live index master, and the active Angel One desktop chart were unavailable for broker-in-session verification. Live provider timestamp formats, symbol IDs and server-side throttle behavior still need verification. The code does not infer a WebSocket ID from the REST ID; a user's configured stream ID must be verified independently against the broker's stream instrument mapping. Unverified quote ticks cannot drive strategy entries.
- Market calendar handling still uses the regular IST weekday session; exchange holidays, special sessions and exceptional trading hours are not modeled. Non-adjacent preceding weekdays deliberately withhold fallback prior-day levels.
- The short REST reuse window can defer a same-minute provider correction by up to five seconds; the scanner also retains its polling throttle. Current incomplete tapes fail closed.
- Direct manually configured premium legs must be available in the requested option chain (currently a bounded strike range). If the broker does not expose the selected leg or API permission is missing, history is withheld rather than guessed.
- The exclusive daily file protects one pick; a crash while writing may leave a corrupt file and inhibit selection for that day. There is no automatic replacement, recovery or replay of a sent notification. This is intentional fail-closed behavior.
- This is an integration/correctness audit, not proof of strategy profitability, accuracy, fills, or live execution. The production build and Electron/broker desktop test were not run in this phase; the requested regression tests and typecheck passed.

## Recommendations for Phase 2 (not implemented)

1. Verify the exact provider REST and WebSocket schemas, distinct instrument IDs and reconnect/backoff behavior against authorized live broker sessions.
2. Use an exchange-specific trading calendar and explicit per-instrument/session data-health metrics, including corrections and gaps.
3. Consider a single globally coordinated candidate-batch scheduler with a documented ranking window if selection should compare candidates across all sources instead of first qualifying owned batch.
4. Plan auditable daily-lock recovery and durable alert-delivery bookkeeping without permitting a second pick.
5. Perform chronological walk-forward / paper-only validation of all strategy variants with broker-matched timestamps, data quality and realistic costs; measure performance independently of this integration audit.

Phase 1 ends here. No Phase 2 changes are included.

## Follow-up: verified toolbar plots after the regular session closes

A reported Angel One NIFTY 5m chart at 16:24 IST showed all seven toolbar layers enabled but no drawings, with the generic unreliable OHLC/duplicate/misaligned timestamp error.

- The Angel adapter now normalizes seconds/milliseconds, collapses identical OHLC duplicates, excludes nonregular and unsettled rows, and reports the source and time of conflicting duplicates, off-grid regular bars or invalid OHLC. Comparison of the closed chart export with Angel broker history and INDmoney REST remains mandatory in Hybrid.
- Previously the Hybrid toolbar required a fresh, open market session even when the market had closed. It now permits historical drawing for the most recent fully reconciled, complete closed chart session, with an explicit historical session-close timestamp. It cannot enrich candidates, select a daily paper trade or trigger live signals through that path. The live path still rejects stale or missing candles. The Research Lab's non-toolbar eligibility is unchanged.
- Regression tests exercise a complete 75-bar 5m session over 375 closed 1m REST candles, mixed export units, duplicates, settlement rows, actual ORB/support/demand drawings, missing minutes and stale intraday snapshots. No existing assertions were weakened.
- The reported live Windows chart and actual broker payloads remain unverified; mismatches still withhold drawings, and diagnostics distinguish the mismatched source. No token was persisted, no orders were placed, and the PR remains unmerged.
