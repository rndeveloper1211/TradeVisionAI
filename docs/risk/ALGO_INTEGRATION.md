# Managed paper risk in Algo trading

Enable **Managed paper risk** in Algo trading. Use point targets, enter a verified lot size and select a data source. The toggle applies to manual, semi-auto and automatic paper sessions. Goal mode remains available with management off. The research lab and batch backtests have separate simulation paths. No broker orders are sent.

## Session behavior

- Settings are saved locally on session start. The default is off on a fresh installation. A CSV run starts a fresh ledger. Replaying the same file twice does not consume a shared daily limit.
- Managed live paper runs share one local IST-day ledger across instruments. A stopped or interrupted position with no observed exit blocks further managed live sessions for that day. The next day starts a fresh simulation without inventing an exit or booking a result. This is single-instance storage with no cross-device reconciliation. Unmanaged runs are outside this ledger.
- **Halt new entries** stops scanning and queued entries. It leaves open positions and their exits active. The pause persists across restarts.
- Live entry quotes use the scheduled minute open and are evaluated after that candle closes. A quote over 90 seconds old is rejected. A stale queued manual exit needs a fresh request. CSV replay evaluates the entry at its scheduled open and processes bars in order. Missing bars interrupt evaluation.
- Stops use one-minute premiums for the selected contract. ATR and swing stops use completed history available before entry. Insufficient history blocks the entry. Fixed and volatility-based stops use the stop distance from Strategy settings. The volatility method scales it by ATR divided by reference ATR.
- All calculations use integer paise. The reference fill is the raw option open plus per-unit slippage. Fixed stops and both targets are measured from that fill. Modeled risk equals units times (raw open minus stop plus twice the slippage) plus round-trip fees. Gaps can produce a larger loss.
- Requested lots cap approved size. Split mode sells half the approved lots rounded down at T1 and the rest at T2. For a single lot, T1 can activate trailing without a partial sale. Break-even adds exit slippage to the buy fill before fees. Stop changes take effect on subsequent candles.
- The journal includes approved lots for closed managed trades. An incomplete position has no final P&L. Limits and simulated outcomes are research settings and do not establish profitability.

See [risk engine details](README.md) and [integration tests](../../tests/managed-paper.test.ts).
