import path from "node:path";

import { defineMenu, MenuItemKind } from "winui-svelte/tray/menu";
import type { MenuIds } from "winui-svelte/tray/menu";

import { RECONNECT_ITEM } from "#src/core/shared.ts";

const TRAY_ICON_FOLDER = "tray";

export const MENU_ICON_NAMES = ["status", "reconnect", "open", "logs", "startup", "version", "author", "quit"] as const;

const MENU_LABELS = {
  RECONNECT: RECONNECT_ITEM,
  PROFILES: "Open",
  LOGS: "Open logs",
  STARTUP_MANAGED: "Start with Windows…",
  STARTUP: "Start with Windows",
  AUTHOR: "Author: Avi",
  QUIT: "Quit"
} as const;

export interface TrayMenuContext {
  status(): string;
  version: string;
  isProfileChoiceOffered(): boolean;
  isStartManagedByWindows(): boolean;
  isStartingWithWindows(): boolean;
  iconDirectory: string;
  reconnect(): void;
  openProfiles(): void;
  openLogs(): void;
  toggleStartup(): void;
  openAuthor(): void;
  quit(): void;
}

export function iconDirectoryOf(iconPath: string) {
  return path.join(path.dirname(iconPath), TRAY_ICON_FOLDER);
}

export function createTrayMenu(context: TrayMenuContext) {
  function iconOf(name: (typeof MENU_ICON_NAMES)[number]) {
    return { tinted: path.join(context.iconDirectory, `${name}.png`) };
  }

  function startupLabel() {
    return context.isStartManagedByWindows() ? MENU_LABELS.STARTUP_MANAGED : MENU_LABELS.STARTUP;
  }

  function isStartupChecked() {
    const isManaged = context.isStartManagedByWindows();
    return !isManaged && context.isStartingWithWindows();
  }

  return defineMenu([
    {
      kind: MenuItemKind.COMMAND,
      id: "status",
      label: () => context.status(),
      icon: iconOf("status"),
      isEnabled: false
    },
    {
      kind: MenuItemKind.SEPARATOR,
      id: "line-status"
    },
    {
      kind: MenuItemKind.COMMAND,
      id: "reconnect",
      label: MENU_LABELS.RECONNECT,
      icon: iconOf("reconnect"),
      onselect: context.reconnect
    },
    {
      kind: MenuItemKind.COMMAND,
      id: "profiles",
      label: MENU_LABELS.PROFILES,
      icon: iconOf("open"),
      isBold: true,
      isVisible: () => context.isProfileChoiceOffered(),
      onselect: context.openProfiles
    },
    {
      kind: MenuItemKind.COMMAND,
      id: "logs",
      label: MENU_LABELS.LOGS,
      icon: iconOf("logs"),
      onselect: context.openLogs
    },
    {
      kind: MenuItemKind.CHECK,
      id: "startup",
      label: startupLabel,
      icon: iconOf("startup"),
      isChecked: isStartupChecked,
      onselect: context.toggleStartup
    },
    {
      kind: MenuItemKind.SEPARATOR,
      id: "line-about"
    },
    {
      kind: MenuItemKind.COMMAND,
      id: "version",
      label: `Version: ${context.version}`,
      icon: iconOf("version"),
      isEnabled: false
    },
    {
      kind: MenuItemKind.COMMAND,
      id: "author",
      label: MENU_LABELS.AUTHOR,
      icon: iconOf("author"),
      onselect: context.openAuthor
    },
    {
      kind: MenuItemKind.SEPARATOR,
      id: "line-quit"
    },
    {
      kind: MenuItemKind.COMMAND,
      id: "quit",
      label: MENU_LABELS.QUIT,
      icon: iconOf("quit"),
      onselect: context.quit
    }
  ]);
}

export type TrayMenuId = MenuIds<ReturnType<typeof createTrayMenu>>;
