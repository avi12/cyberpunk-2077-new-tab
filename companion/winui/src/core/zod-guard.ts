import { z } from "zod";

/** A type guard from a schema; the value is validated in place and used as it is, never as a parsed copy */
export function createGuard<Schema extends z.ZodType>(schema: Schema) {
  return (value: unknown): value is z.infer<Schema> => schema.safeParse(value).success;
}

export const isText = createGuard(z.string());
