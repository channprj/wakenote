import { activity } from "./activity";
import { backend } from "./backend";
import { common } from "./common";
import { costs } from "./costs";
import { dictation } from "./dictation";
import { meetings } from "./meetings";
import { models } from "./models";
import { reports } from "./reports";
import { settings } from "./settings";
import { shell } from "./shell";
import { transcripts } from "./transcripts";

/** Korean by English text, split by where the text is shown. */
export const ko = {
  ...common,
  ...shell,
  ...settings,
  ...models,
  ...dictation,
  ...meetings,
  ...transcripts,
  ...reports,
  ...activity,
  ...costs,
  ...backend,
};
