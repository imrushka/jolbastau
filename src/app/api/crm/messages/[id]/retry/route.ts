import { route } from "@/lib/crm/api";
import { retryMessage } from "@/lib/crm/outbound";

export const POST = route<{ id: string }>(async (_req, _viewer, { id }) => {
  await retryMessage(id);
  return { ok: true };
});
