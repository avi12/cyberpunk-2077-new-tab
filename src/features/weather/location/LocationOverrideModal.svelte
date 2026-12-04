<script lang="ts">
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import type { GeoLocation } from "@/lib/storage/schema";
  import CoordinateFields from "./CoordinateFields.svelte";
  import { emptyDraft, typedCoordinatesSchema } from "./coordinates";
  import iconMapPin from "@/assets/icons/places/map-pin.svg?raw";
  import iconSparkles from "@/assets/icons/symbols/sparkles.svg?raw";
  import LocationModeButton from "./LocationModeButton.svelte";
  import Modal from "@/ui/Modal.svelte";
  import type { AskedLocation } from "./geolocation";
  import { locationAccess, LocationRefusal, LocationSource, roundCoordinate } from "./geolocation";
  import { wait } from "@/lib/wait";

  const {
    isOpen,
    onSave,
    onClose,
    onFollowDevice,
    onStayDark,
    isFollowingDevice,
    isNightCity
  }: {
    isOpen: boolean;
    onSave: (location: GeoLocation) => void;
    onClose: () => void;
    onFollowDevice: () => Promise<AskedLocation>;
    onStayDark: () => void;
    isFollowingDevice: boolean;
    isNightCity: boolean;
  } = $props();

  const COORDINATES_ERROR = "Enter valid coordinates";

  const REFUSAL_MESSAGES: Record<LocationRefusal, string> = {
    [LocationRefusal.BLOCKED]: "This page is blocked from reading your location - allow it in your browser's site settings",
    [LocationRefusal.UNAVAILABLE]: "Nothing here could work out where you are - type your coordinates below instead",
    [LocationRefusal.TIMED_OUT]: "Your device took too long to answer - type your coordinates below instead"
  };

  const DEVICE_CAPTION = "Read from this device on every load, and never stored";

  const FOLLOW_LABEL = "Follow my location";

  const NIGHT_CITY_LABEL = "Stay in Night City";


  const NIGHT_CITY_CAPTION = "Stay dark - nothing scanned, traced or sent anywhere";

  const LOCATING_LABEL = "Locating...";

  /** Measured on Firefox: a press can finish in 21ms, which reads as a flicker rather than feedback. */
  const LOCATING_FLOOR_MS = 400;

  const CONNECTION_CAPTION = "This device wouldn't say, so this is where your connection puts you - type coordinates if it is off";


  let draft = $state(emptyDraft());
  let error = $state("");
  let isEditing = $state(false);
  let deviceAccess = $state<PermissionState | undefined>();
  let isLocating = $state(false);
  let asked = $state<AskedLocation | null>(null);

  const isDeviceLit = $derived.by(() => {
    if (isEditing) {
      return false;
    }

    /*
     * The last press outranks the permission: a browser can answer `granted` yet fail to place the
     * machine, and one that never granted can still be showing the reader's town via their connection.
     */
    if (asked) {
      return asked.isFound && isFollowingDevice;
    }

    if (deviceAccess && deviceAccess !== "granted") {
      return false;
    }

    return isFollowingDevice;
  });

  /** A blocked page is reported before the press, since the device refuses there instantly. */
  const deviceError = $derived.by(() => {
    if (asked) {
      return asked.isFound ? "" : REFUSAL_MESSAGES[asked.refusal];
    }

    if (deviceAccess === "denied") {
      return REFUSAL_MESSAGES[LocationRefusal.BLOCKED];
    }

    return "";
  });

  const deviceCaption = $derived.by(() => {
    const isFromConnection = asked?.isFound && asked.source === LocationSource.CONNECTION;

    return isFromConnection ? CONNECTION_CAPTION : DEVICE_CAPTION;
  });

  /** Re-read on every open, so a permission revoked in the browser's settings shows here. */
  $effect(() => {
    void isOpen;
    void locationAccess().then(access => (deviceAccess = access));
  });

  $effect(() => {
    if (!isOpen) {
      return;
    }

    draft = emptyDraft();
    error = "";
    asked = null;
    isLocating = false;
    isEditing = false;
  });


  /**
   * Only a fix from the device closes the panel: a town from the connection is a guess, so it stays
   * up for the reader to accept or type over.
   */
  async function followDevice() {
    if (isLocating) {
      return;
    }

    isLocating = true;
    asked = null;
    const locatingFloorElapsed = wait(LOCATING_FLOOR_MS);
    asked = await onFollowDevice();
    await locatingFloorElapsed;
    isLocating = false;

    /* Only the device answering proves the permission; the connection knows nothing about it. */
    const isDeviceProved = asked.isFound && asked.source === LocationSource.DEVICE;
    if (!isDeviceProved) {
      return;
    }

    deviceAccess = "granted";
    onClose();
  }

  function confirm(event: SubmitEvent) {
    event.preventDefault();

    if (isLocating) {
      return;
    }

    const parsed = typedCoordinatesSchema.safeParse({
      latitude: draft.latitude,
      longitude: draft.longitude
    });
    if (!parsed.success) {
      error = parsed.error.issues[0]?.message ?? COORDINATES_ERROR;

      return;
    }

    error = "";
    const latitude = roundCoordinate(parsed.data.latitude);
    const longitude = roundCoordinate(parsed.data.longitude);
    onSave({
      name: draft.name.trim() || `${latitude}, ${longitude}`,
      latitude,
      longitude
    });
    onClose();
  }
