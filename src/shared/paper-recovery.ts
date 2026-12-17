import { AlgoSession, type AlgoCheckpoint } from "./algo";
import { dateIST, premiumFeed } from "./premium";
import type { Pair } from "./chain";
import {
  advanceDailyRisk,
  createDailyRiskState,
  validateDailyRiskState,
  type DailyRiskState,
} from "./risk";

/** One saved value for ledger, position checkpoint and the exact data feed.
 * v1 plain ledgers are migrated only when their position is known/reconcilable. */
export type LivePaperRecord = Readonly<{
  version: 2;
  ledger: DailyRiskState;
  checkpoint?: AlgoCheckpoint;
  pair?: Pair;
}>;

export function readLivePaperRecord(
  raw: string | null,
  now: number,
): LivePaperRecord {
  if (!raw) return { version: 2, ledger: createDailyRiskState(now) };
  const decoded = JSON.parse(raw) as LivePaperRecord | DailyRiskState;
  const record: LivePaperRecord =
    "version" in decoded
      ? (() => {
          if (decoded.version !== 2)
            throw Error("Unsupported saved risk ledger.");
          return decoded;
        })()
      : { version: 2, ledger: decoded };
  validateDailyRiskState(record.ledger);
  if (record.ledger.nowSec > now || record.ledger.sessionDay > dateIST(now))
    throw Error("Check the saved paper session date.");
  if (
    record.checkpoint &&
    (!record.ledger.positions.length ||
      JSON.stringify(record.checkpoint.risk.ledger) !==
        JSON.stringify(record.ledger))
  )
    throw Error("Saved position and ledger differ; reconciliation required.");
  // Never discard an unresolved position, even across dates.
  if (record.ledger.positions.length) return record;
  return { version: 2, ledger: advanceDailyRisk(record.ledger, now) };
}

export function livePaperRecord(
  session: AlgoSession,
  pair?: Pair,
): LivePaperRecord {
  if (!session.live || !session.risk)
    throw Error("Not a managed live paper session.");
  if (pair && session.risk.hasOpenPosition) session.bindFeed(pair);
  const checkpoint = session.checkpoint();
  if (session.risk.ledger.positions.length && !checkpoint)
    throw Error("Unresolved position has no replay checkpoint.");
  return {
    version: 2,
    ledger: structuredClone(session.risk.ledger),
    ...(checkpoint
      ? {
          checkpoint,
          pair: checkpoint.feed && structuredClone(checkpoint.feed),
        }
      : {}),
  };
}

export function resumeLivePaper(
  record: LivePaperRecord,
  now: number,
): { session: AlgoSession; pair: Pair } {
  record = readLivePaperRecord(JSON.stringify(record), now);
  if (!record.checkpoint || !record.pair)
    throw Error(
      "Unresolved position lacks its saved contract data. Reconciliation required.",
    );
  if (record.ledger.sessionDay !== dateIST(now))
    throw Error(
      "Unresolved prior-day position. Historical reconciliation required; new entries blocked.",
    );
  if (!record.checkpoint.feed)
    throw Error("Legacy position lacks a bound feed. Reconciliation required.");
  if ((record.checkpoint.pendingExit?.requestedAt ?? 0) > now)
    throw Error("Queued exit is in the future. Reconciliation required.");
  const session = AlgoSession.restore(record.checkpoint),
    pair = premiumFeed.parse(record.pair);
  session.bindFeed(pair);
  return { session, pair };
}
