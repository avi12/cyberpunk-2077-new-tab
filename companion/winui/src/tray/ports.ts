import type { EdgeProfile } from "#src/core/edge-profile.ts";

export interface TrayIdentity {
  readonly displayName: string;
  readonly version: string;
  readonly authorUrl: string;
  readonly executablePath: string;
}

export interface InstallResult {
  readonly isConnected: boolean;
  readonly detail: string;
}

export interface PresencePort {
  hold(onStop: () => void): Promise<boolean>;
  release(): void;
}

export interface InstallPort {
  read(): {
    readonly isInstalled: boolean;
    readonly isPackaged: boolean;
    describe(): string;
  };
  tryPerform(): InstallResult;
}

export interface StartupPort {
  isEnabled(): boolean;
  isManagedByWindows(): boolean;
  set(isEnabled: boolean): boolean;
}

export type ProfileEntry = Readonly<EdgeProfile>;

export interface ProfilesPort {
  list(): readonly ProfileEntry[];
  isChoosable(profiles: readonly ProfileEntry[]): boolean;
  settle(profiles: readonly ProfileEntry[]): string;
  write(directory: string): void;
  clear(): void;
  watch(onChanged: () => void): { close(): void } | undefined;
}

export interface LogPort {
  write(message: string): void;
  filePath(): string;
}

export interface ShellPort {
  start(options: { executable: string; argument: string }): void;
  open(target: string): void;
  reveal(path: string): void;
}

export interface RuntimePort {
  readonly canUpdateItself: boolean;
  requestUpdateCheck(): Promise<unknown>;
  onUpdateAvailable(listener: (details: { version?: string }) => void): () => void;
  reload(): void;
  prune(): Promise<void>;
  installedVersion(): Promise<string>;
  takeOverFromPackage(): void;
  /** Whether Steam replaces the app in its library while a copy of it runs */
  readonly isUpdatedBySteam?: boolean;
  fileExists(path: string): boolean;
  directoryExists(path: string): boolean;
}

export interface Balloon {
  readonly title: string;
  readonly body: string;
}

export interface TrayHandle {
  notify(balloon: Balloon): void;
  remove(): void;
}

export interface Scheduled {
  stop(): void;
}

export interface Scheduler {
  repeat(options: { firstMilliseconds: number; everyMilliseconds: number; run: () => void }): Scheduled;
}
