import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { canSee, getViewer } from "@/lib/lms/access";
import { formatPhone, normalizePhone } from "@/lib/crm/phone";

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

  const studentId = await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({ where: { id }, include: { contact: true } });
    if (!lead) return null;
    if (lead.contact.studentId) return lead.contact.studentId;
    let found: string | null = null;
    if (lead.contact.phone) {
      const candidates = await tx.student.findMany({ where: { phone: { not: null }, contact: null }, select: { id: true, phone: true } });
      found = candidates.find((s) => normalizePhone(s.phone ?? "") === lead.contact.phone)?.id ?? null;
    }
    found ??= (await tx.student.create({ data: { name: lead.contact.name, phone: lead.contact.phone ? formatPhone(lead.contact.phone) : null, notes: `Из лида #${lead.number}` } })).id;
    await tx.contact.update({ where: { id: lead.contactId }, data: { studentId: found } });
    return found;
  });
  if (!studentId) redirect("/dashboard/leads");
  redirect(`${next}${next.includes("?") ? "&" : "?"}student=${studentId}`);
}
