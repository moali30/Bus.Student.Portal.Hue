import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { HueBridge } from '../shared/api';

const bridge: HueBridge = {
  call: (method, ...args) => ipcRenderer.invoke('api', method, args),
  on: (event, cb) => {
    const listener = (_e: IpcRendererEvent, payload: unknown) => cb(payload as never);
    ipcRenderer.on(event, listener);
    return () => {
      ipcRenderer.removeListener(event, listener);
    };
  },
};

contextBridge.exposeInMainWorld('hue', bridge);
