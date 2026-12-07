import type { Db } from "./queries";

/**
 * Opens an OVERBOOKED task for every group in the given rooms/groups whose active
 * members now exceed the room capacity (one open task per group at a time).
 */
export async function syncOverbookedTasks(db: Db, where: { roomId?: string; groupId?: string }, authorId?: string) {
  const groups = await db.group.findMany({
    where,
    select: { id: true, name: true, branchId: true, room: { select: { name: true, capacity: true } }, _count: { select: { memberships: { where: { leftAt: null } } } } },
  });
  for (const g of groups) {
    const size = g._count.memberships;
    if (size <= g.room.capacity) continue;
    const open = await db.task.findFirst({ where: { groupId: g.id, kind: "OVERBOOKED", status: { not: "DONE" } } });
    if (open) continue;
    await db.task.create({
      data: {
        kind: "OVERBOOKED",
        title: `Группа «${g.name}» переполнена: ${size} студентов при ${g.room.capacity} местах`,
        body: `Аудитория «${g.room.name}» теперь вмещает ${g.room.capacity}. Переведите ${size - g.room.capacity} студент(ов) в другую группу или выберите аудиторию побольше.`,
        branchId: g.branchId,
        groupId: g.id,
        authorId: authorId ?? null,
      },
    });
  }
}
