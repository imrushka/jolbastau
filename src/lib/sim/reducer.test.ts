import { test } from "node:test";
import assert from "node:assert/strict";
import { reducer, initialState } from "./reducer";

test("ENTER_CALCULATOR auto-populates the cart exactly once", () => {
  let state = initialState;
  state = reducer(state, { type: "ENTER_CALCULATOR" });
  assert.equal(state.cartInitialized, true);
  assert.equal(state.cart.theory, true);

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
  state = reducer(state, { type: "APPLY_PACKAGE", packageId: "premium" });
  assert.equal(state.cart.hours, 7);
  assert.equal(state.cart.pdd, true);
  assert.equal(state.cart.med073, true);
});

test("APPLY_PACKAGE for the Start package drops pdd/med073 since Start doesn't include them", () => {
  let state = initialState;
  state = reducer(state, { type: "APPLY_PACKAGE", packageId: "start" });
  assert.equal(state.cart.hours, 3);
  assert.equal(state.cart.pdd, false);
  assert.equal(state.cart.med073, false);
});

test("GO_TO_SCREEN resets the active journey panel when entering the journey screen", () => {
  let state = initialState;
  state = reducer(state, { type: "SET_JOURNEY_PANEL", index: 3 });
  state = reducer(state, { type: "GO_TO_SCREEN", screen: "journey" });
  assert.equal(state.activeJourneyPanel, 0);
});
