/**
 * What the extension and the companion app say to each other over native messaging. The app compiles
 * this same file, so it stays free of imports, enums and browser or Node APIs.
 *
 * The two update independently, so this only grows: an installed copy still uses every name here.
 */

/** The name Edge finds the app's native messaging host by */
export const COMPANION_HOST_NAME = "com.avi12.cyber_journeys";

/** The record families; an answer files its records under the name that was asked for */
export const CompanionRequest = {
  JOURNEYS: "journeys",
  TIPS: "tips"
} as const;

export type CompanionRequest = (typeof CompanionRequest)[keyof typeof CompanionRequest];

/** Every `kind` the app answers */
export const CompanionRequestKind = {
  ...CompanionRequest,
  VERSION: "version",
  WATCH: "watch"
} as const;

export const CompanionRequestField = {
  KIND: "kind",
  PROFILE: "profile"
} as const;

export const CompanionAnswerField = {
  OK: "ok",
  ERROR: "error",
  VERSION: "version",
  IS_LICENSED: "isLicensed",
  /** False when the app is installed but quit */
  IS_RUNNING: "isRunning",
  /** False when the app is running but Edge wrote nothing of this kind */
  HAS_EDGE_DATA: "hasEdgeData",
  /** A watch is up */
  WATCHING: "watching",
  /** The family whose file moved, pushed by a watch */
  CHANGED: "changed",
  /** Pushed by a watch that was opened while the app was off */
  STARTED: "started"
} as const;

/** The app's tray menu item, which the extension quotes so the reader can find it */
export const RECONNECT_ITEM = "Reconnect to Edge";
