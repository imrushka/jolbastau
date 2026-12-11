export type Lang = "ru" | "kk";
export type Transmission = "auto" | "manual";
export type Screen = "intro" | "journey" | "timeline" | "calculator";
export type Experience = "none" | "little" | "confident";
export type Urgency = "asap" | "noRush";
/** How theory is studied: in class or online. Each has its own three packages. */
export type Format = "offline" | "online";

export interface Screen1Answers {
  experience: Experience | null;
  transmission: Transmission | null;
  urgency: Urgency | null;
}

export interface CartContents {
  theory: boolean;
  med073: boolean;
  pdd: boolean;
  hours: number;
}

/** Roulette slot: a theory package id, or "custom". */
export type CartSlot = string;

export interface CartState extends CartContents {
  format: Format;
  slot: CartSlot;
  /** Last custom configuration, restored whenever the Custom card is selected again. */
  customDraft: CartContents | null;
  payToday: boolean;
}

export interface SimState {
  screen: Screen;
  lang: Lang;
  answers: Screen1Answers;
  cart: CartState;
  openVideoId: string | null;
  resetConfirmOpen: boolean;
  activeJourneyPanel: number;
}

export type SimAction =
  | { type: "GO_TO_SCREEN"; screen: Screen }
  | { type: "SET_LANG"; lang: Lang }
  | { type: "ANSWER"; patch: Partial<Screen1Answers> }
  | { type: "UPDATE_CART"; patch: Partial<CartContents> }
  | { type: "SELECT_SLOT"; slot: CartSlot }
  | { type: "SET_FORMAT"; format: Format }
  | { type: "SET_PAY_TODAY"; payToday: boolean }
  | { type: "OPEN_VIDEO"; id: string }
  | { type: "CLOSE_VIDEO" }
  | { type: "SET_JOURNEY_PANEL"; index: number }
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

export interface SimConfig {
  currency: string;
  discountToday: number;
  financingMonths: number;
  separate: {
    theory: number;
    med073: number;
    pdd: number;
    hour: number;
  };
  /** The three ready packages of each format, shown as roulette cards. */
  packages: Record<Format, TheoryPackageDef[]>;
  lowHoursWarning: { ifNoExperienceBelow: number; recommend: number };
  timeline: {
    practiceWeeksFromScratch: number;
  };
  exam: { exerciseIds: string[] };
  videos: Record<
    "certificate" | "med073" | "pdd" | "theoryExam" | "practiceExam" | "license",
    string
  >;
  images: { practiceRoutes: string[]; certificate: string; med073: string; pdd: string; theoryExam: string; license: string };
}

export type CartInput = CartContents;

export interface PriceLineItem {
  id: string;
  labelKey: string;
  price: number;
}

export interface PriceResult {
  total: number;
  totalWithDiscount: number;
  actualHours: number;
  coveredHours: number;
  remainingHours: number;
  lineItems: PriceLineItem[];
  matchedPackageId: string | "custom";
  componentIds: string[];
}
