import { test } from "node:test";
import assert from "node:assert/strict";
import { dealKeeper, mayRegisterWalkIn, NO_SELLER, pickSeller } from "./seller";

const admin = { id: "a", role: "ADMIN" };
const diana = { id: "d", role: "BRANCH_MANAGER" };
const sales = { id: "s", role: "SALES" };
const sellers = ["d", "s"];

test("a sales manager always sells as themselves", () => {
  assert.deepEqual(pickSeller(sales, null, sellers), { sellerId: "s" });
  assert.deepEqual(pickSeller(sales, NO_SELLER, sellers), { sellerId: "s" });
  assert.deepEqual(pickSeller(sales, "d", sellers), { sellerId: "s" });
});

test("a branch manager sells as themselves or registers a walk-in, never for somebody else", () => {
  assert.deepEqual(pickSeller(diana, null, sellers), { sellerId: "d" });
  assert.deepEqual(pickSeller(diana, "me", sellers), { sellerId: "d" });
  assert.deepEqual(pickSeller(diana, NO_SELLER, sellers), { sellerId: null });
  assert.deepEqual(pickSeller(diana, "s", sellers), { sellerId: "d" });
});

test("the administrator names a seller or says there was none", () => {
  assert.deepEqual(pickSeller(admin, "d", sellers), { sellerId: "d" });
  assert.deepEqual(pickSeller(admin, NO_SELLER, sellers), { sellerId: null });
  assert.ok("error" in pickSeller(admin, null, sellers));
  // Not a seller: the administrator themselves, a teacher, a deleted user.
  assert.ok("error" in pickSeller(admin, "a", sellers));
});

test("only those who answer for a branch register a walk-in", () => {
  assert.equal(mayRegisterWalkIn("ADMIN"), true);
  assert.equal(mayRegisterWalkIn("BRANCH_MANAGER"), true);
  assert.equal(mayRegisterWalkIn("SALES"), false);
});

test("the seller looks after their own deal", () => {
  assert.equal(dealKeeper({ sellerId: "s", keeperId: "d", branchManagers: ["d"], authorId: "a" }), "s");
});

test("without a seller the branch's keeper takes the deal", () => {
  assert.equal(dealKeeper({ sellerId: null, keeperId: "d", branchManagers: [], authorId: "a" }), "d");
  assert.equal(dealKeeper({ sellerId: null, keeperId: "k", branchManagers: ["d"], authorId: "d" }), "k");
});

test("without a keeper: the branch's manager, the one typing first", () => {
  assert.equal(dealKeeper({ sellerId: null, keeperId: null, branchManagers: ["x", "d"], authorId: "d" }), "d");
  assert.equal(dealKeeper({ sellerId: null, keeperId: null, branchManagers: ["x", "d"], authorId: "a" }), "x");
});

test("a shared branch without a keeper: whoever typed the order in", () => {
  assert.equal(dealKeeper({ sellerId: null, keeperId: null, branchManagers: [], authorId: "d" }), "d");
});
