import { route } from "@/lib/crm/api";
import { getBoard } from "@/lib/crm/queries";

export const GET = route(async (req, viewer) => getBoard(new URL(req.url).searchParams.get("q") ?? "", { id: viewer.id, name: viewer.name }));
