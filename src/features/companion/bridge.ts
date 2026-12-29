import { CompanionAnswer, MessageType, sendMessage } from "@/lib/messaging";
import {
  companionAnsweredItem,
  companionSetupStartedItem,
  type CompanionSnapshot,
  journeysSnapshotItem,
  type StorageItem,
  tipsSnapshotItem
} from "@/lib/storage/items";
import { CompanionRequest } from "@/shared/companion-protocol";

/**
 * The companion app reads Edge's journeys and Copilot tips, since an extension cannot open a browser
 * profile file. It is spoken to from the background script: `nativeMessaging` is optional, and a page
 * already open when it is granted never gets the API binding.
 */
export const NATIVE_MESSAGING = "nativeMessaging";

export const COMPANION_NAME = "Copilot Journeys companion";

/** Always the newest installer: the companion's release workflow replaces it in place. */
export const COMPANION_DOWNLOAD_URL =
  "https://github.com/avi12/cyberpunk-2077-new-tab/releases/download/companion-feed/cyber-journeys-setup.exe";

/** Matches Edge, which shows three cards across both families. */
export const MAX_CARDS = 3;

export enum CompanionState {
  LOADING = "loading",
  CONNECTED = "connected",
  SETUP_NEEDED = "setupNeeded",
  PERMISSION_NEEDED = "permissionNeeded",
  COMPANION_OFFLINE = "companionOffline",
  /** Installed and answering, but quit from its tray. */
  COMPANION_NOT_RUNNING = "companionNotRunning",
  /** The app is running, but Edge wrote nothing - fixed by Edge's Copilot mode and Journeys switches. */
  EDGE_HAS_NOTHING = "edgeHasNothing",
  /** Granted, but the worker that answered predates the grant - see `CompanionAnswer.unbound`. */
  LINKING = "linking"
}

/** The app was reached. Not reaching it is thrown as `CompanionUnreachable` instead. */
export interface CompanionRead<TCard> {
  state: CompanionState;
  cards: TCard[];
}

const ANSWERED_STATES = [CompanionState.CONNECTED, CompanionState.EDGE_HAS_NOTHING];

/** Only an answer from the app may empty the row - failing to reach it says nothing about the cards. */
export function hasCompanionSpoken(state: CompanionState) {
  return ANSWERED_STATES.includes(state);
}

/** Thrown rather than returned so `Promise.allSettled` can hold one family's failure beside the other's cards. */
export class CompanionUnreachable extends Error {
  constructor(readonly state: CompanionState) {
    super(state);
    this.name = "CompanionUnreachable";
  }
}

const SNAPSHOTS: Record<CompanionRequest, StorageItem<CompanionSnapshot | null>> = {
  [CompanionRequest.JOURNEYS]: journeysSnapshotItem,
  [CompanionRequest.TIPS]: tipsSnapshotItem
};

/**
 * Shared by the page and the worker's timer. An empty answer is never kept: the row opens on the
 * snapshot, so a stored emptiness would blank every new tab until the unreachable app replaced it.
 */
export async function rememberCompanion({ request, raw }: { request: CompanionRequest; raw: unknown[] }) {
  if (raw.length === 0) {
    return;
  }

  await SNAPSHOTS[request].setValue({
    fetchedAtMs: Temporal.Now.instant().epochMilliseconds,
    raw
  });
}

interface CompanionFamily<TCard> {
  request: CompanionRequest;
  parse: (raw: unknown) => TCard[];
}

/**
 * The row opens on this because a fresh journeys read copies a database of tens of megabytes. Raw
 * records are stored rather than cards, so expiry and the day's tips are re-evaluated on every read.
 */
export async function rememberedCompanion<TCard>({ request, parse }: CompanionFamily<TCard>) {
  const cached = await SNAPSHOTS[request].getValue();

  return parse(cached?.raw);
}

/**
 * Always asks the app, never the snapshot: a snapshot once answered in its place for an hour, so a
 * stopped app went on being reported as connected.
 */
export async function readCompanion<TCard>({ request, parse }: CompanionFamily<TCard>) {
  // Holding the permission proves the setup happened, whatever the stored flag says (e.g. a profile
  // whose local storage was lost). The flag only covers the window between asking and granting.
  const isCompanionAllowed = await browser.permissions.contains({ permissions: [NATIVE_MESSAGING] });
  const isSetupStarted = isCompanionAllowed || (await companionSetupStartedItem.getValue());
  if (!isSetupStarted) {
    throw new CompanionUnreachable(CompanionState.SETUP_NEEDED);
  }

  if (!isCompanionAllowed) {
    throw new CompanionUnreachable(CompanionState.PERMISSION_NEEDED);
  }

  const result = await sendMessage(MessageType.READ_COMPANION, request).catch(() => null);
  if (!result || result.answer === CompanionAnswer.SILENT) {
    throw new CompanionUnreachable(CompanionState.COMPANION_OFFLINE);
  }

  // `unbound` is the worker saying it holds no binding to send with, so the app was never reached.
  if (result.answer === CompanionAnswer.UNBOUND) {
    throw new CompanionUnreachable(CompanionState.LINKING);
  }

  await companionAnsweredItem.setValue(true);

  if (result.answer === CompanionAnswer.NOT_RUNNING) {
    throw new CompanionUnreachable(CompanionState.COMPANION_NOT_RUNNING);
  }

  if (result.answer === CompanionAnswer.NOTHING_TO_READ) {
    return {
      state: CompanionState.EDGE_HAS_NOTHING,
      cards: []
    };
  }

  await rememberCompanion({
    request,
    raw: result.records
  });

  return {
    state: CompanionState.CONNECTED,
    cards: parse(result.records)
  };
}
