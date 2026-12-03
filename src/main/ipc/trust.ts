export function trustedFrame(
  expectedId: number | undefined,
  senderId: number,
  expectedURL: string,
  frameURL: string | undefined,
  top: boolean,
) {
  return (
    expectedId !== undefined &&
    senderId === expectedId &&
    top &&
    frameURL === expectedURL
  );
}
