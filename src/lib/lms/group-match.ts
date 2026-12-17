/**
 * Matching a client to a theory group — pure rules, no database.
 *
 * A wish is what the client said: which day patterns suit them, between which hours, in which language.
 * A group suits a wish when every lesson of it falls on those days, inside those hours, in that language.
 * Open wishes of a branch are the pool: wishes that overlap enough for one lesson form a cluster, and a
 * cluster with enough prepaid people is a group that can be opened.
 * Nudges say how little the client would have to give for a group or a cluster to work.
 */

export type DayPattern = "MWF" | "TTS";
export const PATTERNS: Record<DayPattern, { days: number[]; label: string }> = {
  MWF: { days: [1, 3, 5], label: "Пн-Ср-Пт" },
  TTS: { days: [2, 4, 6], label: "Вт-Чт-Сб" },
};
export const PATTERN_KEYS = Object.keys(PATTERNS) as DayPattern[];

export type Lang = "RU" | "KK";
export type WishLang = Lang | "ANY";
export const LANG_LABEL: Record<WishLang, string> = { RU: "русский", KK: "казахский", ANY: "любой язык" };
export const LANG_IN: Record<Lang, string> = { RU: "на русском", KK: "на казахском" };

/** The lesson a group that does not exist yet is counted with. */
export const LESSON_MIN = 120;
/** A nudge never asks to move the hours further than this. */
export const MAX_SHIFT = 120;
const STEP = 30;

export interface Wish { days: DayPattern[]; fromMin: number; toMin: number; lang: WishLang }
/** A group as matching sees it: the weekdays and hours of the lessons still ahead, and its language. */
export interface GroupSlot { weekdays: number[]; startMin: number; endMin: number; lang: Lang | null }

const WD = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
export const hhmm = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const span = (m: number): string => (m % 60 === 0 ? `${m / 60} ч` : m < 60 ? `${m} мин` : `${Math.floor(m / 60)} ч ${m % 60} мин`);

/** Which pattern a set of weekdays is, if it is one. */
export function patternOf(weekdays: number[]): DayPattern | null {
  if (weekdays.length === 0) return null;
  return PATTERN_KEYS.find((p) => weekdays.every((d) => PATTERNS[p].days.includes(d))) ?? null;
}
export function daysText(weekdays: number[]): string {
  const p = patternOf(weekdays);
  return p && weekdays.length === 3 ? PATTERNS[p].label : [...weekdays].sort().map((d) => WD[d - 1]).join(", ");
}
export function wishText(w: Wish): string {
  return `${w.days.map((d) => PATTERNS[d].label).join(" или ")}, ${hhmm(w.fromMin)}–${hhmm(w.toMin)}, ${LANG_LABEL[w.lang]}`;
}

/** What is wrong with a wish as typed, or null. */
export function wishError(w: { days: string[]; fromMin: number; toMin: number; lang: string }): string | null {
  if (w.days.length === 0 || w.days.some((d) => !(d in PATTERNS))) return "Выберите дни: Пн-Ср-Пт, Вт-Чт-Сб или оба варианта";
  if (!Number.isInteger(w.fromMin) || !Number.isInteger(w.toMin) || w.fromMin < 0 || w.toMin > 24 * 60) return "Укажите часы, когда клиенту удобно";
  if (w.toMin - w.fromMin < 60) return "Окно времени слишком узкое: занятие длится не меньше часа";
  if (!["RU", "KK", "ANY"].includes(w.lang)) return "Выберите язык обучения";
  return null;
}

/** What stands between a wish and a group: wrong days, wrong language, lessons starting too early or ending too late. */
export interface Gap { days: boolean; lang: boolean; earlier: number; later: number }

export function gap(w: Wish, g: GroupSlot): Gap {
  const allowed = new Set(w.days.flatMap((d) => PATTERNS[d].days));
  return {
    days: !g.weekdays.every((d) => allowed.has(d)),
    // A group whose language was never set is not refused: the manager sees «язык не указан» and asks.
    lang: w.lang !== "ANY" && g.lang !== null && g.lang !== w.lang,
    earlier: Math.max(0, w.fromMin - g.startMin),
    later: Math.max(0, g.endMin - w.toMin),
  };
}

