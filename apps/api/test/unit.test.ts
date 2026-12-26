import { test } from "node:test";
import assert from "node:assert/strict";
import { openSlots, toInstant, type SlotRules } from "../src/slots.js";
import { effectiveStatus } from "../src/plans.js";

const rules: SlotRules = {
  date: "2027-06-07", timezone: "Europe/London", windows: [{ startMin: 540, endMin: 720 }], busy: [],
  durationMin: 60, bufferBeforeMin: 0, bufferAfterMin: 0, stepMin: 30, earliest: 0, latest: Number.MAX_SAFE_INTEGER,
};
const times = (patch: Partial<SlotRules>) => openSlots({ ...rules, ...patch }).map((s) => s.time);
const at = (min: number) => toInstant(rules.date, min, rules.timezone)!;

test("the visit must fit inside working hours", () => {
  assert.deepEqual(times({}), ["09:00", "09:30", "10:00", "10:30", "11:00"]);
});

test("buffers keep distance from existing bookings", () => {
  const busy = [{ start: at(600), end: at(660) }];
  assert.deepEqual(times({ busy }), ["09:00", "11:00"]);
  assert.deepEqual(times({ busy, bufferAfterMin: 15 }), ["11:00"]);
  assert.deepEqual(times({ busy, bufferBeforeMin: 15 }), ["09:00"]);
});

test("notice period hides early slots", () => {
  assert.deepEqual(times({ earliest: at(630) }), ["10:30", "11:00"]);
});

test("times skipped by a clock change are not offered", () => {
  // Berlin jumps from 02:00 to 03:00 on 28 March 2027.
  const offered = times({ date: "2027-03-28", timezone: "Europe/Berlin", windows: [{ startMin: 60, endMin: 240 }], durationMin: 30 });
  assert.deepEqual(offered, ["01:00", "01:30", "03:00", "03:30"]);
});

test("wall-clock times follow the location's offset", () => {
  assert.equal(new Date(toInstant("2027-01-15", 540, "America/New_York")!).toISOString(), "2027-01-15T14:00:00.000Z");
  assert.equal(new Date(toInstant("2027-07-15", 540, "America/New_York")!).toISOString(), "2027-07-15T13:00:00.000Z");
});

test("a finished trial counts as expired", () => {
  assert.equal(effectiveStatus("trialing", new Date(Date.now() - 1)), "expired");
  assert.equal(effectiveStatus("trialing", new Date(Date.now() + 60_000)), "trialing");
  assert.equal(effectiveStatus("active", new Date(0)), "active");
});

test("slot instants match the zone's own conversion on and around clock changes", () => {
  for (const timezone of ["UTC", "America/New_York", "Europe/Berlin", "Australia/Lord_Howe", "America/Santiago", "America/Havana", "Pacific/Apia", "Asia/Kathmandu"]) {
    for (let date = Temporal.PlainDate.from("2027-01-01"); date.year === 2027; date = date.add({ days: 1 })) {
      const day = date.toString();
      const slots = openSlots({ date: day, timezone, windows: [{ startMin: 0, endMin: 1440 }], busy: [], durationMin: 30,
        bufferBeforeMin: 0, bufferAfterMin: 0, stepMin: 30, earliest: -Infinity, latest: Infinity });
      const expected = Array.from({ length: 48 }, (_, i) => toInstant(day, i * 30, timezone)).filter((v) => v !== null);
      assert.deepEqual(slots.map((s) => s.start), expected.sort((a, b) => a - b), `${timezone} ${day}`);
    }
  }
});
