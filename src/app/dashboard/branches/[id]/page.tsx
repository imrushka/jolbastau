import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { canManageBranch, isShared, requireSection } from "@/lib/lms/access";
import { createRoom, deleteBranch, deleteRoom, setTrialRoom, updateBranch, updateRoom } from "../../_actions/branches";
import { ActionForm, ConfirmButton, SubmitButton } from "../../_ui/form";
import { Badge, Card, inputCls, LinkButton, PageHeader } from "../../_ui/ui";
import { savePriceList } from "../../_actions/orders";
import { branchKind, defaultPrices, parsePrices, type PriceData } from "@/lib/lms/pricing";
import { fmtDateTime, fmtMoney } from "@/lib/lms/time";
import { BranchFields } from "../fields";
import { PriceEditor } from "../price-editor";

export default async function BranchPage({ params }: PageProps<"/dashboard/branches/[id]">) {
  const { id } = await params;
  const viewer = await requireSection("branches");
  if (!canManageBranch(viewer, id)) redirect("/dashboard/branches");

  const branch = await prisma.branch.findUnique({
    where: { id },
    include: {
      rooms: { orderBy: [{ name: "asc" }], include: { _count: { select: { groups: true } } } },
      groups: { orderBy: { firstLessonAt: "desc" }, include: { teacher: true, room: true, _count: { select: { memberships: { where: { leftAt: null } } } } } },
      managers: { select: { name: true, email: true }, orderBy: { createdAt: "asc" } },
      keeper: { select: { name: true, email: true } },
      priceLists: { orderBy: { createdAt: "desc" }, include: { author: { select: { name: true } }, _count: { select: { sales: true } } } },
    },
  });
  if (!branch) notFound();
  const trialRooms = branch.rooms.filter((r) => r.trialPriority != null).sort((a, b) => a.trialPriority! - b.trialPriority!);
  const otherRooms = branch.rooms.filter((r) => r.trialPriority == null);
  const versions = branch.priceLists.map((v) => ({ ...v, prices: parsePrices(v.data) }));
  const shared = isShared(branch);
  const staff = viewer.role === "ADMIN"
    ? (await prisma.user.findMany({ where: { role: { in: ["ADMIN", "BRANCH_MANAGER", "SALES"] } }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } })).map((u) => ({ id: u.id, name: u.name ?? u.email ?? u.id }))
    : [];
  const keeper = branch.keeper ?? branch.managers[0] ?? null;

  return (
    <>
      <PageHeader
        title={branch.name}
        subtitle={branch.autodrom ? `${branch.address} · автодром: только вождение` : branch.online ? `${branch.address} · онлайн-филиал` : branch.address}
        actions={shared ? undefined : <LinkButton href={`/dashboard/schedule?branch=${branch.id}`} variant="secondary">Расписание филиала</LinkButton>}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Данные филиала">
          <ActionForm action={updateBranch}>
            <input type="hidden" name="id" value={branch.id} />
            <BranchFields b={branch} admin={viewer.role === "ADMIN"} staff={staff} />
            <div>
              <SubmitButton>Сохранить</SubmitButton>
            </div>
          </ActionForm>
          <p className="mt-5 text-sm text-gray-500">
            {shared ? "Своего менеджера нет: продают все менеджеры." : <>Менеджеры: {branch.managers.length ? branch.managers.map((m) => m.name ?? m.email).join(", ") : "не назначены"}</>}
          </p>
          <p className="mt-1 text-sm text-gray-500">
            Сделки без менеджера (клиент пришёл сам) ведёт: {keeper ? (keeper.name ?? keeper.email) : "тот, кто оформил заказ"}
          </p>
          {viewer.role === "ADMIN" && (
            <ActionForm action={deleteBranch} className="mt-4">
              <input type="hidden" name="id" value={branch.id} />
              <div>
                <ConfirmButton>Удалить филиал</ConfirmButton>
              </div>
            </ActionForm>
          )}
        </Card>

        {branch.autodrom && (
          <Card title="Как работает «Автодром»">
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-gray-600">
              <li>Здесь оформляется вождение без теории: пакеты и отдельные часы — для тех, кто уже с сертификатом, и для студентов курса, которые докупают часы.</li>
              <li>Курс с теорией оформляется в филиале автошколы; часы, которые входят в курс, остаются в его заказе.</li>
              <li>Продавать здесь могут все менеджеры. Своих аудиторий, групп и расписания у «Автодрома» пока нет — занятия ставятся в общее расписание.</li>
              <li>В «Продажах» деньги «Автодрома» считаются отдельной строкой.</li>
            </ul>
          </Card>
        )}
        {!shared && <div className="flex flex-col gap-6">
          <Card title="Аудитории">
            <p className="mb-4 text-sm text-gray-500">
              Вместимость — сколько студентов помещается (преподаватель не считается). Изменения применяются сразу.
            </p>
            <div className="flex flex-col gap-2">
              {branch.rooms.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 p-3">
                  <ActionForm action={updateRoom} className="flex flex-1 flex-wrap items-center gap-2">
                    <input type="hidden" name="id" value={r.id} />
                    <input name="name" defaultValue={r.name} className={`${inputCls} min-w-36 flex-1`} aria-label="Название" />
                    <label className="flex items-center gap-1 text-xs text-gray-500">
                      мест
                      <input name="capacity" type="number" min={1} defaultValue={r.capacity} className={`${inputCls} w-20`} aria-label="Вместимость" />
                    </label>
                    <SubmitButton variant="secondary" size="sm">Сохранить</SubmitButton>
                  </ActionForm>
                  <ActionForm action={deleteRoom}>
                    <input type="hidden" name="id" value={r.id} />
                    <ConfirmButton>Удалить</ConfirmButton>
                  </ActionForm>
                </div>
              ))}
              {branch.rooms.length === 0 && <p className="text-sm text-gray-400">Аудиторий пока нет</p>}
            </div>

            <ActionForm action={createRoom} className="mt-4 flex flex-wrap items-end gap-2 border-t border-gray-100 pt-4" resetOnSuccess>
              <input type="hidden" name="branchId" value={branch.id} />
              <label className="flex min-w-44 flex-1 flex-col gap-1 text-sm">
                <span className="font-medium text-gray-700">Новая аудитория</span>
                <input name="name" required placeholder="Аудитория 1" className={inputCls} />
              </label>
              <label className="flex w-24 flex-col gap-1 text-sm">
                <span className="font-medium text-gray-700">Мест</span>
                <input name="capacity" type="number" min={1} required defaultValue={12} className={inputCls} />
              </label>
              <label className="flex items-center gap-2 pb-2 text-sm">
                <input type="checkbox" name="trial" className="h-4 w-4 accent-gray-900" /> для пробных
              </label>
              <SubmitButton>Добавить</SubmitButton>
            </ActionForm>
          </Card>

          <Card title="Где проводить пробные занятия">
            <p className="mb-3 text-sm text-gray-500">Пробное ставится в первую свободную аудиторию из списка, сверху вниз. Аудитории не из списка для пробных не используются.</p>
            {trialRooms.length === 0 ? (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Список пуст — записать на пробное в этом филиале нельзя. Добавьте хотя бы одну аудиторию.</p>
            ) : (
              <ol className="flex flex-col gap-1.5">
                {trialRooms.map((r, i) => (
                  <li key={r.id} className="flex items-center gap-2 rounded-xl border border-gray-200 px-3 py-2 text-sm">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-900 text-xs font-semibold text-white">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
                    <span className="text-xs text-gray-500">{i === 0 ? "сначала сюда" : "если выше занято"}</span>
                    {([["up", "↑", "Выше", i === 0], ["down", "↓", "Ниже", i === trialRooms.length - 1]] as const).map(([what, sign, title, off]) => (
                      <ActionForm key={what} action={setTrialRoom} className="flex">
                        <input type="hidden" name="id" value={r.id} /><input type="hidden" name="what" value={what} />
                        <button type="submit" disabled={off} title={title} aria-label={`${title}: ${r.name}`} className="h-7 w-7 rounded-lg border border-gray-300 text-sm hover:border-gray-900 disabled:opacity-30 disabled:hover:border-gray-300">{sign}</button>
                      </ActionForm>
                    ))}
                    <ActionForm action={setTrialRoom} className="flex">
                      <input type="hidden" name="id" value={r.id} /><input type="hidden" name="what" value="remove" />
                      <button type="submit" className="rounded-lg px-2 py-1 text-xs text-red-700 hover:bg-red-50">Убрать</button>
                    </ActionForm>
                  </li>
                ))}
              </ol>
            )}
            {otherRooms.length > 0 && (
              <div className="mt-3 border-t border-gray-100 pt-3">
                <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-gray-400">Не используются для пробных</p>
                <ul className="flex flex-col gap-1.5">
                  {otherRooms.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-2 text-sm">
                      <span className="text-gray-600">{r.name}</span>
                      <ActionForm action={setTrialRoom} className="flex">
                        <input type="hidden" name="id" value={r.id} /><input type="hidden" name="what" value="add" />
                        <button type="submit" className="rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium hover:border-gray-900">Добавить в пробные</button>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          <Card title="Группы филиала">
            {branch.groups.length === 0 ? (
              <p className="text-sm text-gray-400">Групп пока нет</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {branch.groups.map((g) => (
                  <li key={g.id} className="flex items-center justify-between py-2 text-sm">
                    <Link href={`/dashboard/groups/${g.id}`} className="font-medium hover:underline">
                      {g.name}
                    </Link>
                    <span className="flex items-center gap-2 text-gray-500">
                      {g._count.memberships > g.room.capacity && <Badge tone="red">переполнена {g._count.memberships}/{g.room.capacity}</Badge>}
                      {g.teacher?.name ?? "без преподавателя"} · {g.room.name}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card title={versions[0] ? `Прайс · действует с ${fmtDateTime(versions[0].createdAt)}` : "Прайс"}>
          {viewer.role === "ADMIN" ? (
            <ActionForm action={savePriceList}>
              <input type="hidden" name="branchId" value={branch.id} />
              <PriceEditor key={versions[0]?.id ?? "new"} initial={versions[0]?.prices ?? defaultPrices(branchKind(branch))} maxDiscountPct={branch.maxDiscountPct} drivingOnly={branch.autodrom} />
              {!versions[0] && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">У филиала ещё нет прайса — продавать в нём нельзя. Ниже подставлены цены с последних плакатов: проверьте и сохраните.</p>}
              <div><SubmitButton>Сохранить как новую версию</SubmitButton></div>
              <p className="text-xs text-gray-500">Старые версии не меняются. Заказы, по которым уже принята оплата, остаются на своих ценах.</p>
            </ActionForm>
          ) : versions[0] ? <PriceTable p={versions[0].prices} drivingOnly={branch.autodrom} /> : <p className="text-sm text-gray-400">Прайс ещё не заполнен</p>}
        </Card>

        <Card title={`История прайса · версий: ${versions.length}`}>
          {versions.length === 0 && <p className="text-sm text-gray-400">Версий пока нет</p>}
          <ul className="flex flex-col gap-2">
            {versions.map((v, i) => (
              <li key={v.id}>
                <details className="rounded-xl border border-gray-200 px-3 py-2 text-sm">
                  <summary className="cursor-pointer">
                    <span className="font-medium">{fmtDateTime(v.createdAt)}</span>{i === 0 && <Badge tone="green">действует</Badge>}
                    <span className="block text-xs text-gray-500">{v.author?.name ?? "—"}{v.note && ` · ${v.note}`} · заказов по этой версии: {v._count.sales}</span>
                  </summary>
                  <div className="mt-2 border-t border-gray-100 pt-2"><PriceTable p={v.prices} drivingOnly={branch.autodrom} /></div>
                </details>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}

function PriceTable({ p, drivingOnly = false }: { p: PriceData; drivingOnly?: boolean }) {
  const rows: [string, string][] = [
    ...p.packages.map((x): [string, string] => [`${x.name} (${[x.theory && "теория", x.autodromHours > 0 && `${x.autodromHours} ч`, x.pdd && "ПДД", x.med073 && "073у"].filter(Boolean).join(", ")})`, fmtMoney(x.price)]),
    ...(drivingOnly ? [] : [["Теория отдельно", fmtMoney(p.theory)] as [string, string]]), ["Тесты ПДД", fmtMoney(p.pdd)], ["Справка 073у", fmtMoney(p.med073)],
    ["Час автодрома", fmtMoney(p.autodromHour)], ["Час по городу", fmtMoney(p.cityHour)], ["Час на своей машине", fmtMoney(p.ownCarHour)],
    ["Скидка «сегодня»", `${p.todayDiscountPct}%`],
  ];
  return (
    <dl className="text-xs">
      {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3 py-0.5"><dt className="text-gray-600">{k}</dt><dd className="whitespace-nowrap font-medium">{v}</dd></div>)}
    </dl>
  );
}
