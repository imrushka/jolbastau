import { test } from "node:test";
import assert from "node:assert/strict";
import { reducer, initialState } from "./reducer";

test("ENTER_CALCULATOR auto-populates the cart exactly once", () => {
  let state = initialState;
  state = reducer(state, { type: "ANSWER", patch: { transmission: "manual" } });
  state = reducer(state, { type: "ENTER_CALCULATOR" });
  assert.equal(state.cartInitialized, true);
  assert.equal(state.cart.mode, "withTheory");
  assert.equal(state.cart.transmission, "manual");

  // Manual edit afterward...
  state = reducer(state, { type: "UPDATE_CART", patch: { hours: 9 } });
  // ...must survive a second ENTER_CALCULATOR (guard prevents re-running auto-populate).
  state = reducer(state, { type: "ENTER_CALCULATOR" });
  assert.equal(state.cart.hours, 9);
});

test("RESET_ALL returns to intro with a fresh cart/answers but keeps the language", () => {
  let state = initialState;
  state = reducer(state, { type: "SET_LANG", lang: "kk" });
  state = reducer(state, { type: "GO_TO_SCREEN", screen: "calculator" });
  state = reducer(state, { type: "UPDATE_CART", patch: { hours: 20 } });

  state = reducer(state, { type: "RESET_ALL" });

  assert.equal(state.screen, "intro");
  assert.equal(state.lang, "kk");
  assert.equal(state.cart.hours, initialState.cart.hours);
  assert.equal(state.cartInitialized, false);
});

test("APPLY_PACKAGE sets the cart to exactly match the chosen theory package", () => {
  let state = initialState;
  state = reducer(state, { type: "APPLY_PACKAGE", mode: "withTheory", packageId: "premium" });
  assert.equal(state.cart.hours, 7);
  assert.equal(state.cart.pdd, true);
  assert.equal(state.cart.med073, true);
});

test("APPLY_PACKAGE for a practice package clears theory/pdd/med073", () => {
  let state = initialState;
  state = reducer(state, { type: "APPLY_PACKAGE", mode: "practiceOnly", packageId: "comfort" });
  assert.equal(state.cart.mode, "practiceOnly");
  assert.equal(state.cart.theory, false);
  assert.equal(state.cart.hours, 6);
});

test("GO_TO_SCREEN resets the active journey panel when entering a journey screen", () => {
  let state = initialState;
  state = reducer(state, { type: "SET_JOURNEY_PANEL", index: 3 });
  state = reducer(state, { type: "GO_TO_SCREEN", screen: "journeyFull" });
  assert.equal(state.activeJourneyPanel, 0);
});
