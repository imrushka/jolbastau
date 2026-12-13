import Link from "next/link";
import { requireSection } from "@/lib/lms/access";
import { fmtWait, getStats } from "@/lib/crm/stats";
import { Card, Stat } from "../../_ui/ui";
import { CrmBar } from "../_crm/Tabs";

export const metadata = { title: "Статистика" };

const PERIODS = [["7", "7 дней"], ["30", "30 дней"], ["90", "90 дней"], ["all", "Всё время"]] as const;
const show = (v: number | null) => (v === null ? "—" : `${v}%`);
const th = "whitespace-nowrap px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500";
const td = "whitespace-nowrap px-3 py-2";

/** How fast chats get an answer, how many deals become a sale, how many trial visitors buy. */
export default async function LeadStatsPage({ searchParams }: PageProps<"/dashboard/leads/stats">) {
  await requireSection("leadsAdmin");
  const sp = await searchParams;
  const period = PERIODS.find(([k]) => k === sp.days)?.[0] ?? "30";
  const now = new Date();
  const from = period === "all" ? null : new Date(now.getTime() - Number(period) * 86_400_000);
  const { answer, deals, trial } = await getStats(from, now);
  const maxStage = Math.max(1, ...deals.stages.map((s) => s.count));

  return (
    <>
      <CrmBar>
        <nav className="inline-flex max-w-full overflow-x-auto rounded-lg bg-gray-100 p-0.5">
          {PERIODS.map(([k, label]) => (
            <Link key={k} href={`/dashboard/leads/stats?days=${k}`} className={`shrink-0 rounded-md px-3 py-1 text-sm font-medium ${period === k ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900"}`}>{label}</Link>
          ))}
        </nav>
      </CrmBar>
      <div className="min-h-0 flex-1 overflow-y-auto bg-gray-50">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
          <section className="flex flex-col gap-3 *:min-w-0">
            <h2 className="text-sm font-semibold text-gray-900">Скорость ответа на входящие</h2>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Среднее время ответа" value={fmtWait(answer.all.meanMs)} hint={`по ${answer.all.answered} обращениям`} />
              <Stat label="Обычно отвечаем за" value={fmtWait(answer.all.medianMs)} hint="медиана: половина ответов быстрее" />
              <Stat label="В рабочее время · среднее" value={fmtWait(answer.work.meanMs)} hint={`написали с 9:00 до 21:00 · обычно ${fmtWait(answer.work.medianMs)}`} />
              <Stat label="Ответ за 5 минут" value={show(answer.all.within5)} hint={`за 15 минут — ${show(answer.all.within15)}`} />
            </div>
            <p className="text-xs text-gray-500">
              Обращение — первое сообщение клиента после нашего ответа; считаем время до следующего нашего сообщения. Ночные сообщения удлиняют среднее, поэтому рабочее время показано отдельно.
              {answer.all.open > 0 && ` Сейчас без ответа: ${answer.all.open}${answer.stale ? `, из них дольше часа — ${answer.stale}` : ""}.`}
            </p>
            {answer.people.length > 0 && (
              <Card title="Кто отвечает">
                <div className="-mx-2 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr><th className={th}>Сотрудник</th><th className={th}>Ответов</th><th className={th}>Среднее</th><th className={th}>Обычно</th><th className={th}>За 5 мин</th></tr></thead>
                    <tbody className="divide-y divide-gray-100">
                      {answer.people.map((p) => (
                        <tr key={p.name}><td className={`${td} font-medium text-gray-900`}>{p.name}</td><td className={td}>{p.answered}</td><td className={td}>{fmtWait(p.meanMs)}</td><td className={td}>{fmtWait(p.medianMs)}</td><td className={td}>{show(p.within5)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </section>

          <section className="flex flex-col gap-3 *:min-w-0">
            <h2 className="text-sm font-semibold text-gray-900">Из обращения в продажу</h2>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Новых сделок" value={deals.total} hint="создано за период" />
              <Stat label="Конверсия в продажу" value={show(deals.rate)} hint={`${deals.won} из ${deals.total}`} />
              <Stat label="Среди закрытых" value={show(deals.closedRate)} hint={`продажа ${deals.won} · отказ ${deals.lost}`} />
              <Stat label="Ещё в работе" value={deals.open} hint="могут стать продажей" />
            </div>
            <div className="grid gap-3 *:min-w-0 lg:grid-cols-2">
              <Card title="Где сейчас сделки периода">
                <ul className="flex flex-col gap-2 text-sm">
                  {deals.stages.map((s) => (
                    <li key={s.id} className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_2.5rem] items-center gap-2">
                      <span className="truncate text-gray-700" title={s.name}>{s.name}</span>
                      <span className="h-2.5 rounded-full bg-gray-100"><span className="block h-2.5 rounded-full" style={{ width: `${(s.count / maxStage) * 100}%`, background: s.color, minWidth: s.count ? 4 : 0 }} /></span>
                      <span className="text-right font-medium tabular-nums text-gray-900">{s.count}</span>
                    </li>
                  ))}
                </ul>
              </Card>
              <Card title="По ответственным">
                <div className="-mx-2 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr><th className={th}>Сотрудник</th><th className={th}>Сделок</th><th className={th}>Продаж</th><th className={th}>Конверсия</th></tr></thead>
                    <tbody className="divide-y divide-gray-100">
                      {deals.people.length === 0 && <tr><td colSpan={4} className={`${td} text-gray-400`}>За период сделок нет</td></tr>}
                      {deals.people.map((p) => (
                        <tr key={p.name}><td className={`${td} font-medium text-gray-900`}>{p.name}</td><td className={td}>{p.total}</td><td className={td}>{p.won}</td><td className={td}>{show(p.rate)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          </section>

          <section className="flex flex-col gap-3 *:min-w-0">
            <h2 className="text-sm font-semibold text-gray-900">Пробные занятия</h2>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Купили после пробного" value={show(trial.buyRate)} hint={`${trial.bought} из ${trial.people} пришедших`} />
              <Stat label="Доходимость" value={show(trial.showRate)} hint={`пришли ${trial.came} · не пришли ${trial.noShow}`} />
              <Stat label="Записей на пробный" value={trial.total} hint={`отменено ${trial.cancelled} · перенесено ${trial.rescheduled}`} />
              <Stat label="Идут сейчас" value={trial.awaiting} hint="пробный считается проведённым, пока менеджер не отметит «Не пришёл»" />
            </div>
            {trial.teachers.length > 0 && (
              <Card title="По преподавателям">
                <div className="-mx-2 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr><th className={th}>Преподаватель</th><th className={th}>Провёл</th><th className={th}>Не пришли</th><th className={th}>Купили</th><th className={th}>Конверсия</th></tr></thead>
                    <tbody className="divide-y divide-gray-100">
                      {trial.teachers.map((t) => (
                        <tr key={t.name}><td className={`${td} font-medium text-gray-900`}>{t.name}</td><td className={td}>{t.held}</td><td className={td}>{t.noShow}</td><td className={td}>{t.bought}</td><td className={td}>{show(t.rate)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
            <p className="text-xs text-gray-500">Покупка засчитывается, если продажа оформлена в день пробного или позже. Пробные, которые ещё впереди, сюда не входят.</p>
          </section>
        </div>
      </div>
    </>
  );
}
