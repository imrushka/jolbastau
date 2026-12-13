import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { canSee, requireSection } from "@/lib/lms/access";
import { contentsText, orderState, PAY_METHODS } from "@/lib/lms/pricing";
import { fmtHours, fmtMoney, localParts, TZ } from "@/lib/lms/time";
import { Card, PageHeader } from "../../../_ui/ui";

type Kind = "chat" | "deal" | "task" | "money" | "study" | "cert" | "note";
interface Ev { at: Date; kind: Kind; title: string; detail?: string | null; messages?: { at: Date; out: boolean; who: string; text: string }[] }

const KIND: Record<Kind, { label: string; dot: string }> = {
  chat: { label: "Переписка", dot: "bg-emerald-500" },
  deal: { label: "Сделка", dot: "bg-sky-500" },
  task: { label: "Задачи", dot: "bg-amber-500" },
  money: { label: "Заказы и оплаты", dot: "bg-violet-500" },
  study: { label: "Группы и занятия", dot: "bg-gray-500" },
  cert: { label: "Документы", dot: "bg-red-500" },
  note: { label: "Заметки", dot: "bg-gray-300" },
};
const KINDS = Object.keys(KIND) as Kind[];
const METHOD = Object.fromEntries(PAY_METHODS) as Record<string, string>;
const MEDIA: Record<string, string> = { image: "фото", audio: "голосовое", video: "видео", document: "документ", vcard: "контакт", geo: "геопозиция", missing_call: "пропущенный звонок" };
// Deal notes that repeat what the order tables already tell (shown from there, with exact amounts).
const FROM_ORDER = /^(Оформлен заказ|Принята |Платёж |Заказ отменён|Состав заказа|Сертификат |Справка 073у выдана|Доступ к тестам ПДД открыт|Отметка )/;
const ATT = { EXPECTED: "отметки нет", PRESENT: "был", ABSENT: "не был", EXCUSED: "уважительная причина" } as const;
const LESSON = { THEORY: "Теория", DRIVING: "Вождение", TRIAL: "Пробное занятие" } as const;

const dayFmt = new Intl.DateTimeFormat("ru-RU", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: TZ });
const shortFmt = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "2-digit", timeZone: TZ });
/** Whole calendar days (Almaty) from a to b. */
const days = (a: Date, b: Date) => Math.round((Date.parse(`${localParts(b).date}T00:00:00Z`) - Date.parse(`${localParts(a).date}T00:00:00Z`)) / 86_400_000);

