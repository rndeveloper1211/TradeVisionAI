# Development roadmap

| Phase | Scope                                                                      |
| ----- | -------------------------------------------------------------------------- |
| 2     | Chart OCR, price-axis calibration, and candle recognition                  |
| 3     | CPU-optimized local Vision AI                                              |
| 4     | Market structure, liquidity sweeps, stop-loss hunts, FVG, and order blocks |
| 5     | Option chain, open interest, PCR, and market sentiment scanning            |
| 6     | Automatic trade setup generation and heuristic confidence scoring          |
| 7     | Validated probability calibration and strategy discovery                   |
| 8     | Paper trading, market replay, and historical backtesting                   |
| 9     | Windows installer distribution and performance optimization                |

Phase 2 can start against the local fixture and approved frame interface. It should validate recognition against annotated reference charts across zoom, DPI, and themes before exposing candle-close scheduling. Heuristic confidence and calibrated win probability are separate values. Probability estimates require validated historical and forward-test results.
