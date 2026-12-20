import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AppInfo, UpdateStatus } from '@shared/api';
import type { Settings, SyncOverview } from '@shared/types';
import { call, on } from './api';

interface AppState {
  settings: Settings | null;
  info: AppInfo | null;
  sync: SyncOverview;
  update: UpdateStatus;
  saveSettings: (patch: Partial<Settings>) => Promise<void>;
  syncNow: () => Promise<void>;
}

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('AppStateProvider missing');
  return v;
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [sync, setSync] = useState<SyncOverview>({ state: 'local', pending: 0, lastSyncAt: null, shares: 0 });
  const [update, setUpdate] = useState<UpdateStatus>({ state: 'idle' });

  useEffect(() => {
    void call('getSettings').then(setSettings);
    void call('appInfo').then(setInfo);
    void call('syncOverview').then(setSync);
    void call('updateStatus').then(setUpdate);
    const offs = [
      on('sync-status', setSync),
      on('update-status', setUpdate),
      on('changed', (ev) => {
        if (ev.shares || ev.all) void call('syncOverview').then(setSync);
        if (ev.all) void call('getSettings').then(setSettings);
      }),
    ];
    const t = setInterval(() => void call('syncOverview').then(setSync), 15000);
    return () => {
      offs.forEach((f) => f());
      clearInterval(t);
    };
  }, []);

  const saveSettings = useCallback(async (patch: Partial<Settings>) => {
    setSettings(await call('updateSettings', patch));
  }, []);

  const syncNow = useCallback(async () => {
    setSync((s) => ({ ...s, state: s.shares ? 'syncing' : s.state }));
    setSync(await call('syncNow'));
  }, []);

  return <Ctx.Provider value={{ settings, info, sync, update, saveSettings, syncNow }}>{children}</Ctx.Provider>;
}
