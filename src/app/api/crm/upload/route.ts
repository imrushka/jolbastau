import { UserError } from "@/lib/lms/errors";
import { route } from "@/lib/crm/api";
import { saveUpload } from "@/lib/crm/media";

/** Stores a file to be sent in a chat; the reply carries the link to pass to the send call. */
export const POST = route(async (req) => {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new UserError("Файл не получен");
  return saveUpload(file);
});
