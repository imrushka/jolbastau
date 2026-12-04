import type {
  CartInput,
  PriceLineItem,
  PriceResult,
  PracticePackageDef,
  SimConfig,
  TheoryPackageDef,
  Transmission,
} from "./types";

interface PracticeCombo {
  ids: string[];
  hours: number;
  price: number;
}

/** All size-0/1/2 multisets of practicePackages: 1 empty + N singles + C(N+1,2) pairs-with-repetition. */
function practiceCombos(packages: PracticePackageDef[]): PracticeCombo[] {
  const combos: PracticeCombo[] = [{ ids: [], hours: 0, price: 0 }];
  for (const p of packages) {
    combos.push({ ids: [p.id], hours: p.hours, price: p.price });
  }
  for (let i = 0; i < packages.length; i++) {
    for (let j = i; j < packages.length; j++) {
      const a = packages[i];
      const b = packages[j];
      combos.push({ ids: [a.id, b.id], hours: a.hours + b.hours, price: a.price + b.price });
    }
  }
  return combos;
}

interface TheoryOption {
  id: string | null;
  hours: number;
  price: number;
  includesPdd: boolean;
  includesMed073: boolean;
}

/** `[none]` when theory isn't requested; otherwise `none` (buy theory separately) plus every named package. */
function theoryOptions(packages: TheoryPackageDef[], theoryRequested: boolean): TheoryOption[] {
  const none: TheoryOption = { id: null, hours: 0, price: 0, includesPdd: false, includesMed073: false };
  if (!theoryRequested) return [none];
  return [
    none,
    ...packages.map((p) => ({
      id: p.id,
      hours: p.hours,
      price: p.price,
      includesPdd: p.includes.includes("pdd"),
      includesMed073: p.includes.includes("med073"),
    })),
  ];
}

interface Candidate {
  total: number;
  componentIds: string[];
  lineItems: PriceLineItem[];
  actualHours: number;
  coveredHours: number;
  remainingHours: number;
  matchedPackageId: string | "custom";
}

function singleNamedMatch(componentIds: string[]): string | "custom" {
  if (componentIds.length !== 1) return "custom";
  const [only] = componentIds;
  if (only.startsWith("theoryPackage:")) return only.split(":")[1];
  if (only.startsWith("practicePackage:")) return only.split(":")[1];
  return "custom";
}

/** On a price tie, prefer fewer line items, then prefer the one matching a single named package. */
function isBetterTie(candidate: Candidate, best: Candidate): boolean {
  if (candidate.componentIds.length !== best.componentIds.length) {
    return candidate.componentIds.length < best.componentIds.length;
  }
  const candidateNamed = candidate.matchedPackageId !== "custom";
  const bestNamed = best.matchedPackageId !== "custom";
  return candidateNamed && !bestNamed;
}

export function computePrice(cart: CartInput, config: SimConfig): PriceResult {
  const tOptions = theoryOptions(config.theoryPackages, cart.theory);
  const pCombos = practiceCombos(config.practicePackages);
  const hourPrice = config.separate.hour[cart.transmission];

  let best: Candidate | null = null;

  for (const tOpt of tOptions) {
    for (const pCombo of pCombos) {
      const coveredHours = tOpt.hours + pCombo.hours;
      const remainingHours = Math.max(0, cart.hours - coveredHours);
      const actualHours = Math.max(coveredHours, cart.hours);

      const lineItems: PriceLineItem[] = [];
      const componentIds: string[] = [];
      let total = 0;

      if (tOpt.id) {
        const id = `theoryPackage:${tOpt.id}`;
        lineItems.push({ id, labelKey: "theoryPackage", price: tOpt.price });
        componentIds.push(id);
        total += tOpt.price;
      } else if (cart.theory) {
        lineItems.push({ id: "separate:theory", labelKey: "separateTheory", price: config.separate.theory });
        componentIds.push("separate:theory");
        total += config.separate.theory;
      }

      for (const pkgId of pCombo.ids) {
        const pkg = config.practicePackages.find((p) => p.id === pkgId)!;
        const id = `practicePackage:${pkgId}`;
        lineItems.push({ id, labelKey: "practicePackage", price: pkg.price });
        componentIds.push(id);
        total += pkg.price;
      }

      if (remainingHours > 0) {
        const price = remainingHours * hourPrice;
        lineItems.push({ id: "extraHours", labelKey: "extraHours", price });
        componentIds.push("extraHours");
        total += price;
      }

      if (cart.pdd && !tOpt.includesPdd) {
        lineItems.push({ id: "separate:pdd", labelKey: "separatePdd", price: config.separate.pdd });
        componentIds.push("separate:pdd");
        total += config.separate.pdd;
      }

      if (cart.med073 && !tOpt.includesMed073) {
        lineItems.push({ id: "separate:med073", labelKey: "separateMed073", price: config.separate.med073 });
        componentIds.push("separate:med073");
        total += config.separate.med073;
      }

      const candidate: Candidate = {
        total,
        componentIds,
        lineItems,
        actualHours,
        coveredHours,
        remainingHours,
        matchedPackageId: singleNamedMatch(componentIds),
      };

      if (best === null || candidate.total < best.total || (candidate.total === best.total && isBetterTie(candidate, best))) {
        best = candidate;
      }
    }
  }

  // best is always set: tOptions/pCombos each contain at least one (empty) option.
  const winner = best as Candidate;

  const separateSum = computeSeparateSum(cart, config, winner.actualHours);
  const totalWithDiscount = applyDiscount(winner.total, config);
  const kaspiMonthly = Math.ceil(winner.total / config.kaspiMonths);
  const savings = Math.max(0, separateSum - winner.total);

  return {
    total: winner.total,
    totalWithDiscount,
    separateSum,
    savings,
    kaspiMonthly,
    actualHours: winner.actualHours,
    coveredHours: winner.coveredHours,
    remainingHours: winner.remainingHours,
    lineItems: winner.lineItems,
    matchedPackageId: winner.matchedPackageId,
    componentIds: winner.componentIds,
  };
}

/** 10%-off-today math, extracted so every price tag (roulette cards included) uses identical rounding. */
export function applyDiscount(price: number, config: SimConfig): number {
  return Math.round(price * (1 - config.discountToday));
}

/** What the cart would cost with zero packages, at the quantity actually delivered (actualHours). */
function computeSeparateSum(cart: CartInput, config: SimConfig, actualHours: number): number {
  let sum = 0;
  if (cart.theory) sum += config.separate.theory;
  if (cart.pdd) sum += config.separate.pdd;
  if (cart.med073) sum += config.separate.med073;
  sum += actualHours * config.separate.hour[cart.transmission];
  return sum;
}

export function pluralRuHours(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "час";
  if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) return "часа";
  return "часов";
}

export function pluralRuLessons(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "урок";
  if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) return "урока";
  return "уроков";
}

export interface LessonsPerWeek {
  perWeek: number;
  everyNWeeks: number | null;
}

export function lessonsPerWeek(hours: number, config: SimConfig): LessonsPerWeek {
  const weeks = config.timeline.practiceWeeksFromScratch;
  if (hours <= 0) return { perWeek: 0, everyNWeeks: null };
  const perWeek = hours / weeks;
  if (perWeek >= 1) return { perWeek: Math.round(perWeek), everyNWeeks: null };
  return { perWeek: 0, everyNWeeks: Math.round(weeks / hours) };
}

export function hourPriceFor(transmission: Transmission, config: SimConfig): number {
  return config.separate.hour[transmission];
}
