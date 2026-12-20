/** العملية الرئيسية لبرنامج «مَرصد» */
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { Store } from './store';
import { SyncEngine } from './sync';
import { Updater } from './updater';
import type { Api, BackupInfo } from '../shared/api';
import type { Settings } from '../shared/types';

process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w.name !== 'ExperimentalWarning') console.warn(w);
});
if (process.env.MARSAD_DATA_DIR) app.setPath('userData', process.env.MARSAD_DATA_DIR);

const DB_NAME = 'marsad.db';
const BACKUP_EXT = '.marsad';
const KEEP_BACKUPS = 15;

let win: BrowserWindow | null = null;
let store: Store;
let sync: SyncEngine;
let updater: Updater;

const dataDir = () => app.getPath('userData');
const dbPath = () => join(dataDir(), DB_NAME);
const backupsDir = () => join(dataDir(), 'backups');

function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}`;
}

function listBackups(): BackupInfo[] {
  const dir = backupsDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(BACKUP_EXT))
    .map((name) => {
      const path = join(dir, name);
      const st = statSync(path);
      return { name, path, size: st.size, at: st.mtimeMs };
    })
    .sort((a, b) => b.at - a.at);
}

/** نسخة احتياطية تلقائية مرة كل يوم، ونحتفظ بآخر 15 */
function autoBackup() {
  try {
    mkdirSync(backupsDir(), { recursive: true });
    const list = listBackups();
    if (list[0] && Date.now() - list[0].at < 20 * 3600 * 1000) return;
    store.backupTo(join(backupsDir(), `auto_${stamp()}${BACKUP_EXT}`));
    for (const old of listBackups().slice(KEEP_BACKUPS)) rmSync(old.path, { force: true });
  } catch (e) {
    console.error('auto backup failed', e);
  }
}

function isValidBackup(path: string): boolean {
  try {
    const db = new DatabaseSync(path, { readOnly: true });
    const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[];
    db.close();
    const names = new Set(tables.map((t) => t.name));
    return ['fields', 'oplog', 'settings', 'shares'].every((t) => names.has(t));
  } catch {
    return false;
  }
}

function createApi(): Api {
  return {
    getSettings: () => store.getSettings(),
    updateSettings: (patch: Partial<Settings>) => {
      store.updateSettings(patch);
      if (patch.relayUrl !== undefined) sync.kickAll();
      return store.getSettings();
    },
    appInfo: () => ({ version: app.getVersion(), dataPath: dataDir(), backupsPath: backupsDir(), packaged: app.isPackaged }),

    listYears: () => store.listYears(),
    getYear: (id) => store.getYear(id),
    getCourse: (id) => store.getCourse(id),
    getAudit: (opts) => store.getAudit(opts),
    getTrash: (yearId) => store.getTrash(yearId),
    mutate: (changes) => store.mutate(changes),

    listShares: () => store.shareInfos(),
    createShare: (t, id) => sync.createShare(t, id),
    inviteMember: (s, n, p) => sync.inviteMember(s, n, p),
    inviteCode: (m) => sync.inviteCode(m),
    updateMember: (s, m, p) => sync.updateMember(s, m, p),
    revokeMember: (s, m) => sync.revokeMember(s, m),
    remoteMembers: (s) => sync.remoteMembers(s),
    deleteShare: (s) => sync.deleteShare(s),
    joinShare: (code) => sync.joinShare(code),
    leaveShare: (s, d) => sync.leaveShare(s, d),
    syncOverview: () => sync.overview(),
    syncNow: async () => {
      await sync.syncNow();
      return sync.overview();
    },
    relayHealth: () => sync.relay.health(),

    saveFile: async ({ defaultName, filters, data }) => {
      const r = await dialog.showSaveDialog(win!, { defaultPath: defaultName, filters });
      if (r.canceled || !r.filePath) return null;
      writeFileSync(r.filePath, Buffer.from(data));
      return r.filePath;
    },
    printPage: () =>
      new Promise<boolean>((resolve) => {
        win!.webContents.print({ printBackground: true, silent: false }, (ok) => resolve(ok));
      }),
    printToPdf: async (defaultName) => {
      const r = await dialog.showSaveDialog(win!, {
        defaultPath: defaultName,
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (r.canceled || !r.filePath) return null;
      const pdf = await win!.webContents.printToPDF({
        pageSize: 'A4',
        printBackground: true,
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        preferCSSPageSize: true,
      });
      writeFileSync(r.filePath, pdf);
      return r.filePath;
    },
    showInFolder: (path) => shell.showItemInFolder(path),

    exportBackup: async () => {
      const r = await dialog.showSaveDialog(win!, {
        defaultPath: `نسخة-احتياطية-مرصد_${stamp()}${BACKUP_EXT}`,
        filters: [{ name: 'نسخة احتياطية', extensions: [BACKUP_EXT.slice(1)] }],
      });
      if (r.canceled || !r.filePath) return null;
      if (existsSync(r.filePath)) rmSync(r.filePath);
      store.backupTo(r.filePath);
      return r.filePath;
    },
    restoreBackup: async (path?: string) => {
      let file = path;
      if (!file) {
        const r = await dialog.showOpenDialog(win!, {
          filters: [
            { name: 'نسخة احتياطية', extensions: [BACKUP_EXT.slice(1), 'db'] },
            { name: 'كل الملفات', extensions: ['*'] },
          ],
          properties: ['openFile'],
        });
        if (r.canceled || !r.filePaths[0]) return false;
        file = r.filePaths[0];
      }
      if (!isValidBackup(file)) throw new Error('الملف ده مش نسخة احتياطية من البرنامج');
      const confirm = await dialog.showMessageBox(win!, {
        type: 'warning',
        buttons: ['استرجاع', 'إلغاء'],
        defaultId: 1,
        cancelId: 1,
        title: 'استرجاع نسخة احتياطية',
        message: 'البيانات الحالية هتتبدل بالنسخة الاحتياطية، والبرنامج هيعيد التشغيل.',
        detail: 'هنعمل نسخة احتياطية من البيانات الحالية الأول، عشان لو حبيت ترجع لها.',
      });
      if (confirm.response !== 0) return false;
      mkdirSync(backupsDir(), { recursive: true });
      store.backupTo(join(backupsDir(), `before-restore_${stamp()}${BACKUP_EXT}`));
      sync.stop();
      store.close();
      for (const ext of ['', '-wal', '-shm']) rmSync(dbPath() + ext, { force: true });
      copyFileSync(file, dbPath());
      app.relaunch();
      app.exit(0);
      return true;
    },
    listBackups: () => listBackups(),
    openBackupsFolder: () => {
      mkdirSync(backupsDir(), { recursive: true });
      void shell.openPath(backupsDir());
    },

    updateStatus: () => updater.status,
    checkForUpdates: () => updater.check(),
    installUpdate: () => updater.install(),
  };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 680,
    show: false,
    title: 'مَرصد',
    backgroundColor: '#f3f5fa',
    autoHideMenuBar: true,
    icon: app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(__dirname, '../../build/icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => {
    win?.maximize();
    win?.show();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:') && !url.startsWith(process.env.ELECTRON_RENDERER_URL ?? '\0')) e.preventDefault();
  });
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(__dirname, '../renderer/index.html'));
  win.on('closed', () => {
    win = null;
  });
}

function send(channel: string, payload: unknown) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    mkdirSync(dataDir(), { recursive: true });
    store = new Store(dbPath());
    autoBackup();
    sync = new SyncEngine(store, () => store.getSettings().relayUrl);
    updater = new Updater((s) => send('update-status', s));
    const api = createApi();

    ipcMain.handle('api', async (_e, method: keyof Api, args: unknown[]) => {
      const fn = api[method] as (...a: unknown[]) => unknown;
      if (typeof fn !== 'function') throw new Error(`unknown method ${String(method)}`);
      return fn(...(args ?? []));
    });

    store.onChange((ev) => send('changed', ev));
    let statusTimer: ReturnType<typeof setTimeout> | null = null;
    sync.onStatus(() => {
      if (statusTimer) return;
      statusTimer = setTimeout(() => {
        statusTimer = null;
        send('sync-status', sync.overview());
      }, 120);
    });

    createWindow();
    sync.start();
    updater.start();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', () => {
    try {
      sync?.stop();
      store?.close();
    } catch {
      /* ignore */
    }
  });
}
