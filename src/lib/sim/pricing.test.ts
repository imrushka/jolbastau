import { test } from "node:test";
import assert from "node:assert/strict";
import { computePrice } from "./pricing";
import { SIM_CONFIG } from "./config";
import type { CartInput } from "./types";

function cart(overrides: Partial<CartInput>): CartInput {
  return { theory: false, med073: false, pdd: false, hours: 0, transmission: "auto", ...overrides };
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

test("practice only, 3h, auto -> 30000 (cheaper than Start package)", () => {
  const r = computePrice(cart({ hours: 3, transmission: "auto" }), SIM_CONFIG);
  assert.equal(r.total, 30000);
});

test("practice only, 3h, manual -> 39000 (cheaper than Start's 40000)", () => {
  const r = computePrice(cart({ hours: 3, transmission: "manual" }), SIM_CONFIG);
  assert.equal(r.total, 39000);
});

test("practice only, 4h, manual -> 50000, actualHours bumped to 6 (Comfort package)", () => {
  const r = computePrice(cart({ hours: 4, transmission: "manual" }), SIM_CONFIG);
  assert.equal(r.total, 50000);
  assert.equal(r.actualHours, 6);
});

test("practice only, 6h, auto -> 50000 (Comfort package)", () => {
  const r = computePrice(cart({ hours: 6, transmission: "auto" }), SIM_CONFIG);
  assert.equal(r.total, 50000);
});

test("practice only, 6h, manual -> 50000 (Comfort package, same price for manual)", () => {
  const r = computePrice(cart({ hours: 6, transmission: "manual" }), SIM_CONFIG);
  assert.equal(r.total, 50000);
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

test("Kaspi 24mo on 99900 -> 4163/mo, rounded up, pre-discount", () => {
  const r = computePrice(cart({ theory: true, med073: true, pdd: true, hours: 5 }), SIM_CONFIG);
  assert.equal(r.total, 99900);
  assert.equal(r.kaspiMonthly, 4163);
});
