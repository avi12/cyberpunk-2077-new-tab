import type { ComponentProps } from "svelte";
import { runOnUiThread } from "winui-svelte/thread";

import { describeError } from "#src/core/errors.ts";
import type { PickerPorts } from "#src/ui/picker-ports.ts";
import type ProfileWindow from "#src/ui/ProfileWindow.svelte";

export async function runPickerWindow({
  createPorts,
  iconPath,
  audit
}: {
  createPorts(): PickerPorts;
  iconPath: string;
  audit?: ComponentProps<typeof ProfileWindow>["audit"];
}) {
  await runOnUiThread(async () => {
    const ports = createPorts();
    const { mountControl } = await import("winui-svelte");
    const { runWindow } = await import("winui-svelte/window");
    const { default: profileWindow } = await import("#src/ui/ProfileWindow.svelte");
    await runWindow({
      onStart() {
        mountControl({
          component: profileWindow,
          props: {
            ports,
            iconPath,
            audit
          }
        });
      },
      onerror({ error }) {
        const message = describeError(error);
        ports.log.write(`picker: ${message}`);
      }
    });
  });
}
