import { test } from "node:test";
import assert from "node:assert/strict";
import { reducer, initialState } from "./reducer";

test("the cart starts on the offline Comfort package", () => {
  assert.equal(initialState.cart.format, "offline");
  assert.equal(initialState.cart.slot, "comfort");
  assert.equal(initialState.cart.hours, 5);
});

test("RESET_ALL returns to intro with a fresh cart but keeps the language", () => {
  let state = reducer(initialState, { type: "SET_LANG", lang: "kk" });
  state = reducer(state, { type: "GO_TO_SCREEN", screen: "calculator" });
  state = reducer(state, { type: "UPDATE_CART", patch: { hours: 20 } });
  state = reducer(state, { type: "RESET_ALL" });

  assert.equal(state.screen, "intro");
  assert.equal(state.lang, "kk");
  assert.equal(state.cart.hours, initialState.cart.hours);
  assert.equal(state.cart.customDraft, null);
});

test("SELECT_SLOT on a package sets the cart to exactly that package", () => {
  const state = reducer(initialState, { type: "SELECT_SLOT", slot: "start" });
  assert.equal(state.cart.slot, "start");
  assert.equal(state.cart.hours, 3);
  assert.equal(state.cart.pdd, false);
  assert.equal(state.cart.med073, false);
});

test("first visit to Custom copies the package that was showing", () => {
  let state = reducer(initialState, { type: "SELECT_SLOT", slot: "premium" });
  state = reducer(state, { type: "SELECT_SLOT", slot: "custom" });
  assert.equal(state.cart.slot, "custom");
  assert.equal(state.cart.hours, 7);
});

test("Custom remembers its setup across visits to other cards", () => {
  let state = reducer(initialState, { type: "SELECT_SLOT", slot: "custom" });
  state = reducer(state, { type: "UPDATE_CART", patch: { hours: 11, pdd: false } });
  state = reducer(state, { type: "SELECT_SLOT", slot: "start" });
  assert.equal(state.cart.hours, 3);
  state = reducer(state, { type: "SELECT_SLOT", slot: "custom" });
  assert.equal(state.cart.hours, 11);
  assert.equal(state.cart.pdd, false);
});

test("Custom stays selected even when its contents exactly match a package", () => {
  let state = reducer(initialState, { type: "SELECT_SLOT", slot: "custom" });
  state = reducer(state, { type: "UPDATE_CART", patch: { hours: 5, pdd: true, med073: true, theory: true } });
  assert.equal(state.cart.slot, "custom");
});

test("editing the cart while on a package moves to Custom", () => {
  let state = reducer(initialState, { type: "SELECT_SLOT", slot: "comfort" });
  state = reducer(state, { type: "UPDATE_CART", patch: { hours: 6 } });
  assert.equal(state.cart.slot, "custom");
  assert.equal(state.cart.hours, 6);
});

test("SET_PAY_TODAY doesn't change the selected card", () => {
  let state = reducer(initialState, { type: "SELECT_SLOT", slot: "premium" });
  state = reducer(state, { type: "SET_PAY_TODAY", payToday: false });
  assert.equal(state.cart.slot, "premium");
  assert.equal(state.cart.payToday, false);
});

test("GO_TO_SCREEN resets the active journey panel when entering the journey screen", () => {
  let state = reducer(initialState, { type: "SET_JOURNEY_PANEL", index: 3 });
  state = reducer(state, { type: "GO_TO_SCREEN", screen: "journey" });
  assert.equal(state.activeJourneyPanel, 0);
});

test("SET_FORMAT keeps the same card and takes that format's contents", () => {
  let state = reducer(initialState, { type: "SELECT_SLOT", slot: "start" });
  state = reducer(state, { type: "SET_FORMAT", format: "online" });
  assert.equal(state.cart.format, "online");
  assert.equal(state.cart.slot, "start");
  assert.equal(state.cart.hours, 0);
  assert.equal(state.cart.pdd, true);
  assert.equal(state.cart.med073, true);
  state = reducer(state, { type: "SET_FORMAT", format: "offline" });
  assert.equal(state.cart.hours, 3);
  assert.equal(state.cart.pdd, false);
});

test("SET_FORMAT leaves a custom set exactly as it was built", () => {
  let state = reducer(initialState, { type: "UPDATE_CART", patch: { hours: 9, pdd: false } });
  state = reducer(state, { type: "SET_FORMAT", format: "online" });
  assert.equal(state.cart.slot, "custom");
  assert.equal(state.cart.hours, 9);
  assert.equal(state.cart.pdd, false);
  assert.deepEqual(state.cart.customDraft, { theory: true, med073: true, pdd: false, hours: 9 });
});

test("a package picked after switching format comes from the new format", () => {
  let state = reducer(initialState, { type: "SET_FORMAT", format: "online" });
  state = reducer(state, { type: "SELECT_SLOT", slot: "start" });
  assert.equal(state.cart.hours, 0);
});

test("RESET_ALL goes back to offline", () => {
  let state = reducer(initialState, { type: "SET_FORMAT", format: "online" });
  state = reducer(state, { type: "RESET_ALL" });
  assert.equal(state.cart.format, "offline");
});
