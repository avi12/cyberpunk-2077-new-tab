import { LATITUDE_MAX, LATITUDE_MIN, LONGITUDE_MAX, LONGITUDE_MIN } from "@/lib/storage/schema";
import { z } from "@/lib/validation/zod";

function coordinateSchema({ min, max, label }: { min: number; max: number; label: string }) {
  const mustBeANumber = `${label} must be a number`;
  const mustBeInRange = `${label} must be between ${min} and ${max}`;

  return z
    .string()
    .trim()
    .min(1, mustBeANumber)
    .transform(Number)
    .pipe(z.number(mustBeANumber).min(min, mustBeInRange).max(max, mustBeInRange));
}

export const typedCoordinatesSchema = z.object({
  latitude: coordinateSchema({
    min: LATITUDE_MIN,
    max: LATITUDE_MAX,
    label: "Latitude"
  }),
  longitude: coordinateSchema({
    min: LONGITUDE_MIN,
    max: LONGITUDE_MAX,
    label: "Longitude"
  })
});

export function emptyDraft() {
  return {
    name: "",
    latitude: "",
    longitude: ""
  };
}
