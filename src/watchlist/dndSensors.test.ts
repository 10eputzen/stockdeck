import { describe, expect, it } from "vitest";
import { DND_SENSORS } from "./dndSensors";

describe("Watchlist-Sensoren", () => {
  it("Handy: Finger startet das Ziehen über Touch-Ereignisse, kein Sensor hängt an Zeiger-Ereignissen", () => {
    const events = DND_SENSORS.flatMap((s) => s.sensor.activators.map((a) => a.eventName));
    // onPointerDown würde auch Fingerberührungen abfangen; der Browser bricht sie beim Bewegen ab
    expect(events).not.toContain("onPointerDown");
    expect(events).toContain("onTouchStart");
    expect(events).toContain("onMouseDown");
  });

  it("Touch braucht langes Drücken, damit Wischen weiter scrollt", () => {
    const touch = DND_SENSORS.find((s) => s.sensor.activators.some((a) => a.eventName === "onTouchStart"));
    expect(touch?.options).toMatchObject({ activationConstraint: { delay: 220 } });
  });
});
