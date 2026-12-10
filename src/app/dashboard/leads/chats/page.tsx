import { requireSection } from "@/lib/lms/access";
import { Chats } from "../_crm/Chats";

export const metadata = { title: "Чаты" };

export default async function ChatsPage() {
  await requireSection("leads");
  return <Chats />;
}
