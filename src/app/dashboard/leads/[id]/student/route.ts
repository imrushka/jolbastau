import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { canSee, getViewer } from "@/lib/lms/access";
import { leadPerson } from "@/lib/lms/trials";

/**
 * «Записать на пробный» / «Оформить продажу» from a lead: makes sure the client exists
 * as a student (found by phone or created), links them, and continues to the LMS page.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  if (!canSee(viewer, "leads")) redirect("/dashboard");
  const { id } = await ctx.params;
  const nextParam = new URL(req.url).searchParams.get("next") ?? "";
  const next = nextParam.startsWith("/dashboard/") ? nextParam : "/dashboard/sales/new";

  // The person of this deal: the contact (found among students by phone, or created) or whoever the deal was made for.
  const studentId = await prisma.$transaction(async (tx) => {
    if (!(await tx.lead.findUnique({ where: { id }, select: { id: true } }))) return null;
    return (await leadPerson(tx, id)).studentId;
  });
  if (!studentId) redirect("/dashboard/leads");
  redirect(`${next}${next.includes("?") ? "&" : "?"}student=${studentId}`);
}
