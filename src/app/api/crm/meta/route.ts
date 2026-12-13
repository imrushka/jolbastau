import { prisma } from "@/lib/prisma";
import { route } from "@/lib/crm/api";
import { canSee } from "@/lib/lms/access";
import { getSettings } from "@/lib/crm/settings";
import { universalTemplate } from "@/lib/crm/templates";

/** Rarely-changing lists every CRM screen needs: stages, loss reasons, staff. */
export const GET = route(async (_req, viewer) => {
  const [stages, reasons, users, settings, template] = await Promise.all([
    prisma.leadStage.findMany({ orderBy: { position: "asc" } }),
    prisma.lossReason.findMany({ where: { archived: false }, orderBy: { position: "asc" }, select: { id: true, name: true } }),
    prisma.user.findMany({ where: { role: { in: ["ADMIN", "BRANCH_MANAGER", "SALES"] } }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
    getSettings(),
    universalTemplate(),
  ]);
  return {
    stages,
    reasons,
    users: users.map((u) => ({ id: u.id, name: u.name ?? u.email ?? "—" })),
    me: { id: viewer.id, name: viewer.name },
    admin: canSee(viewer, "leadsAdmin"),
    connected: !!(settings.apiKey && settings.channelId),
    template: !!template,
  };
});
