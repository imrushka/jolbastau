import type { SimAction, SimState } from "./types";
import { SIM_CONFIG } from "./config";

const comfortTheory = SIM_CONFIG.theoryPackages.find((p) => p.id === "comfort")!;

export const initialCart = {
  theory: true,
  med073: true,
  pdd: true,
  hours: comfortTheory.hours,
  payToday: true,
};

export const initialState: SimState = {
  screen: "intro",
  lang: "ru",
  answers: { experience: null, transmission: null, urgency: null },
  cart: { ...initialCart },
  cartInitialized: false,
  openVideoId: null,
  resetConfirmOpen: false,
  activeJourneyPanel: 0,
  hoveredBarId: null,
};

function autoPopulateCart(state: SimState): SimState {
  return {
    ...state,
    cartInitialized: true,
    cart: {
      theory: true,
      med073: true,
      pdd: true,
      hours: comfortTheory.hours,
      payToday: true,
    },
  };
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

    case "ENTER_CALCULATOR":
      return state.cartInitialized ? state : autoPopulateCart(state);

    case "UPDATE_CART":
      return { ...state, cart: { ...state.cart, ...action.patch } };

    case "APPLY_PACKAGE": {
      const pkg = SIM_CONFIG.theoryPackages.find((p) => p.id === action.packageId);
      if (!pkg) return state;
      return {
        ...state,
        cart: {
          ...state.cart,
          theory: true,
          pdd: pkg.includes.includes("pdd"),
          med073: pkg.includes.includes("med073"),
          hours: pkg.hours,
        },
      };
    }

    case "OPEN_VIDEO":
      return { ...state, openVideoId: action.id };
    case "CLOSE_VIDEO":
      return { ...state, openVideoId: null };

    case "SET_JOURNEY_PANEL":
      return { ...state, activeJourneyPanel: action.index };

    case "SET_HOVERED_BAR":
      return { ...state, hoveredBarId: action.id };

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
