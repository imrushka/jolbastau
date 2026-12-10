import { test } from "node:test";
import assert from "node:assert/strict";
import { formatPhone, looksLikePhone, normalizePhone } from "./phone";
import { AMBIGUOUS_RETRY_MS, decideRetry, errorText, nextStatus, preview, SAFE_RETRY_MS, windowOpen } from "./rules";

test("phones are normalised to digits in international format", () => {
  assert.equal(normalizePhone("+7 (707) 123-45-67"), "77071234567");
  assert.equal(normalizePhone("8 707 123 45 67"), "77071234567");
  assert.equal(normalizePhone("7071234567"), "77071234567");
  assert.equal(normalizePhone("77071234567"), "77071234567");
  assert.equal(normalizePhone("+998 90 123 45 67"), "998901234567");
  assert.equal(normalizePhone("12345"), null);
  assert.equal(normalizePhone("привет"), null);
});

test("phones are shown readably", () => {
  assert.equal(formatPhone("77071234567"), "+7 707 123 45 67");
  assert.equal(formatPhone("998901234567"), "+998901234567");
  assert.equal(formatPhone(null), "");
});

test("a name that is just a number is recognised", () => {
  assert.equal(looksLikePhone("77071234567"), true);
  assert.equal(looksLikePhone("+7 707 123 45 67"), true);
  assert.equal(looksLikePhone("Алихан"), false);
  assert.equal(looksLikePhone("Алихан 777"), false);
});

test("delivery status only moves forward", () => {
  assert.equal(nextStatus("QUEUED", "sent"), "SENT");
  assert.equal(nextStatus("SENT", "delivered"), "DELIVERED");
  assert.equal(nextStatus("DELIVERED", "read"), "READ");
  // late, out-of-order updates
  assert.equal(nextStatus("READ", "delivered"), "READ");
  assert.equal(nextStatus("READ", "sent"), "READ");
  assert.equal(nextStatus("DELIVERED", "sent"), "DELIVERED");
  // unknown / irrelevant
  assert.equal(nextStatus("SENT", "edited"), "SENT");
  assert.equal(nextStatus("SENT", "inbound"), "SENT");
});

test("an error status fails the message, and a later success recovers it", () => {
  assert.equal(nextStatus("SENT", "error"), "FAILED");
  assert.equal(nextStatus("DELIVERED", "error"), "FAILED");
  assert.equal(nextStatus("FAILED", "delivered"), "DELIVERED");
});

const t0 = new Date("2026-12-10T10:00:00Z");
const at = (ms: number) => new Date(t0.getTime() + ms);

test("a timeout is retried only inside Wazzup's duplicate-protection window", () => {
  const unknown = { kind: "unknown" as const, reason: "timeout" };
  const first = decideRetry({ outcome: unknown, attempts: 1, createdAt: t0, ambiguousAt: null, now: at(15_000) });
  assert.ok("retryAt" in first);
  assert.deepEqual(first.ambiguousAt, at(15_000));
  assert.equal(first.retryAt.getTime(), at(17_000).getTime());

  // 44 s after the first doubtful attempt the next retry would land past the 45 s limit
  const late = decideRetry({ outcome: unknown, attempts: 4, createdAt: t0, ambiguousAt: at(15_000), now: at(15_000 + 44_000) });
  assert.deepEqual(late, { fail: "timeout" });
});

test("every scheduled blind retry stays inside the 60 s window", () => {
  const unknown = { kind: "unknown" as const, reason: "x" };
  let now = t0;
  let ambiguousAt: Date | null = null;
  for (let attempts = 1; attempts < 50; attempts++) {
    const d = decideRetry({ outcome: unknown, attempts, createdAt: t0, ambiguousAt, now });
    if ("fail" in d) return;
    ambiguousAt = d.ambiguousAt;
    assert.ok(d.retryAt.getTime() - ambiguousAt!.getTime() <= AMBIGUOUS_RETRY_MS);
    now = d.retryAt;
  }
  assert.fail("blind retries never stopped");
});

test("when Wazzup certainly did not get the message we keep trying for minutes, then give up", () => {
  const notSent = { kind: "notSent" as const, reason: "Нет связи с Wazzup" };
  const early = decideRetry({ outcome: notSent, attempts: 3, createdAt: t0, ambiguousAt: null, now: at(120_000) });
  assert.ok("retryAt" in early);
  assert.equal(early.ambiguousAt, null);
  const late = decideRetry({ outcome: notSent, attempts: 20, createdAt: t0, ambiguousAt: null, now: at(SAFE_RETRY_MS) });
  assert.deepEqual(late, { fail: "Нет связи с Wazzup" });
});

test("a doubtful earlier attempt still limits later safe retries", () => {
  const notSent = { kind: "notSent" as const, reason: "no link" };
  const d = decideRetry({ outcome: notSent, attempts: 5, createdAt: t0, ambiguousAt: at(1_000), now: at(50_000) });
  assert.deepEqual(d, { fail: "no link" });
});

test("the 24-hour WhatsApp window", () => {
  assert.equal(windowOpen(null, t0), false);
  assert.equal(windowOpen(at(-23 * 3600_000), t0), true);
  assert.equal(windowOpen(at(-25 * 3600_000), t0), false);
});

test("message previews", () => {
  assert.equal(preview({ type: "text", text: "  Привет,\n как дела?  " }), "Привет, как дела?");
  assert.equal(preview({ type: "image" }), "📷 Фото");
  assert.equal(preview({ type: "document", fileName: "dogovor.pdf" }), "📎 Файл");
  assert.equal(preview({ type: "text", text: "x", isDeleted: true }), "Сообщение удалено");
  assert.equal(preview({ type: "text", text: "a".repeat(500) }).length, 140);
});

test("Wazzup error codes are explained in Russian", () => {
  assert.match(errorText("BAD_CONTACT"), /нет в WhatsApp/);
  assert.match(errorText("SOMETHING_NEW", "Message can be sent only within 24 hours"), /24 часов/);
  assert.equal(errorText("SOMETHING_NEW", "weird"), "weird");
  assert.equal(errorText(null, null), "Не удалось отправить");
});
