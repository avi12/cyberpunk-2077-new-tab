import { PromptTargetId, withShippedPromptTarget } from "@/features/companion/prompt/prompt-target";
import { ICON_NAMES } from "@/features/netlinks/icons/choices";
import { z } from "@/lib/validation/zod";

import { DEFAULT_WIDGET_ORDER, DEFAULT_WIDGETS } from "./defaults";
import {
  activeSearchEngineItem,
  backgroundBrightnessItem,
  backgroundItem,
  backgroundMediaTypeItem,
  backgroundMediaVersionItem,
  bookmarksItem,
  categoryOrderItem,
  collapsedCategoriesItem,
  colorThemeItem,
  displayPreferencesItem,
  hourCycleItem,
  playSoundsItem,
  promptTargetItem,
  scanLinesModeItem,
  tabFaviconItem,
  tabTitleItem,
  userNameItem,
  widgetOrderItem,
  widgetsItem
} from "./items";
import type { Widget } from "./schema";
import {
  backgroundBrightnessSchema,
  BackgroundMediaType,
  bookmarkSchema,
  ColorTheme,
  displayPreferencesSchema,
  HourCycle,
  ScanLinesMode,
  SearchEngineId,
  widgetSchema
} from "./schema";
import { Setting } from "./setting.svelte";

/** Appends widgets shipped since the last save and drops retired ones. */
function withShippedWidgets(stored: Widget[]) {
  const shipped = stored.filter(widget => DEFAULT_WIDGETS.some(({ id }) => id === widget.id));

  return [...shipped, ...DEFAULT_WIDGETS.filter(({ id }) => !shipped.some(widget => widget.id === id))];
}

function withShippedWidgetIds(stored: string[]) {
  const shipped = stored.filter(id => DEFAULT_WIDGET_ORDER.includes(id));

  return [...shipped, ...DEFAULT_WIDGET_ORDER.filter(id => !shipped.includes(id))];
}

export const settings = {
  bookmarks: new Setting({
    item: bookmarksItem,
    schema: z.array(bookmarkSchema)
  }),
  categoryOrder: new Setting({
    item: categoryOrderItem,
    schema: z.array(z.string())
  }),
  collapsedCategories: new Setting({
    item: collapsedCategoriesItem,
    schema: z.record(z.string(), z.boolean())
  }),
  promptTarget: new Setting({
    item: promptTargetItem,
    schema: z.enum(PromptTargetId).nullable(),
    normalize: withShippedPromptTarget
  }),
  activeSearchEngine: new Setting({
    item: activeSearchEngineItem,
    schema: z.enum(SearchEngineId)
  }),
  colorTheme: new Setting({
    item: colorThemeItem,
    schema: z.enum(ColorTheme)
  }),
  displayPreferences: new Setting({
    item: displayPreferencesItem,
    schema: displayPreferencesSchema
  }),
  background: new Setting({
    item: backgroundItem,
    schema: z.string()
  }),
  backgroundBrightness: new Setting({
    item: backgroundBrightnessItem,
    schema: backgroundBrightnessSchema
  }),
  backgroundMediaType: new Setting({
    item: backgroundMediaTypeItem,
    schema: z.enum(BackgroundMediaType)
  }),
  backgroundMediaVersion: new Setting({
    item: backgroundMediaVersionItem,
    schema: z.number()
  }),
  userName: new Setting({
    item: userNameItem,
    schema: z.string()
  }),
  widgets: new Setting({
    item: widgetsItem,
    schema: z.array(widgetSchema),
    normalize: withShippedWidgets
  }),
  widgetOrder: new Setting({
    item: widgetOrderItem,
    schema: z.array(z.string()),
    normalize: withShippedWidgetIds
  }),
  scanLinesMode: new Setting({
    item: scanLinesModeItem,
    schema: z.enum(ScanLinesMode)
  }),
  tabTitle: new Setting({
    item: tabTitleItem,
    schema: z.string()
  }),
  tabFavicon: new Setting({
    item: tabFaviconItem,
    schema: z.enum(ICON_NAMES)
  }),
  playSounds: new Setting({
    item: playSoundsItem,
    schema: z.boolean()
  }),
  hourCycle: new Setting({
    item: hourCycleItem,
    schema: z.enum(HourCycle).nullable()
  })
};

/** A setting that cannot be read stays on its fallback: the page waits for this, so it never rejects. */
export async function loadSettings() {
  await Promise.allSettled(Object.values(settings).map(setting => setting.load()));
}

/** Type-erased, for code that walks every setting. */
interface AnySetting {
  current: unknown;
  readonly schema: z.ZodType;
  set(value: unknown): Promise<void>;
}

export const allSettings: Record<keyof typeof settings, AnySetting> = settings;
