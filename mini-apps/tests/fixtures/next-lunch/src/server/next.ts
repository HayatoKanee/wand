import createApp from "./app.ts";
import { nodeRuntime } from "./node.ts";

export const lunch = createApp(
  nodeRuntime(process.env.WAND_LUNCH_DB ?? ".wand/lunch.sqlite"),
);
