import type { Bridge, Command, Result } from "../../shared/schemas/ipc";
declare global {
  interface Window {
    tradevision: Bridge;
  }
}
export const desktop = window.tradevision;
export type Send = (command: Command) => Promise<Result>;
