/** التحديث التلقائي من GitHub Releases */
import { app } from 'electron';
import electronUpdater from 'electron-updater';
import type { UpdateStatus } from '../shared/api';

const { autoUpdater } = electronUpdater;
const CHECK_EVERY_MS = 6 * 3600 * 1000;

export class Updater {
  status: UpdateStatus = { state: app.isPackaged ? 'idle' : 'dev' };

  constructor(private readonly onStatus: (s: UpdateStatus) => void) {}

  private set(s: UpdateStatus) {
    this.status = s;
    this.onStatus(s);
  }

  start() {
    if (!app.isPackaged) return;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('checking-for-update', () => this.set({ state: 'checking' }));
    autoUpdater.on('update-available', (i) => this.set({ state: 'available', version: i.version }));
    autoUpdater.on('update-not-available', () => this.set({ state: 'none' }));
    autoUpdater.on('download-progress', (p) =>
      this.set({ state: 'downloading', version: this.status.version, percent: Math.round(p.percent) }),
    );
    autoUpdater.on('update-downloaded', (i) => this.set({ state: 'ready', version: i.version }));
    autoUpdater.on('error', (e) => this.set({ state: 'error', message: e?.message ?? String(e) }));
    setTimeout(() => void this.check(), 8000);
    setInterval(() => void this.check(), CHECK_EVERY_MS);
  }

  async check(): Promise<UpdateStatus> {
    if (!app.isPackaged) return this.status;
    if (this.status.state === 'downloading' || this.status.state === 'ready') return this.status;
    try {
      await autoUpdater.checkForUpdates();
    } catch (e) {
      this.set({ state: 'error', message: (e as Error).message });
    }
    return this.status;
  }

  install() {
    if (this.status.state === 'ready') autoUpdater.quitAndInstall(false, true);
  }
}
