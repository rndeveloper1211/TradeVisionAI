import { contextBridge, ipcRenderer } from "electron";
import type { Bridge } from "../shared/schemas/ipc";
function listen<T>(channel: string, listener: (value: T) => void) {
  const receive = (_event: Electron.IpcRendererEvent, value: T) =>
    listener(value);
  ipcRenderer.on(channel, receive);
  return () => ipcRenderer.removeListener(channel, receive);
}
const allowed: Bridge = {
  command: (command) => ipcRenderer.invoke("tradevision:command", command),
  selection: (command) => ipcRenderer.invoke("tradevision:selection", command),
  onState: (listener) => listen("tradevision:state", listener),
  onFrame: (listener) => listen("tradevision:frame", listener),
  onTone: (listener) => listen("tradevision:tone", listener),
};
contextBridge.exposeInMainWorld("tradevision", allowed);
