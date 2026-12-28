import { createGuard } from "@/shared/guard";

import { z } from "./zod";

export const isError = createGuard(z.instanceof(Error));
