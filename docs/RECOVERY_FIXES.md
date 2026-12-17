# Managed live paper recovery

The checkpoint keeps the original feed separately from the saved request. The renderer binds the validated pair before ingesting each live batch. Automatic discovery can change the pair while scanning. With a locked contract the index, expiry, active strike and both leg IDs and strikes must agree. Restoring a record checks the same constraints before accepting quotes. This guards against inconsistent records. It does not authenticate a coordinated rewrite of local storage or independently certify manually entered IDs against an exchange master.

Old flat ledgers continue to roll over. An open record without an independent feed binding retains its reservation and requires reconciliation. Never clear the ledger to work around a mismatch. Historical prior-day reconciliation remains separate.

The queue stores the request second and strictly later eligible minute. Recovery validates their relationship and the position timeline. The ordinary simulation processes earlier stops and targets first. A missing candle keeps the position unresolved. A request more than 90 seconds past the eligible open expires without a synthetic manual fill. Normal protective rules continue to operate.

Regression cases live in tests/recovery-fixes.test.ts. The initial five probes reproduced lost requests, missing expiry warnings and incorrect CE and PE IDs. Seven tests now cover those paths, stale requests, legacy records, changed polling IDs, swaps, prior stops, repeated restarts and exactly-once ledger closure.
