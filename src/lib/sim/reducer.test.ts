import { test } from "node:test";
import assert from "node:assert/strict";
import { reducer, initialState } from "./reducer";

test("TOGGLE_HAVE: selecting 'none' clears the other have-flags", () => {
  let state = initialState;
  state = reducer(state, { type: "TOGGLE_HAVE", key: "certificate" });
  assert.equal(state.answers.have.certificate, true);
  state = reducer(state, { type: "TOGGLE_HAVE", key: "none" });
  assert.deepEqual(state.answers.have, { certificate: false, med073: false, theoryPassed: false, none: true });
});

test("TOGGLE_HAVE: selecting any other have-flag clears 'none'", () => {
  let state = initialState;
  state = reducer(state, { type: "TOGGLE_HAVE", key: "none" });
  state = reducer(state, { type: "TOGGLE_HAVE", key: "med073" });
  assert.equal(state.answers.have.none, false);
  assert.equal(state.answers.have.med073, true);
});

test("TOGGLE_HAVE: toggling the same flag twice turns it back off", () => {
  let state = initialState;
  state = reducer(state, { type: "TOGGLE_HAVE", key: "med073" });
  state = reducer(state, { type: "TOGGLE_HAVE", key: "med073" });
  assert.equal(state.answers.have.med073, false);
});

test("ENTER_CALCULATOR auto-populates the cart exactly once", () => {
  let state = initialState;
  state = reducer(state, { type: "ANSWER", patch: { transmission: "manual" } });
  state = reducer(state, { type: "TOGGLE_HAVE", key: "certificate" });
  state = reducer(state, { type: "ENTER_CALCULATOR" });
  assert.equal(state.cartInitialized, true);
  assert.equal(state.cart.mode, "practiceOnly");
  assert.equal(state.cart.theory, false);
  assert.equal(state.cart.transmission, "manual");

  // Manual edit afterward...
  state = reducer(state, { type: "UPDATE_CART", patch: { hours: 9 } });
  // ...must survive a second ENTER_CALCULATOR (guard prevents re-running auto-populate).
  state = reducer(state, { type: "ENTER_CALCULATOR" });
  assert.equal(state.cart.hours, 9);
});

test("RESET_ALL returns to intro with a fresh cart/exam/answers but keeps the language", () => {
  let state = initialState;
  state = reducer(state, { type: "SET_LANG", lang: "kk" });
  state = reducer(state, { type: "GO_TO_SCREEN", screen: "calculator" });
  state = reducer(state, { type: "SET_EXAM", result: { errorCount: 2, exerciseErrors: ["ex1"] } });
  state = reducer(state, { type: "UPDATE_CART", patch: { hours: 20 } });

  state = reducer(state, { type: "RESET_ALL" });

  assert.equal(state.screen, "intro");
  assert.equal(state.lang, "kk");
  assert.equal(state.exam.errorCount, 0);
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
