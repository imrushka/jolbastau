import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { branchFilter, requireSection } from "@/lib/lms/access";
import { CLUSTER_LABEL, hhmm, wishText } from "@/lib/lms/group-match";
import { poolView } from "@/lib/lms/group-pool";
import { fmtDate, fmtHours } from "@/lib/lms/time";
import { setGroupMin } from "../../_actions/branches";
import { ActionForm, SubmitButton } from "../../_ui/form";
import { Badge, Card, inputCls, LinkButton, PageHeader, Stat, Table, Td } from "../../_ui/ui";
import { GroupTabs } from "../group-tabs";

const TONE = { READY: "green", NEED_PREPAY: "amber", WAITING: "gray" } as const;

export default async function GroupPoolPage() {
  const viewer = await requireSection("groups");
  const scope = branchFilter(viewer);
  const branches = await prisma.branch.findMany({ where: { online: false, autodrom: false, ...(scope.branchId ? { id: scope.branchId } : {}) }, select: { id: true }, orderBy: { name: "asc" } });
  const views = (await Promise.all(branches.map((b) => poolView(b.id)))).filter((v) => v !== null);
  const deal = (leadId: string, text: string) => <Link href={`/dashboard/leads?lead=${leadId}`} className="font-medium text-gray-900 hover:underline">{text}</Link>;

  return (
    <>
      <PageHeader title="Группы" subtitle="Набор: кто ждёт группу и в какое время. Когда людей с предоплатой хватает, группу можно открывать" actions={<LinkButton href="/dashboard/groups/new">Создать группу</LinkButton>} />
      <GroupTabs tab="pool" />
      {views.length === 0 && <Card><p className="text-sm text-gray-600">Нет филиала с очной теорией — набирать группы негде.</p></Card>}
      {views.map((v) => {
        const paid = v.people.filter((p) => p.paid).length;
        const ready = v.clusters.filter((c) => c.state === "READY").length;
        const short = v.clusters.filter((c) => c.state === "NEED_PREPAY").length;
        return (
          <section key={v.branch.id} className="mb-10">
            {views.length > 1 && <h2 className="mb-3 text-lg font-semibold text-gray-900">{v.branch.name}</h2>}
            <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Stat label="Ищут группу" value={v.people.length} hint={v.people.length ? `${paid} с предоплатой, ${v.people.length - paid} без` : "пожеланий пока нет"} />
              <Stat label="Можно открывать" value={ready} hint="групп, где людей с предоплатой хватает" />
              <Stat label="Не хватает предоплаты" value={short} hint="людей хватает, денег — нет; менеджеры получили задачу" />
              <div className="rounded-2xl border border-gray-200 bg-white p-5">
                <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Минимум для открытия</p>
                <ActionForm action={setGroupMin} className="mt-2 flex items-center gap-2">
                  <input type="hidden" name="branchId" value={v.branch.id} />
                  <input type="number" name="groupMin" min={1} max={30} defaultValue={v.branch.min} required aria-label="Минимум человек с предоплатой" className={`${inputCls} w-20`} />
                  <SubmitButton>Сохранить</SubmitButton>
                </ActionForm>
                <p className="mt-1 text-xs text-gray-500">человек с предоплатой и совпавшим временем</p>
              </div>
            </div>

            <h3 className="mb-2 text-base font-semibold text-gray-900">Группы, которые набираются</h3>
            <Table head={["Дни и время", "Кто ждёт", "Сколько", "Статус", ""]} empty="Пока нет двух человек с совпадающим временем">
              {v.clusters.map((c) => (
                <tr key={`${c.pattern}${c.lang}${c.ids.join()}`} className="hover:bg-gray-50">
                  <Td><span className="font-medium text-gray-900">{c.text}</span></Td>
                  <Td>
                    <div className="flex flex-col gap-0.5">
                      {c.people.map((p) => (
                        <span key={p.id} className="text-sm">{deal(p.leadId, p.name)}{!p.paid && <span className="ml-1.5 text-xs text-amber-700">без предоплаты</span>}</span>
                      ))}
                    </div>
                  </Td>
                  <Td className="whitespace-nowrap text-gray-600">{c.paid} с предоплатой{c.total > c.paid ? ` + ${c.total - c.paid} без` : ""}</Td>
                  <Td><Badge tone={TONE[c.state]}>{CLUSTER_LABEL[c.state]}</Badge></Td>
                  <Td className="whitespace-nowrap text-right">
                    {c.state === "READY"
                      ? <LinkButton href={`/dashboard/groups/new?branch=${v.branch.id}&days=${c.pattern}&start=${hhmm(c.startFrom)}&to=${hhmm(c.startTo)}&min=${v.branch.lessonMin}${c.lang === "ANY" ? "" : `&lang=${c.lang}`}`}>Открыть группу</LinkButton>
                      : <span className="text-xs text-gray-500">{c.state === "NEED_PREPAY" ? `нужно ещё предоплат: ${v.branch.min - c.paid}` : `нужно ещё людей: ${v.branch.min - c.total}`}</span>}
                  </Td>
                </tr>
              ))}
            </Table>
            <p className="mb-6 mt-2 text-xs text-gray-500">Время считается для занятия в {fmtHours(v.branch.lessonMin)} — как в последней группе филиала. Один человек с широким окном времени попадает в несколько строк. Открывая группу, вы сами выбираете дату старта, аудиторию и преподавателя — занятость проверяется как обычно.</p>

            <h3 className="mb-2 text-base font-semibold text-gray-900">Все, кто ищет группу</h3>
            <Table head={["Клиент", "Когда удобно", "Оплата", "Этап сделки", "Менеджер", "Ждёт с"]} empty="Никто не ждёт группу. Пожелания записываются в карточке сделки, в блоке «Группа»">
              {v.people.map((p) => (
                <tr key={p.id} className="hover:bg-gray-50">
                  <Td>{deal(p.leadId, p.name)}<span className="block text-xs text-gray-500">сделка #{p.leadNumber}</span></Td>
                  <Td>{wishText(p)}{p.note && <span className="block text-xs text-gray-500">{p.note}</span>}</Td>
                  <Td>{p.paid ? <Badge tone="green">есть предоплата</Badge> : <Badge tone="amber">без предоплаты</Badge>}</Td>
                  <Td className="text-gray-600">{p.stageName}</Td>
                  <Td className="text-gray-600">{p.responsibleName ?? "—"}</Td>
                  <Td className="whitespace-nowrap text-gray-500">{fmtDate(p.since)}</Td>
                </tr>
              ))}
            </Table>

            {v.silent.length > 0 && (
              <>
                <h3 className="mb-2 mt-6 text-base font-semibold text-gray-900">Оплатили курс, а в группе не сидят — и пожеланий нет</h3>
                <Table head={["Студент", "Что с ним", ""]}>
                  {v.silent.map((s) => (
                    <tr key={s.studentId} className="hover:bg-gray-50">
                      <Td><Link href={`/dashboard/students/${s.studentId}`} className="font-medium text-gray-900 hover:underline">{s.name}</Link></Td>
                      <Td className="text-gray-600">{s.paused ? "вышел из группы и не вернулся" : "ещё не был ни в одной группе"}</Td>
                      <Td className="text-right">{s.leadId && <Link href={`/dashboard/leads?lead=${s.leadId}`} className="text-sm font-medium text-gray-700 underline hover:text-gray-900">Спросить, когда удобно — сделка #{s.leadNumber}</Link>}</Td>
                    </tr>
                  ))}
                </Table>
              </>
            )}
          </section>
        );
      })}
    </>
  );
}
