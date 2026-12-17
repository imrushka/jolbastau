import { test } from "node:test";
import assert from "node:assert/strict";
import { bestCluster, clusters, clusterState, daysText, fits, gap, nudge, patternOf, poolNudges, studyState, wishError, wishText, type GroupSlot, type PoolWish, type Wish } from "./group-match";

const H = (h: number, m = 0) => h * 60 + m;
const wish = (o: Partial<Wish> = {}): Wish => ({ days: ["MWF"], fromMin: H(18), toMin: H(21), lang: "ANY", ...o });
const group = (o: Partial<GroupSlot> = {}): GroupSlot => ({ weekdays: [1, 3, 5], startMin: H(19), endMin: H(21), lang: "RU", ...o });
const pw = (id: string, o: Partial<PoolWish> = {}): PoolWish => ({ id, paid: true, ...wish(), ...o });

test("day patterns", () => {
  assert.equal(patternOf([1, 3, 5]), "MWF");
  assert.equal(patternOf([2, 6]), "TTS");
  assert.equal(patternOf([1, 2]), null);
  assert.equal(patternOf([]), null);
  assert.equal(daysText([1, 3, 5]), "Пн-Ср-Пт");
  assert.equal(daysText([2, 4]), "Вт, Чт");
  assert.equal(wishText(wish({ days: ["MWF", "TTS"], lang: "KK" })), "Пн-Ср-Пт или Вт-Чт-Сб, 18:00–21:00, казахский");
});

test("a wish needs days, a window of at least an hour and a language", () => {
  assert.equal(wishError(wish()), null);
  assert.ok(wishError(wish({ days: [] })));
  assert.ok(wishError({ ...wish(), days: ["SUN"] }));
  assert.ok(wishError(wish({ fromMin: H(18), toMin: H(18, 30) })));
  assert.ok(wishError({ ...wish(), lang: "EN" }));
});

test("a group suits when its days, hours and language all suit", () => {
  assert.equal(fits(wish(), group()), true);
  assert.equal(fits(wish({ lang: "KK" }), group()), false);
  assert.equal(fits(wish({ days: ["TTS"] }), group()), false);
  assert.equal(fits(wish({ fromMin: H(19, 30) }), group()), false);
  assert.equal(fits(wish({ toMin: H(20, 30) }), group()), false);
  // Two lessons a week of a three-day pattern is still that pattern.
  assert.equal(fits(wish(), group({ weekdays: [1, 5] })), true);
  // A group on mixed days suits only somebody who takes both patterns.
  assert.equal(fits(wish(), group({ weekdays: [1, 2] })), false);
  assert.equal(fits(wish({ days: ["MWF", "TTS"] }), group({ weekdays: [1, 2] })), true);
});

test("a group without a language is not refused", () => {
  assert.equal(fits(wish({ lang: "KK" }), group({ lang: null })), true);
});

test("the gap says what is in the way", () => {
  assert.deepEqual(gap(wish({ fromMin: H(19, 30), toMin: H(20, 30), lang: "KK", days: ["TTS"] }), group()), { days: true, lang: true, earlier: 30, later: 30 });
});

test("a nudge names the smallest concession", () => {
  assert.equal(nudge(wish(), group()), null);
  assert.equal(nudge(wish({ fromMin: H(19, 30) }), group())?.text, "Если согласится начинать на 30 мин раньше — с 19:00");
  assert.equal(nudge(wish({ toMin: H(20) }), group())?.text, "Если согласится заканчивать на 1 ч позже — в 21:00");
  assert.equal(nudge(wish({ days: ["TTS"] }), group())?.text, "Если согласится ходить по Пн-Ср-Пт");
  assert.equal(nudge(wish({ lang: "KK" }), group())?.text, "Если согласится учиться на русском");
  assert.match(nudge(wish({ lang: "KK", fromMin: H(19, 30) }), group())!.text, /раньше — с 19:00 и учиться на русском/);
});

test("no nudge for a far shift or for three concessions at once", () => {
  assert.equal(nudge(wish({ fromMin: H(21, 30), toMin: H(23) }), group()), null);
  assert.equal(nudge(wish({ days: ["TTS"], lang: "KK", fromMin: H(19, 30) }), group()), null);
});

test("nudges are ordered: the hours first, then the language, then the days", () => {
  const time = nudge(wish({ fromMin: H(19, 30) }), group())!.cost;
  const lang = nudge(wish({ lang: "KK" }), group())!.cost;
  const days = nudge(wish({ days: ["TTS"] }), group())!.cost;
  assert.ok(time < lang && lang < days);
});