export function fits(w: Wish, g: GroupSlot): boolean {
  const x = gap(w, g);
  return !x.days && !x.lang && x.earlier === 0 && x.later === 0;
}

/**
 * How to talk the client into a group that does not quite suit: at most two things to agree to
 * (the hours count as one), and the hours moved by no more than MAX_SHIFT. `cost` orders the nudges —
 * a small shift of the hours first, then another language, then other days.
 */
export function nudge(w: Wish, g: GroupSlot): { text: string; cost: number } | null {
  const x = gap(w, g);
  if (!x.days && !x.lang && !x.earlier && !x.later) return null;
  if (x.earlier > MAX_SHIFT || x.later > MAX_SHIFT) return null;
  const time = x.earlier > 0 || x.later > 0;
  if (Number(x.days) + Number(x.lang) + Number(time) > 2) return null;
  const asks: string[] = [];
  if (x.earlier) asks.push(`начинать на ${span(x.earlier)} раньше — с ${hhmm(g.startMin)}`);
  if (x.later) asks.push(`заканчивать на ${span(x.later)} позже — в ${hhmm(g.endMin)}`);
  if (x.days) asks.push(`ходить по ${daysText(g.weekdays)}`);
  if (x.lang && g.lang) asks.push(`учиться ${LANG_IN[g.lang]}`);
  return { text: `Если согласится ${asks.join(" и ")}`, cost: x.earlier + x.later + (x.lang ? 400 : 0) + (x.days ? 500 : 0) };
}

/* ------------------------------------------------------------------ the pool */

export interface PoolWish extends Wish { id: string; paid: boolean }

/** People whose wishes allow one lesson at the same time on the same days in the same language. */
export interface Cluster {
  pattern: DayPattern;
  /** ANY: nobody in the cluster insists on a language. */
  lang: WishLang;
  /** A lesson can start anywhere between these two. */
  startFrom: number;
  startTo: number;
  ids: string[];
  paid: number;
  total: number;
}

export type ClusterState = "READY" | "NEED_PREPAY" | "WAITING";
/** Enough prepaid people — open it; enough people but not enough money — ask for prepayments; else wait. */
export function clusterState(c: { paid: number; total: number }, min: number): ClusterState {
  return c.paid >= min ? "READY" : c.total >= min ? "NEED_PREPAY" : "WAITING";
}
export const CLUSTER_LABEL: Record<ClusterState, string> = { READY: "можно открывать", NEED_PREPAY: "не хватает предоплаты", WAITING: "ждём людей" };

export function clusterText(c: Cluster): string {
  const time = c.startFrom === c.startTo ? `начало в ${hhmm(c.startFrom)}` : `начало с ${hhmm(c.startFrom)} до ${hhmm(c.startTo)}`;
  return `${PATTERNS[c.pattern].label}, ${time}, ${LANG_LABEL[c.lang]}`;
}

/**
 * Every largest set of wishes that can share a lesson. A person with a wide wish is in several clusters;
 * a set that is part of a bigger one on the same days is not listed.
 */
export function clusters(wishes: PoolWish[], lessonMin = LESSON_MIN): Cluster[] {
  const out = new Map<string, Cluster>();
  for (const pattern of PATTERN_KEYS) {
    const cand = wishes.filter((w) => w.days.includes(pattern) && w.toMin - w.fromMin >= lessonMin);
    if (cand.length === 0) continue;
    const first = Math.ceil(Math.min(...cand.map((w) => w.fromMin)) / STEP) * STEP;
    const last = Math.max(...cand.map((w) => w.toMin)) - lessonMin;
    for (let t = first; t <= last; t += STEP) {
      const at = cand.filter((w) => w.fromMin <= t && t + lessonMin <= w.toMin);
      if (at.length === 0) continue;
      const free = at.filter((w) => w.lang === "ANY");
      const sets: [WishLang, PoolWish[]][] = [];
      for (const lang of ["RU", "KK"] as const) {
        const own = at.filter((w) => w.lang === lang);
        if (own.length) sets.push([lang, [...own, ...free]]);
      }
      if (sets.length === 0) sets.push(["ANY", free]);
      for (const [lang, members] of sets) {
        const ids = members.map((w) => w.id).sort();
        const key = `${pattern}|${lang}|${ids.join(",")}`;
        const had = out.get(key);
        // The same people can only meet on one stretch of start times: their windows are intervals.
        if (had) had.startTo = t;
        else out.set(key, { pattern, lang, startFrom: t, startTo: t, ids, paid: members.filter((w) => w.paid).length, total: ids.length });
      }
    }
  }
  const all = [...out.values()];
  const inside = (a: Cluster, b: Cluster) => a !== b && a.pattern === b.pattern && a.total < b.total && (b.lang === a.lang || a.lang === "ANY") && a.ids.every((id) => b.ids.includes(id));
  return all
    .filter((a) => !all.some((b) => inside(a, b)))
    .sort((a, b) => b.paid - a.paid || b.total - a.total || a.startFrom - b.startFrom);
}

