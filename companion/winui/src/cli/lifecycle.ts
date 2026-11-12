import { COMMAND } from "./command.ts";
import type { CliIdentity, CliOutput } from "./environment.ts";

export interface LifecyclePresence {
  isRunning(): Promise<boolean>;
  requestStop(): Promise<boolean>;
  waitUntilRunning(isRunning: boolean): Promise<boolean>;
  hold(onStop: () => void): Promise<boolean>;
  release(): void;
}

export interface LifecycleOptions {
  output: CliOutput;
  identity: CliIdentity;
  presence: LifecyclePresence;
}

/** Handed to the shell rather than started as a child, so the app outlives the console that asked */
export async function runStart({ output, identity, presence, shell, executablePath }: LifecycleOptions & {
  shell: {
    start(options: {
      executable: string;
      argument: string;
    }): void;
  };
  executablePath: string;
}) {
  if (await presence.isRunning()) {
    output.line(`${identity.appName} is already running`);
    return 0;
  }

  shell.start({
    executable: executablePath,
    argument: COMMAND.tray
  });

  if (!(await presence.waitUntilRunning(true))) {
    throw new Error(`${identity.appName} was started but never answered`);
  }

  output.line(`${identity.appName} is running - Edge is answered again`);
  return 0;
}

export async function runStop({ output, identity, presence }: LifecycleOptions) {
  if (!(await presence.isRunning())) {
    output.line(`${identity.appName} is not running`);
    return 0;
  }

  if (!(await presence.requestStop())) {
    throw new Error(`${identity.appName} is running but does not take a stop`);
  }

  if (!(await presence.waitUntilRunning(false))) {
    throw new Error(`${identity.appName} took the stop but is still running`);
  }

  output.line(`${identity.appName} has stopped - Edge is told no until it is started again`);
  return 0;
}

/** The app minus the tray icon: what a person runs to keep it alive without one */
export async function runInConsole({ output, identity, presence }: LifecycleOptions) {
  const { promise: stopped, resolve } = Promise.withResolvers<void>();
  if (!(await presence.hold(resolve))) {
    output.line(`${identity.appName} is already running`);
    return 0;
  }

  output.line(`${identity.appName} ${identity.version} is running - "${identity.appName} ${COMMAND.stop}" ends it`);
  await stopped;
  presence.release();
  output.line(`${identity.appName} has stopped`);
  return 0;
}
