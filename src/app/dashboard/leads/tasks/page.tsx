import { requireSection } from "@/lib/lms/access";
import { Tasks } from "../_crm/Tasks";

export const metadata = { title: "Задачи" };

export default async function LeadTasksPage() {
  await requireSection("leads");
  return <Tasks />;
}
