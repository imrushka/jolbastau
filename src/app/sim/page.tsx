"use client";

import { useSimState } from "./state/sim-context";
import { SimShell } from "./components/SimShell";
import { Screen1Intro } from "./screens/Screen1Intro";
import { Screen2Journey } from "./screens/Screen2Journey";
import { Screen3Timeline } from "./screens/Screen3Timeline";
import { Screen4Calculator } from "./screens/Screen4Calculator";

function CurrentScreen() {
  const { screen } = useSimState();
  switch (screen) {
    case "intro":
      return <Screen1Intro />;
    case "journey":
      return <Screen2Journey />;
    case "timeline":
      return <Screen3Timeline />;
    case "calculator":
      return <Screen4Calculator />;
  }
}

export default function SimPage() {
  return (
    <SimShell>
      <CurrentScreen />
    </SimShell>
  );
}
