export type Point = { date: string; score: number; classification?: string | null };

// Forerunner 970, Running Economy Ratings (ml O₂/kg/km). Each lower bound is inclusive.
// https://www8.garmin.com/manuals/webhelp/GUID-025D75CF-3445-49E1-8D81-1AA74AB4E00F/EN-GB/GUID-DA21F870-0359-4B85-BB1D-5A282DB6EA7F.html
export const bands = [
  { code: "ELITE", male: 0, female: 0 },
  { code: "SUPERIOR", male: 185, female: 190 },
  { code: "EXPERT", male: 190, female: 195 },
  { code: "WELL_TRAINED", male: 195, female: 200 },
  { code: "TRAINED", male: 205, female: 210 },
  { code: "INTERMEDIATE", male: 215, female: 220 },
  { code: "RECREATIONAL", male: 225, female: 230 },
] as const;

// Shared between the Garmin-reported class and the comparison table.
export const economyTones: Readonly<Record<string, string>> = {
  ELITE: '#fa90c7', SUPERIOR: '#bb96ff', EXPERT: '#6bb9ff',
  WELL_TRAINED: '#7cdda2', TRAINED: '#ffa770', INTERMEDIATE: '#f1d26d',
  RECREATIONAL: '#ff8186', UNTRAINED: '#ff8186',
};
export function economyTone(code?: string | null): string | undefined {
  const key=code?.trim().toUpperCase();
  return key && Object.hasOwn(economyTones,key) ? economyTones[key] : undefined;
}

const labels = new Map([
  ["ELITE", "Elitno"],
  ["SUPERIOR", "Izvrsno utrenirano"],
  ["EXPERT", "Vrlo utrenirano"],
  ["WELL_TRAINED", "Dobro utrenirano"],
  ["TRAINED", "Utrenirano"],
  ["INTERMEDIATE", "Srednje utrenirano"],
  ["RECREATIONAL", "Rekreativno"],
  ["UNTRAINED", "Početno"],
]);

export function label(code?: string | null): string {
  const value = code?.trim();
  if (!value) return "Nema klasifikacije";
  return labels.get(value.toUpperCase()) ?? value.replaceAll("_", " ");
}

function validScore(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export function rating(score: number, sex: "M" | "F"): string {
  if (!validScore(score) || (sex !== "M" && sex !== "F")) return "";
  const key = sex === "M" ? "male" : "female";
  for (let i = bands.length - 1; i >= 0; i--) {
    if (score >= bands[i][key]) return bands[i].code;
  }
  return "";
}

// Compare calendar days in UTC so local daylight-saving transitions do not shift a window.
function dayNumber(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const time = Date.parse(date);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) return NaN;
  return time / 86_400_000;
}

export function series(raw: unknown, target: string, days: number): Point[] {
  const end = dayNumber(target);
  if (!Number.isFinite(end) || !Number.isSafeInteger(days) || days < 1) return [];
  if (!raw || typeof raw !== "object") return [];
  const byDate = new Map<string, Point>();
  function add(row: unknown) {
    if (!row || typeof row !== "object") return;
    const { date, score, classification } = row as Partial<Point>;
    if (typeof date !== "string" || !validScore(score)) return;
    const age = end - dayNumber(date);
    if (!(age >= 0 && age < days)) return;
    const previous = byDate.get(date);
    const code = typeof classification === "string" ? classification.trim() : "";
    byDate.set(date, {
      date,
      score,
      classification: code || (previous?.score === score ? previous.classification : null),
    });
  }
  if ("history" in raw && Array.isArray(raw.history)) raw.history.forEach(add);
  // The profile summary may include a newer value or a class omitted from the history.
  add(raw);
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
