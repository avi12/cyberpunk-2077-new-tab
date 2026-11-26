import type { z } from "@/lib/zod";

/** The checked value is used as it is, never the parsed copy, so a transform or a stripped key is not applied */
export function createGuard<Schema extends z.ZodType>(schema: Schema) {
  return (value: unknown): value is z.infer<Schema> => schema.safeParse(value).success;
}
