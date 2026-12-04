"use client";

import { useSimState } from "./state/sim-context";
import { SimShell } from "./components/SimShell";
import { Screen1Intro } from "./screens/Screen1Intro";
import { Screen2JourneyShort } from "./screens/Screen2JourneyShort";
import { ExamPause } from "./screens/ExamPause";
import { Screen3Result } from "./screens/Screen3Result";
import { Screen4JourneyFull } from "./screens/Screen4JourneyFull";
import { Screen5Calculator } from "./screens/Screen5Calculator";

function CurrentScreen() {
  const { screen } = useSimState();
  switch (screen) {
    case "intro":
      return <Screen1Intro />;
    case "journeyShort":
      return <Screen2JourneyShort />;
    case "examPause":
      return <ExamPause />;
    case "result":
      return <Screen3Result />;
    case "journeyFull":
      return <Screen4JourneyFull />;
    case "calculator":
      return <Screen5Calculator />;
  }
}

export default function SimPage() {
  return (
    <SimShell>
      <CurrentScreen />
    </SimShell>
  );
}
