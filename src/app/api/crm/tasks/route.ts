import { route } from "@/lib/crm/api";
import { getOpenTasks } from "@/lib/crm/queries";

/** Every unfinished follow-up across all deals, for the «Задачи» view. */
export const GET = route(async () => ({ tasks: await getOpenTasks() }));
