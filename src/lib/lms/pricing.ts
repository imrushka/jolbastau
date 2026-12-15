// Price lists and order pricing. Pure: no database, no React — used by the server and by the order form.

export interface PricePackage {
  id: string;
  name: string;
  price: number;
  /** Includes the theory course (offline or online, by the branch). */
  theory: boolean;
  /** Autodrom hours with an instructor, gift hours included. */
  autodromHours: number;
  pdd: boolean;
  med073: boolean;
}

export interface PriceData {
  /** Theory course bought on its own. */
  theory: number;
  pdd: number;
  med073: number;
  autodromHour: number;
  cityHour: number;
  /** Autodrom hour on the client's own car, without an instructor. */
  ownCarHour: number;
  /** The «сегодня» discount offered on the day of the trial lesson, in percent. */
  todayDiscountPct: number;
  packages: PricePackage[];
}

export type BranchKind = "school" | "online" | "autodrom";
export const branchKind = (b: { online: boolean; autodrom: boolean }): BranchKind => (b.autodrom ? "autodrom" : b.online ? "online" : "school");

/** Driving-only packages: they are sold by the autodrom branch, not by the school. */
export const AUTODROM_PACKAGES: PricePackage[] = [
  { id: "auto-comfort", name: "Автодром Комфорт (5+1 ч)", price: 50000, theory: false, autodromHours: 6, pdd: false, med073: false },
  { id: "auto-premium", name: "Автодром Премиум (8+2 ч)", price: 80000, theory: false, autodromHours: 10, pdd: false, med073: false },
];

/** A package that is driving and nothing else: hours without the theory course. */
export const isDrivingPackage = (p: { theory: boolean; autodromHours: number }): boolean => !p.theory && p.autodromHours > 0;

/**
 * What a branch may sell, in the seller's words, or null when the order fits.
 * The autodrom sells driving only; a school sells courses — driving without theory goes to the autodrom
 * once there is one (`hasAutodrom`), also when a course student buys more hours later.
 */
export function branchRule(branch: { autodrom: boolean }, o: { theory: boolean; autodromHours: number; cityHours: number; ownCarHours: number }, hasAutodrom: boolean): string | null {
  if (branch.autodrom) return o.theory ? "В «Автодроме» теория не продаётся — курс с теорией оформляется в филиале автошколы" : null;
  if (hasAutodrom && !o.theory && o.autodromHours + o.cityHours + o.ownCarHours > 0) return "Вождение без теории оформляется в филиале «Автодром» — выберите его в поле «Филиал»";
  return null;
}

/** Starting prices for a new branch, from the December 2026 posters. */
export function defaultPrices(kind: BranchKind): PriceData {
  const base = { theory: 35000, pdd: 13000, med073: 10000, autodromHour: 10000, cityHour: 13000, ownCarHour: 3000, todayDiscountPct: 10 };
  if (kind === "autodrom") return { ...base, theory: 0, packages: AUTODROM_PACKAGES.map((p) => ({ ...p })) };
  return kind === "online"
    ? {
        ...base,
        packages: [
          { id: "start", name: "Онлайн Старт", price: 45000, theory: true, autodromHours: 0, pdd: true, med073: true },
          { id: "comfort", name: "Онлайн Комфорт", price: 89000, theory: true, autodromHours: 5, pdd: true, med073: true },
          { id: "premium", name: "Онлайн Премиум", price: 109000, theory: true, autodromHours: 7, pdd: true, med073: true },
        ],
      }
    : {
        ...base,
        packages: [
          { id: "start", name: "Оффлайн Старт", price: 69000, theory: true, autodromHours: 3, pdd: false, med073: false },
          { id: "comfort", name: "Оффлайн Комфорт", price: 109000, theory: true, autodromHours: 5, pdd: true, med073: true },
          { id: "premium", name: "Оффлайн Премиум", price: 129000, theory: true, autodromHours: 7, pdd: true, med073: true },
        ],
      };
}

const num = (v: unknown, label: string, max = 100_000_000): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > max) throw new Error(`${label}: нужно целое число от 0`);
  return n;
};

