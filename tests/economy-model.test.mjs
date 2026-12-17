import { test } from "node:test";
import assert from "node:assert/strict";
import { bands, label, rating, series } from "../frontend/src/economy/model.ts";

test("Garmin rating boundaries for both reference tables", () => {
  const expected = ["ELITE", "SUPERIOR", "EXPERT", "WELL_TRAINED", "TRAINED", "INTERMEDIATE", "RECREATIONAL"];
  assert.deepEqual(bands.map(b => b.code), expected);
  for (const [sex, limits] of [["M", [185, 190, 195, 205, 215, 225]], ["F", [190, 195, 200, 210, 220, 230]]]) {
    limits.forEach((value, i) => {
      assert.equal(rating(value - 0.1, sex), expected[i]);
      assert.equal(rating(value, sex), expected[i + 1]);
    });
  }
  for (const value of [0, -1, null, NaN, Infinity, "208"]) assert.equal(rating(value, "F"), "");
  assert.equal(rating(211, undefined), "");
  assert.equal(label(" trained "), "Utrenirano");
  assert.equal(label("RECREATIONAL"), "Rekreativno");
  assert.equal(label("FUTURE_CLASS"), "FUTURE CLASS");
  assert.equal(label(null), "Nema klasifikacije");
});

test("latest profile overrides a conflicting day without inheriting the wrong class", () => {
  const raw = {
    date: "2026-03-30", score: 209,
    history: [
      { date: "2026-03-30", score: 201, classification: "WELL_TRAINED" },
      { date: "2026-03-29", score: 215 },
      { date: "2026-03-28", score: 212 },
      { date: "2026-03-29", score: 211.5, classification: "TRAINED" },
      { date: "2026-03-29", score: 0 },
      { date: "2026-03-31", score: 203 },
    ],
  };
  const copy = structuredClone(raw);
  assert.deepEqual(series(raw, "2026-03-30", 2), [
    { date: "2026-03-29", score: 211.5, classification: "TRAINED" },
    { date: "2026-03-30", score: 209, classification: null },
  ]);
  assert.deepEqual(raw, copy);
  assert.deepEqual(series({ ...raw, score: 201 }, raw.date, 1), [raw.history[0]]);
  assert.deepEqual(series({ ...raw, score: null }, raw.date, 1), [raw.history[0]]);
});

test("28, 90 and 365 days end on the requested date, even in a gap", () => {
  const target = "2026-12-16";
  const scores = new Map([[120, 210], [40, 205], [0, 202]]);
  const history = Array.from({ length: 365 }, (_, age) => ({
    date: new Date(Date.parse(target) - age * 86_400_000).toISOString().slice(0, 10),
    score: scores.get(age) ?? null,
  }));
  const raw = { ...history[0], history };
  const values = (date, days) => series(raw, date, days).map(point => point.score);
  assert.deepEqual(values(target, 365), [210, 205, 202]);
  assert.deepEqual(values(target, 90), [205, 202]);
  assert.deepEqual(values(target, 28), [202]);
  assert.deepEqual(values("2026-12-15", 365), [210, 205]);
  assert.deepEqual(values("2026-12-15", 90), [205]);
  assert.deepEqual(values("2026-12-15", 28), []);
});

test("accepts a single summary, without manufacturing a classification", () => {
  const raw = { date: "2024-02-29", score: 211 };
  assert.deepEqual(series(raw, "2024-03-01", 2), [{ ...raw, classification: null }]);
  assert.deepEqual(series(raw, "2024-03-01", 1), []);
  assert.deepEqual(series(raw, "2024-02-28", 90), []);
  assert.deepEqual(series(raw, "2024-02-30", 90), []);
  for (const days of [0, NaN, -1, 0.5, Infinity]) assert.deepEqual(series(raw, raw.date, days), []);
});

test("invalid inputs do not become zero scores or normalized dates", () => {
  const history = [
    null, undefined, {}, 0, "row",
    ...["2026-02-29", "2026-13-31", "2026-2-2", "2026-02-28T00:00:00Z", null].map(date => ({ date, score: 201 })),
    ...[null, "", true, "211", 0, -2, Infinity, NaN].map(score => ({ date: "2026-02-28", score })),
  ];
  for (const raw of [null, false, {}, { history }, { history: "absent" }]) {
    assert.deepEqual(series(raw, "2026-03-02", 90), []);
  }
});