/** The biggest cluster a wish is part of. */
export function bestCluster(id: string, wishes: PoolWish[], lessonMin = LESSON_MIN): Cluster | null {
  return clusters(wishes, lessonMin).filter((c) => c.ids.includes(id)).sort((a, b) => b.total - a.total || b.paid - a.paid)[0] ?? null;
}

export interface PoolNudge { text: string; cluster: Cluster }

/**
 * What one more concession would bring from the pool: for each kind of concession (earlier, later,
 * the other days, any language) the smallest one that puts the client together with more people than now.
 */
export function poolNudges(me: PoolWish, others: PoolWish[], lessonMin = LESSON_MIN): PoolNudge[] {
  const rest = others.filter((w) => w.id !== me.id);
  const size = (w: PoolWish) => bestCluster(w.id, [...rest, w], lessonMin);
  const base = size(me)?.total ?? 1;
  const tips: PoolNudge[] = [];
  const tryOne = (variants: [string, PoolWish][]) => {
    for (const [text, w] of variants) {
      const c = size(w);
      if (c && c.total > base) { tips.push({ text, cluster: c }); return; }
    }
  };
  const shifts = Array.from({ length: MAX_SHIFT / STEP }, (_, i) => (i + 1) * STEP);
  tryOne(shifts.filter((k) => me.fromMin - k >= 0).map((k) => [`Если сможет на ${span(k)} раньше — с ${hhmm(me.fromMin - k)}`, { ...me, fromMin: me.fromMin - k }]));
  tryOne(shifts.filter((k) => me.toMin + k <= 24 * 60).map((k) => [`Если сможет на ${span(k)} позже — до ${hhmm(me.toMin + k)}`, { ...me, toMin: me.toMin + k }]));
  const other = PATTERN_KEYS.filter((p) => !me.days.includes(p));
  tryOne(other.map((p) => [`Если подойдут и ${PATTERNS[p].label}`, { ...me, days: [...me.days, p] }]));
  if (me.lang !== "ANY") tryOne([[`Если подойдёт любой язык`, { ...me, lang: "ANY" }]]);
  return tips.sort((a, b) => b.cluster.total - a.cluster.total || b.cluster.paid - a.cluster.paid);
}

/* ------------------------------------------------------------------ where a person stands */

export type StudyState = "LOOKING" | "WAITING" | "STUDYING" | "PAUSED";
export const STUDY_LABEL: Record<StudyState, string> = { LOOKING: "Ищет группу", WAITING: "Ждёт старта", STUDYING: "Учится", PAUSED: "Пауза" };

/**
 * The patch on a deal: where the person stands with their theory group. Only for an offline theory course
 * (an order, or a wish stated before paying) — the autodrom and the online branch have no groups.
 * A course that has run to its end shows nothing.
 */
export function studyState(o: {
  /** A live order with offline theory on this deal. */
  hasOrder: boolean;
  /** An open wish on this deal. */
  hasWish: boolean;
  /** The group the person sits in now: its first lesson and the end of its last one. */
  group: { firstLessonAt: Date; lastLessonEnd: Date | null } | null;
  /** The person sat in a group before and left it. */
  leftBefore: boolean;
}, now: Date): StudyState | null {
  if (o.group && o.hasOrder) {
    if (now < o.group.firstLessonAt) return "WAITING";
    return o.group.lastLessonEnd && now >= o.group.lastLessonEnd ? null : "STUDYING";
  }
  if (o.hasOrder) return o.leftBefore ? "PAUSED" : "LOOKING";
  return o.hasWish ? "LOOKING" : null;
}
