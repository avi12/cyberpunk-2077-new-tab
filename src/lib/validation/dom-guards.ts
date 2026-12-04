import { z } from "./zod";
import { createLazyGuard } from "./zod-guard";

export const isElement = createLazyGuard(() => z.instanceof(Element));
export const isHtmlElement = createLazyGuard(() => z.instanceof(HTMLElement));
export const isInputElement = createLazyGuard(() => z.instanceof(HTMLInputElement));
export const isLinkElement = createLazyGuard(() => z.instanceof(HTMLLinkElement));
