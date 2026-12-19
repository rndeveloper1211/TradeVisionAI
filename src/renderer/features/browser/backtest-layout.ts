import type { Rect, Result } from "../../../shared/schemas/ipc";
import { sameBounds } from "../../../shared/utils/geometry";

export type ChartLayout = {
  revision: number;
  bounds: Rect | null;
  tab: string | null;
};

// Electron's WebContentsView is not a DOM child. A mounted placeholder alone
// cannot prove the native chart has been reattached and sized.
export async function restoreBacktestViewport(
  tab: string,
  measure: () => ChartLayout,
  publish: (layout: ChartLayout) => Promise<Result>,
  nextFrame: () => Promise<void>,
) {
  for (let attempt = 0; attempt < 5; attempt++) {
    await nextFrame();
    const requested = measure();
    if (requested.tab !== tab)
      throw Error(
        "The selected Angel One chart changed. Return to the chart and retry.",
      );
    if (!requested.bounds) continue;
    const response = await publish(requested);
    if (!response.ok) throw Error(response.error);
    await nextFrame();
    const current = measure();
    if (current.tab !== tab)
      throw Error(
        "The selected Angel One chart changed. Return to the chart and retry.",
      );
    const ack = response.layoutAck;
    if (
      ack &&
      ack.active === tab &&
      ack.revision === requested.revision &&
      current.revision === requested.revision &&
      sameBounds(requested.bounds, ack.viewport) &&
      sameBounds(requested.bounds, current.bounds)
    )
      return;
  }
  throw Error(
    "The full chart viewport could not be restored. Return to the chart and retry.",
  );
}
