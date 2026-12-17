// Background loop inside the web server: retries queued messages and unprocessed webhooks.
import { prisma } from "@/lib/prisma";
import { processPayload, type WzPayload } from "./inbound";
import { flushOutbox } from "./outbound";
import { getSettings } from "./settings";
import { askTrialOutcomes } from "@/lib/lms/trial-settle";
import { askGroupDebts } from "@/lib/lms/due-watch";
import { watchPool } from "@/lib/lms/group-watch";

interface WorkerState { timer?: NodeJS.Timeout; busy: boolean; lastPrune: number; lastTrials?: number; lastDebts?: number }
const g = globalThis as unknown as { crmWorker?: WorkerState };

/** Processes a stored webhook; on failure it stays in the table and the worker tries again. */
export async function processEvent(id: string): Promise<void> {
  const ev = await prisma.webhookEvent.findUnique({ where: { id } });
  if (!ev || ev.processedAt) return;
  try {
    const { channelId } = await getSettings();
    await processPayload(ev.payload as WzPayload, channelId);
    await prisma.webhookEvent.update({ where: { id }, data: { processedAt: new Date(), error: null, attempts: { increment: 1 } } });
  } catch (e) {
    console.error("[crm] webhook processing failed", id, e);
    await prisma.webhookEvent.update({ where: { id }, data: { error: String((e as Error)?.message ?? e).slice(0, 500), attempts: { increment: 1 } } });
  }
}

async function tick(state: WorkerState) {
  if (state.busy) return;
  state.busy = true;
  try {
    await flushOutbox();
    const stuck = await prisma.webhookEvent.findMany({
      where: { processedAt: null, attempts: { lt: 30 }, receivedAt: { lt: new Date(Date.now() - 5_000) } },
      orderBy: { receivedAt: "asc" },
      take: 20,
      select: { id: true },
    });
    for (const e of stuck) await processEvent(e.id);

    // A trial that has just ended waits for a person's mark: the manager gets a task asking for it.
    if (Date.now() - (state.lastTrials ?? 0) > 20_000) {
      state.lastTrials = Date.now();
      await askTrialOutcomes();
    }

    // A debtor whose group starts in two days (or already runs): the manager gets a task, once per order.
    if (Date.now() - (state.lastDebts ?? 0) > 300_000) {
      state.lastDebts = Date.now();
      await askGroupDebts();
      // The waiting pool: prepayments to ask for, groups that can be opened.
      await watchPool();
    }

    if (Date.now() - state.lastPrune > 3600_000) {
      state.lastPrune = Date.now();
      await prisma.webhookEvent.deleteMany({ where: { processedAt: { lt: new Date(Date.now() - 14 * 86400_000) } } });
      await prisma.pendingStatus.deleteMany({ where: { at: { lt: new Date(Date.now() - 86400_000) } } });
    }
  } catch (e) {
    console.error("[crm] worker tick failed", e);
  } finally {
    state.busy = false;
  }
}

/** Idempotent: started at server boot and, as a safety net, by the first CRM request. */
export function startWorker() {
  if (g.crmWorker) return;
  const state: WorkerState = { busy: false, lastPrune: 0 };
  state.timer = setInterval(() => void tick(state), 3_000);
  state.timer.unref?.();
  g.crmWorker = state;
}
