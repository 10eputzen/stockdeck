import { KeyboardSensor, MouseSensor, TouchSensor } from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";

/**
 * Sensoren für Drag and Drop der Watchlist: Maus, Finger und Tastatur getrennt.
 * Kein PointerSensor: Er fängt auch Fingerberührungen ab, und sobald sich der Finger bewegt,
 * bricht der Browser die Zeiger-Ereignisse zugunsten des Scrollens ab. Dann kam der TouchSensor
 * nie zum Zug, und auf dem Handy ließ sich kein Wert verschieben.
 */
export const DND_SENSORS = [
  { sensor: MouseSensor, options: { activationConstraint: { distance: 6 } } },
  // Lange drücken startet das Ziehen, kurzes Wischen scrollt weiter
  { sensor: TouchSensor, options: { activationConstraint: { delay: 220, tolerance: 6 } } },
  { sensor: KeyboardSensor, options: { coordinateGetter: sortableKeyboardCoordinates } },
] as const;
