import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import type { Role } from "@/generated/prisma/enums";

export interface Viewer {
  id: string;
  name: string;
  email: string | null;
  role: Role;
  /** BRANCH_MANAGER only. */
  branchId: string | null;
  teacherId: string | null;
  studentId: string | null;
}

/** The signed-in user, re-read from the DB so role/branch changes apply immediately. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const session = await auth();
  if (!session?.user?.id) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, email: true, role: true, branchId: true, teacher: { select: { id: true } }, student: { select: { id: true } } },
  });
  if (!user) return null;
  return {
    id: user.id,
    name: user.name ?? user.email ?? "—",
    email: user.email,
    role: user.role,
    branchId: user.branchId,
    teacherId: user.teacher?.id ?? null,
    studentId: user.student?.id ?? null,
  };
});

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: "Главный администратор",
  BRANCH_MANAGER: "Менеджер филиала",
  SALES: "Менеджер по продажам",
  TEACHER: "Преподаватель",
  STUDENT: "Студент",
};

/** What each section of the dashboard allows. */
export const SECTION_ROLES = {
  dashboard: ["ADMIN", "BRANCH_MANAGER", "SALES", "TEACHER", "STUDENT"],
  // CRM: funnel and WhatsApp chats. Admin only for now; sales managers are added later.
  leads: ["ADMIN", "BRANCH_MANAGER", "SALES"],
  /** Inside «Лиды»: the WhatsApp connection, stages, loss reasons and the statistics. */
  leadsAdmin: ["ADMIN"],
  sales: ["ADMIN", "BRANCH_MANAGER", "SALES"],
  // Trial lessons: the list, booking, and the teachers' roster (sales managers see the roster, others edit it).
  trials: ["ADMIN", "BRANCH_MANAGER", "SALES"],
  schedule: ["ADMIN", "BRANCH_MANAGER", "SALES", "TEACHER"],
  groups: ["ADMIN", "BRANCH_MANAGER"],
  students: ["ADMIN", "BRANCH_MANAGER", "SALES"],
  teachers: ["ADMIN", "BRANCH_MANAGER"],
  branches: ["ADMIN", "BRANCH_MANAGER"],
  tasks: ["ADMIN", "BRANCH_MANAGER"],
  // What the staff earn: each person sees their own, the administrator sees everyone's and sets the terms.
  pay: ["ADMIN", "BRANCH_MANAGER", "SALES"],
  staff: ["ADMIN"],
} as const satisfies Record<string, readonly Role[]>;

export type Section = keyof typeof SECTION_ROLES;

export function canSee(viewer: Viewer, section: Section): boolean {
  return (SECTION_ROLES[section] as readonly Role[]).includes(viewer.role);
}

/** For pages: redirect away if not allowed. */
export async function requireSection(section: Section): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  if (!canSee(viewer, section)) redirect("/dashboard");
  return viewer;
}

export class AccessError extends Error {}

/** For server actions: throw (caught by the action wrapper) if not allowed. */
export async function requireRole(...roles: Role[]): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer || !roles.includes(viewer.role)) throw new AccessError("Недостаточно прав");
  return viewer;
}

/** Admin manages every branch; a branch manager only their own. */
export function canManageBranch(viewer: Viewer, branchId: string): boolean {
  return viewer.role === "ADMIN" || (viewer.role === "BRANCH_MANAGER" && viewer.branchId === branchId);
}

export function assertBranch(viewer: Viewer, branchId: string) {
  if (!canManageBranch(viewer, branchId)) throw new AccessError("Это не ваш филиал");
}

/**
 * A branch that only holds orders and a price list — online theory or the autodrom. It has no rooms,
 * groups or schedule and no manager of its own, so every branch manager sells for it.
 */
export const isShared = (b: { online: boolean; autodrom: boolean }): boolean => b.online || b.autodrom;
/** Prisma `where` for branches with premises: rooms, groups and a schedule. */
export const WITH_PREMISES = { online: false, autodrom: false } as const;

/**
 * Who may sell for a branch. A shared branch (online, autodrom) has no manager of its own, so every
 * branch manager sells for it next to their own branch; admin and sales managers sell for any.
 */
export function canSellFor(viewer: Viewer, branch: { id: string; online: boolean; autodrom: boolean }): boolean {
  return viewer.role !== "BRANCH_MANAGER" || isShared(branch) || viewer.branchId === branch.id;
}

/** Prisma `where` for branches a viewer sells in: a branch manager's own and the shared ones; all for the rest. */
export function sellBranchScope(viewer: Viewer): { OR?: ({ id: string } | { online: boolean } | { autodrom: boolean })[] } {
  return viewer.role === "BRANCH_MANAGER" && viewer.branchId ? { OR: [{ id: viewer.branchId }, { online: true }, { autodrom: true }] } : {};
}

/** Prisma `where` for orders a branch manager answers for: their branch and the shared ones. Everything for the rest. */
export function saleScope(viewer: Viewer): { OR?: ({ branchId: string } | { branch: { online: boolean } } | { branch: { autodrom: boolean } })[] } {
  return viewer.role === "BRANCH_MANAGER" && viewer.branchId ? { OR: [{ branchId: viewer.branchId }, { branch: { online: true } }, { branch: { autodrom: true } }] } : {};
}

/** Prisma `where` fragment limiting data to the viewer's branch (none for everyone else). */
export function branchFilter(viewer: Viewer): { branchId?: string } {
  return viewer.role === "BRANCH_MANAGER" && viewer.branchId ? { branchId: viewer.branchId } : {};
}
