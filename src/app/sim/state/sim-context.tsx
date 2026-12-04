"use client";

import { createContext, useContext, useReducer, type Dispatch, type ReactNode } from "react";
import { reducer, initialState } from "@/lib/sim/reducer";
import type { SimAction, SimState } from "@/lib/sim/types";

const SimStateContext = createContext<SimState | null>(null);
const SimDispatchContext = createContext<Dispatch<SimAction> | null>(null);

export function SimStateProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  return (
    <SimStateContext.Provider value={state}>
      <SimDispatchContext.Provider value={dispatch}>{children}</SimDispatchContext.Provider>
    </SimStateContext.Provider>
  );
}

export function useSimState(): SimState {
  const ctx = useContext(SimStateContext);
  if (!ctx) throw new Error("useSimState must be used within SimStateProvider");
  return ctx;
}

export function useSimDispatch(): Dispatch<SimAction> {
  const ctx = useContext(SimDispatchContext);
  if (!ctx) throw new Error("useSimDispatch must be used within SimStateProvider");
  return ctx;
}
