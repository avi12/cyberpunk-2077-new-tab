import type { z } from "./zod";

/** For browser-only classes: a schema built at import time would throw when WXT imports an entrypoint in Node */
export function createLazyGuard<Schema extends z.ZodType>(getSchema: () => Schema) {
  let schema: Schema | undefined;

  return (value: unknown): value is z.infer<Schema> => (schema ??= getSchema()).safeParse(value).success;
}
