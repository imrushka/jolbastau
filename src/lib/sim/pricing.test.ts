import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDiscount, computePrice, monthlyPayment, pluralForm, separateTotal } from "./pricing";
import { SIM_CONFIG } from "./config";
import type { CartInput } from "./types";

function cart(overrides: Partial<CartInput>): CartInput {
  return { theory: false, med073: false, pdd: false, hours: 0, ...overrides };
}

test("theory + 5h + pdd + med073 -> 99900, matched comfort", () => {
  const r = computePrice(cart({ theory: true, med073: true, pdd: true, hours: 5 }), SIM_CONFIG);
  assert.equal(r.total, 99900);
  assert.equal(r.matchedPackageId, "comfort");
});

test("theory + 3h -> 59900, matched start", () => {
  const r = computePrice(cart({ theory: true, hours: 3 }), SIM_CONFIG);
  assert.equal(r.total, 59900);
  assert.equal(r.matchedPackageId, "start");
});

test("theory + 7h + pdd + med073 -> 118000, custom (buying separately now undercuts Premium since theory dropped to 35000)", () => {
  const r = computePrice(cart({ theory: true, med073: true, pdd: true, hours: 7 }), SIM_CONFIG);
  assert.equal(r.total, 118000);
  assert.equal(r.matchedPackageId, "custom");
});

test("theory + 4h + med073 -> 79900, custom (start + 1h + med073)", () => {
  const r = computePrice(cart({ theory: true, med073: true, hours: 4 }), SIM_CONFIG);
  assert.equal(r.total, 79900);
  assert.equal(r.matchedPackageId, "custom");
});

test("theory + 6h + pdd + med073 -> 108000, custom (separate theory + pdd + med073 + Comfort practice package)", () => {
  const r = computePrice(cart({ theory: true, med073: true, pdd: true, hours: 6 }), SIM_CONFIG);
  assert.equal(r.total, 108000);
  assert.equal(r.matchedPackageId, "custom");
});

test("theory + 0h -> 35000, theory bought separately", () => {
  const r = computePrice(cart({ theory: true, hours: 0 }), SIM_CONFIG);
  assert.equal(r.total, 35000);
});

test("theory + 1h -> 45000", () => {
  const r = computePrice(cart({ theory: true, hours: 1 }), SIM_CONFIG);
  assert.equal(r.total, 45000);
});

test("practice only, 3h -> 30000 (cheaper than Start package)", () => {
  const r = computePrice(cart({ hours: 3 }), SIM_CONFIG);
  assert.equal(r.total, 30000);
  assert.equal(r.matchedPackageId, "custom");
});

test("practice only, 4h -> 40000, stays as plain hours (no package beats a flat per-hour rate now)", () => {
  const r = computePrice(cart({ hours: 4 }), SIM_CONFIG);
  assert.equal(r.total, 40000);
  assert.equal(r.actualHours, 4);
  assert.equal(r.matchedPackageId, "custom");
});

test("practice only, 6h -> 50000 (Comfort package)", () => {
  const r = computePrice(cart({ hours: 6 }), SIM_CONFIG);
  assert.equal(r.total, 50000);
  assert.equal(r.matchedPackageId, "comfort");
});

test("practice only, 9h -> 80000 (Comfort + 3h, cheaper than Premium's 90000)", () => {
  const r = computePrice(cart({ hours: 9 }), SIM_CONFIG);
  assert.equal(r.total, 80000);
});

test("practice only, 12h -> 100000 (2x Comfort)", () => {
  const r = computePrice(cart({ hours: 12 }), SIM_CONFIG);
  assert.equal(r.total, 100000);
});

test("theory + 11h + pdd + med073 -> 149900 (theory-Comfort + practice-Comfort still beats going fully separate)", () => {
  const r = computePrice(cart({ theory: true, med073: true, pdd: true, hours: 11 }), SIM_CONFIG);
  assert.equal(r.total, 149900);
});

test("med073 + pdd only -> 23000", () => {
  const r = computePrice(cart({ med073: true, pdd: true }), SIM_CONFIG);
  assert.equal(r.total, 23000);
});

test("10% discount on 118000 -> 106200 exactly, no float drift", () => {
  const r = computePrice(cart({ theory: true, med073: true, pdd: true, hours: 7 }), SIM_CONFIG);
  assert.equal(r.total, 118000);
  assert.equal(r.totalWithDiscount, 106200);
});

test("24-month payment on 99900 -> 4163/mo, rounded up", () => {
  assert.equal(monthlyPayment(99900, SIM_CONFIG), 4163);
});

test("24-month payment follows the pay-today discount: 99900 -> 89910 -> 3747/mo", () => {
  const discounted = applyDiscount(99900, SIM_CONFIG);
  assert.equal(discounted, 89910);
  assert.equal(monthlyPayment(discounted, SIM_CONFIG), 3747);
});

test("separate total = items bought one by one", () => {
  assert.equal(separateTotal({ theory: true, med073: true, pdd: true, hours: 5 }, SIM_CONFIG), 35000 + 10000 + 13000 + 50000);
  assert.equal(separateTotal({ theory: true, med073: false, pdd: false, hours: 3 }, SIM_CONFIG), 65000);
});

test("russian hour plurals", () => {
  assert.deepEqual([1, 2, 3, 5, 11, 12, 21, 22, 25].map(pluralForm), ["one", "few", "few", "many", "many", "many", "one", "few", "many"]);
});
