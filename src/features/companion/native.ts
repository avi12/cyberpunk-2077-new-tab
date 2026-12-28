import { CompanionAnswer } from "@/lib/messaging";
import { z } from "@/lib/validation/zod";
import {
  COMPANION_HOST_NAME,
  CompanionAnswerField,
  type CompanionRequest,
  CompanionRequestField
} from "@/shared/companion-protocol";

/**
 * The records are filed under the request's name. Either marker proves the app is installed, since
 * only it can send them: `isRunning` is the resident half being up, and `hasEdgeData` false means
 * Edge wrote nothing.
 */
const answerSchema = z.looseObject({
  [CompanionAnswerField.OK]: z.boolean(),
  [CompanionAnswerField.IS_RUNNING]: z.boolean().optional(),
  [CompanionAnswerField.HAS_EDGE_DATA]: z.boolean().optional()
});

/** An app too old to send either marker reads as silent. */
function refusalAnswer({ isRunning, hasEdgeData }: z.infer<typeof answerSchema>) {
  if (isRunning === false) {
    return CompanionAnswer.NOT_RUNNING;
  }

  if (hasEdgeData === false) {
    return CompanionAnswer.NOTHING_TO_READ;
  }

  return CompanionAnswer.SILENT;
}

/** An app older than the request answers about journeys whatever it was asked, so a missing list is empty. */
const recordsSchema = z.array(z.unknown()).catch([]);

/**
 * Runs in the background worker, not the new tab: a page's API bindings are never refreshed when an
 * optional permission is granted, so `sendNativeMessage` stays missing there until a reload. A worker
 * started after the grant has it.
 */
export async function readCompanionRecords(request: CompanionRequest) {
  // A worker older than the grant holds no binding, which asking again fixes - unlike a missing app.
  if (!browser.runtime.sendNativeMessage) {
    return {
      answer: CompanionAnswer.UNBOUND,
      records: []
    };
  }

  const response = await browser.runtime
    .sendNativeMessage(COMPANION_HOST_NAME, { [CompanionRequestField.KIND]: request })
    .catch(() => null);
  const parsed = answerSchema.safeParse(response);
  if (!parsed.success) {
    return {
      answer: CompanionAnswer.SILENT,
      records: []
    };
  }

  if (!parsed.data.ok) {
    return {
      answer: refusalAnswer(parsed.data),
      records: []
    };
  }

  return {
    answer: CompanionAnswer.READ,
    records: recordsSchema.parse(parsed.data[request])
  };
}
