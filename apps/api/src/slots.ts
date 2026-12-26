export interface Window { startMin: number; endMin: number }
export interface Range { start: number; end: number }
export interface SlotRules {
  date: string;
  timezone: string;
  windows: Window[];
  busy: Range[];
  durationMin: number;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  stepMin: number;
  /** Earliest bookable instant, in epoch milliseconds. */
  earliest: number;
  latest: number;
}
export interface Slot { time: string; start: number }

export const toTime = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** The instant of a wall-clock time, or null when clocks jump over it. */
export function toInstant(date: string, min: number, timezone: string): number | null {
  const wall = Temporal.PlainDate.from(date).toPlainDateTime({ hour: Math.floor(min / 60), minute: min % 60 });
  const zoned = wall.toZonedDateTime(timezone, { disambiguation: "compatible" });
  return zoned.toPlainDateTime().equals(wall) ? zoned.epochMilliseconds : null;
}

export function toLocal(instant: number | Date, timezone: string) {
  const zoned = Temporal.Instant.fromEpochMilliseconds(Number(instant)).toZonedDateTimeISO(timezone);
  return { date: zoned.toPlainDate().toString(), min: zoned.hour * 60 + zoned.minute };
}

/** Start times where the visit fits in working hours and its buffered block touches nothing busy. */
export function openSlots(rules: SlotRules): Slot[] {
  const slots: Slot[] = [];
  // On a 24-hour day every wall-clock time is a fixed offset from midnight, which spares a time-zone lookup per slot.
  const day = Temporal.PlainDate.from(rules.date);
  const midnight = day.toZonedDateTime(rules.timezone).epochMilliseconds;
  const regular = day.add({ days: 1 }).toZonedDateTime(rules.timezone).epochMilliseconds - midnight === 86_400_000;
  for (const window of rules.windows) {
    for (let min = window.startMin; min + rules.durationMin <= window.endMin; min += rules.stepMin) {
      const start = regular ? midnight + min * 60_000 : toInstant(rules.date, min, rules.timezone);
      if (start === null || start < rules.earliest || start > rules.latest) continue;
      const from = start - rules.bufferBeforeMin * 60_000;
      const to = start + (rules.durationMin + rules.bufferAfterMin) * 60_000;
      if (rules.busy.every((b) => to <= b.start || from >= b.end)) slots.push({ time: toTime(min), start });
    }
  }
  return slots.sort((a, b) => a.start - b.start);
}
