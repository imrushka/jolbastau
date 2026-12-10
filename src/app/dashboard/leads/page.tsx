import { requireSection } from "@/lib/lms/access";
import { Board } from "./_crm/Board";

export const metadata = { title: "Лиды" };

export default async function LeadsPage() {
  await requireSection("leads");
  return <Board />;
}
