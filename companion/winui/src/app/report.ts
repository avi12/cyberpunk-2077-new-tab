import { NoticeIcon, showNotice } from "winui-svelte/notice";

import { createReport } from "#src/setup/report.ts";
import type { MessageKind } from "#src/setup/report.ts";

const ICON_OF_KIND: Record<MessageKind, NoticeIcon> = {
  information: NoticeIcon.INFORMATION,
  error: NoticeIcon.ERROR
};

/** Console lines when launched from a terminal, a message box otherwise; `settled` waits for the box */
export function createAppReport() {
  const pending: Promise<unknown>[] = [];
  const report = createReport({
    showMessage({ title, text, kind }) {
      pending.push(
        showNotice({
          title,
          message: text,
          icon: ICON_OF_KIND[kind]
        })
      );
    }
  });
  return {
    report,
    settled: () => Promise.allSettled(pending)
  };
}
