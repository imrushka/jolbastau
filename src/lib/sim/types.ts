export type Lang = "ru" | "kk";
export type Transmission = "auto" | "manual";
export type Screen = "intro" | "journey" | "calculator";
export type Experience = "none" | "little" | "confident";
export type Urgency = "asap" | "noRush";

export interface Screen1Answers {
  experience: Experience | null;
  transmission: Transmission | null;
  urgency: Urgency | null;
}

export interface CartState {
  theory: boolean;
  med073: boolean;
  pdd: boolean;
  hours: number;
  payToday: boolean;
}

export interface SimState {
  screen: Screen;
  lang: Lang;
  answers: Screen1Answers;
  cart: CartState;
  cartInitialized: boolean;
  openVideoId: string | null;
  resetConfirmOpen: boolean;
  activeJourneyPanel: number;
  hoveredBarId: string | null;
}

export type SimAction =
  | { type: "GO_TO_SCREEN"; screen: Screen }
  | { type: "SET_LANG"; lang: Lang }
  | { type: "ANSWER"; patch: Partial<Screen1Answers> }
  | { type: "ENTER_CALCULATOR" }
  | { type: "UPDATE_CART"; patch: Partial<CartState> }
  | { type: "APPLY_PACKAGE"; packageId: string }
  | { type: "OPEN_VIDEO"; id: string }
  | { type: "CLOSE_VIDEO" }
  | { type: "SET_JOURNEY_PANEL"; index: number }
  | { type: "SET_HOVERED_BAR"; id: string | null }
  | { type: "REQUEST_RESET" }
  | { type: "CANCEL_RESET" }
  | { type: "RESET_ALL" };

export interface PackageDef {
  id: string;
  price: number;
  hours: number;
  badge?: "best";
}

export interface TheoryPackageDef extends PackageDef {
  includes: Array<"theory" | "pdd" | "med073">;
}

export interface PracticePackageDef extends PackageDef {
  paidHours: number;
  giftHours: number;
}

export interface SimConfig {
  currency: string;
  discountToday: number;
  installmentMonths: number[];
  separate: {
    theory: number;
    med073: number;
    pdd: number;
    hour: number;
  };
  theoryPackages: TheoryPackageDef[];
  practicePackages: PracticePackageDef[];
  lowHoursWarning: { ifNoExperienceBelow: number; recommend: number };
  timeline: {
    fromScratchMonths: number;
    practiceWeeksFromScratch: number;
  };
  exam: { exerciseIds: string[] };
  videos: Record<
    "certificate" | "med073" | "pdd" | "theoryExam" | "practiceExam" | "license",
    string
  >;
  images: { routeSchema: string };
}

export interface CartInput {
  theory: boolean;
  med073: boolean;
  pdd: boolean;
  hours: number;
}

export interface PriceLineItem {
  id: string;
  labelKey: string;
  price: number;
}

export interface Installment {
  months: number;
  monthly: number;
}

export interface PriceResult {
  total: number;
  totalWithDiscount: number;
  separateSum: number;
  savings: number;
  installments: Installment[];
  actualHours: number;
  coveredHours: number;
  remainingHours: number;
  lineItems: PriceLineItem[];
  matchedPackageId: string | "custom";
  componentIds: string[];
}
