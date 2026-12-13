import { prisma } from "@/lib/prisma";
import { requireSection } from "@/lib/lms/access";
import { fmtDateTime } from "@/lib/lms/time";
import { getSettings, siteUrl } from "@/lib/crm/settings";
import { universalTemplate } from "@/lib/crm/templates";
import { getWebhooks, listChannels, type WazzupChannel } from "@/lib/crm/wazzup";
import { formatPhone } from "@/lib/crm/phone";
import { addReason, addStage, connectWazzup, deleteReason, deleteStage, disconnectWazzup, moveStage, simulateInbound, updateReason, updateStage } from "../../_actions/crm";
import { Select } from "../../_ui/controls";
import { ActionForm, ConfirmButton, SubmitButton } from "../../_ui/form";
import { Badge, Card, Field, inputCls } from "../../_ui/ui";
import { CrmBar } from "../_crm/Tabs";

export const metadata = { title: "Настройки лидов" };

const STATE: Record<string, string> = {
  active: "работает", init: "запускается", disabled: "выключен в Wazzup", notEnoughMoney: "не оплачен", unauthorized: "нужно заново авторизовать в Wazzup",
  blocked: "заблокирован", onModeration: "на модерации", rejected: "отклонён", phoneUnavailable: "нет связи с телефоном", qridle: "нужно отсканировать QR-код",
};
const KIND: Record<string, string> = { INBOX: "новые чаты", WON: "успех", LOST: "отказ" };

