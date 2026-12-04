import { z } from "./zod";
import { createGuard } from "./zod-guard";

export const isError = createGuard(z.instanceof(Error));
