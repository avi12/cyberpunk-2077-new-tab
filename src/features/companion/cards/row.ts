import { z } from "@/lib/validation/zod";

/**
 * The last measured row height, so placeholders match from the first frame. In `localStorage` because
 * it must be read synchronously - an async height arrives a frame late and shifts the layout. Only
 * trusted at the width it was taken at, since narrower columns wrap.
 */

const ROW_KEY = "copilotRow";

const rowSchema = z.object({
  width: z.number().positive(),
  height: z.number().positive()
});

type Row = z.infer<typeof rowSchema>;

export function rememberedRow() {
  try {
    const parsed = rowSchema.safeParse(JSON.parse(localStorage.getItem(ROW_KEY) ?? "null"));

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function rememberRow(row: Row) {
  localStorage.setItem(ROW_KEY, JSON.stringify(row));
}
