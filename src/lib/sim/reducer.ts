import type { CartMode, SimAction, SimState } from "./types";
import { SIM_CONFIG } from "./config";

export const initialCart = {
  mode: "withTheory" as CartMode,
  theory: true,
  med073: true,
  pdd: true,
  hours: SIM_CONFIG.theoryPackages.find((p) => p.id === "comfort")?.hours ?? 5,
  transmission: "auto" as const,
  payToday: true,
};

export const initialState: SimState = {
  screen: "intro",
  lang: "ru",
  answers: {
    experience: null,
    transmission: null,
    urgency: null,
    have: { certificate: false, med073: false, theoryPassed: false, none: false },
  },
  exam: { errorCount: 0, exerciseErrors: [] },
  cart: { ...initialCart },
  cartInitialized: false,
  openVideoId: null,
  resetConfirmOpen: false,
  activeJourneyPanel: 0,
  openPopoverId: null,
};

function autoPopulateCart(state: SimState): SimState {
  const { answers } = state;
  const have = answers.have;
  const practiceOnly = have.certificate || have.theoryPassed;
  const mode: CartMode = practiceOnly ? "practiceOnly" : "withTheory";

  const comfortTheory = SIM_CONFIG.theoryPackages.find((p) => p.id === "comfort");
  const comfortPractice = SIM_CONFIG.practicePackages.find((p) => p.id === "comfort");

  const transmission = answers.transmission ?? state.cart.transmission;

  if (mode === "practiceOnly") {
    return {
      ...state,
      cartInitialized: true,
      cart: {
        mode,
        theory: false,
        med073: false,
        pdd: false,
        hours: comfortPractice?.hours ?? 6,
        transmission,
        payToday: true,
      },
    };
  }

  return {
    ...state,
    cartInitialized: true,
    cart: {
      mode,
      theory: true,
      med073: !have.med073,
      pdd: !have.theoryPassed,
      hours: comfortTheory?.hours ?? 5,
      transmission,
      payToday: true,
    },
  };
}

function toggleHave(
  have: SimState["answers"]["have"],
  key: keyof SimState["answers"]["have"],
): SimState["answers"]["have"] {
  const turningOn = !have[key];
  if (key === "none") {
    return turningOn
      ? { certificate: false, med073: false, theoryPassed: false, none: true }
      : { ...have, none: false };
  }
  return { ...have, [key]: turningOn, none: turningOn ? false : have.none };
}

export function reducer(state: SimState, action: SimAction): SimState {
  switch (action.type) {
    case "GO_TO_SCREEN":
      return { ...state, screen: action.screen };

    case "SET_LANG":
      return { ...state, lang: action.lang };

    case "ANSWER":
      return { ...state, answers: { ...state.answers, ...action.patch } };

    case "TOGGLE_HAVE":
      return { ...state, answers: { ...state.answers, have: toggleHave(state.answers.have, action.key) } };

    case "SET_EXAM":
      return { ...state, exam: action.result };

    case "ENTER_CALCULATOR":
      return state.cartInitialized ? state : autoPopulateCart(state);

    case "UPDATE_CART":
      return { ...state, cart: { ...state.cart, ...action.patch } };

    case "APPLY_PACKAGE": {
      const pkg =
        action.mode === "withTheory"
          ? SIM_CONFIG.theoryPackages.find((p) => p.id === action.packageId)
          : SIM_CONFIG.practicePackages.find((p) => p.id === action.packageId);
      if (!pkg) return state;
      if (action.mode === "withTheory") {
        const includes = "includes" in pkg ? pkg.includes : [];
        return {
          ...state,
          cart: {
            ...state.cart,
            mode: "withTheory",
            theory: true,
            pdd: includes.includes("pdd"),
            med073: includes.includes("med073"),
            hours: pkg.hours,
          },
        };
      }
      return {
        ...state,
        cart: {
          ...state.cart,
          mode: "practiceOnly",
          theory: false,
          pdd: false,
          med073: false,
          hours: pkg.hours,
        },
      };
    }

    case "OPEN_VIDEO":
      return { ...state, openVideoId: action.id };
    case "CLOSE_VIDEO":
      return { ...state, openVideoId: null };

    case "OPEN_POPOVER":
      return { ...state, openPopoverId: action.id };
    case "CLOSE_POPOVER":
      return { ...state, openPopoverId: null };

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
