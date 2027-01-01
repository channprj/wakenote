import { t } from "@/i18n";
import type { MeetingStatus } from "./types";

/** Why the files of a meeting have to stay where they are, if they do. */
export function meetingTrashBlocker(
  status: MeetingStatus | undefined,
): string | null {
  if (status === "pending") {
    return t("It waits to be transcribed. Cancel that first.");
  }
  if (status === "processing") {
    return t("It is being transcribed. Cancel that first.");
  }
  return null;
}