export default async function LeadsSettingsPage() {
  await requireSection("leadsAdmin");
  const settings = await getSettings();
  const connected = !!(settings.apiKey && settings.channelId);
  const dayAgo = new Date(new Date().getTime() - 86400_000);

  const [stages, reasons, lastInbound, stuckEvents, failed, queued] = await Promise.all([
    prisma.leadStage.findMany({ orderBy: { position: "asc" }, include: { _count: { select: { leads: true } } } }),
    prisma.lossReason.findMany({ where: { archived: false }, orderBy: { position: "asc" } }),
    prisma.message.findFirst({ where: { out: false }, orderBy: { sentAt: "desc" }, select: { sentAt: true } }),
    prisma.webhookEvent.count({ where: { processedAt: null } }),
    prisma.message.count({ where: { status: "FAILED", out: true, sentAt: { gt: dayAgo } } }),
    prisma.message.count({ where: { status: "QUEUED" } }),
  ]);

  // Live check against Wazzup, so this page tells the truth about the connection.
  let channels: WazzupChannel[] = [];
  let live: { ok: boolean; note: string } | null = null;
  if (settings.apiKey) {
    try {
      channels = (await listChannels(settings.apiKey)).filter((c) => c.transport === "wapi" || c.transport === "whatsapp");
      if (connected) {
        const hook = await getWebhooks(settings.apiKey);
        const ours = hook.webhooksUri?.startsWith(`${siteUrl()}/api/wazzup/webhook`);
        const channel = channels.find((c) => c.channelId === settings.channelId);
        live = !channel ? { ok: false, note: "Выбранный номер больше не найден в Wazzup. Подключите заново." }
          : !ours ? { ok: false, note: "Wazzup отправляет сообщения на другой адрес. Нажмите «Подключить» ещё раз." }
          : channel.state !== "active" ? { ok: false, note: `Канал WhatsApp: ${STATE[channel.state] ?? channel.state}.` }
          : { ok: true, note: "Связь с Wazzup проверена только что." };
      }
    } catch {
      live = { ok: false, note: "Не удалось связаться с Wazzup: ключ не подошёл или нет связи." };
    }
  }
  const open = stages.filter((s) => s.kind === "OPEN");
  const template = connected ? await universalTemplate() : null;

  return (
    <>
      <CrmBar />
      <div className="min-h-0 flex-1 overflow-y-auto bg-gray-50">
        <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6">
          <Card title="WhatsApp через Wazzup" actions={connected ? <Badge tone={live?.ok ? "green" : "amber"}>{live?.ok ? "Подключено" : "Требует внимания"}</Badge> : <Badge tone="gray">Не подключено</Badge>}>
            {connected && (
              <div className="mb-4 rounded-xl bg-gray-50 px-4 py-3 text-sm">
                <p><span className="text-gray-500">Номер:</span> <span className="font-medium">{formatPhone(settings.channelPhone)}</span></p>
                {live && <p className={live.ok ? "text-emerald-700" : "font-medium text-amber-700"}>{live.note}</p>}
                <p className="mt-1 text-gray-600">
                  {template
                    ? <>Клиентам, которые молчат больше 24 часов, текст уходит платным шаблоном «{template.title}» и доходит.</>
                    : <>Одобренного универсального шаблона в Wazzup нет: клиенту, который молчит больше 24 часов, сообщение не дойдёт.</>}
                </p>
                <p className="text-gray-500">Последнее сообщение от клиента: {lastInbound ? fmtDateTime(lastInbound.sentAt) : "ещё не было"}</p>
                {(failed > 0 || queued > 0 || stuckEvents > 0) && (
                  <p className="mt-1 font-medium text-red-700">
                    {failed > 0 && `Не отправлено за сутки: ${failed}. `}
                    {queued > 0 && `В очереди на отправку: ${queued}. `}
                    {stuckEvents > 0 && `Входящих в обработке: ${stuckEvents}.`}
                  </p>
                )}
              </div>
            )}
            {!connected && (
              <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-gray-600">
                <li>В кабинете Wazzup откройте «Интеграция с CRM» и выберите «API» → «Подключить». <span className="font-medium text-gray-900">В этот момент amoCRM перестанет получать сообщения.</span></li>
                <li>Скопируйте API-ключ и вставьте его сюда.</li>
                <li>Нажмите «Подключить» — с этой секунды новые сообщения WhatsApp приходят в этот раздел.</li>
              </ol>
            )}
            <ActionForm action={connectWazzup}>
              <Field label="API-ключ Wazzup" hint={settings.apiKey ? "Ключ сохранён. Оставьте поле пустым, чтобы не менять его." : "Хранится в зашифрованном виде."}>
                <input name="apiKey" type="password" autoComplete="off" placeholder={settings.apiKey ? "••••••••••••••••" : "Вставьте ключ"} className={inputCls} />
              </Field>
              {channels.length > 1 && (
                <Field label="Номер WhatsApp">
                  <Select
                    name="channelId"
                    defaultValue={settings.channelId ?? ""}
                    options={[
                      { value: "", label: "— выберите —" },
                      ...channels.map((c) => ({ value: c.channelId, label: `+${c.plainId} · ${c.transport === "wapi" ? "WhatsApp Business API" : "WhatsApp"} · ${STATE[c.state] ?? c.state}` })),
                    ]}
                  />
                </Field>
              )}
              <div><SubmitButton>{connected ? "Подключить заново" : "Подключить"}</SubmitButton></div>
            </ActionForm>
            {connected && (
              <div className="mt-4 border-t border-gray-100 pt-4">
                <ActionForm action={disconnectWazzup}><div><ConfirmButton>Отключить Wazzup</ConfirmButton></div></ActionForm>
              </div>
            )}
          </Card>

          <Card title="Проверка без WhatsApp">
            <p className="mb-3 text-sm text-gray-600">Создаёт сообщение от «Тестового клиента», как будто он написал в WhatsApp. Удобно, чтобы посмотреть, как работают воронка и чат. Сделку потом можно удалить.</p>
            <ActionForm action={simulateInbound} className="flex flex-wrap items-start gap-2">
              <input name="text" placeholder="Здравствуйте! Сколько стоит обучение?" className={`${inputCls} min-w-60 flex-1`} />
              <SubmitButton variant="secondary">Прислать тестовое сообщение</SubmitButton>
            </ActionForm>
          </Card>

          <Card title="Этапы воронки">
            <ul className="divide-y divide-gray-100">
              {stages.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-2 py-2">
                  <ActionForm action={updateStage} className="flex min-w-0 flex-1 items-center gap-2">
                    <input type="hidden" name="id" value={s.id} />
                    <input type="color" name="color" defaultValue={s.color} title="Цвет этапа" className="h-8 w-8 shrink-0 cursor-pointer rounded border border-gray-300 bg-white p-0.5" />
                    <input name="name" defaultValue={s.name} required className={`${inputCls} min-w-0 flex-1`} />
                    <SubmitButton variant="secondary" size="sm">Сохранить</SubmitButton>
                  </ActionForm>
                  <span className="w-24 text-right text-xs text-gray-500">{s._count.leads} сделок</span>
                  {s.kind === "OPEN" ? (
                    <div className="flex items-center gap-1">
                      <ActionForm action={moveStage} className="contents">
                        <input type="hidden" name="id" value={s.id} />
                        <SubmitButton variant="secondary" size="sm" name="dir" value="up">↑</SubmitButton>
                        <SubmitButton variant="secondary" size="sm" name="dir" value="down">↓</SubmitButton>
                      </ActionForm>
                      <ActionForm action={deleteStage} className="flex flex-col items-end gap-1">
                        <input type="hidden" name="id" value={s.id} />
                        <ConfirmButton>Удалить</ConfirmButton>
                      </ActionForm>
                    </div>
                  ) : (
                    <span className="w-[150px] text-right"><Badge tone="gray">{KIND[s.kind]}</Badge></span>
                  )}
                </li>
              ))}
            </ul>
            <div className="mt-4 border-t border-gray-100 pt-4">
              <ActionForm action={addStage} className="flex flex-wrap items-start gap-2" resetOnSuccess>
                <input name="name" required placeholder="Новый этап, например «Договор отправлен»" className={`${inputCls} min-w-60 flex-1`} />
                <SubmitButton>Добавить этап</SubmitButton>
              </ActionForm>
              <p className="mt-2 text-xs text-gray-500">Новый этап встаёт перед «Успешно реализовано»; стрелки меняют порядок. Рабочих этапов сейчас: {open.length}. Системные этапы (новые чаты, успех, отказ) можно переименовать, но не удалить.</p>
            </div>
          </Card>

          <Card title="Причины отказа">
            <ul className="divide-y divide-gray-100">
              {reasons.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                  <ActionForm action={updateReason} className="flex min-w-0 flex-1 items-center gap-2">
                    <input type="hidden" name="id" value={r.id} />
                    <input name="name" defaultValue={r.name} required className={`${inputCls} min-w-0 flex-1`} />
                    <SubmitButton variant="secondary" size="sm">Сохранить</SubmitButton>
                  </ActionForm>
                  <ActionForm action={deleteReason} className="flex flex-col items-end gap-1">
                    <input type="hidden" name="id" value={r.id} />
                    <ConfirmButton>Удалить</ConfirmButton>
                  </ActionForm>
                </li>
              ))}
              {reasons.length === 0 && <li className="py-3 text-sm text-gray-400">Причин пока нет</li>}
            </ul>
            <div className="mt-4 border-t border-gray-100 pt-4">
              <ActionForm action={addReason} className="flex flex-wrap items-start gap-2" resetOnSuccess>
                <input name="name" required placeholder="Новая причина отказа" className={`${inputCls} min-w-60 flex-1`} />
                <SubmitButton>Добавить причину</SubmitButton>
              </ActionForm>
              <p className="mt-2 text-xs text-gray-500">Причину спрашиваем каждый раз, когда сделку переносят в «Закрыто и не реализовано».</p>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
