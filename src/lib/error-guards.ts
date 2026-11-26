import { z } from "@/lib/zod";
import { createGuard } from "@/lib/zod-guard";

export const isError = createGuard(z.instanceof(Error));
