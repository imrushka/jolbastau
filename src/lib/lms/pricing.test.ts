import { test } from "node:test";
import assert from "node:assert/strict";
import { certState, defaultPrices, orderState, parsePrices, priceOrder, type OrderInput } from "./pricing";

const off = defaultPrices(false);
const on = defaultPrices(true);
const none: OrderInput = { packageId: null, theory: false, autodromHours: 0, cityHours: 0, ownCarHours: 0, pdd: false, med073: false, discountPct: 0 };

test("a package costs its poster price and brings its contents", () => {
  const r = priceOrder(off, { ...none, packageId: "comfort" });
  assert.equal(r.total, 109000);
  assert.deepEqual([r.theory, r.autodromHours, r.pdd, r.med073], [true, 5, true, true]);
  assert.equal(priceOrder(on, { ...none, packageId: "start" }).total, 45000);
  assert.equal(priceOrder(off, { ...none, packageId: "auto-premium" }).autodromHours, 10);
});

test("extras on top of a package are added at the separate prices", () => {
  const r = priceOrder(off, { ...none, packageId: "start", autodromHours: 5, cityHours: 2, pdd: true });
  assert.equal(r.listPrice, 69000 + 2 * 10000 + 2 * 13000 + 13000);
  assert.equal(r.autodromHours, 5);
});

test("asking for fewer hours than the package has keeps the package hours", () => {
  const r = priceOrder(off, { ...none, packageId: "premium", autodromHours: 2 });
  assert.equal(r.autodromHours, 7);
  assert.equal(r.total, 129000);
});

test("a custom set is the sum of its parts; city hours cost more than autodrom", () => {
  const r = priceOrder(off, { ...none, theory: true, autodromHours: 4, cityHours: 1, ownCarHours: 2, med073: true });
  assert.equal(r.total, 35000 + 40000 + 13000 + 6000 + 10000);
  assert.equal(r.packageName, null);
});

test("an autodrom package with theory on top", () => {
  const r = priceOrder(off, { ...none, packageId: "auto-comfort", theory: true });
  assert.equal(r.total, 50000 + 35000);
});

test("discount is a whole-tenge percentage of the list price", () => {
  const r = priceOrder(off, { ...none, packageId: "premium", discountPct: 10 });
  assert.deepEqual([r.listPrice, r.discount, r.total], [129000, 12900, 116100]);
  assert.equal(priceOrder(on, { ...none, packageId: "start", discountPct: 10 }).total, 40500);
});

test("order state follows the payments that were not cancelled", () => {
  const p = (amount: number, cancelled = false) => ({ amount, cancelledAt: cancelled ? new Date() : null });
  assert.equal(orderState({ amount: 100000, cancelledAt: null, payments: [] }).status, "UNPAID");
  assert.deepEqual(orderState({ amount: 100000, cancelledAt: null, payments: [p(1000)] }), { paid: 1000, due: 99000, overpaid: 0, status: "PREPAID" });
  assert.equal(orderState({ amount: 100000, cancelledAt: null, payments: [p(1000), p(99000)] }).status, "PAID");
  assert.equal(orderState({ amount: 100000, cancelledAt: null, payments: [p(1000), p(99000, true)] }).status, "PREPAID");
  assert.equal(orderState({ amount: 100000, cancelledAt: null, payments: [p(100000), p(-20000)] }).status, "PREPAID");
  assert.equal(orderState({ amount: 100000, cancelledAt: null, payments: [p(120000)] }).overpaid, 20000);
  assert.equal(orderState({ amount: 100000, cancelledAt: new Date(), payments: [p(1000)] }).status, "CANCELLED");
});

test("certificate: waits for full payment, then for the launch, then counts the days from the launch", () => {
  const now = new Date("2026-12-12T06:00:00Z");
  const o = { theoryFormat: "ONLINE", certLaunchedAt: null as Date | null, certReceivedAt: null as Date | null };
  assert.equal(certState(o, "PREPAID", 75, now).status, "WAIT_PAYMENT");
  assert.equal(certState(o, "PAID", 75, now).status, "TO_LAUNCH");
  const launched = { ...o, certLaunchedAt: new Date("2026-12-02T06:00:00Z") };
  assert.deepEqual([certState(launched, "PAID", 75, now).status, certState(launched, "PAID", 75, now).daysLeft], ["IN_PROGRESS", 65]);
  assert.equal(certState({ ...o, certLaunchedAt: new Date("2026-09-01T06:00:00Z") }, "PAID", 75, now).status, "READY");
  assert.equal(certState({ ...launched, certReceivedAt: now }, "PAID", 75, now).status, "RECEIVED");
  assert.equal(certState({ ...o, theoryFormat: "NONE" }, "PAID", 75, now).status, "NONE");
});

test("price data is validated", () => {
  assert.deepEqual(parsePrices(JSON.parse(JSON.stringify(off))), off);
  assert.throws(() => parsePrices({ ...off, theory: -1 }));
  assert.throws(() => parsePrices({ ...off, packages: [{ name: "", price: 1 }] }));
  assert.throws(() => parsePrices({ ...off, packages: [{ name: "Пусто", price: 100, autodromHours: 0 }] }));
});