/** Validates price data coming from the editor (or the database). Throws an Error with a readable message. */
export function parsePrices(raw: unknown): PriceData {
  const r = (raw ?? {}) as Record<string, unknown>;
  const list = Array.isArray(r.packages) ? r.packages : [];
  const seen = new Set<string>();
  const packages = list.map((x, i): PricePackage => {
    const p = (x ?? {}) as Record<string, unknown>;
    const name = String(p.name ?? "").trim();
    if (!name) throw new Error(`Пакет ${i + 1}: укажите название`);
    let id = String(p.id ?? "").trim() || `p${i + 1}`;
    while (seen.has(id)) id = `${id}-${i + 1}`;
    seen.add(id);
    const pack = {
      id, name, price: num(p.price, `«${name}»: цена`), theory: !!p.theory,
      autodromHours: num(p.autodromHours, `«${name}»: часы автодрома`, 500), pdd: !!p.pdd, med073: !!p.med073,
    };
    if (pack.price === 0) throw new Error(`«${name}»: цена не может быть 0`);
    if (!pack.theory && !pack.autodromHours && !pack.pdd && !pack.med073) throw new Error(`«${name}»: пакет пустой`);
    return pack;
  });
  return {
    theory: num(r.theory, "Теория"),
    pdd: num(r.pdd, "Тесты ПДД"), med073: num(r.med073, "Справка 073у"),
    autodromHour: num(r.autodromHour, "Час автодрома"), cityHour: num(r.cityHour, "Час по городу"), ownCarHour: num(r.ownCarHour, "Час на своей машине"),
    todayDiscountPct: num(r.todayDiscountPct, "Скидка «сегодня»", 100), packages,
  };
}

export interface OrderInput {
  packageId: string | null;
  theory: boolean;
  /** Total autodrom hours with an instructor (a package's own hours are the minimum). */
  autodromHours: number;
  cityHours: number;
  ownCarHours: number;
  pdd: boolean;
  med073: boolean;
  discountPct: number;
}

export interface OrderPrice {
  packageName: string | null;
  /** What the client gets, package contents merged with the extras. */
  theory: boolean;
  autodromHours: number;
  cityHours: number;
  ownCarHours: number;
  pdd: boolean;
  med073: boolean;
  lines: { label: string; price: number }[];
  listPrice: number;
  discount: number;
  total: number;
}

const hours = (n: number) => `${n} ч`;

/** Prices an order: a package (if picked) plus everything asked on top of it, then the discount. */
export function priceOrder(p: PriceData, o: OrderInput): OrderPrice {
  const pack = o.packageId ? p.packages.find((x) => x.id === o.packageId) ?? null : null;
  const lines: OrderPrice["lines"] = [];
  if (pack) lines.push({ label: pack.name, price: pack.price });

  const theory = o.theory || !!pack?.theory;
  if (theory && !pack?.theory) lines.push({ label: "Теория", price: p.theory });

  const autodromHours = Math.max(o.autodromHours, pack?.autodromHours ?? 0);
  const extra = autodromHours - (pack?.autodromHours ?? 0);
  if (extra > 0) lines.push({ label: `Автодром с инструктором, ${hours(extra)}${pack ? " сверх пакета" : ""}`, price: extra * p.autodromHour });
  if (o.cityHours > 0) lines.push({ label: `Вождение по городу, ${hours(o.cityHours)}`, price: o.cityHours * p.cityHour });
  if (o.ownCarHours > 0) lines.push({ label: `Автодром на своей машине, ${hours(o.ownCarHours)}`, price: o.ownCarHours * p.ownCarHour });

  const pdd = o.pdd || !!pack?.pdd;
  if (pdd && !pack?.pdd) lines.push({ label: "Доступ к тестам ПДД", price: p.pdd });
  const med073 = o.med073 || !!pack?.med073;
  if (med073 && !pack?.med073) lines.push({ label: "Справка 073у", price: p.med073 });

  const listPrice = lines.reduce((s, l) => s + l.price, 0);
  const pct = Math.min(100, Math.max(0, o.discountPct));
  const total = Math.round((listPrice * (100 - pct)) / 100);
  return { packageName: pack?.name ?? null, theory, autodromHours, cityHours: o.cityHours, ownCarHours: o.ownCarHours, pdd, med073, lines, listPrice, discount: listPrice - total, total };
}