test("wishes that can share a lesson form a cluster", () => {
  const c = clusters([pw("a"), pw("b", { fromMin: H(19), toMin: H(22) }), pw("c", { days: ["TTS"] })]);
  const ab = c.find((x) => x.ids.length === 2)!;
  assert.deepEqual([ab.pattern, ab.ids, ab.startFrom, ab.startTo, ab.lang], ["MWF", ["a", "b"], H(19), H(19), "ANY"]);
  assert.deepEqual(c.find((x) => x.pattern === "TTS")!.ids, ["c"]);
  // a alone at 18:00 and b alone at 20:00 are parts of {a, b}: not listed.
  assert.equal(c.filter((x) => x.pattern === "MWF").length, 1);
});

test("an overlap shorter than a lesson is no cluster", () => {
  const c = clusters([pw("a", { fromMin: H(17), toMin: H(19, 30) }), pw("b", { fromMin: H(18, 30), toMin: H(21) })]);
  assert.equal(c.every((x) => x.total === 1), true);
});

test("languages split a cluster; «любой» joins both sides", () => {
  const c = clusters([pw("ru", { lang: "RU" }), pw("kk", { lang: "KK" }), pw("any")]);
  assert.deepEqual(c.map((x) => [x.lang, x.ids]).sort(), [["KK", ["any", "kk"]], ["RU", ["any", "ru"]]]);
});

test("somebody who takes both patterns is counted in both", () => {
  const c = clusters([pw("both", { days: ["MWF", "TTS"] }), pw("m"), pw("t", { days: ["TTS"] })]);
  assert.deepEqual(c.map((x) => [x.pattern, x.ids]).sort(), [["MWF", ["both", "m"]], ["TTS", ["both", "t"]]]);
});

test("a cluster counts prepaid people apart", () => {
  const c = clusters([pw("a"), pw("b", { paid: false }), pw("c", { paid: false })])[0];
  assert.deepEqual([c.paid, c.total], [1, 3]);
  assert.equal(clusterState(c, 2), "NEED_PREPAY");
  assert.equal(clusterState({ paid: 2, total: 3 }, 2), "READY");
  assert.equal(clusterState({ paid: 1, total: 1 }, 2), "WAITING");
  assert.equal(clusterState({ paid: 0, total: 5 }, 2), "NEED_PREPAY");
});

test("the best cluster of a wish is its biggest", () => {
  const all = [pw("me", { days: ["MWF", "TTS"] }), pw("m"), pw("t1", { days: ["TTS"] }), pw("t2", { days: ["TTS"] })];
  assert.deepEqual(bestCluster("me", all)!.ids, ["me", "t1", "t2"]);
  assert.equal(bestCluster("nobody", all), null);
});

test("pool nudges: the smallest step that brings more people", () => {
  const others = [pw("a", { fromMin: H(17), toMin: H(19, 30) }), pw("b", { days: ["TTS"] }), pw("k", { lang: "KK", days: ["MWF"], fromMin: H(18), toMin: H(21) })];
  const me = pw("me", { fromMin: H(18), toMin: H(21), lang: "RU" });
  const tips = poolNudges(me, others);
  const texts = tips.map((t) => t.text);
  assert.ok(texts.includes("Если сможет на 30 мин раньше — с 17:30"));
  assert.ok(texts.includes("Если подойдут и Вт-Чт-Сб"));
  assert.ok(texts.includes("Если подойдёт любой язык"));
  assert.equal(texts.some((t) => t.includes("позже")), false);
  assert.deepEqual(tips.find((t) => t.text.includes("раньше"))!.cluster.ids, ["a", "me"]);
});

test("no pool nudges when nothing would change", () => {
  assert.deepEqual(poolNudges(pw("me"), [pw("a")]), []);
  assert.deepEqual(poolNudges(pw("me"), []), []);
});

test("where a person stands with their group", () => {
  const now = new Date("2026-12-17T10:00:00Z");
  const before = { firstLessonAt: new Date("2026-12-20T10:00:00Z"), lastLessonEnd: new Date("2027-01-10T10:00:00Z") };
  const running = { firstLessonAt: new Date("2026-12-10T10:00:00Z"), lastLessonEnd: new Date("2027-01-10T10:00:00Z") };
  const over = { firstLessonAt: new Date("2026-11-10T10:00:00Z"), lastLessonEnd: new Date("2026-12-10T10:00:00Z") };
  const s = (o: Partial<Parameters<typeof studyState>[0]>) => studyState({ hasOrder: true, hasWish: false, group: null, leftBefore: false, ...o }, now);
  assert.equal(s({}), "LOOKING");
  assert.equal(s({ group: before }), "WAITING");
  assert.equal(s({ group: running }), "STUDYING");
  assert.equal(s({ group: over }), null);
  assert.equal(s({ leftBefore: true }), "PAUSED");
  // A wish before any payment.
  assert.equal(s({ hasOrder: false, hasWish: true }), "LOOKING");
  // An autodrom or online order, no wish: no patch — even if the person sits in a group by another deal.
  assert.equal(s({ hasOrder: false }), null);
  assert.equal(s({ hasOrder: false, group: running }), null);
});