</script>

<Modal {isOpen} {onClose}>
  <header class="location__heading">
    <h2 class="cyber-dialog__title location__title">Weather location</h2>
  </header>

  <form class="stack" onfocusin={() => (isEditing = true)} onsubmit={confirm}>
    <fieldset class="location__group">
      <legend class="location__legend">On the grid</legend>

      <LocationModeButton
        analytics={AnalyticsAction.WEATHER_FOLLOW_DEVICE}
        icon={iconMapPin}
        isActive={isDeviceLit}
        isEnabled={!isLocating}
        isPulsing={isLocating}
        label={isLocating ? LOCATING_LABEL : FOLLOW_LABEL}
        onclick={() => void followDevice()} />
      {#if deviceError}
        <p class="cyber-error" role="alert">{deviceError}</p>
      {:else}
        <p class="location__caption">{deviceCaption}</p>
      {/if}

      <CoordinateFields
        {error}
        isDimmed={isDeviceLit || isNightCity}
        isEnabled={!isLocating}
        bind:draft />
    </fieldset>

    <fieldset class="location__group">
      <legend class="location__legend">Off the grid</legend>

      <LocationModeButton
        analytics={AnalyticsAction.WEATHER_NIGHT_CITY_USED}
        icon={iconSparkles}
        isActive={isNightCity}
        isEnabled={!isLocating}
        label={NIGHT_CITY_LABEL}
        onclick={onStayDark} />
      <p class="location__caption">{NIGHT_CITY_CAPTION}</p>
    </fieldset>
  </form>

  <footer class="location__actions">
    <button class="cyber-button cyber-button--ghost cyber-button--block" data-analytics={AnalyticsAction.WEATHER_LOCATION_CLOSED} onclick={onClose} type="button">Close</button>
  </footer>
</Modal>

<style>
  .location__heading {
    display: flex;
    gap: 1rem;
    justify-content: space-between;
    align-items: center;
  }

  .location__title {
    margin-bottom: 1rem;
    text-align: left;
  }

  .location__group {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    padding-top: 0.75rem;
    border: none;
    border-top: 1px solid var(--cp-outline);
  }

  .location__caption {
    display: block;
    color: var(--cp-text-dimmer);
    font-family: var(--cp-mono);
    font-size: 0.75rem;
    line-height: 1rem;
  }

  .location__legend {
    padding: 0;
    color: var(--cp-primary);
    font-family: var(--cp-mono);
    font-size: 0.75rem;
    line-height: 1rem;
    text-transform: uppercase;
  }

  .location__actions {
    margin-top: 1rem;
  }
</style>
