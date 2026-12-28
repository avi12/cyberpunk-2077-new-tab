/** The part of a Zod schema a guard needs, so each side brings its own copy of Zod */
interface GuardSchema {
  safeParse: (value: unknown) =>
    | {
        success: true;
        data: unknown;
      }
    | {
        success: false;
      };
}

type Validated<Schema extends GuardSchema> = Extract<ReturnType<Schema["safeParse"]>, { success: true }>["data"];

/** The checked value is used as it is, never the parsed copy, so a transform or a stripped key is not applied */
export function createGuard<Schema extends GuardSchema>(schema: Schema) {
  return (value: unknown): value is Validated<Schema> => schema.safeParse(value).success;
}