/** Everything that happened with a client, from the first message on, as one day-by-day story. */
export default async function StudentHistoryPage({ params, searchParams }: PageProps<"/dashboard/students/[id]/history">) {
  const { id } = await params;
  const sp = await searchParams;
  const viewer = await requireSection("students");
  const student = await prisma.student.findUnique({
    where: { id },
    include: {
      contact: {
        include: {
          messages: { orderBy: { sentAt: "asc" }, include: { author: { select: { name: true } } } },
          leads: {
            orderBy: { createdAt: "asc" },
            include: {
              events: { orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } } } },
              tasks: { include: { assignee: { select: { name: true } } } },
            },
          },
        },
      },
      sales: { orderBy: { createdAt: "asc" }, include: { payments: { orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } } } }, manager: { select: { name: true } }, branch: { select: { name: true } } } },
      refunds: { include: { author: { select: { name: true } } } },
      memberships: { include: { group: { select: { name: true } } } },
      attendances: { include: { lesson: { include: { teacher: { select: { name: true } }, group: { select: { name: true } }, branch: { select: { name: true } } } } } },
    },
  });
  if (!student) notFound();
  const now = new Date();
  const ev: Ev[] = [{ at: student.createdAt, kind: "note", title: "Карточка студента создана" }];
  const by = (name?: string | null) => (name ? ` · ${name}` : "");

  // Chat: one entry per day, opened on click.
  const chatDays = new Map<string, NonNullable<Ev["messages"]>>();
  for (const m of student.contact?.messages ?? []) {
    const key = localParts(m.sentAt).date;
    const text = m.isDeleted ? "сообщение удалено" : [m.type !== "text" && `[${MEDIA[m.type] ?? m.type}]`, m.text].filter(Boolean).join(" ") || "—";
    chatDays.set(key, [...(chatDays.get(key) ?? []), { at: m.sentAt, out: m.out, who: m.out ? (m.author?.name ?? m.authorName ?? "Менеджер") : "Клиент", text }]);
  }
  for (const list of chatDays.values()) {
    const inbound = list.filter((m) => !m.out).length;
    ev.push({ at: list[0].at, kind: "chat", title: `Переписка: ${list.length} сообщ.`, detail: `от клиента ${inbound}, от нас ${list.length - inbound}`, messages: list });
  }

  for (const lead of student.contact?.leads ?? []) {
    for (const e of lead.events) {
      if (e.kind === "FIELD" && FROM_ORDER.test(e.text)) continue;
      const title = e.kind === "STAGE" ? `Этап: ${e.text}` : e.kind === "NOTE" ? "Примечание" : e.kind === "CREATED" ? `Сделка #${lead.number}: ${e.text}` : e.text;
      ev.push({ at: e.createdAt, kind: e.kind === "NOTE" ? "note" : "deal", title, detail: `${e.kind === "NOTE" ? e.text : `сделка #${lead.number}`}${by(e.author?.name)}` });
    }
    for (const t of lead.tasks) {
      ev.push({ at: t.createdAt, kind: "task", title: `Задача поставлена: ${t.text}`, detail: `срок ${shortFmt.format(t.dueAt)}${by(t.assignee?.name)}` });
      if (t.doneAt) ev.push({ at: t.doneAt, kind: "task", title: `Задача выполнена: ${t.text}`, detail: t.result });
    }
  }

  for (const s of student.sales) {
    ev.push({ at: s.createdAt, kind: "money", title: `Заказ на ${fmtMoney(s.amount)}${s.packageName ? ` · ${s.packageName}` : ""}`, detail: `${contentsText(s)}${s.discountPct ? ` · скидка ${s.discountPct}% (${s.discountReason ?? "без причины"})` : ""}${by(s.manager?.name)}${by(s.branch?.name)}` });
    let paid = 0;
    for (const p of s.payments) {
      if (!p.cancelledAt) paid += p.amount;
      const left = Math.max(0, s.amount - paid);
      ev.push({
        at: p.createdAt, kind: "money",
        title: p.amount < 0 ? `Возврат ${fmtMoney(-p.amount)}` : `${p.cancelledAt ? "Ошибочный платёж" : paid >= s.amount ? "Оплата" : "Предоплата"} ${fmtMoney(p.amount)}`,
        detail: `${METHOD[p.method]}${p.cancelledAt ? " · отменён, не считается" : p.amount > 0 ? (left > 0 ? ` · осталось ${fmtMoney(left)}` : " · заказ оплачен полностью") : ""}${by(p.author?.name)}${p.note ? ` · ${p.note}` : ""}`,
      });
    }
    if (s.cancelledAt) ev.push({ at: s.cancelledAt, kind: "money", title: "Заказ отменён", detail: s.cancelReason });
    if (s.certLaunchedAt) ev.push({ at: s.certLaunchedAt, kind: "cert", title: "Сертификат запущен на avtomektep.kz" });
    if (s.certReceivedAt) ev.push({ at: s.certReceivedAt, kind: "cert", title: "Сертификат автошколы получен" });
    if (s.spravkaIssuedAt) ev.push({ at: s.spravkaIssuedAt, kind: "cert", title: "Справка 073у выдана" });
    if (s.pddOpenedAt) ev.push({ at: s.pddOpenedAt, kind: "cert", title: "Доступ к тестам ПДД открыт" });
  }
  for (const r of student.refunds) {
    ev.push({ at: r.createdAt, kind: "money", title: `Возврат часов на ${fmtMoney(r.amount)}`, detail: `${[r.theoryMinutes && `теория ${fmtHours(r.theoryMinutes)}`, r.drivingClasses && `вождение ${r.drivingClasses} ч`].filter(Boolean).join(", ")}${r.reason ? ` · ${r.reason}` : ""}${by(r.author?.name)}` });
  }
  for (const m of student.memberships) {
    ev.push({ at: m.joinedAt, kind: "study", title: `Записан в группу «${m.group.name}»` });
    if (m.leftAt) ev.push({ at: m.leftAt, kind: "study", title: `Вышел из группы «${m.group.name}»` });
  }
  const past = student.attendances.filter((a) => a.lesson.startsAt <= now);
  for (const a of past) {
    const l = a.lesson;
    const state = l.status === "CANCELLED" ? "отменено" : l.cardSubmittedAt ? ATT[a.status] : l.endsAt <= now ? (l.type === "TRIAL" ? "проведён" : "ждёт отметки преподавателя") : "идёт";
    ev.push({ at: l.startsAt, kind: "study", title: `${LESSON[l.type]}${l.number ? ` №${l.number}` : ""}: ${state}`, detail: [l.group?.name, l.teacher?.name, l.branch.name].filter(Boolean).join(" · ") });
  }

  // Milestones: the short version of the story.
  const first = (list: (Date | null | undefined)[]) => list.filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
  const trial = past.filter((a) => a.lesson.type === "TRIAL" && a.lesson.status !== "CANCELLED");
  const fullyPaid = first(student.sales.filter((s) => !s.cancelledAt && orderState(s).status === "PAID").map((s) => s.payments.filter((p) => !p.cancelledAt && p.amount > 0).at(-1)?.createdAt));
  const milestones = [
    { label: "Первое обращение", at: first([student.contact?.messages[0]?.sentAt, student.contact?.leads[0]?.createdAt]) },
    { label: "Пробный урок", at: first(trial.filter((a) => a.status === "PRESENT").map((a) => a.lesson.startsAt)) ?? first(trial.map((a) => a.lesson.startsAt)) },
    { label: "Заказ", at: first(student.sales.map((s) => s.createdAt)) },
    { label: "Первая оплата", at: first(student.sales.flatMap((s) => s.payments.filter((p) => !p.cancelledAt && p.amount > 0).map((p) => p.createdAt))) },
    { label: "Оплачен полностью", at: fullyPaid },
    { label: "В группе", at: first(student.memberships.map((m) => m.joinedAt)) },
    { label: "Сертификат запущен", at: first(student.sales.map((s) => s.certLaunchedAt)) },
    { label: "Сертификат получен", at: first(student.sales.map((s) => s.certReceivedAt)) },
  ];
  // Day 1 is the day of the earliest thing we know about the client.
  const start = ev.reduce((min, e) => (e.at < min ? e.at : min), ev[0].at);

  // Filters and order come from the address, so the page stays a plain link.
  const hidden = new Set((typeof sp.hide === "string" ? sp.hide : "").split(",").filter((k): k is Kind => (KINDS as string[]).includes(k)));
  const newestFirst = sp.order === "new";
  const href = (hide: Set<Kind>, order = newestFirst) => {
    const p = new URLSearchParams();
    if (hide.size) p.set("hide", [...hide].join(","));
    if (order) p.set("order", "new");
    return `/dashboard/students/${student.id}/history${p.size ? `?${p}` : ""}`;
  };
  const shown = ev.filter((e) => !hidden.has(e.kind)).sort((a, b) => (a.at.getTime() - b.at.getTime()) * (newestFirst ? -1 : 1));
  const grouped = new Map<string, Ev[]>();
  for (const e of shown) grouped.set(localParts(e.at).date, [...(grouped.get(localParts(e.at).date) ?? []), e]);
  const count = (k: Kind) => ev.filter((e) => e.kind === k).length;
  const lead = student.contact?.leads.at(-1);
  const upcoming = student.attendances.length - past.length;

  return (
    <>
      <PageHeader
        title={`История · ${student.name}`}
        subtitle={[student.phone, `${ev.length} событий`, upcoming > 0 && `впереди ${upcoming} занятий`].filter(Boolean).join(" · ")}
        actions={
          <>
            {lead && canSee(viewer, "leads") && <Link href={`/dashboard/leads?lead=${lead.id}`} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50">Открыть чат и сделку</Link>}
            <Link href={`/dashboard/students/${student.id}`} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50">Карточка студента</Link>
          </>
        }
      />

      <Card className="mb-6 overflow-x-auto">
        <ol className="flex min-w-[760px]">
          {milestones.map((m, i) => {
            return (
              <li key={m.label} className="relative flex-1 px-1 text-center">
                {i > 0 && <span className={`absolute left-[-50%] right-1/2 top-[9px] h-0.5 ${m.at ? "bg-gray-900" : "bg-gray-200"}`} />}
                {m.at ? (
                  <a href={`#d-${localParts(m.at).date}`} className="group relative block">
                    <span className="relative mx-auto block h-5 w-5 rounded-full border-4 border-gray-900 bg-white group-hover:bg-gray-900" />
                    <span className="mt-1.5 block text-xs font-semibold text-gray-900 group-hover:underline">{m.label}</span>
                    <span className="block text-[11px] text-gray-500">{shortFmt.format(m.at)}</span>
                    <span className="block text-[11px] text-gray-400">день {days(start, m.at) + 1}</span>
                  </a>
                ) : (
                  <span className="relative block">
                    <span className="relative mx-auto block h-5 w-5 rounded-full border-2 border-dashed border-gray-300 bg-white" />
                    <span className="mt-1.5 block text-xs text-gray-400">{m.label}</span>
                    <span className="block text-[11px] text-gray-300">ещё нет</span>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        <p className="mt-3 text-center text-xs text-gray-400">Нажмите на точку, чтобы перейти к этому дню. Сегодня день {days(start, now) + 1} с первого события.</p>
      </Card>

      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        {KINDS.filter((k) => count(k) > 0).map((k) => {
          const off = hidden.has(k);
          const next = new Set(hidden);
          if (off) next.delete(k); else next.add(k);
          return (
            <Link key={k} href={href(next)} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 ${off ? "border-gray-200 text-gray-400 line-through" : "border-gray-300 bg-white text-gray-800"}`}>
              <span className={`h-2 w-2 rounded-full ${off ? "bg-gray-200" : KIND[k].dot}`} />{KIND[k].label} <span className="text-gray-400">{count(k)}</span>
            </Link>
          );
        })}
        <Link href={href(hidden, !newestFirst)} className="ml-auto text-sm text-gray-600 underline hover:text-gray-900">{newestFirst ? "Сначала новые" : "Сначала старые"} · поменять</Link>
      </div>

      {grouped.size === 0 && <p className="rounded-2xl border border-gray-200 bg-white p-10 text-center text-gray-500">Событий нет.</p>}
      <div className="flex flex-col gap-4">
        {[...grouped.entries()].map(([date, list]) => (
          <section key={date} id={`d-${date}`} className="scroll-mt-4 rounded-2xl border border-gray-200 bg-white target:ring-2 target:ring-gray-900">
            <h2 className="border-b border-gray-100 px-5 py-2.5 text-sm font-semibold first-letter:uppercase">
              {dayFmt.format(list[0].at)} <span className="font-normal text-gray-400">· день {days(start, list[0].at) + 1}</span>
            </h2>
            <ul className="divide-y divide-gray-50 px-5">
              {list.map((e, i) => (
                <li key={i} className="flex gap-3 py-2 text-sm">
                  <span className="w-11 shrink-0 pt-0.5 text-xs tabular-nums text-gray-400">{localParts(e.at).time}</span>
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${KIND[e.kind].dot}`} title={KIND[e.kind].label} />
                  {e.messages ? (
                    <details className="min-w-0 flex-1">
                      <summary className="cursor-pointer font-medium hover:underline">{e.title} <span className="font-normal text-gray-500">· {e.detail} · показать</span></summary>
                      <ul className="mt-2 flex flex-col gap-1.5 border-l-2 border-gray-100 pl-3">
                        {e.messages.map((m, j) => (
                          <li key={j} className="text-[13px]">
                            <span className="text-xs tabular-nums text-gray-400">{localParts(m.at).time}</span>{" "}
                            <span className={`text-xs font-semibold ${m.out ? "text-sky-700" : "text-emerald-700"}`}>{m.who}:</span>{" "}
                            <span className="whitespace-pre-wrap break-words text-gray-800">{m.text}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : (
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{e.title}</p>
                      {e.detail && <p className="whitespace-pre-wrap break-words text-gray-500">{e.detail}</p>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
