export type CaptureStatus = {
  state:
    | "detected"
    | "loading"
    | "selecting"
    | "approved"
    | "ready"
    | "success"
    | "blocked"
    | "unsupported";
  detail: string;
};
export const captureLabels: Record<CaptureStatus["state"], string> = {
  detected: "Chart detected",
  loading: "Waiting for chart to load",
  selecting: "Select chart region",
  approved: "Region approved",
  ready: "Ready to capture",
  success: "Capture successful",
  blocked: "Capture blocked for security",
  unsupported: "Unsupported chart page",
};
