import type { SimConfig } from "./types";

/**
 * Single source of truth for all prices, hours and thresholds shown on /sim.
 * Edit the numbers below to change what the calculator shows — no other file
 * needs to change. Do not add logic here; see pricing.ts for the algorithm.
 */
export const SIM_CONFIG: SimConfig = {
  currency: "₸",
  discountToday: 0.1,
  financingMonths: 24,

  separate: {
    theory: 35000,
    med073: 10000,
    pdd: 13000,
    hour: 10000,
  },

  // Offline = theory in class, online = theory online. Same three package names on both sides.
  // `hours` is driving hours; free entry to the driving ground is shown whenever a package has driving.
  packages: {
    offline: [
      { id: "start", price: 69000, hours: 3, includes: ["theory"] },
      { id: "comfort", price: 109000, hours: 5, includes: ["theory", "pdd", "med073"], badge: "best" },
      { id: "premium", price: 129000, hours: 7, includes: ["theory", "pdd", "med073"] },
    ],
    online: [
      { id: "start", price: 45000, hours: 0, includes: ["theory", "pdd", "med073"] },
      { id: "comfort", price: 89000, hours: 5, includes: ["theory", "pdd", "med073"], badge: "best" },
      { id: "premium", price: 109000, hours: 7, includes: ["theory", "pdd", "med073"] },
    ],
  },

  lowHoursWarning: { ifNoExperienceBelow: 3, recommend: 5 },

  timeline: {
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
    // Driving-ground route maps, shown on the "Практический экзамен" step (tap to enlarge).
    practiceRoutes: ["/sim/images/route-1.jpg", "/sim/images/route-2.jpg"],
    // Shown instead of a video on the "Свидетельство" step.
    certificate: "/sim/images/certificate.jpg",
    // Shown instead of a video on the "Справка 073У" step (until the file exists, the video button stays).
    med073: "/sim/images/med073.jpg",
    // Shown instead of a video on the "Тесты ПДД" step.
    pdd: "/sim/images/pdd.jpg",
    // Shown instead of a video on the "Теоретический экзамен" step.
    theoryExam: "/sim/images/theory-exam.jpg",
    // Shown instead of a video on the "Получение прав" step (portrait, cropped to a square).
    license: "/sim/images/license.jpg",
  },
};
