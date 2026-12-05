"use client";

import { useSimState } from "./state/sim-context";
import { SimShell } from "./components/SimShell";
import { Screen1Intro } from "./screens/Screen1Intro";
import { Screen2Journey } from "./screens/Screen2Journey";
import { Screen5Calculator } from "./screens/Screen5Calculator";

function CurrentScreen() {
  const { screen } = useSimState();
  switch (screen) {
    case "intro":
      return <Screen1Intro />;
    case "journey":
      return <Screen2Journey />;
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
