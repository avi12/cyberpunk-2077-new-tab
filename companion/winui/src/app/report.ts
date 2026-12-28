import { showNotice } from "winui-svelte/notice";

import { createReport } from "#src/setup/report.ts";

/** Console lines when launched from a terminal, a message box otherwise; `settled` waits for the box */
export function createAppReport() {
  const pending: Promise<unknown>[] = [];
  const report = createReport({
    showMessage({ title, text, kind }) {
      pending.push(
        showNotice({
          title,
          message: text,
          icon: kind
        })
      );
    }
  });
  return {
    report,
    settled: () => Promise.allSettled(pending)
  };
}
