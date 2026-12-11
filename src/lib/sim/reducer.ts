import type { CartContents, CartState, Format, SimAction, SimState } from "./types";
import { SIM_CONFIG } from "./config";

export const CUSTOM_SLOT = "custom";

function packageContents(format: Format, packageId: string): CartContents | null {
  const pkg = SIM_CONFIG.packages[format].find((p) => p.id === packageId);
  if (!pkg) return null;
  return {
    theory: true,
    pdd: pkg.includes.includes("pdd"),
    med073: pkg.includes.includes("med073"),
    hours: pkg.hours,
  };
}

function contentsOf(cart: CartState): CartContents {
  return { theory: cart.theory, med073: cart.med073, pdd: cart.pdd, hours: cart.hours };
}

const DEFAULT_SLOT = "comfort";
const DEFAULT_FORMAT: Format = "offline";

function freshCart(): CartState {
  return { ...packageContents(DEFAULT_FORMAT, DEFAULT_SLOT)!, format: DEFAULT_FORMAT, slot: DEFAULT_SLOT, customDraft: null, payToday: true };
}

export const initialState: SimState = {
  screen: "intro",
  lang: "ru",
  answers: { experience: null, transmission: null, urgency: null },
  cart: freshCart(),
  openVideoId: null,
  resetConfirmOpen: false,
  activeJourneyPanel: 0,
};

function selectSlot(cart: CartState, slot: string): CartState {
  if (slot === CUSTOM_SLOT) {
    // First visit copies whatever package was showing; later visits restore the remembered draft.
    const draft = cart.customDraft ?? contentsOf(cart);
    return { ...cart, ...draft, slot, customDraft: draft };
  }
  const contents = packageContents(cart.format, slot);
  if (!contents) return cart;
  return { ...cart, ...contents, slot };
}

export function reducer(state: SimState, action: SimAction): SimState {
  switch (action.type) {
    case "GO_TO_SCREEN":
      return {
        ...state,
        screen: action.screen,
        activeJourneyPanel: action.screen === "journey" ? 0 : state.activeJourneyPanel,
      };

    case "SET_LANG":
      return { ...state, lang: action.lang };

    case "ANSWER":
      return { ...state, answers: { ...state.answers, ...action.patch } };

    case "UPDATE_CART": {
      // Any edit to the contents is, by definition, a custom setup — move to (and stay on) the Custom card.
      const draft = { ...contentsOf(state.cart), ...action.patch };
      return { ...state, cart: { ...state.cart, ...draft, slot: CUSTOM_SLOT, customDraft: draft } };
    }

    case "SELECT_SLOT":
      return { ...state, cart: selectSlot(state.cart, action.slot) };

    case "SET_FORMAT": {
      if (action.format === state.cart.format) return state;
      // The same card stays in front: a package becomes its namesake of the other format, a custom set is kept as is.
      const cart = { ...state.cart, format: action.format };
      return { ...state, cart: cart.slot === CUSTOM_SLOT ? cart : selectSlot(cart, cart.slot) };
    }

    case "SET_PAY_TODAY":
      return { ...state, cart: { ...state.cart, payToday: action.payToday } };

    case "OPEN_VIDEO":
      return { ...state, openVideoId: action.id };
    case "CLOSE_VIDEO":
      return { ...state, openVideoId: null };

    case "SET_JOURNEY_PANEL":
      return { ...state, activeJourneyPanel: action.index };

    case "REQUEST_RESET":
      return { ...state, resetConfirmOpen: true };
    case "CANCEL_RESET":
      return { ...state, resetConfirmOpen: false };
    case "RESET_ALL":
      return { ...initialState, lang: state.lang };

    default:
      return state;
  }
}
