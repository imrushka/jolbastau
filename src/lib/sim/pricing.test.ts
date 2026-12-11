import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDiscount, computePrice, monthlyPayment, pluralForm, separateTotal } from "./pricing";
import { SIM_CONFIG } from "./config";
import type { CartInput, Format } from "./types";

function cart(overrides: Partial<CartInput>): CartInput {
  return { theory: false, med073: false, pdd: false, hours: 0, ...overrides };
}
const price = (format: Format, c: Partial<CartInput>) => computePrice(cart(c), SIM_CONFIG, format);
const contentsOf = (format: Format, id: string): CartInput => {
  const p = SIM_CONFIG.packages[format].find((x) => x.id === id)!;
  return { theory: true, pdd: p.includes.includes("pdd"), med073: p.includes.includes("med073"), hours: p.hours };
};

test("package prices are the ones on the price list", () => {
  const list = (f: Format) => SIM_CONFIG.packages[f].map((p) => [p.id, p.price, p.hours]);
  assert.deepEqual(list("offline"), [["start", 69000, 3], ["comfort", 109000, 5], ["premium", 129000, 7]]);
  assert.deepEqual(list("online"), [["start", 45000, 0], ["comfort", 89000, 5], ["premium", 109000, 7]]);
});

test("both formats have the same package names in the same order", () => {
  assert.deepEqual(SIM_CONFIG.packages.online.map((p) => p.id), SIM_CONFIG.packages.offline.map((p) => p.id));
});

test("the same contents as a package cost exactly the package, in both formats", () => {
  for (const format of ["offline", "online"] as const) {
    for (const p of SIM_CONFIG.packages[format]) {
      const r = computePrice(contentsOf(format, p.id), SIM_CONFIG, format);
      assert.equal(r.total, p.price, `${format} ${p.id}`);
      assert.equal(r.matchedPackageId, p.id);
    }
  }
});

test("online: theory + tests + 073У + 6h -> Comfort + 1 hour = 99000", () => {
  const r = price("online", { theory: true, pdd: true, med073: true, hours: 6 });
  assert.equal(r.total, 99000);
  assert.deepEqual(r.componentIds, ["theoryPackage:comfort", "extraHours"]);
});

test("online: theory only -> 35000 bought separately, cheaper than Start", () => {
  assert.equal(price("online", { theory: true }).total, 35000);
});

test("online: theory + tests + 073У + 3h -> Start + 3 hours = 75000", () => {
  assert.equal(price("online", { theory: true, pdd: true, med073: true, hours: 3 }).total, 75000);
});

test("offline: one hour more than a package is priced the cheapest way", () => {
  // Start + 1 hour = 79 000, but теория 35 000 + 4 × 10 000 = 75 000
  assert.equal(price("offline", { theory: true, hours: 4 }).total, 75000);
  // Comfort + 1 hour = 119 000, item by item = 118 000
  assert.equal(price("offline", { theory: true, pdd: true, med073: true, hours: 6 }).total, 118000);
});

test("the format changes the price of the same custom set", () => {
  const c = { theory: true, pdd: true, med073: true, hours: 5 };
  assert.equal(price("offline", c).total, 109000);
  assert.equal(price("online", c).total, 89000);
});

test("no theory: hours and documents are priced one by one in both formats", () => {
  for (const format of ["offline", "online"] as const) {
    assert.equal(price(format, { hours: 6 }).total, 60000);
    assert.equal(price(format, { hours: 12 }).total, 120000);
    assert.equal(price(format, { med073: true, pdd: true }).total, 23000);
    assert.equal(price(format, {}).total, 0);
  }
});

test("10% discount: 129000 -> 116100, 45000 -> 40500, no float drift", () => {
  assert.equal(applyDiscount(129000, SIM_CONFIG), 116100);
  assert.equal(applyDiscount(109000, SIM_CONFIG), 98100);
  assert.equal(applyDiscount(45000, SIM_CONFIG), 40500);
  assert.equal(price("online", contentsOf("online", "comfort")).totalWithDiscount, 80100);
});

test("24-month payment is rounded up and follows the discount", () => {
  assert.equal(monthlyPayment(109000, SIM_CONFIG), 4542);
  assert.equal(monthlyPayment(applyDiscount(109000, SIM_CONFIG), SIM_CONFIG), 4088);
});

test("separate total = items bought one by one", () => {
  assert.equal(separateTotal({ theory: true, med073: true, pdd: true, hours: 5 }, SIM_CONFIG), 35000 + 10000 + 13000 + 50000);
  assert.equal(separateTotal({ theory: true, med073: false, pdd: false, hours: 3 }, SIM_CONFIG), 65000);
});

test("russian hour plurals", () => {
  assert.deepEqual([0, 1, 2, 3, 5, 11, 12, 21, 22, 25].map(pluralForm), ["many", "one", "few", "few", "many", "many", "many", "one", "few", "many"]);
});
