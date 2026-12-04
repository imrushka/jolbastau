import type { SimConfig } from "./types";

/**
 * Single source of truth for all prices, hours and thresholds shown on /sim.
 * Edit the numbers below to change what the calculator shows — no other file
 * needs to change. Do not add logic here; see pricing.ts for the algorithm.
 */
export const SIM_CONFIG: SimConfig = {
  currency: "₸",
  discountToday: 0.1,
  kaspiMonths: 24,

  separate: {
    theory: 35000,
    med073: 10000,
    pdd: 13000,
    hour: { auto: 10000, manual: 13000 },
  },

  theoryPackages: [
    { id: "start", price: 59900, hours: 3, includes: ["theory"] },
    { id: "comfort", price: 99900, hours: 5, includes: ["theory", "pdd", "med073"], badge: "best" },
    { id: "premium", price: 119900, hours: 7, includes: ["theory", "pdd", "med073"] },
  ],

  practicePackages: [
    { id: "start", price: 40000, hours: 3, paidHours: 3, giftHours: 0 },
    { id: "comfort", price: 50000, hours: 6, paidHours: 5, giftHours: 1, badge: "best" },
    { id: "premium", price: 90000, hours: 9, paidHours: 7, giftHours: 2 },
  ],

  packagesSameForManual: true,

  lowHoursWarning: { ifNoExperienceBelow: 3, recommend: 5 },

  timeline: {
    fromScratchMonths: 4,
    practiceWeeksFromScratch: 12,
  },

  // TODO(owner): replace the placeholder exercise names in locales/ru.ts + locales/kk.ts.
  exam: {
    exerciseIds: ["ex1", "ex2", "ex3", "ex4", "ex5", "ex6"],
  },

  // Files must live under public/sim/videos/ and public/sim/images/ (not sim/videos/) to be servable by Next.js.
  videos: {
    certificate: "/sim/videos/certificate.mp4",
    med073: "/sim/videos/med073.mp4",
    pdd: "/sim/videos/pdd.mp4",
    theoryExam: "/sim/videos/theory-exam.mp4",
    practiceExam: "/sim/videos/practice-exam.mp4",
    license: "/sim/videos/license.mp4",
  },
  images: {
    routeSchema: "/sim/images/route-schema.png",
  },
};