export type OrderStatus = "CANCELLED" | "UNPAID" | "PREPAID" | "PAID";

/** Where an order stands, from its total and the payments that were not cancelled (refunds are negative). */
export function orderState(o: { amount: number; cancelledAt: Date | string | null; payments: { amount: number; cancelledAt: Date | string | null }[] }) {
  const paid = o.payments.reduce((s, x) => (x.cancelledAt ? s : s + x.amount), 0);
  const status: OrderStatus = o.cancelledAt ? "CANCELLED" : paid <= 0 ? "UNPAID" : paid >= o.amount ? "PAID" : "PREPAID";
  return { paid, due: Math.max(0, o.amount - paid), overpaid: Math.max(0, paid - o.amount), status };
}

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = { CANCELLED: "Отменён", UNPAID: "Не оплачен", PREPAID: "Предоплата", PAID: "Оплачен полностью" };
export const MIN_PAYMENT = 1000;
export const PAY_METHODS = [["KASPI", "Kaspi (перевод / QR)"], ["KASPI_RED", "Kaspi Red / рассрочка"], ["CASH", "Наличные"], ["CARD", "Карта"], ["LEGAL_ENTITY", "Оплачено через юр. лицо"], ["OTHER", "Другое"]] as const;

export type CertStatus = "NONE" | "WAIT_PAYMENT" | "TO_LAUNCH" | "IN_PROGRESS" | "READY" | "RECEIVED";

/** Certificate step for an order with theory. The countdown starts when the manager presses «Запустить». */
export function certState(o: { theoryFormat: string; certLaunchedAt: Date | null; certReceivedAt: Date | null }, status: OrderStatus, certDays: number, now = new Date()) {
  if (o.theoryFormat === "NONE" || status === "CANCELLED") return { status: "NONE" as CertStatus, readyAt: null, daysLeft: null };
  if (o.certReceivedAt) return { status: "RECEIVED" as CertStatus, readyAt: null, daysLeft: null };
  if (!o.certLaunchedAt) return { status: (status === "PAID" ? "TO_LAUNCH" : "WAIT_PAYMENT") as CertStatus, readyAt: null, daysLeft: null };
  const readyAt = new Date(o.certLaunchedAt.getTime() + certDays * 86_400_000);
  const daysLeft = Math.ceil((readyAt.getTime() - now.getTime()) / 86_400_000);
  return { status: (daysLeft <= 0 ? "READY" : "IN_PROGRESS") as CertStatus, readyAt, daysLeft };
}

export const CERT_LABEL: Record<CertStatus, string> = {
  NONE: "—", WAIT_PAYMENT: "Ждёт полной оплаты", TO_LAUNCH: "Нужно запустить", IN_PROGRESS: "Готовится", READY: "Пора скачать", RECEIVED: "Получен",
};

/** «теория (офлайн), автодром 5 ч, ПДД, 073у» */
export function contentsText(s: { theoryFormat: string; drivingClasses: number; cityHours: number; ownCarHours: number; pddSubscription: boolean; spravka: boolean; transmission?: string | null; instructorPref?: string }): string {
  const parts = [
    s.theoryFormat === "OFFLINE" && "теория офлайн",
    s.theoryFormat === "ONLINE" && "теория онлайн",
    s.drivingClasses > 0 && `автодром ${s.drivingClasses} ч`,
    s.cityHours > 0 && `город ${s.cityHours} ч`,
    s.ownCarHours > 0 && `своя машина ${s.ownCarHours} ч`,
    s.pddSubscription && "тесты ПДД",
    s.spravka && "справка 073у",
    s.transmission === "AUTO" && "автомат",
    s.transmission === "MANUAL" && "механика",
    s.instructorPref === "FEMALE" && "инструктор-женщина",
    s.instructorPref === "MALE" && "инструктор-мужчина",
  ];
  return parts.filter(Boolean).join(", ");
}
