import { coordinatesSchema } from "@/features/weather/location/geolocation";
import { conditionFor, weatherReadingSchema, WeatherRefusal } from "@/features/weather/model";
import { fetchJson } from "@/lib/fetch";
import { originAccess } from "@/lib/permissions";
import type { GeoLocation } from "@/lib/storage/schema";
import { z } from "@/lib/validation/zod";

/**
 * Bing's weather is MSN's weather: the same service answers bing.com's weather card, msn.com/weather
 * and the Windows widget. Its CORS header is `*.msn.com`, which no extension origin matches, so the
 * read depends on the optional `api.msn.com` grant.
 */

const OVERVIEW_URL = "https://api.msn.com/weatherfalcon/weather/overview";

/** `wxt.config.ts` repeats this origin because the manifest is built before any of this is bundled. */
const BING_WEATHER_ORIGIN = `${new URL(OVERVIEW_URL).origin}/*`;

export const bingWeatherAccess = originAccess(BING_WEATHER_ORIGIN);

/** The key msn.com's own pages ship to every visitor; without it the service answers 401. */
const PUBLIC_API_KEY = "j5i4gDqHL6nGYwx5wi5kRhXjtf2c5qgFX9fzfk0TOo";

/** The service answers in the unit it is told, and `units` in the response repeats which one it used. */
const CELSIUS_REQUEST = "C";
const CELSIUS_SYMBOL = "°C";

/** English, because the condition words matched in `model.ts` are English. */
const LOCALE = "en-US";

const CLIENT_ID = "msftweather";

/** Loose at every level: the API is undocumented, so fields it adds must not fail the read. */
const overviewSchema = z.looseObject({
  units: z.looseObject({
    temperature: z.literal(CELSIUS_SYMBOL)
  }),
  responses: z.tuple(
    [
      z.looseObject({
        weather: z.tuple(
          [
            z.looseObject({
              current: z.looseObject({
                temp: weatherReadingSchema.shape.temperature,
                cap: weatherReadingSchema.shape.description
              })
            })
          ],
          z.unknown()
        )
      })
    ],
    z.unknown()
  )
});

function overviewUrl({ latitude, longitude }: z.infer<typeof coordinatesSchema>) {
  return `${OVERVIEW_URL}?${new URLSearchParams({
    apiKey: PUBLIC_API_KEY,
    lat: String(latitude),
    lon: String(longitude),
    units: CELSIUS_REQUEST,
    locale: LOCALE,
    ocid: CLIENT_ID,
    wrapodata: "false"
  })}`;
}

export async function readBingWeather(location: GeoLocation) {
  const isAllowed = await bingWeatherAccess.has();
  if (!isAllowed) {
    return WeatherRefusal.NO_ACCESS;
  }

  const parsedPlace = coordinatesSchema.safeParse(location);
  if (!parsedPlace.success) {
    return WeatherRefusal.NO_PLACE;
  }

  const overview = await fetchJson({
    url: overviewUrl(parsedPlace.data),
    schema: overviewSchema
  });
  if (!overview) {
    return WeatherRefusal.UNREACHABLE;
  }

  const { temp: temperature, cap: description } = overview.responses[0].weather[0].current;

  return {
    temperature: Math.round(temperature),
    condition: conditionFor(description),
    description
  };
}
