/**
 * One-off import from amoCRM into the LMS leads section.
 *
 *   DATABASE_URL=… npx tsx scripts/amo-import.mts            # dry run: reads amo, writes nothing
 *   DATABASE_URL=… npx tsx scripts/amo-import.mts --write    # import
 *
 * Reads `.amo-token` (line 1: account host, line 2: long-lived token). Only ever reads from amo.
 * Safe to run again: every imported record carries its amo id, so a re-run updates instead of duplicating.
 * Chat messages need the «история внешних чатов» permission on the amo integration; without it they are skipped.
 */
import { readFileSync } from "node:fs";
import { prisma } from "../src/lib/prisma";
import { normalizePhone, formatPhone, looksLikePhone } from "../src/lib/crm/phone";
import { preview } from "../src/lib/crm/rules";

const WRITE = process.argv.includes("--write");
/** Re-apply amo's stage, budget and tasks to deals imported earlier. Off by default: people may have worked on them in the LMS since. */
const UPDATE = process.argv.includes("--update");
const [HOST, TOKEN] = readFileSync(new URL("../.amo-token", import.meta.url), "utf8").trim().split("\n").map((s) => s.trim());

/** amo status id → our stage id (both funnels have the same stages). */
const STAGES: Record<number, string> = {
  88072370: "stage_inbox",
  88072374: "stage_qualify",
  90566186: "stage_qualify", // «Контакт не установлен» was removed from the funnel on 14 Dec 2026
  88072378: "stage_trial",
  90557634: "stage_trialdone",
  88072382: "stage_deciding",
  142: "stage_won",
  143: "stage_lost",
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const date = (unix: number | null | undefined) => (unix ? new Date(unix * 1000) : null);

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** GET with pacing (amo allows 7 requests a second) and retries for dropped connections. */
async function amo(path: string): Promise<{ status: number; json: Json | null }> {
  for (let attempt = 0; ; attempt++) {
    try {
      await sleep(180);
      const r = await fetch(`https://${HOST}${path}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
      if (r.status === 429 || r.status >= 500) throw new Error(`amo answered ${r.status}`);
      const text = await r.text();
      return { status: r.status, json: text ? JSON.parse(text) : null };
    } catch (e) {
      if (attempt >= 5) throw e;
      await sleep(1500 * (attempt + 1));
    }
  }
}

async function all(path: string, key: string): Promise<Json[]> {
  const out: Json[] = [];
  for (let page = 1; ; page++) {
    const r = await amo(`${path}${path.includes("?") ? "&" : "?"}limit=250&page=${page}`);
    if (r.status === 204 || !r.json) break;
    if (r.status !== 200) throw new Error(`${path}: amo answered ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
    const items: Json[] = r.json._embedded?.[key] ?? [];
    out.push(...items);
    if (items.length < 250) break; // amo does not always send a «next» link
  }
  return out;
}

const phoneOf = (c: Json): string | null => {
  for (const f of c.custom_fields_values ?? []) {
    if (f.field_code !== "PHONE") continue;
    for (const v of f.values ?? []) { const p = normalizePhone(String(v.value ?? "")); if (p) return p; }
  }
  return null;
};

const MESSAGE_TYPES: Record<string, string> = { text: "text", picture: "image", sticker: "image", video: "video", voice: "audio", audio: "audio", file: "document", contact: "vcard", location: "geo" };

async function main() {
  console.log(`${WRITE ? "IMPORT" : "DRY RUN (nothing is written)"} · amo ${HOST} → ${(process.env.DATABASE_URL ?? "").replace(/\/\/[^@]*@/, "//***@")}\n`);

  // ── What amo has ────────────────────────────────────────────────────────────
  const [amoUsers, amoReasons, amoLeads, amoContacts, amoTasks, amoNotes] = [
    await all("/api/v4/users", "users"),
    await all("/api/v4/leads/loss_reasons", "loss_reasons"),
    await all("/api/v4/leads?with=contacts,loss_reason", "leads"),
    await all("/api/v4/contacts", "contacts"),
    await all("/api/v4/tasks", "tasks"),
    await all("/api/v4/leads/notes?filter[note_type]=common", "notes"),
  ];
  // «Неразобранное» in amo is a separate list: requests nobody accepted yet are not among the deals above.
  const known = new Set(amoLeads.map((l) => l.id as number));
  let pending = 0;
  for (const u of await all("/api/v4/leads/unsorted?filter[category]=chats", "unsorted")) {
    const leadId = u._embedded?.leads?.[0]?.id as number | undefined;
    const contactId = u._embedded?.contacts?.[0]?.id as number | undefined;
    if (!leadId || !contactId || known.has(leadId)) continue;
    known.add(leadId); pending++;
    const at = Number(u.metadata?.last_message_text) || u.created_at;
    amoLeads.push({ id: leadId, name: "", price: 0, status_id: 88072370, responsible_user_id: null, loss_reason_id: null, created_at: u.created_at, updated_at: at, closed_at: null, _embedded: { tags: [], contacts: [{ id: contactId, is_main: true }] } });
  }
  console.log(`amo «Неразобранное»: ${pending} requests not accepted yet`);
  console.log(`amo: ${amoLeads.length} deals, ${amoContacts.length} contacts, ${amoTasks.length} tasks, ${amoNotes.length} notes, ${amoReasons.length} loss reasons, ${amoUsers.length} users`);

  // ── Users: same e-mail → same person; everyone else falls back to the first admin ──
  const ours = await prisma.user.findMany({ select: { id: true, email: true, role: true, name: true }, orderBy: { createdAt: "asc" } });
  const admin = ours.find((u) => u.role === "ADMIN");
  if (!admin) throw new Error("No admin user in the LMS to own imported deals");
  const userMap = new Map<number, string>();
  for (const u of amoUsers) {
    const match = ours.find((o) => o.email?.toLowerCase() === String(u.email ?? "").toLowerCase());
    userMap.set(u.id, (match ?? admin).id);
    console.log(`  amo user «${u.name}» → ${match ? `LMS «${match.name ?? match.email}»` : `no LMS account with that e-mail, using admin «${admin.name ?? admin.email}»`}`);
  }
  const userOf = (amoId: number | null | undefined) => (amoId ? userMap.get(amoId) ?? admin.id : admin.id);

  // ── Stages ──────────────────────────────────────────────────────────────────
  const stages = await prisma.leadStage.findMany();
  const stageById = new Map(stages.map((s) => [s.id, s]));
  const unknownStatus = [...new Set(amoLeads.map((l) => l.status_id as number))].filter((s) => !stageById.has(STAGES[s]));
  if (unknownStatus.length) throw new Error(`amo stages with no LMS stage: ${unknownStatus.join(", ")} — update STAGES in this script`);

  // ── Loss reasons, matched by name ───────────────────────────────────────────
  const reasons = await prisma.lossReason.findMany();
  const reasonMap = new Map<number, string>();
  let position = Math.max(0, ...reasons.map((r) => r.position));
  let newReasons = 0;
  for (const r of amoReasons) {
    let mine = reasons.find((x) => x.name.trim().toLowerCase() === String(r.name).trim().toLowerCase());
    if (!mine) {
      newReasons++;
      if (!WRITE) continue;
      mine = await prisma.lossReason.create({ data: { name: String(r.name).trim(), position: ++position } });
      reasons.push(mine);
    }
    reasonMap.set(r.id, mine.id);
  }

  // ── Contacts: one LMS contact per phone number ──────────────────────────────
  const amoContactById = new Map<number, Json>(amoContacts.map((c) => [c.id, c]));
  /** Any amo contact id (main or duplicate) → the phone that identifies the person. */
  const phoneByAmoContact = new Map<number, string>();
  const plan: { lead: Json; phone: string; contact: Json }[] = [];
  const skipped: string[] = [];
  for (const lead of amoLeads) {
    const linked: Json[] = (lead._embedded?.contacts ?? []).map((c: Json) => ({ ...amoContactById.get(c.id), is_main: c.is_main })).filter((c: Json) => c.id);
    linked.sort((a, b) => Number(b.is_main) - Number(a.is_main));
    const withPhone = linked.find((c) => phoneOf(c));
    if (!withPhone) { skipped.push(`#${lead.id} «${lead.name}»`); continue; }
    const phone = phoneOf(withPhone)!;
    for (const c of linked) phoneByAmoContact.set(c.id, phone);
    plan.push({ lead, phone, contact: withPhone });
  }
  console.log(`\ndeals to import: ${plan.length}; skipped because no linked contact has a phone number: ${skipped.length}${skipped.length ? ` (${skipped.slice(0, 5).join(", ")}${skipped.length > 5 ? ", …" : ""})` : ""}`);
  console.log(`new loss reasons to add: ${newReasons}`);

  const byStage: Record<string, number> = {};
  for (const p of plan) { const n = stageById.get(STAGES[p.lead.status_id])!.name; byStage[n] = (byStage[n] ?? 0) + 1; }
  console.log("by stage:", byStage);

  const contactIdByPhone = new Map<string, string>();
  const leadIdByAmo = new Map<number, string>();
  const stats = { contactsNew: 0, contactsOld: 0, leadsNew: 0, leadsUpdated: 0, leadsKept: 0, leadsAdopted: 0, tasksNew: 0, tasksUpdated: 0, tasksSkipped: 0, notesNew: 0, messagesNew: 0 };

  if (WRITE) {
    // Oldest first, so lead numbers follow the order the deals were created in.
    plan.sort((a, b) => a.lead.created_at - b.lead.created_at);
    for (const { lead, phone, contact } of plan) {
      const stage = stageById.get(STAGES[lead.status_id])!;
      const amoName = String(contact.name ?? "").trim();
      const contactName = amoName && !looksLikePhone(amoName) ? amoName : formatPhone(phone);
      const leadName = /^Сделка #\d+$/.test(String(lead.name ?? "").trim()) || !String(lead.name ?? "").trim() ? contactName : String(lead.name).trim();
      const closed = stage.kind === "WON" || stage.kind === "LOST";
      const data = {
        name: leadName,
        budget: Math.max(0, Math.round(Number(lead.price) || 0)),
        tags: (lead._embedded?.tags ?? []).map((t: Json) => String(t.name)),
        stageId: stage.id,
        responsibleId: stage.kind === "INBOX" ? null : userOf(lead.responsible_user_id),
        lossReasonId: stage.kind === "LOST" ? reasonMap.get(lead.loss_reason_id) ?? null : null,
        closedAt: closed ? date(lead.closed_at) ?? date(lead.updated_at) : null,
        stageChangedAt: date(lead.updated_at)!,
        activityAt: date(lead.updated_at)!,
      };

      await prisma.$transaction(async (tx) => {
        let mine = await tx.contact.findUnique({ where: { chatType_chatId: { chatType: "whatsapp", chatId: phone } } });
        if (mine) { stats.contactsOld += contactIdByPhone.has(phone) ? 0 : 1; if (!mine.amoId) await tx.contact.update({ where: { id: mine.id }, data: { amoId: contact.id } }).catch(() => {}); }
        else { mine = await tx.contact.create({ data: { name: contactName, phone, chatType: "whatsapp", chatId: phone, amoId: contact.id, createdAt: date(contact.created_at) ?? new Date() } }); stats.contactsNew++; }
        contactIdByPhone.set(phone, mine.id);

        const existing = await tx.lead.findUnique({ where: { amoId: lead.id } });
        if (existing) { leadIdByAmo.set(lead.id, existing.id); if (UPDATE) { await tx.lead.update({ where: { id: existing.id }, data }); stats.leadsUpdated++; } else stats.leadsKept++; return; }

        // The client already wrote to the LMS after the switch and got a fresh inbox deal: that deal *is* this amo deal.
        const fresh = closed ? null : await tx.lead.findFirst({ where: { contactId: mine.id, amoId: null, stage: { kind: "INBOX" } }, orderBy: { createdAt: "desc" } });
        if (fresh) {
          const keepInbox = stage.kind === "INBOX";
          await tx.lead.update({ where: { id: fresh.id }, data: { ...data, amoId: lead.id, createdAt: date(lead.created_at)!, activityAt: fresh.activityAt, ...(keepInbox ? {} : { stageChangedAt: new Date() }) } });
          await tx.leadEvent.create({ data: { leadId: fresh.id, kind: "FIELD", text: `Объединено со сделкой из amoCRM: этап «${stage.name}»` } });
          leadIdByAmo.set(lead.id, fresh.id); stats.leadsAdopted++; return;
        }

        const created = await tx.lead.create({ data: { ...data, amoId: lead.id, contactId: mine.id, createdAt: date(lead.created_at)! } });
        await tx.leadEvent.create({ data: { leadId: created.id, kind: "CREATED", text: "Сделка перенесена из amoCRM", createdAt: date(lead.created_at)! } });
        leadIdByAmo.set(lead.id, created.id); stats.leadsNew++;
      });
    }

    // ── Tasks ─────────────────────────────────────────────────────────────────
    const taskTypes = new Map<number, string>(((await amo("/api/v4/account?with=task_types")).json?._embedded?.task_types ?? []).map((t: Json) => [t.id, t.name]));
    for (const t of amoTasks) {
      let leadId: string | undefined;
      if (t.entity_type === "leads") leadId = leadIdByAmo.get(t.entity_id);
      else if (t.entity_type === "contacts") {
        const phone = phoneByAmoContact.get(t.entity_id);
        const contactId = phone ? contactIdByPhone.get(phone) : undefined;
        if (contactId) leadId = (await prisma.lead.findFirst({ where: { contactId }, orderBy: [{ closedAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }] }))?.id;
      }
      if (!leadId) { stats.tasksSkipped++; continue; }
      const data = {
        leadId,
        text: String(t.text ?? "").trim() || taskTypes.get(t.task_type_id) || "Связаться",
        dueAt: date(t.complete_till) ?? date(t.created_at)!,
        doneAt: t.is_completed ? date(t.updated_at) : null,
        result: String(t.result?.text ?? "").trim() || null,
        assigneeId: userOf(t.responsible_user_id),
      };
      const existing = await prisma.leadTask.findUnique({ where: { amoId: t.id } });
      if (existing) { if (UPDATE) { await prisma.leadTask.update({ where: { id: existing.id }, data }); stats.tasksUpdated++; } }
      else { await prisma.leadTask.create({ data: { ...data, amoId: t.id, createdAt: date(t.created_at)! } }); stats.tasksNew++; }
    }

    // ── Notes ─────────────────────────────────────────────────────────────────
    for (const n of amoNotes) {
      const leadId = leadIdByAmo.get(n.entity_id);
      const text = String(n.params?.text ?? "").trim();
      if (!leadId || !text || (await prisma.leadEvent.findUnique({ where: { amoId: n.id } }))) continue;
      await prisma.leadEvent.create({ data: { leadId, kind: "NOTE", text, authorId: userOf(n.created_by), amoId: n.id, createdAt: date(n.created_at)! } });
      stats.notesNew++;
    }
  }

  // ── Chat history ────────────────────────────────────────────────────────────
  const talks = await all("/api/v4/talks", "talks");
  console.log(`\namo conversations: ${talks.length}`);
  const probe = talks[0] ? await amo(`/api/v4/talks/${talks[0].talk_id}/messages?limit=1`) : null;
  if (probe && probe.status === 403) {
    console.log("chat messages: amo refused (the integration has no chat-history permission) — skipped");
  } else if (probe) {
    const touched = new Set<string>();
    let seen = 0;
    for (const talk of talks) {
      const phone = phoneByAmoContact.get(talk.contact_id);
      const contactId = phone ? contactIdByPhone.get(phone) ?? (await prisma.contact.findUnique({ where: { chatType_chatId: { chatType: "whatsapp", chatId: phone } } }))?.id : undefined;
      const messages = await all(`/api/v4/talks/${talk.talk_id}/messages`, "messages");
      seen += messages.length;
      if (!WRITE || !contactId) continue;
      for (const m of messages) {
        const amoId = String(m.id);
        if (await prisma.message.findUnique({ where: { amoId } })) continue;
        const out = m.type === "outgoing";
        const failed = out && m.delivery_status === "error";
        await prisma.message.create({
          data: {
            contactId, amoId, out,
            type: MESSAGE_TYPES[m.message_type] ?? "text",
            text: String(m.text ?? "") || null,
            contentUri: m.attachment?.link ?? null,
            fileName: m.attachment?.file_name ?? null,
            status: !out ? "INBOUND" : failed ? "FAILED" : m.delivery_status === "delivered" ? "DELIVERED" : "SENT",
            errorText: failed ? "Не доставлено (перенесено из amoCRM)" : null,
            authorName: out ? String(m.author?.name ?? "") || null : null,
            sentAt: new Date(Number(m.sec_created_at) || Number(m.created_at) * 1000),
          },
        });
        stats.messagesNew++; touched.add(contactId);
      }
    }
    console.log(`chat messages in amo: ${seen}`);
    // Chat list summary for every contact that received history.
    for (const contactId of touched) {
      const last = await prisma.message.findFirst({ where: { contactId }, orderBy: { sentAt: "desc" } });
      const lastIn = await prisma.message.findFirst({ where: { contactId, out: false }, orderBy: { sentAt: "desc" } });
      if (!last) continue;
      await prisma.contact.update({ where: { id: contactId }, data: { lastMessageAt: last.sentAt, lastMessageText: preview(last), lastMessageOut: last.out, lastMessageStatus: last.status, lastInboundAt: lastIn?.sentAt ?? null } });
    }
  }

  console.log(WRITE ? `\ndone: ${JSON.stringify(stats, null, 1)}` : "\nDry run finished — nothing was written. Add --write to import.");
  await prisma.$disconnect();
}

main().catch(async (e) => { console.error("\nIMPORT FAILED:", e); await prisma.$disconnect(); process.exit(1); });
