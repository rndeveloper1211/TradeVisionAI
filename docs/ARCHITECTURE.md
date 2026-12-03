# Architecture

```text
src/
  main/
    browser/     Native WebContentsView tabs and history
    capture/     Approval, safety checks, cropping, deduplication
    ipc/         Trusted frame checks
    scheduler/   Capture timing, locks, and IST session rules
    security/    Navigation and chart verification
    storage/     Atomic preferences and screenshot history
    windows/     Transparent chart selector
    main.ts      Window setup and validated command routing
  preload/       Restricted context bridge
  renderer/
    app/
    components/ui/
    features/{analysis,browser,settings}/
    services/
    store/
    styles/
    theme/
  shared/
    constants/
    schemas/
    types/
resources/
scripts/
tests/
docs/
```

Features with future-only behavior are represented in navigation and in shared engine contracts. The React application groups settings and strategy configuration together because both write the same validated settings snapshot. Vite builds separate HTML entries for the shell and selector. Esbuild produces a small CommonJS preload for Electron's sandbox loader and bundles the main process separately.

## Native browser and capture

The local React workspace measures the browser viewport in window device-independent coordinates. The main process bounds-checks the view against the window, attaches the active Chromium view, and layers a trusted transparent selection view above it. Pointer positions and typed dimensions are local to that overlay. The same viewport-relative rectangle is sent to Electron's capture API. Electron applies display scale during capture. The remote chart probe compares the approved rectangle with the chart's zoomed CSS viewport; the returned bitmap is normalized before optional downsampling and JPEG encoding.

Capture eligibility is separate from navigation policy. The broker registry matches a dedicated chart route. The isolated probe checks the recognized plot, translates approved region coordinates into the page and inspectable chart-frame coordinate systems, and returns geometry and a safety stamp. The crop is read from the active browser view and the approval preview stays in memory. Approval is bound to a tab ID, committed URL, view generation, and verified plot evidence. Navigation, tab changes, resize, zoom, minimization and display metric changes invalidate it. A region cannot be captured while the selection overlay is open.

## Scanner and storage

The main process owns timing via one timeout. Each capture completes before the next interval is scheduled. Fixed Interval can skip exact thumbnail duplicates when configured. Smart Auto compares a 64 × 40 luminance sample with the last meaningful frame so small changes can accumulate. Both modes use a single capture lock. Manual capture works during pauses. A schedule generation prevents invalidated asynchronous captures from producing results. An independent analysis lock serves the Phase 1 disconnected response.

The IST session can reopen an in-process scanner that is already authorized and waiting. Preferences are versioned, Zod-validated, and written with a serialized temporary-file replacement. The app starts with a stopped scanner. Preview memory contains the last delivered frame. Optional JPEG history is managed independently and retention and storage caps apply to app-created filenames in the current storage directory.

## Engine handoff

The contracts in `src/shared/types/engines.ts` cover OCR, candle recognition, axis calibration, local vision, options, market structure, strategies, setups, confidence, calibration, and simulation. Timestamped prices identify their units. Future adapters should consume immutable frame or market context and honor the abort signal. Calibrated probability carries both historical and forward validation references.
