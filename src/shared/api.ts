/** الواجهة بين شاشة البرنامج والعملية الرئيسية (اللي فيها قاعدة البيانات والمزامنة) */
import type {
  AuditEntry,
  Change,
  ChangeEvent,
  Course,
  CourseData,
  MemberPerms,
  MutateResult,
  Settings,
  ShareInfo,
  ShareScopeType,
  SyncOverview,
  Year,
  YearData,
  YearSummary,
} from './types';

export interface RemoteMemberStatus {
  id: string;
  owner: boolean;
  revoked: boolean;
  joined: boolean;
  joinedAt: number | null;
  lastSeen: number | null;
  online: boolean;
}

export interface BackupInfo {
  name: string;
  path: string;
  size: number;
  at: number;
}

export interface UpdateStatus {
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'none' | 'error' | 'dev';
  version?: string;
  percent?: number;
  message?: string;
}

export interface AppInfo {
  version: string;
  dataPath: string;
  backupsPath: string;
  packaged: boolean;
}

export interface Api {
  getSettings(): Settings;
  updateSettings(patch: Partial<Settings>): Settings;
  appInfo(): AppInfo;

  listYears(): YearSummary[];
  getYear(id: string): YearData | null;
  getCourse(id: string): CourseData | null;
  getAudit(opts: { courseId?: string; yearId?: string; limit?: number; offset?: number }): { entries: AuditEntry[]; total: number };
  getTrash(yearId: string | null): { years: Year[]; courses: Course[] };
  mutate(changes: Change[]): MutateResult;

  listShares(): ShareInfo[];
  createShare(scopeType: ShareScopeType, scopeId: string): Promise<ShareInfo>;
  inviteMember(shareId: string, name: string, perms: MemberPerms): Promise<{ memberId: string; code: string }>;
  inviteCode(memberId: string): string | null;
  updateMember(shareId: string, memberId: string, patch: { name?: string; perms?: MemberPerms }): MutateResult;
  revokeMember(shareId: string, memberId: string): Promise<void>;
  remoteMembers(shareId: string): Promise<RemoteMemberStatus[]>;
  deleteShare(shareId: string): Promise<void>;
  joinShare(code: string): Promise<ShareInfo>;
  leaveShare(shareId: string, deleteData: boolean): Promise<void>;
  syncOverview(): SyncOverview;
  syncNow(): Promise<SyncOverview>;
  relayHealth(): Promise<boolean>;

  saveFile(opts: { defaultName: string; filters: { name: string; extensions: string[] }[]; data: Uint8Array }): Promise<string | null>;
  printPage(): Promise<boolean>;
  printToPdf(defaultName: string): Promise<string | null>;
  showInFolder(path: string): void;

  exportBackup(): Promise<string | null>;
  restoreBackup(path?: string): Promise<boolean>;
  listBackups(): BackupInfo[];
  openBackupsFolder(): void;

  updateStatus(): UpdateStatus;
  checkForUpdates(): Promise<UpdateStatus>;
  installUpdate(): void;
}

export type ApiMethod = keyof Api;

export interface Events {
  changed: ChangeEvent;
  'sync-status': SyncOverview;
  'update-status': UpdateStatus;
}

export interface HueBridge {
  call<M extends ApiMethod>(method: M, ...args: Parameters<Api[M]>): Promise<Awaited<ReturnType<Api[M]>>>;
  on<E extends keyof Events>(event: E, cb: (payload: Events[E]) => void): () => void;
}
