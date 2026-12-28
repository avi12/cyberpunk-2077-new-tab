import { defaultProfile, resolveMenu } from "winui-svelte/tray/menu";

type MenuOptions<ItemId extends string> = Parameters<typeof resolveMenu<ItemId>>[0];

/** The lines a tray menu shows on a system that draws all of it */
export function menuLines<ItemId extends string>(items: MenuOptions<ItemId>["items"]) {
  return resolveMenu({
    items,
    profile: defaultProfile({ level: "full" })
  });
}
