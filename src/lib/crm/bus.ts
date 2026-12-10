import { EventEmitter } from "node:events";

/** What changed; browsers re-fetch the matching slice. Deliberately tiny, so nothing can be "missed". */
export interface CrmEvent {
  /** message = new/changed message in a chat; lead = lead/board changed; settings = connection state. */
  kind: "message" | "lead" | "settings";
  contactId?: string;
  leadId?: string;
  /** True for a new message from the client (plays the notification). */
  inbound?: boolean;
}

// One Node process serves the whole site, so an in-memory emitter reaches every open tab.
const g = globalThis as unknown as { crmBus?: EventEmitter };
const bus = (g.crmBus ??= new EventEmitter().setMaxListeners(0));

export function emit(e: CrmEvent) {
  bus.emit("e", e);
}

export function subscribe(fn: (e: CrmEvent) => void): () => void {
  bus.on("e", fn);
  return () => bus.off("e", fn);
}
