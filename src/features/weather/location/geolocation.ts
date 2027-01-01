import { nonEmptyTextSchema } from "@/features/companion/model";
import { fetchJson } from "@/lib/fetch";
import type { GeoLocation } from "@/lib/storage/schema";
import { geoLocationSchema } from "@/lib/storage/schema";
import { z } from "@/lib/validation/zod";

const POSITION_MAX_AGE_MS = 120_000;
const POSITION_TIMEOUT_MS = 8000;

/** Long enough to outlast a browser that raises a prompt and the human reading it. */
const ASKED_TIMEOUT_MS = 120_000;

const REVERSE_GEOCODE_URL = "https://api.bigdatacloud.net/data/reverse-geocode-client";

/**
 * City-level location by IP, for devices that will not place themselves. Keyless and CORS-open, so it
 * needs no permission. A VPN moves it, which is why the panel says where a reading came from.
 */
const CONNECTION_LOCATION_URL = "https://ipwho.is/";

const REVERSE_GEOCODE_LANGUAGE = "en";

const COORDINATE_DECIMALS = 4;

/**
 * Chromium grants the manifest's `geolocation` to extension pages outright, so this reads `granted`
 * there. `prompt` counts as no: reading the device on load would raise an unasked-for prompt.
 */
export async function locationAccess() {
  try {
    const status = await navigator.permissions.query({ name: "geolocation" });

    return status.state;
  } catch {
    return "prompt";
  }
}

function roundCoordinate(value: number) {
  return Number(value.toFixed(COORDINATE_DECIMALS));
}

export enum LocationRefusal {
  BLOCKED = "blocked",
  UNAVAILABLE = "unavailable",
  TIMED_OUT = "timed-out"
}

function refusalFor(error: GeolocationPositionError) {
  if (error.code === error.PERMISSION_DENIED) {
    return LocationRefusal.BLOCKED;
  }

  if (error.code === error.TIMEOUT) {
    return LocationRefusal.TIMED_OUT;
  }

  return LocationRefusal.UNAVAILABLE;
}

function isRefusal(answer: GeolocationCoordinates | LocationRefusal): answer is LocationRefusal {
  return typeof answer === "string";
}

function currentPosition(timeoutMs: number) {
  return new Promise<GeolocationCoordinates | LocationRefusal>(resolve => {
    if (!navigator.geolocation) {
      resolve(LocationRefusal.UNAVAILABLE);

      return;
    }

    navigator.geolocation.getCurrentPosition(
      position => resolve(position.coords),
      error => resolve(refusalFor(error)),
      {
        timeout: timeoutMs,
        maximumAge: POSITION_MAX_AGE_MS
      }
    );
  });
}

const coordinatesSchema = geoLocationSchema.omit({ name: true });

/** The service answers `success: false` rather than an error status when it will not say. */
const connectionPlaceSchema = coordinatesSchema.extend({
  success: z.literal(true),
  city: nonEmptyTextSchema.optional(),
  region: nonEmptyTextSchema.optional(),
  country: nonEmptyTextSchema.optional()
});

/** A place with no name of its own is called by its coordinates. */
export function placeNamed(place: z.infer<typeof coordinatesSchema> & { name?: string }) {
  const latitude = roundCoordinate(place.latitude);
  const longitude = roundCoordinate(place.longitude);

  return {
    name: place.name || `${latitude}, ${longitude}`,
    latitude,
    longitude
  };
}

async function connectionLocation() {
  const place = await fetchJson({
    url: CONNECTION_LOCATION_URL,
    schema: connectionPlaceSchema
  });
  if (!place) {
    return null;
  }

  return placeNamed({
    ...place,
    name: place.city ?? place.region ?? place.country
  });
}

/** Fields are non-empty when present, which the `??` chain below relies on. */
const placeSchema = z.object({
  city: nonEmptyTextSchema.optional(),
  locality: nonEmptyTextSchema.optional(),
  principalSubdivision: nonEmptyTextSchema.optional(),
  countryName: nonEmptyTextSchema.optional()
});

async function reverseGeocode({ latitude, longitude }: z.infer<typeof coordinatesSchema>) {
  const place = await fetchJson({
    url: `${REVERSE_GEOCODE_URL}?${new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      localityLanguage: REVERSE_GEOCODE_LANGUAGE
    })}`,
    schema: placeSchema
  });

  return place?.city ?? place?.locality ?? place?.principalSubdivision ?? place?.countryName;
}

/** Never prompts: without an outright grant, or on a refusal, the connection is asked instead. */
async function detectLocation(signal: AbortSignal) {
  if ((await locationAccess()) !== "granted") {
    return connectionLocation();
  }

  const answer = await currentPosition(POSITION_TIMEOUT_MS);
  if (signal.aborted) {
    return null;
  }

  if (isRefusal(answer)) {
    return connectionLocation();
  }

  return locationFrom(answer);
}

/** Validated before the coordinates are sent to a third party or written into a setting. */
async function locationFrom(coords: GeolocationCoordinates) {
  const parsed = coordinatesSchema.safeParse({
    latitude: roundCoordinate(coords.latitude),
    longitude: roundCoordinate(coords.longitude)
  });
  if (!parsed.success) {
    return null;
  }

  return placeNamed({
    ...parsed.data,
    name: await reverseGeocode(parsed.data)
  });
}

/** A miss is not kept: access can be granted later, and the next read must be free to find it. */
let sharedLocationRead: Promise<GeoLocation | null> | null = null;

let detection = new AbortController();

export enum LocationSource {
  DEVICE = "device",
  CONNECTION = "connection"
}

/**
 * The fix is never stored, so this forgets all of it, and a read still waiting on the device sends
 * nothing on. The geolocation permission stays: Chromium
 * refuses it as optional, so the manifest requires it.
 */
export function forgetDeviceLocation() {
  detection.abort();
  sharedLocationRead = null;
}

/**
 * An accepted fix becomes the shared read, because a browser may keep saying `prompt` after answering
 * and a second read would be guarded away and overwrite the fix with nothing.
 */
export function keepDeviceLocation(location: GeoLocation) {
  sharedLocationRead = Promise.resolve(location);
}

/**
 * Skips the access guard so the browser can prompt - only from a reader's press. Throws once aborted,
 * before the coordinates or the connection go to anyone, since the reader may have opted out meanwhile.
 */
export async function askDeviceLocation(signal: AbortSignal) {
  const answer = await currentPosition(ASKED_TIMEOUT_MS);
  signal.throwIfAborted();
  const fromDevice = isRefusal(answer) ? null : await locationFrom(answer);
  signal.throwIfAborted();

  if (fromDevice) {
    return {
      isFound: true as const,
      source: LocationSource.DEVICE as const,
      location: fromDevice
    };
  }

  const fromConnection = await connectionLocation();
  if (!fromConnection) {
    return {
      isFound: false as const,
      /* Coordinates that could not be made into a place count as `unavailable`. */
      refusal: isRefusal(answer) ? answer : LocationRefusal.UNAVAILABLE
    };
  }

  return {
    isFound: true as const,
    source: LocationSource.CONNECTION as const,
    location: fromConnection
  };
}

export type AskedLocation = Awaited<ReturnType<typeof askDeviceLocation>>;

export function deviceLocation() {
  if (sharedLocationRead) {
    return sharedLocationRead;
  }

  detection = new AbortController();
  const read = detectLocation(detection.signal);
  sharedLocationRead = read;
  void read.then(fix => {
    const isMissStillShared = !fix && sharedLocationRead === read;
    if (isMissStillShared) {
      sharedLocationRead = null;
    }
  });

  return read;
}
