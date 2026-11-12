import type { PickerPorts } from "../ui/picker-ports.ts";
import { runOnUiThread } from "winui-svelte/thread";

export async function runPickerWindow({ createPorts, iconPath }: {
  createPorts(): PickerPorts;
  iconPath: string;
}) {
  await runOnUiThread(async () => {
    const ports = createPorts();
    const { mountControl } = await import("winui-svelte");
    const { runWindow } = await import("winui-svelte/window");
    const { default: profileWindow } = await import("../ui/ProfileWindow.svelte");
    await runWindow({
      onStart() {
        mountControl({
          component: profileWindow,
          props: {
            ports,
            iconPath
          }
        });
      },
      onerror({ error }) {
        const message = error instanceof Error ? error.message : String(error);
        ports.log.write(`picker: ${message}`);
      }
    });
  });
}
