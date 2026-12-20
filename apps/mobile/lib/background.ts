import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { ready } from "./app";
/** Android runs this now and then, when there is a network, even if the app is closed. It sends what was saved and fetches what is new. */
const TASK = "kiranaq-sync";
TaskManager.defineTask(TASK, async () => { try { const c = await ready; if (c.state.phase === "in") await c.sync(); return BackgroundTask.BackgroundTaskResult.Success; } catch { return BackgroundTask.BackgroundTaskResult.Failed; } });
void ready.then(() => BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 15 })).catch(() => undefined);
