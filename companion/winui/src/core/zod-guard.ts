import { z } from "zod";

import { createGuard } from "./shared.ts";

export const isText = createGuard(z.string());
