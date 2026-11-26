import type { z } from "@/lib/zod";

/** The checked value is used as it is, never the parsed copy, so a transform or a stripped key is not applied */
export function createGuard<Schema extends z.ZodType>(schema: Schema) {
  return (value: unknown): value is z.infer<Schema> => schema.safeParse(value).success;
}

/** For browser-only classes: a schema built at import time would throw when WXT imports an entrypoint in Node */
export function createLazyGuard<Schema extends z.ZodType>(getSchema: () => Schema) {
  let schema: Schema | undefined;

  return (value: unknown): value is z.infer<Schema> => (schema ??= getSchema()).safeParse(value).success;
}
