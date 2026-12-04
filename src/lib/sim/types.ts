export type Lang = "ru" | "kk";
export type Transmission = "auto" | "manual";
export type CartMode = "withTheory" | "practiceOnly";
export type Screen =
  | "intro"
  | "journeyShort"
  | "examPause"
  | "result"
  | "journeyFull"
  | "calculator";
export type Experience = "none" | "little" | "confident";
export type Urgency = "asap" | "3months" | "noRush";

export interface Screen1Answers {
  experience: Experience | null;
  transmission: Transmission | null;
  urgency: Urgency | null;
  have: {
    certificate: boolean;
    med073: boolean;
    theoryPassed: boolean;
    none: boolean;
  };
}

export interface CartState {
  mode: CartMode;
  theory: boolean;
  med073: boolean;
  pdd: boolean;
  hours: number;
  transmission: Transmission;
  payToday: boolean;
}

export interface ExamResult {
  errorCount: number;
  exerciseErrors: string[];
}

export interface SimState {
  screen: Screen;
  lang: Lang;
  answers: Screen1Answers;
  exam: ExamResult;
  cart: CartState;
  cartInitialized: boolean;
  openVideoId: string | null;
  resetConfirmOpen: boolean;
  activeJourneyPanel: number;
  openPopoverId: string | null;
}

export type SimAction =
  | { type: "GO_TO_SCREEN"; screen: Screen }
  | { type: "SET_LANG"; lang: Lang }
  | { type: "ANSWER"; patch: Partial<Pick<Screen1Answers, "experience" | "transmission" | "urgency">> }
  | { type: "TOGGLE_HAVE"; key: keyof Screen1Answers["have"] }
  | { type: "SET_EXAM"; result: ExamResult }
  | { type: "ENTER_CALCULATOR" }
  | { type: "UPDATE_CART"; patch: Partial<CartState> }
  | { type: "APPLY_PACKAGE"; mode: CartMode; packageId: string }
  | { type: "OPEN_VIDEO"; id: string }
  | { type: "CLOSE_VIDEO" }
  | { type: "OPEN_POPOVER"; id: string }
  | { type: "CLOSE_POPOVER" }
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

export interface PracticePackageDef extends PackageDef {
  paidHours: number;
  giftHours: number;
}

export interface SimConfig {
  currency: string;
  discountToday: number;
  kaspiMonths: number;
  separate: {
    theory: number;
    med073: number;
    pdd: number;
    hour: Record<Transmission, number>;
  };
  theoryPackages: TheoryPackageDef[];
  practicePackages: PracticePackageDef[];
  packagesSameForManual: boolean;
  lowHoursWarning: { ifNoExperienceBelow: number; recommend: number };
  timeline: {
    fromScratchMonths: number;
    withCertificateMonths: number;
    practiceWeeksFromScratch: number;
    practiceWeeksWithCertificate: number;
  };
  exam: { maxErrorsToPass: number; exerciseIds: string[] };
  videos: Record<
    "certificate" | "med073" | "pdd" | "theoryExam" | "practiceExam" | "license",
    string
  >;
}

export interface CartInput {
  theory: boolean;
  med073: boolean;
  pdd: boolean;
  hours: number;
  transmission: Transmission;
}

export interface PriceLineItem {
  id: string;
  labelKey: string;
  price: number;
}

export interface PriceResult {
  total: number;
  totalWithDiscount: number;
  separateSum: number;
  savings: number;
  kaspiMonthly: number;
  actualHours: number;
  coveredHours: number;
  remainingHours: number;
  lineItems: PriceLineItem[];
  matchedPackageId: string | "custom";
  componentIds: string[];
}
