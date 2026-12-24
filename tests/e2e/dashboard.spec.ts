import { expect, test, type Page } from "@playwright/test";
import { dashboardPayload, mockDashboardApi } from "./fixtures";

async function showView(page: Page, name: "Pregled" | "Trening & Load" | "Laboratorij") {
  const tab = page.getByRole("tab", { name });
  if (await tab.getAttribute("aria-selected") !== "true") await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
  const panel = page.locator('#' + await tab.getAttribute('aria-controls'));
  await expect(panel).toHaveAttribute('data-rendered-date', await page.locator('#date').inputValue());
  await expect(panel).toHaveAttribute('data-ready-state', /ready|stale/);
}

async function openDisclosure(page: Page, id: string) {
  const disclosure = page.locator(`#${id}`);
  if (await disclosure.getAttribute("open") === null) await disclosure.locator(":scope > summary").click();
  await expect(disclosure).toHaveAttribute("open", "");
}

async function openOverviewDetails(page:Page, child:'daily-signals'|'activity-goals'|'training-plan') {
  const disclosure=page.locator('details.ov-more').filter({has:page.locator('#'+child)});
  if (await disclosure.getAttribute('open')===null) await disclosure.locator(':scope > summary').click();
  await expect(page.locator('#'+child)).toBeVisible();
}

async function expectActiveViewCentered(page: Page) {
  const bounds = await page.locator(".dashboard-view:not([hidden])").evaluate((view) => {
    const rect = view.getBoundingClientRect();
    return { left: rect.left, right: rect.right, center: (rect.left + rect.right) / 2, viewport: document.documentElement.clientWidth };
  });
  expect(bounds.left).toBeGreaterThanOrEqual(-1);
  expect(bounds.right).toBeLessThanOrEqual(bounds.viewport + 1);
  expect(Math.abs(bounds.center - bounds.viewport / 2)).toBeLessThanOrEqual(1);
}

test.describe('Hill Score navigation', () => {
  test.use({serviceWorkers:'block'});
  for (const direct of [false, true]) {
    test(`opens Hill Score from ${direct ? "a direct link" : "Trening & Load"}`, async ({ page }) => {
      await mockDashboardApi(page);
      const days = Array.from({length:90}, (_,i)=>({
        date:new Date(Date.UTC(2026,1,1+i)).toISOString().slice(0,10),
        score:i===89?72:71, strength:66, endurance:65, vo2:null
      }));
      await page.route('**/api/analytics/hill-score**', route=>route.fulfill({json:{
        ok:true, updated:'2026-05-01T10:00:00+02:00', refreshing:false, issues:[], retryAfter:0,
        snapshot:{start:days[0].date, end:days.at(-1)!.date, days, activities:[]}
      }}));
      await page.goto(direct ? "/#hill-score" : "/");
      const root = page.locator("#dashboard-view-performance #hill-score-root");
      if (!direct) {
        await showView(page, "Trening & Load");
        await expect(root).toBeEmpty();
        await page.locator('.quick-nav-links a[href="#hill-score"]').click();
      }
      await expect(page).toHaveURL(/#hill-score$/);
      await expect(page.getByRole("tab", { name: "Trening & Load" })).toHaveAttribute("aria-selected", "true");
      await expect(page.locator("#hill-score-panel")).toHaveAttribute("open", "");
      await expect(root).toBeVisible();
      await expect(root.locator('.hill-score b')).toHaveText('72');
      const date = await page.locator('#date').inputValue();
      await root.getByRole('button',{name:'7 dana'}).click();
      await root.getByRole('button',{name:'Prethodni dan'}).click();
      await expect(root.locator('.hill-score b')).toHaveText('71');
      await expect(page.locator('#date')).toHaveValue(date);
      await expect(page.locator("#my-performance-panel")).not.toHaveAttribute("open", "");
    });
  }
});

test("orders all 15 tools in Trening & Load", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/#training-load");
  await showView(page, "Trening & Load");
  const tools = [
    "training-load", "performance-plan", "gear-overview", "activity-details", "run-analysis",
    "vo2-max", "running-economy", "hill-score", "my-performance", "running-comparison",
    "training-trends", "training-readiness", "health-status", "pulse-ox-acclimation", "ecg-exams",
  ];
  const links = page.locator(".quick-nav [data-ps-dest]");
  await expect(links).toHaveCount(tools.length);
  expect(await links.evaluateAll(nodes => nodes.map(node => node.getAttribute("href"))))
    .toEqual(tools.map(id => "#" + id));
  const groups = page.locator("#dashboard-view-performance > [data-nav-group]");
  expect(await groups.evaluateAll(nodes => nodes.map(node => node.getAttribute("data-nav-group"))))
    .toEqual(tools);

  await page.getByRole("tab", { name: "Trening & Load" }).press("End");
  await expect(page.getByRole("tab", { name: "Laboratorij" })).toHaveAttribute("aria-selected", "true");
  await expectLabWithoutEcg(page);
});

async function openEcg(page: Page) {
  await showView(page, "Trening & Load");
  const compact = await page.locator("#ps-more").isVisible();
  if (compact) await page.locator("#ps-more").click();
  const link = page.locator(compact ? "#ps-tools" : ".quick-nav").getByRole("link", { name: "ECG očitanja" });
  await expect(link).toHaveAttribute("href", "#ecg-exams");
  await link.click();
  await expect(page).toHaveURL(/#ecg-exams$/);
  await expect(page.locator("#dashboard-view-performance #ecg-exams")).toBeVisible();
}

async function expectLabWithoutEcg(page: Page) {
  await expect(page.locator("#dashboard-view-lab > [data-nav-group]")).toHaveCount(1);
  await expect(page.locator("#dashboard-view-lab #blood-labs")).toBeVisible();
  await expect(page.locator("#dashboard-view-lab #ecg-exams")).toHaveCount(0);
  await expect(page.locator("#ecg-exams")).toHaveCount(1);
  await expect(page.locator("#dashboard-view-performance #ecg-exams")).toHaveCount(1);
  await expect(page.locator("#dashboard-view-performance #ecg-exams")).toBeHidden();
  await expect(page.locator('.quick-nav [href="#ecg-exams"]')).toBeHidden();
}

async function mockOverviewAndTrends(page: Page) {
  // Thursday keeps the calendar week and the rolling seven days distinct.
  const today = "2026-12-17";
  await page.clock.setFixedTime(new Date(today + "T22:00:00+01:00"));
  await mockDashboardApi(page);
  const shift = (date: string, n: number) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);

  const data = dashboardPayload(today).normalized;
  const plans = data.runnaSchedule.upcomingRuns.map((run, i) => ({
    ...run, id: "p" + i, revision: "r1", distanceStatus: "known", archived: false,
    link: { version: 0, state: "none", candidates: [], activityId: null },
  }));
  await page.route("**/api/analytics/overview-week?**", route => {
    const start = new URL(route.request().url()).searchParams.get("start")!;
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = shift(start, i);
      return { date, plans: plans.filter(p => p.date === date), activities: [], planCoverage: "complete",
        activityCoverage: date > today ? "future" : "complete" };
    });
    const planned = days.flatMap(d => d.plans);
    const plannedKm = planned.reduce((sum, p) => sum + p.distanceKm, 0);
    return route.fulfill({ json: { ok: true, today, start, end: days[6].date, days,
      totals: { plannedKm, planned: planned.length, completed: 0, actualKm: 0, remainingKm: plannedKm, seconds: 0, partial: false } } });
  });
  await page.route("**/api/analytics/training-log?**", route => {
    const date = new URL(route.request().url()).searchParams.get("day")!;
    const coverage = Object.fromEntries(Array.from({ length: 365 }, (_, i) => [shift(date, -i), true]));
    return route.fulfill({ json: { ok: true, date, activities: data.activities, coverage, history: [] } });
  });
  await page.route("**/api/dashboard?**", route => {
    const date = new URL(route.request().url()).searchParams.get("date")!;
    const p = dashboardPayload(date);
    const n = p.normalized;
    Object.assign(n.dailySummary, { date, bodyBatteryLatest: 70 });
    for (const point of n.recovery.bodyBatteryHistory.points) point.timestamp = Date.parse(date + "T" + point.time + ":00+01:00");
    Object.assign(n.recovery, { stressHistory: { date, points: [
      { time: "21:40", value: 18 }, { time: "21:45", value: 20 },
    ] } });
    n.runnaSchedule.referenceDate = today;
    n.runnaSchedule.plan7d = { runCount: 3, knownDistanceKm: 17, distanceCoverage: 3 };
    n.recoveryTrends = Array.from({ length: 35 }, (_, i) => ({
      date: shift(date, -i - 1), sleepSeconds: 25200, hrv: 66, restingHeartRate: 44, stress: 18, bodyBattery: 72,
    }));
    Object.assign(n, { overviewZones: { date, runs: 1, dayRuns: 1,
      zones: [0, 0, 20, 30, 50].map((seconds, i) => ({ zone: i+1, dayCovered: 1, covered: 1, daySeconds: seconds, seconds })) } });
    return route.fulfill({ json: p });
  });
}

async function openTrends(page: Page) {
  const trends = page.locator('.quick-nav [href="#training-trends"]');
  await expect(trends).toHaveAccessibleName(/Trendovi/);
  await expect(trends).toBeVisible();
  await trends.click();
  await expect(trends).toHaveAttribute("aria-current", "location");
  await expect(page.locator("#performance-trends-disclosure")).toHaveAttribute("open", "");
  await expect(page.locator("#performance-timeline-chart canvas")).toBeVisible();
}

test("renders Garmin and Runna overview without browser errors", async ({ page }) => {
  const browserErrors: string[] = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  await mockOverviewAndTrends(page);
  // Capture the responses requested by the app. V1 no longer renders the old detail panels.
  const dashboard = page.waitForResponse("**/api/dashboard?**");
  const temperature = page.waitForResponse("**/api/skin-temperature**");
  const profile = page.waitForResponse("**/api/garmin-profile**");
  await page.goto("/");
  const payload = await (await dashboard).json();
  expect(payload.sources.hydration).toMatchObject({ ok: true, count: 0 });
  const { sleepDebt, dailySummary, training, garminTraining } = payload.normalized;
  expect(sleepDebt).toMatchObject({ debtSeconds: 5400, average7dSeconds: 25200,
    sleepRegularity14d: { bedtimeSdMinutes: 18, wakeTimeSdMinutes: 22, bedtimeDays: 13, wakeTimeDays: 14, daysExpected: 14 } });
  expect(garminTraining.loadFocus).toBeNull();
  expect(dailySummary).toMatchObject({ activeCalories: 620, previousDayRestingCalories: 2111, totalCalories: 2664 });
  expect(dailySummary.activeCalories + dailySummary.previousDayRestingCalories).toBe(2731);
  expect(training.trainingBalance.current).toMatchObject({ durationCoverage: 4, activityCount: 4 });
  expect(training.heartRateZoneComparison28d).toMatchObject({
    recent: { coveredRuns: 9, runCount: 12 }, previous: { coveredRuns: 8, runCount: 11 },
  });

  await expect(page).toHaveTitle("Garmin Performance Studio");
  await expect(page.getByRole("tab", { name: "Pregled" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('#day-summary [data-health="sleep"]')).toContainText('6 h 30 min');
  await expect(page.locator('#day-runna')).toBeVisible();
  const summary = page.locator("#day-summary");
  await expect(summary.locator('[data-health="sleep"]')).toContainText("Ocjena 82 / 100");
  await expect(summary.locator('[data-health="sleep"]')).toContainText("30 min kraće");
  await expect(summary.locator('[data-health="bb"]')).toContainText("70/100");
  await expect(summary.locator('[data-health="hrv"]')).toContainText("64ms");
  await expect(summary.locator('[data-health="hrv"]')).toContainText("−2 ms od medijana");
  await expect(summary.locator('[data-health="rhr"]')).toContainText("43bpm");
  await expect(page.getByText("Ostale dnevne metrike", { exact: true })).toHaveCount(0);
  const metrics = summary.locator("[data-health]");
  await expect(metrics).toHaveCount(6);
  const geometry = await metrics.evaluateAll(nodes => nodes.map(node => ({top:node.getBoundingClientRect().top,bottom:node.getBoundingClientRect().bottom})));
  for(const g of geometry)expect(geometry.filter(x=>Math.abs(x.top-g.top)<1).every(x=>Math.abs(x.bottom-g.bottom)<=1)).toBe(true);
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toHaveCount(0);
  await summary.locator("#v1-write").click();
  await expect(dialog).toContainText("Bez odgovora");
  await page.keyboard.press("Escape");
  await summary.locator("#v13-about").click();
  await expect(dialog).toContainText("Medijan 7 h 0 min");
  await expect(dialog).toContainText("Medijan 66 ms");
  await expect(dialog).toContainText("Medijan 44 bpm");
  await expect(dialog).toContainText("28/28 dana");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Proširi sve" }).click();
  await expect(page.locator(".v1-section > .v1-body:visible")).toHaveCount(8);

  const runna = page.locator("#day-runna");
  await expect(runna).toContainText("Easy run · 5 km");
  await expect(runna).toContainText("Sutra · 07:00");
  await expect(runna.getByText(/Keep the pace comfortable/).filter({ visible: true }).first()).toBeVisible();
  await expect(runna).toContainText("relaxed aerobic consistency.");
  await expect(page.getByText("Recovery jog · 4 km", { exact: true })).toBeHidden();
  await runna.getByRole("button", { name: "Raspored", exact: true }).click();
  await expect(dialog).toContainText("Raspored treninga");
  const rows = dialog.locator("button").filter({ hasText: /km/ });
  await expect(rows).toHaveCount(4);
  for (const [i, title] of ["Easy run · 5 km", "Recovery jog · 4 km", "Tempo · 8 km", "Long run · 12 km"].entries()) {
    await expect(rows.nth(i)).toBeVisible();
    await expect(rows.nth(i)).toContainText(title);
  }
  await expect(dialog.locator('a[href="#performance-plan"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("#day-week")).toContainText("9 km");
  await page.locator("#day-week").getByText("Sljedećih 7 dana").click();
  await expect(page.locator("#day-week")).toContainText("17 km");

  const goals = page.locator("#day-movement");
  for (const [index, value, percent] of [[0, "8.500 / 10.000", "85%"], [2, "120 / 150 min", "80%"]] as const) {
    const goal = goals.locator('[data-goal="' + index + '"]');
    await expect(goal).toContainText(value);
    await goal.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(goals.locator("svg text")).toHaveText(percent);
  }
  await goals.locator("summary").click();
  await expect(goals.locator("summary")).toHaveText("Aktivna potrošnja · 620 kcal");
  await expect(goals).toContainText("Kalorije aktivnosti već mogu biti uključene");
  await expect(goals).not.toContainText("2.664");

  const skin = (await (await temperature).json()).data;
  expect(skin).toMatchObject({ currentDeviationC: 0.4, medianDeviationC: 0.2, nightsAvailable: 22,
    nightsExpected: 28, calibrationDays: 19 });
  expect(skin.history.filter((point: { deviationC: number | null }) => point.deviationC !== null)).toHaveLength(22);
  const measurements = page.locator("#day-measurements");
  await measurements.getByText("Oporavak", { exact: true }).click();
  for (const value of ["64 ms", "43 bpm", "70 / 100", "20 / 100", "+0,4 °C"]) {
    await expect(measurements).toContainText(value);
  }
  await measurements.getByText("Zone pulsa", { exact: true }).click();
  await expect(measurements).toContainText("1 min 40 s");
  await expect(measurements).toContainText("50 %");
  await measurements.getByText("7 dana", { exact: true }).click();
  await expect(measurements).toContainText("Udio je izračunat iz dostupnog vremena u zonama");
  const load = page.locator("#day-load");
  await expect(load).toContainText("Produktivan");
  await expect(load).toContainText("0,9");
  await expect(load).toContainText("18,6 km");
  await load.locator('a[href="#training-load"]').click();
  await showView(page, "Trening & Load");
  await page.locator('[data-part="ratios"]').click();
  await expect(page.locator("#garmin-acwr")).toHaveText("0,9 · Optimalno");
  await expect(page.locator("#garmin-training-status-note")).toContainText("0,9 · Optimalno");
  await expect(page.locator("#garmin-training-status-note")).not.toContainText("38%");
  await expect(page.locator("#training-load .load-priority-grid .panel-title h3")).toHaveText(["Training Status", "Opterećenje trčanja", "Running Tolerance"]);
  const performanceSectionOrder = await page.locator("#dashboard-view-performance .section").evaluateAll(nodes => nodes.map(node => node.id));
  expect(performanceSectionOrder).toEqual(expect.arrayContaining(["training-load", "garmin-performance-profile", "training-patterns", "performance-trends", "weekly-review", "plan-and-execution", "gear-overview", "activity-details"]));
  await page.locator('[data-part="volume"]').click();
  const volumeSwitch = page.locator("#training-load .volume-sport-switch");
  await expect(volumeSwitch.getByRole("button", { name: "Trčanje" })).toHaveAttribute("aria-pressed", "true");
  await expect(volumeSwitch.getByRole("button", { name: "Biciklizam" })).toBeVisible();
  await volumeSwitch.getByRole("button", { name: "Biciklizam" }).click();
  await expect(page.locator("#weekly-volume-title")).toHaveText("Tjedna udaljenost · Biciklizam");
  await expect(page.locator("#weekly-volume-distance")).toHaveText("12,5 km");
  await expect(page.locator("#weekly-volume-change")).toContainText("+2,5 km");
  await expect(page.locator("#weekly-volume-count")).toHaveText("1 aktivnost");
  await expect(page.locator("#weekly-volume-secondary")).toHaveText("20 min");
  await volumeSwitch.getByRole("button", { name: "Trčanje" }).click();
  await expect(page.locator("#weekly-volume-secondary")).toHaveText("6:11/km");
  await page.locator('.quick-nav [href="#gear-overview"]').click();
  expect((await (await profile).json()).data.bodyComposition.latest.weightKg).toBe(72.4);
  await expect(page.locator("#gear-active-list")).toContainText("Daily trainer");
  await expect(page.locator("#gear-active-list")).toContainText("Kiwi");
  await expect(page.locator("#gear-retired-details")).toContainText("Retired racer");
  await openTrends(page);
  await expect(page.locator("#race-predictions-grid")).toContainText("22:10");
  await expect(page.locator("#running-economy-root")).toHaveCount(1);
  await expect(page.locator("#garmin-performance-profile")).not.toContainText(/running economy/i);
  await expect(page.locator("#personal-records-grid")).toContainText("Najbrži 1 km");
  await openEcg(page);
  await expect(page.locator("#ecg-rhythm")).toHaveText("Sinusni ritam");
  await expect(page.locator("#ecg-waveform-chart canvas")).toBeVisible();
  await showView(page, "Laboratorij");
  await expectLabWithoutEcg(page);
  await showView(page, "Pregled");
  await summary.locator('[data-health="bb"]').click();
  await expect(dialog.locator('svg[width="100%"]')).toBeVisible();
  for (const text of ["06:15", "21:45", "Najniže", "34 /100", "Najviše", "70 /100", "Broj uzoraka", "3"]) {
    await expect(dialog).toContainText(text);
  }
  const prev = dialog.getByRole("button", { name: "Prethodno mjerenje" });
  await prev.click();
  await expect(dialog).toContainText("57 /100");
  await prev.click();
  await expect(dialog).toContainText("34 /100");
  await expect(prev).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.locator("#day-flow")).toContainText("Indoor Cycling");
  await expect(page.locator('#day-flow .fl-plot,.fl-switch,.fl-shortcuts')).toHaveCount(0);
  const stress = summary.locator('[data-health="stress"]');
  await expect(stress).toContainText("20");await stress.click();
  await expect(dialog.locator('.hx-top')).toContainText('20 /100');await expect(dialog.locator('.hx-plot')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await showView(page, "Trening & Load");
  await page.locator('.quick-nav [href="#performance-plan"]').click();
  await page.locator('[data-part="archive"]').click();
  await expect(page.locator("#planned30-count")).toHaveText("Nedostupno");
  await expect(page.locator("#matched30-count")).toHaveText("Nedostupno");
  await expect(page.locator("#match-rate")).toHaveText("Nedostupno");
  await expect(page.locator("#actual30-distance")).toHaveText("24 km");
  await openTrends(page);
  await page.locator('[data-part="weekly"]').click();
  await expect(page.locator("#weekly-run-summary")).toContainText("3 trčanja · 18,6 km");
  await expect(page.locator("#weekly-sleep-debt")).toHaveText("1 h 30 min");
  await expect(page.locator("#weekly-rpe-average")).toHaveText("6 / 10");
  await expect(page.locator("#weekly-events")).toContainText("Sauna");
  await expect(page.locator("#weekly-next-run-title")).toHaveText("Easy run · 5 km");
  await expect(page.locator("#weekly-guidance")).toContainText("Prosjek sna je ispod postavljenog cilja");
  await expect(page.locator("#weekly-review")).toContainText("Sljedeći Runna trening");
  await page.locator('.quick-nav [href="#performance-plan"]').click();
  await page.locator('[data-part="archive"]').click();
  await expect(page.locator("#plan30-coverage-note")).toContainText("12/30 dana");
  const archivedWeek = page.locator("#plan-actual-weeks tr").first().locator("td");
  await expect(archivedWeek.nth(1)).toHaveText("Nije u arhivi");
  await expect(archivedWeek.nth(2)).toHaveText("—");
  await expect(archivedWeek.nth(3)).toContainText("Nije usporedivo");
  await page.locator('[data-part="calendar"]').click();
  await expect(page.locator("#training-calendar .calendar-week")).toHaveCount(13);
  await expect(page.locator("#pattern-distance-28")).toHaveText("70 km");
  await expect(page.locator("#run-monotony")).toHaveText("1,2");
  await page.locator('.quick-nav [href="#training-trends"]').click();
  await page.locator('[data-part="progress"]').click();
  await expect(page.locator("#run-trend-distance")).toHaveText("22,5 km");
  await expect(page.locator("#run-trend-pace")).toHaveText("6:05/km");
  await expect(page.locator("#load-ratio-28")).toHaveText("1,5");
  await expect(page.locator("#performance-timeline-chart canvas")).toBeVisible();
  await expect(page.locator("#performance-timeline-chart")).toHaveAttribute("role", "img");
  await expect(page.locator("#performance-timeline-chart")).toHaveAttribute("aria-label", /trenažno opterećenje/);
  await page.locator("#performance-timeline").getByRole("button", { name: "Kilometraža", exact: true }).click();
  await expect(page.locator("#performance-timeline-chart")).toHaveAttribute("aria-label", /tjedna kilometraža/);
  await page.locator("#performance-timeline").getByRole("button", { name: "Tempo", exact: true }).click();
  await expect(page.locator("#performance-timeline-chart")).toHaveAttribute("aria-label", /prosječni tempo/);
  await page.locator("#performance-timeline").getByRole("button", { name: "Opterećenje", exact: true }).click();
  await expect(page.locator("#performance-timeline-chart canvas")).toBeVisible();
  await showView(page, "Pregled");
  for (const [key, median] of [["sleep", "7 h 0 min"], ["hrv", "66 ms"], ["rhr", "44 bpm"]]) {
    const signal = summary.locator('[data-health="' + key + '"]');
    await signal.click();
    await expect(dialog).toContainText("Osobni medijan");
    await expect(dialog).toContainText(median);
    await expect(dialog).toContainText("28 od prethodnih 28 dana");
    await dialog.getByText("7 dana", { exact: true }).click();
    await expect(dialog.locator('svg[width="100%"]')).toBeVisible();
    await expect(dialog).toContainText("7 / 7");
    await page.keyboard.press("Escape");
    await expect(signal).toBeFocused();
  }
  expect(browserErrors).toEqual([]);
});

test("refreshes the selected date and labels Runna data as current", async ({ page }) => {
  const { dashboardDates } = await mockDashboardApi(page);
  await page.goto("/");
  await openOverviewDetails(page,'training-plan');
  const calendar = page.locator("#schedule #schedule-context");
  await expect(calendar).toHaveText(/Runna · aktualni raspored · Od \d/);
  const currentLabel = await calendar.innerText();

  await page.locator("#date").fill("2026-10-30");
  await expect(page.locator("#activity-calories-context")).toContainText("Mirovanje1.980 kcalUkupno za dan2.600 kcal");
  await expect(page.locator("#calories-label")).toHaveText("Aktivne / ukupno kcal");
  await expect(calendar).toHaveText(currentLabel);
  expect(dashboardDates).toContain("2026-10-30");
});

test("opens a chart data table with event context and exports the visible range to CSV", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/");
  await showView(page, "Pregled");
  await openDisclosure(page, "overview-details");
  await openDisclosure(page, "sleep-disclosure");
  await page.locator("#sleep-chart").scrollIntoViewIfNeeded();
  const inspector = page.locator('details.chart-data-inspector[data-chart-inspector-for="sleep-chart"]');
  await expect(inspector.locator("summary")).toHaveText("San · 2 zapisa");
  await inspector.locator("summary").click();
  await expect(inspector.locator("tbody tr")).toHaveCount(2);
  await expect(inspector.locator("tbody tr").filter({ hasText: "2026-10-30" })).toContainText("Kasna sauna");

  const downloadPromise = page.waitForEvent("download");
  await inspector.getByRole("button", { name: "Preuzmi CSV" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("sleep-chart.csv");
});

test("shows hover details only on the chart under the pointer", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/");
  await showView(page, "Pregled");
  await openDisclosure(page, "overview-details");
  await openDisclosure(page, "sleep-disclosure");
  await page.locator("#sleep-recovery").getByRole("tab", { name: "Oporavak" }).click();

  const visibleTips = page.locator(".dashboard-chart-tooltip:visible");
  for (const id of ["recovery-hrv-chart", "recovery-rhr-chart"]) {
    const chart = page.locator(`#${id}`);
    await chart.scrollIntoViewIfNeeded();
    await chart.locator("canvas").first().hover({ position: { x: 90, y: 65 } });
    await expect(chart.locator(".dashboard-chart-tooltip")).toBeVisible();
    await expect(visibleTips).toHaveCount(1);
  }
  await page.mouse.move(0, 0);
  await expect(visibleTips).toHaveCount(0);
});

test("navigates chart dates with the keyboard and opens the selected day", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/");
  await showView(page, "Pregled");
  await openDisclosure(page, "overview-details");
  await openDisclosure(page, "sleep-disclosure");

  const chart = page.locator("#sleep-chart");
  await expect(chart).toHaveAttribute("tabindex", "0");
  await chart.focus();
  await expect(chart.locator("canvas").first()).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(chart).toHaveAttribute("aria-label", /Odabrano:.*30\. listopada 2026/);
  await page.keyboard.press("Enter");
  await expect(page.locator("#date")).toHaveValue("2026-10-30");
});

test("compares the morning after tagged events with days that have no event log", async ({ page }) => {
  await mockDashboardApi(page, { eventPatternFixture: true });
  await page.goto("/");
  await showView(page, "Pregled");
  await openDisclosure(page, "overview-details");
  await openDisclosure(page, "journal-sources-disclosure");

  const patterns = page.locator("#life-event-pattern-results");
  await expect(patterns).toContainText("Sauna");
  await expect(patterns).toContainText("3 označena dana");
  await expect(patterns).toContainText("7 h 00 min · 6 h 30 min bez zapisa");
  await expect(patterns).toContainText("+30 min");
  await expect(patterns).toContainText("70 ms · 60 ms bez zapisa");
  await expect(page.locator(".life-event-patterns .panel-sub")).toContainText("ne dokazuje uzrok");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(patterns.locator(".life-event-pattern-card")).toBeVisible();
});

test("shows a covered 28-day personal report against the preceding 28 days", async ({ page }) => {
  await mockDashboardApi(page, { eventPatternFixture: true });
  await page.goto("/");
  await showView(page, "Trening & Load");

  await showView(page, "Pregled");
  await openDisclosure(page, "overview-details");
  await openDisclosure(page, "advanced-analytics-disclosure");
  const report = page.locator("#monthly-review-grid");
  await expect(page.locator("#monthly-review-range")).toContainText("Prethodno");
  await expect(page.locator("#monthly-review-range")).toContainText("zadnje");
  await expect(report).toContainText("6 h 33 min");
  await expect(report).toContainText("6 h 30 min");
  await expect(report).toContainText("28/28 dana");
  const cyclingCard = report.locator('[data-sport="cycling"]');
  await expect(cyclingCard).toContainText("Biciklizam");
  await expect(cyclingCard).toContainText("35 km");
  await expect(cyclingCard).toContainText("18 km");
  const saunaCard = report.locator('[data-sport="sauna"]');
  await expect(saunaCard).toContainText("Sauna");
  await expect(saunaCard).toContainText("2 aktivnosti");
  await expect(saunaCard).not.toContainText("km");
  await expect(report.locator('[data-sport="running"]')).toContainText("18,6 km");
  await expect(page.locator("#monthly-review-highlights")).toContainText("opis povijesti");
});

test("shows Garmin VO₂ max with its sparse ninety-day history", async ({ page }) => {
  await mockDashboardApi(page);
  await page.route("**/api/dashboard?**", route => {
    const day = new URL(route.request().url()).searchParams.get("date")!;
    const payload = dashboardPayload(day);
    const vo2 = payload.normalized.garminTraining.vo2Max;
    // Keep both endpoints and one intermediate estimate. The last estimate predates the dashboard day.
    vo2.history = vo2.history.filter(point => point.date !== vo2.startDate);
    vo2.startDate = vo2.windowStart;
    const yesterday = new Date(day + "T00:00:00Z");
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    vo2.date = yesterday.toISOString().slice(0, 10);
    vo2.endDate = vo2.date;
    vo2.history[vo2.history.length - 1].date = vo2.date;
    return route.fulfill({ json: payload });
  });
  await page.goto("/#training-load");
  await expect(page.locator("#garmin-training-status")).toHaveText("Produktivan");
  await page.locator('[data-part="fitness"]').click();
  const day = await page.locator("#date").inputValue();
  const estimate = new Date(day + "T12:00:00");
  estimate.setDate(estimate.getDate() - 1);
  const format = new Intl.DateTimeFormat("hr-HR", { weekday: "short", day: "2-digit", month: "2-digit" });
  await expect(page.locator("#garmin-vo2max-value")).toHaveText("59,6");
  await expect(page.locator("#garmin-vo2max-date")).toHaveText(format.format(estimate));
  const link = page.getByRole("link", { name: "Detalji VO₂ Max", exact: true });
  await expect(link).toHaveAttribute("href", "#vo2-max");
  await link.click();
  await expect(page).toHaveURL(/#vo2-max$/);
  const root = page.locator("#vo2-max #vo2-max-panel[open] #vo2-max-root");
  await expect(root.locator(".vo-value")).toContainText("59,6");
  await expect(root.locator(".vo-change")).toContainText("+3,8");
  await expect(root).toContainText("3/90 dana s procjenom");
  await expect(page.locator("#garmin-vo2max-chart")).toHaveCount(0);
  await expect(root.locator(".vo-plot svg.vo-data")).toBeVisible();
  const slider = root.getByRole("slider", { name: "Odaberi dan na grafu" });
  await slider.press("End");
  await expect(slider).toHaveAttribute("aria-valuetext", /bez zapisa/);
  await expect(root.locator(".vo-selector strong")).toHaveText("Bez zapisa");
  await slider.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuetext", /59,6 ml\/kg\/min/);
  await expect(page.locator("#date")).toHaveValue(day);
});

test("counts four VO₂ Max estimates from history despite three declared days", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/#vo2-max");
  const root = page.locator("#vo2-max-root");
  await expect(root.locator(".vo-value")).toContainText("59,6");
  await expect(root.locator(".vo-change")).toContainText("+3,8");
  await expect(root).toContainText("4/90 dana s procjenom");
});

test("correlates two metrics only on shared dates and exposes the paired records", async ({ page }) => {
  await mockDashboardApi(page, { eventPatternFixture: true });
  await page.goto("/");
  await showView(page, "Pregled");
  await openDisclosure(page, "overview-details");
  await openDisclosure(page, "advanced-analytics-disclosure");

  await expect(page.locator("#correlation-x")).toHaveValue("sleepHours");
  await expect(page.locator("#correlation-y")).toHaveValue("hrv");
  await expect(page.locator("#correlation-pair-count")).toHaveText("56");
  await page.locator("#correlation-x").selectOption("sleepHours");
  await page.locator("#correlation-y").selectOption("hrv");
  await expect(page.locator("#correlation-chart canvas")).toBeVisible();
  await expect(page.locator("#correlation-pair-count")).toHaveText("56");
  await expect(page.locator("#correlation-coefficient")).toHaveText(/^\+1/);
  await expect(page.locator("#correlation-note")).toContainText("opisna");
  const inspector = page.locator('details.chart-data-inspector[data-chart-inspector-for="correlation-chart"]');
  await expect(inspector.locator("summary")).toContainText("56 zapisa");
  await inspector.locator("summary").click();
  await expect(inspector.locator("tbody tr")).toHaveCount(56);
  await page.locator("#correlation-y").selectOption("restingHeartRate");
  await expect(page.locator("#correlation-chart canvas")).toBeVisible();
  await expect(page.locator("#correlation-pair-count")).toHaveText("56");
  await page.locator("#correlation-lab").screenshot({ path: "tmp/phase-4-correlation-desktop.png" });
});

test("selects an ECG reading and loads that reading's own signal", async ({ page }) => {
  const { ecgDetailRequests } = await mockDashboardApi(page);
  await page.goto("/");
  await openEcg(page);

  const readings = page.locator("#ecg-readings .ecg-reading-row");
  await expect(readings).toHaveCount(2);
  await expect(readings.nth(0)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#ecg-heart-rate")).toHaveText("58 bpm");

  await expect(page.locator("#ecg-rhythm")).toHaveText("Sinusni ritam");
  await expect(page.locator("#ecg-hrv")).toHaveText("203 ms");
  await expect(page.locator("#ecg-waveform-chart canvas")).toBeVisible();
  await readings.nth(1).click();
  await expect(page.locator("#ecg-rhythm")).toHaveText("Neodređen zapis");
  await expect(page.locator("#ecg-date")).toContainText("10. 10.");
  await expect(page.locator("#ecg-heart-rate")).toHaveText("60 bpm");
  await expect(page.locator("#ecg-hrv")).toHaveText("190 ms");
  await expect(readings.nth(0)).toHaveAttribute("aria-pressed", "false");
  await expect(readings.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#ecg-waveform-chart canvas")).toBeVisible();
  expect(ecgDetailRequests).toEqual(["ecg-0"]);

  await showView(page, "Laboratorij");
  await expectLabWithoutEcg(page);
  await page.goBack();
  await expect(page).toHaveURL(/#ecg-exams$/);
  await expect(readings.nth(1)).toHaveAttribute("aria-pressed", "true");
  await readings.first().click();
  await expect(page.locator("#ecg-heart-rate")).toHaveText("58 bpm");
  await expect(page.locator("#ecg-waveform-chart canvas")).toBeVisible();
  expect(ecgDetailRequests).toEqual(["ecg-0"]);
});

test("saves the subjective check-in through the JSON API", async ({ page }) => {
  const { journalWrites } = await mockDashboardApi(page);
  await page.goto("/");
  await showView(page, "Pregled");
  await openDisclosure(page, "overview-details");
  await openDisclosure(page, "journal-sources-disclosure");
  await page.locator("#journal-rpe").fill("6");
  await page.locator("#journal-fatigue").fill("4");
  await page.locator("#journal-soreness").fill("3");
  await page.locator("#journal-mood").selectOption("4");
  await page.locator("#journal-notes").fill("Smoke test only");
  await page.locator("#journal-save").click();

  await expect(page.locator("#journal-status")).toContainText("Spremljeno lokalno");
  expect(journalWrites).toHaveLength(1);
  expect(journalWrites[0]).toMatchObject({
    date: await page.locator("#date").inputValue(),
    rpe: 6,
    fatigue: 4,
    soreness: 3,
    mood: 4,
    notes: "Smoke test only",
  });
});

test("keeps sleep and HRV explanations readable across viewport sizes", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/");
  await openOverviewDetails(page,'daily-signals');
  for (const width of [390, 836, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const selector of ["#today-sleep-context", "#today-sleep-baseline", "#today-hrv-context"]) {
      const context = page.locator(selector);
      await expect(context).toBeVisible();
      const size = await context.evaluate(node => parseFloat(getComputedStyle(node).fontSize));
      expect(size).toBeGreaterThanOrEqual(14);
    }
    await expect(page.locator(".hero")).not.toContainText("read-only");
    await expectActiveViewCentered(page);
  }
});

test("keeps the mobile layout within the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockDashboardApi(page);
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "Pregled" })).toHaveAttribute("aria-selected", "true");
  await expectActiveViewCentered(page);
  await page.screenshot({ path: "tmp/phase-2-overview-mobile.png", fullPage: true });
  await showView(page, "Trening & Load");
  await expectActiveViewCentered(page);
  await expect(page.locator("#performance-trends")).toBeHidden();
  await expect(page.locator("#training-patterns")).toBeVisible();
  await openDisclosure(page, "gear-activity-disclosure");
  await openDisclosure(page, "performance-trends-disclosure");
  await page.locator('.activity-select[data-activity-id="1001"]').click();
  await expect(page.locator("#activity-hr-chart canvas")).toBeVisible();
  await page.locator("#performance-timeline").screenshot({ path: "tmp/phase-3-timeline-card.png" });
  await page.locator("#activity-visualization").screenshot({ path: "tmp/phase-3-activity-trace-card.png" });
  await page.screenshot({ path: "tmp/phase-3-performance-mobile.png", fullPage: true });
  await showView(page, "Pregled");
  await openDisclosure(page, "overview-details");
  await expectActiveViewCentered(page);
  await openDisclosure(page, "advanced-analytics-disclosure");
  await openDisclosure(page, "journal-sources-disclosure");
  await expect(page.locator("#journal-form")).toBeVisible();
  await page.locator("#correlation-lab").screenshot({ path: "tmp/phase-4-correlation-mobile.png" });
  await page.locator("#lab-deep-dive").screenshot({ path: "tmp/phase-4-lab-tables-mobile.png" });

  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport + 1);
});

test("quick navigation jumps to a section without covering its heading", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockDashboardApi(page);
  await page.goto("/");
  await showView(page, "Trening & Load");
  await page.getByRole("navigation", { name: "Brza navigacija po dashboardu" }).getByRole("link", { name: "Oprema" }).click();
  const gearLink = page.getByRole("navigation", { name: "Brza navigacija po dashboardu" }).getByRole("link", { name: "Oprema" });
  await expect(gearLink).toHaveAttribute("aria-current", "location");
  await expect(page).toHaveURL(/#gear-overview$/);
  const heading = page.getByRole("heading", { name: "Oprema i istrošenost" });
  await expect.poll(() => heading.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return rect.top >= 0 && rect.top < 150 && el.contains(hit);
  })).toBe(true);
});

for (const width of [390, 1440]) {
  test("overview subtabs follow the whole page in both directions at " + width, async ({ page }) => {
    await mockDashboardApi(page);
    await page.setViewportSize({width, height: 900});
    await page.goto("/");
    await expect(page.locator("#today-hrv")).toHaveText("64 ms");
    const nav = page.locator('.quick-nav-links a[data-dashboard-view="overview"]');
    const order = ["Pregled", "Trening", "Tjedan", "Tijek", "Detalji"];
    await expect(nav).toHaveText(order);
    const root = page.locator("#app-content");
    await page.mouse.move(100, 200);
    await page.mouse.wheel(0, 1);
    for (const reverse of [false, true]) {
      const visited = await root.evaluate(async (el, backwards) => {
        const last = el.scrollHeight - el.clientHeight;
        const steps = Math.ceil(last / 75);
        const labels: string[] = [];
        for (let i = 0; i <= steps; i++) {
          const y = Math.min(last, i * 75);
          el.scrollTo({top: backwards ? last - y : y, behavior: "instant"});
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const label = document.querySelector('.quick-nav-links a[aria-current="location"]')?.textContent ?? "";
          if (labels.at(-1) !== label) labels.push(label);
        }
        return labels;
      }, reverse);
      expect(visited).toEqual(reverse ? [...order].reverse() : order);
    }
  });
}

test("shows daily activity from quick navigation and resolves the former daily summary link to daily signals", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/");
  await page.locator('.quick-nav .v1-all').click();
  await page.locator('.v1-more').getByRole('button',{name:'Aktivnost i ciljevi'}).click();
  await expect(page.locator('#day-movement [data-goal="0"]')).toBeInViewport();
  // Saved links to the previous goal card and signals still resolve and expand their details.
  await page.goto("/#activity-goals");
  await expect(page).toHaveURL(/#activity-goals$/);
  await expect(page.locator("#activity-goals .layout-3")).toBeVisible();
  await page.goto("/#daily-summary");
  await expect(page.getByRole("tab", { name: "Pregled" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#daily-signals")).toBeInViewport();
});

test("keeps main dashboard tabs synchronized with browser history", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/");

  await page.getByRole("tab", { name: "Trening & Load" }).click();
  await expect(page).toHaveURL(/#view-performance$/);
  await page.getByRole("tab", { name: "Laboratorij" }).click();
  await expect(page).toHaveURL(/#view-lab$/);

  await page.goBack();
  await expect(page.getByRole("tab", { name: "Trening & Load" })).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/#view-performance$/);
  await page.goBack();
  await expect(page.getByRole("tab", { name: "Pregled" })).toHaveAttribute("aria-selected", "true");
  await page.goForward();
  await expect(page.getByRole("tab", { name: "Trening & Load" })).toHaveAttribute("aria-selected", "true");
});

test("switches the sleep and recovery subtabs accessibly and resizes their charts", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockDashboardApi(page);
  await page.goto("/");
  await showView(page, "Pregled");
  await openDisclosure(page, "overview-details");
  await openDisclosure(page, "sleep-disclosure");
  await expectActiveViewCentered(page);

  const tabs = page.locator("#sleep-recovery [role=tablist]");
  const sleep = tabs.getByRole("tab", { name: "San" });
  const recovery = tabs.getByRole("tab", { name: "Oporavak" });
  const stress = tabs.getByRole("tab", { name: "Stres" });
  const baseline = tabs.getByRole("tab", { name: "Osobna baza" });
  await expect(sleep).toHaveAttribute("aria-selected", "true");
  await page.locator("#sleep-chart").scrollIntoViewIfNeeded();
  await expect(page.locator("#sleep-chart canvas")).toBeVisible();
  await expect(page.locator("#body-battery-day-chart canvas")).toBeHidden();

  await sleep.focus();
  await page.keyboard.press("ArrowRight");
  await expect(recovery).toHaveAttribute("aria-selected", "true");
  await expectActiveViewCentered(page);
  await page.locator("#body-battery-day-chart").scrollIntoViewIfNeeded();
  await expect(page.locator("#body-battery-day-chart canvas")).toBeVisible();
  await page.locator("#recovery-sleep-chart").scrollIntoViewIfNeeded();
  await expect(page.locator("#recovery-chart canvas").first()).toBeVisible();
  await stress.click();
  await expect(page.locator("#stress-trend-chart canvas")).toBeVisible();
  await expectActiveViewCentered(page);
  await baseline.click();
  await expect(baseline).toHaveAttribute("aria-selected", "true");
  await expectActiveViewCentered(page);
  await expect(page.locator("#baseline-hrv")).toBeVisible();
});

test("lands on the final equipment section without opening activity details on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockDashboardApi(page);
  await page.goto("/#gear-overview");

  await expect(page.getByRole("tab", { name: "Trening & Load" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#gear-activity-disclosure")).not.toHaveAttribute("open", "");
  await expect(page.locator('.quick-nav-links a[href="#gear-overview"]')).toHaveAttribute("aria-current", "location");
  await expect(page.locator('#gear-overview h2')).toBeInViewport();
  await expect.poll(()=>page.locator('#app-content').evaluate(root=>{
    const top=document.getElementById('gear-overview')!.getBoundingClientRect().top;
    return top>=0 && (top<32 || root.scrollHeight-root.clientHeight-root.scrollTop<2);
  })).toBe(true);
});

test("switches dashboard views accessibly and resizes charts when a view opens", async ({ page }) => {
  await mockOverviewAndTrends(page);
  await page.route("**/api/skin-temperature**", route => {
    const date = new URL(route.request().url()).searchParams.get("date");
    return route.fulfill({json:{ok:true,data:{date,periodStart:date,periodEnd:date,
      history:[{date,deviationC:0}],currentDeviationC:0,medianDeviationC:0,nightsAvailable:1,nightsExpected:28}}});
  });
  await page.goto("/");

  const overviewTab = page.getByRole("tab", { name: "Pregled" });
  const performanceTab = page.getByRole("tab", { name: "Trening & Load" });
  const labTab = page.getByRole("tab", { name: "Laboratorij" });
  await expect(overviewTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#day-measurements-panel")).toBeHidden();

  await overviewTab.focus();
  await page.keyboard.press("ArrowRight");
  await expect(performanceTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#training-load")).toBeVisible();
  await expect(page.locator("#performance-trends-disclosure")).toBeHidden();
  await expect(page.locator("#performance-trends-disclosure")).not.toHaveAttribute("open", "");
  await expect(page.locator("#performance-timeline-chart canvas")).toBeHidden();
  await openTrends(page);
  const chart = page.locator("#performance-timeline-chart canvas");
  const initial = await chart.evaluate(node => node.clientWidth);
  expect(initial).toBeGreaterThan(0);
  await page.setViewportSize({ width: 1120, height: 800 });
  await expect.poll(() => chart.evaluate(node => node.clientWidth)).toBeLessThan(initial);
  await expect(chart).toBeVisible();

  await performanceTab.focus();
  await page.keyboard.press("End");
  await expect(labTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#day-measurements-panel")).toBeHidden();
  await expectLabWithoutEcg(page);
  await overviewTab.click();
  const measurements = page.locator("#day-measurements");
  const fold = measurements.locator(".v1-fold");
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#day-flow-panel")).toBeHidden();
  await expect(page.locator("#day-movement-panel")).toBeHidden();
  await fold.press("Enter");
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#day-measurements-panel")).toBeVisible();
  await measurements.getByText("Oporavak", { exact: true }).click();
  await expect(measurements.getByText("0 °C", { exact: true })).toBeVisible();
  await expect(measurements).not.toContainText(/koraci|82\/100/);
  await measurements.getByText("San", { exact: true }).click();
  await measurements.getByText("Trend sna").click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toContainText("6 h 30 min");
  await expect(dialog).toContainText("Osobni medijan");
  await expect(dialog.locator('svg[width="100%"]')).toBeVisible();
  await dialog.getByText("7 dana", { exact: true }).click();
  await expect(dialog).toContainText("7 / 7");
  await expect(overviewTab).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(measurements.getByText("Trend sna")).toBeFocused();
  await expect(page.locator("#date")).toHaveValue("2026-12-17");
});

test("respects reduced-motion preferences for view animations and scrolling", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const calls: string[] = [];
    (window as Window & { dashboardScrollBehaviors?: string[] }).dashboardScrollBehaviors = calls;
    const original = Element.prototype.scrollTo;
    Element.prototype.scrollTo = (function(this: Element, options: ScrollToOptions | number, y?: number) {
      if(this.id==="app-content") calls.push(typeof options === "object" && options.behavior ? options.behavior : "auto");
      Reflect.apply(original,this,typeof options === "number" ? [options,y ?? 0] : [options]);
    }) as typeof Element.prototype.scrollTo;
  });
  await mockDashboardApi(page);
  await page.goto("/");

  await page.getByRole("tab", { name: "Trening & Load" }).click();
  await expect.poll(() => page.evaluate(() => (window as Window & { dashboardScrollBehaviors?: string[] }).dashboardScrollBehaviors?.at(-1))).toMatch(/auto|instant/);
  await expect.poll(() => page.locator("#dashboard-view-performance").evaluate((view) => getComputedStyle(view).animationName)).toBe("none");
});

test("serves an installable PWA manifest and correctly sized icons", async ({ request }) => {
  const manifestResponse = await request.get("/manifest.webmanifest");
  expect(manifestResponse.ok()).toBeTruthy();
  expect(manifestResponse.headers()["content-type"]).toContain("application/manifest+json");
  const manifest = await manifestResponse.json();
  expect(manifest.display).toBe("standalone");
  expect(manifest.start_url).toBe("/");
  expect(manifest.id).toBe("/");
  expect(manifest.icons.map((icon: { purpose: string }) => icon.purpose)).toEqual(["any", "any", "maskable"]);
  expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual(["192x192", "512x512", "512x512"]);

  for (const { src: source, sizes } of manifest.icons) {
    const size = Number(sizes.split("x")[0]);
    expect(new URL(source, "http://localhost").searchParams.get("v")).toBeTruthy();
    const iconResponse = await request.get(source);
    expect(iconResponse.ok()).toBeTruthy();
    const png = await iconResponse.body();
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(png.readUInt32BE(16)).toBe(size);
    expect(png.readUInt32BE(20)).toBe(size);
  }

  const workerResponse = await request.get("/service-worker.js");
  expect(workerResponse.ok()).toBeTruthy();
  expect(workerResponse.headers()["service-worker-allowed"]).toBe("/");
  expect((await request.get("/.env")).status()).toBe(404);
});

test("FastAPI exposes a documented contract and rejects invalid journal data before storage", async ({ request }) => {
  const health = await request.get("/api/health");
  expect(health.ok()).toBeTruthy();
  expect(await health.json()).toMatchObject({ ok: expect.any(Boolean), baseUrlConfigured: expect.any(Boolean) });

  const openapi = await request.get("/api/openapi.json");
  expect(openapi.ok()).toBeTruthy();
  const schema = await openapi.json();
  expect(schema.paths["/api/dashboard"]).toBeDefined();
  expect(schema.paths["/api/skin-temperature"]).toBeDefined();
  expect(schema.paths["/api/garmin-profile"]).toBeDefined();
  expect(schema.paths["/api/ecg/{ecg_id}"]).toBeDefined();
  expect(schema.paths["/api/journal"].post).toBeDefined();
  expect(schema.paths["/api/journal/events"].post).toBeDefined();
  expect(schema.paths["/api/activities/{activity_id}/rpe"].post).toBeDefined();

  const invalidDate = await request.get("/api/dashboard?date=not-a-date");
  expect(invalidDate.status()).toBe(400);
  expect(await invalidDate.json()).toMatchObject({ ok: false, error: "Datum mora biti u formatu YYYY-MM-DD" });

  const invalidEcgId = await request.get("/api/ecg/invalid.id");
  expect(invalidEcgId.status()).toBe(400);

  const invalidJournal = await request.post("/api/journal", {
    data: { date: "2026-10-31", rpe: 11, fatigue: null, soreness: null, mood: null, notes: "" },
  });
  expect(invalidJournal.status()).toBe(422);
  expect(await invalidJournal.json()).toMatchObject({ ok: false, error: "Podaci zahtjeva nisu valjani." });

  const invalidEvent = await request.post("/api/journal/events", {
    data: { date: "2026-10-31", time: "25:00", category: "sauna", impact: 3, note: "" },
  });
  expect(invalidEvent.status()).toBe(422);
});

test("refreshes a stale installed manifest and retains the current offline copy", async ({ page, context, browserName }) => {
  await mockDashboardApi(page);
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await page.evaluate(async () => {
    const names = await caches.keys();
    const cache = await caches.open(names.find(name => name.startsWith("garmin-performance-shell-"))!);
    await cache.put("/manifest.webmanifest", new Response(JSON.stringify({icons:[{src:"/icons/old.png"}]})));
  });

  async function iconSource() {
    return page.evaluate(async () => (await (await fetch("/manifest.webmanifest")).json()).icons[0].src);
  }

  await expect.poll(iconSource).toMatch(/icon-192\.png\?v=/);
  const cached = await page.evaluate(async () => (await (await caches.match("/manifest.webmanifest"))!.json()).icons[0].src);
  expect(cached).toBe(await iconSource());
  if (browserName === "chromium") {
    await context.setOffline(true);
    try {
      expect(await iconSource()).toBe(cached);
    } finally {
      await context.setOffline(false);
    }
  }
});

test("keeps the app shell available offline without caching Garmin or journal data", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/");
  await expect(page.locator("#today-energy")).toHaveText("70");
  const workerRegistration = await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) return { supported: false };
    const registration = await navigator.serviceWorker.getRegistration();
    return {
      supported: true,
      secure: window.isSecureContext,
      hasRegistration: Boolean(registration),
      state: registration?.installing?.state || registration?.waiting?.state || registration?.active?.state || null,
    };
  });
  expect(workerRegistration).toMatchObject({ supported: true, secure: true, hasRegistration: true });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 5000 });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

  const apiCacheEntries = await page.evaluate(async () => {
    const cacheNames = await caches.keys();
    const entries = await Promise.all(cacheNames.map(async (name) => {
      const cache = await caches.open(name);
      return (await cache.keys()).map((request) => new URL(request.url).pathname);
    }));
    return entries.flat().filter((pathname) => pathname.startsWith("/api/"));
  });
  expect(apiCacheEntries).toEqual([]);

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.locator('#connectivity-root [role="status"]')).toBeVisible();
  await expect(page.locator("#api-status")).toHaveText("Izvan mreže");
  await expect(page).toHaveTitle("Garmin Performance Studio");

  const offlineCacheEntries = await page.evaluate(async () => {
    const names = await caches.keys();
    const entries = await Promise.all(names.map(async (name) => (await (await caches.open(name)).keys()).map((request) => new URL(request.url).pathname)));
    return entries.flat().filter((pathname) => pathname.startsWith("/api/"));
  });
  expect(offlineCacheEntries).toEqual([]);
  await page.context().setOffline(false);
});


test("distinguishes missing Runna history from future workouts awaiting execution", async ({ page }) => {
  const { dashboardDates } = await mockDashboardApi(page);
  await page.goto("/");
  await showView(page, "Trening & Load");
  await page.locator("#date").fill("2026-11-01");
  await expect.poll(() => dashboardDates).toContain("2026-11-01");

  await openDisclosure(page, "weekly-plan-disclosure");
  await expect(page.locator("#plan-archive-note")).toContainText("12/30 dana");
  await expect(page.locator("#planned30-count")).toHaveText("Nedostupno");
  await expect(page.locator("#matched30-count")).toHaveText("Nedostupno");
  await expect(page.locator("#plan30-coverage-note")).toContainText("Runna arhiva pokriva 12/30 dana");

  const rows = page.locator("#plan-actual-weeks tr");
  const historical = rows.filter({ hasText: "pon, 12. 10." });
  await expect(historical.locator("td").nth(1)).toHaveText("Nije u arhivi");
  await expect(historical.locator("td").nth(3)).toContainText("Nije usporedivo");

  const future = rows.filter({ hasText: "pon, 02. 11." });
  await expect(future.locator("td").nth(3)).toHaveText("Nadolazi · 7 planirano");
  await expect(future.locator("td").nth(4)).toHaveText("Još nije dospjelo");
  await expect(future.locator("td").nth(3)).not.toContainText("0/7");
});

test("explains recorded heart-rate coverage in the 28-day running comparison", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/");
  await showView(page, "Pregled");
  await openDisclosure(page, "overview-details");
  await openDisclosure(page, "advanced-analytics-disclosure");

  const row = page.locator("#performance-dynamics tr").filter({ hasText: "Prosječni puls" });
  await expect(row.locator("td").nth(1)).toContainText("149 bpm");
  await expect(row.locator("td").nth(2)).toContainText("Nema zapisa pulsa · 0/11 trčanja");
  await expect(page.locator("#performance-current-range-count")).toContainText("12");
  await expect(page.locator("#performance-previous-range-count")).toContainText("11");
  await expect(page.locator("#performance-dynamics-note")).toContainText("ponderiran trajanjem");
});

test("selects each recent activity and shows type-appropriate details", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/");
  await showView(page, "Trening & Load");
  await openDisclosure(page, "gear-activity-disclosure");

  const activities = page.locator("#activity-list .activity-select");
  await expect(activities).toHaveCount(12);
  await expect(page.locator("#activity-name")).toHaveText("Sauna");
  await expect(page.locator("#activity-grid")).toContainText("126 bpm");
  await expect(page.locator("#activity-grid")).toContainText("149 bpm");
  await expect(page.locator("#activity-hr-chart canvas")).toBeVisible();
  await expect(page.locator("#activity-grid")).not.toContainText(/tempo|kadenca|udaljenost|vertical/i);

  await page.locator('.activity-select[data-activity-id="1001"]').click();
  await expect(page.locator("#activity-name")).toHaveText("Easy run");
  await expect(page.locator("#activity-grid")).toContainText("Prosječni tempo");
  await expect(page.locator('.activity-select[data-activity-id="1001"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#activity-hr-chart canvas")).toBeVisible();
  await expect(page.locator("#activity-trace-metrics").getByRole("button", { name: "Tempo", exact: true })).toBeVisible();
  await expect(page.locator("#activity-trace-metrics").getByRole("button", { name: "Snaga", exact: true })).toBeVisible();
  await page.locator("#activity-trace-metrics").getByRole("button", { name: "Snaga", exact: true }).click();
  await expect(page.locator("#activity-chart-title")).toHaveText("Snaga tijekom aktivnosti");
  await expect(page.locator("#activity-chart-unit")).toHaveText("W");
  await page.locator("#activity-data-quality > summary").click();
  await expect(page.locator("#activity-quality-note")).toContainText("3 od 3 uzoraka grafa");
  await expect(page.locator("#activity-gear-items")).toContainText("Daily trainer");
  await expect(page.locator("#activity-gear-items")).toContainText("615,2 km ukupno");
});

test("whole-session halves, keyboard disclosure and activity switch",async({page})=>{
  await page.setViewportSize({width:320,height:800});
  await mockDashboardApi(page);
  const calls:string[]=[];
  page.on('request',req=>{if(req.url().includes('/api/activities/'))calls.push(req.url())});
  await page.goto('/');await showView(page,'Trening & Load');await openDisclosure(page,'gear-activity-disclosure');
  const box=page.locator('#session-pace-pulse');
  const choose=(id:string)=>page.locator('.activity-select[data-activity-id="'+id+'"]').click();
  await choose('1001');
  const toggle=box.locator(':scope > summary');
  await toggle.focus();await toggle.press('Enter');
  await expect(box).toContainText('Prva polovica · 5:33 min/km · 145 bpm');
  await expect(box).toContainText('jednak na prikazanoj preciznosti');
  await expect(box).not.toContainText('-0');
  expect(await box.ariaSnapshot()).toContain('Tempo i puls tijekom treninga');
  const before=calls.length;
  await box.getByText('Vrijeme, pokrivenost i metoda').click();
  await expect(box).toContainText('899 od 900 s');
  expect(calls.length).toBe(before);
  expect(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  let release!:()=>void;
  const pending=new Promise<void>(r=>{release=r});
  await page.route('**/api/activities/1002*',async r=>{await pending;await r.fallback()});
  const started=page.waitForRequest(r=>r.url().includes('/api/activities/1002'));
  await choose('1002');await started;
  await choose('1001');release();
  await expect(box).toContainText('Prva polovica · 5:33');
  await choose('1003');await expect(box).toContainText('Granice pauze');
  await expect(box).not.toContainText('145 bpm');
  await choose('1000');await expect(box).toBeHidden();
});

test("opens calendar activity details and scrolls to the selected activity on desktop and mobile", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/");
  await showView(page, "Trening & Load");
  await page.locator('.calendar-day[data-date="2026-10-28"]').click();
  await page.locator('.calendar-run-item[data-calendar-activity-id="2001"]').getByText("Detalji").click();
  await expect(page.locator("#activity-name")).toHaveText("Calendar-linked run");
  await expect.poll(() => page.locator("#activity-details").evaluate((section) => section.getBoundingClientRect().top)).toBeLessThan(150);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#training-calendar").scrollIntoViewIfNeeded();
  await page.locator('.calendar-day[data-date="2026-10-28"]').click();
  await page.locator('.calendar-run-item[data-calendar-activity-id="2001"]').getByText("Detalji").click();
  await expect.poll(() => page.locator("#activity-details").evaluate((section) => section.getBoundingClientRect().top)).toBeLessThan(150);
});

test("saves contextual life events and an RPE assessment for the selected activity", async ({ page }) => {
  const { lifeEventWrites, activityRpeWrites } = await mockDashboardApi(page);
  await page.goto("/");
  await showView(page, "Pregled");
  await openDisclosure(page, "overview-details");
  await openDisclosure(page, "journal-sources-disclosure");

  await page.locator("#life-event-time").fill("19:45");
  await page.locator("#life-event-category").selectOption("sauna");
  await page.locator("#life-event-impact").selectOption("4");
  await page.locator("#life-event-note").fill("Kasna sauna");
  await page.locator("#life-event-save").click();
  await expect(page.locator("#life-event-list")).toContainText("Sauna · 19:45");
  expect(lifeEventWrites).toHaveLength(1);
  expect(lifeEventWrites[0]).toMatchObject({ category: "sauna", time: "19:45", impact: 4, note: "Kasna sauna" });
  await page.locator("#life-event-list .life-event-delete").click();
  await expect(page.locator("#life-event-list")).toContainText("Nema zabilježenih događaja");

  await showView(page, "Trening & Load");
  await openDisclosure(page, "gear-activity-disclosure");
  await page.locator("#activity-rpe").fill("6");
  await page.locator("#activity-rpe-note").fill("Kontroliran napor");
  await page.locator("#activity-rpe-save").click();
  await expect(page.locator("#activity-rpe-status")).toContainText("Spremljeno");
  expect(activityRpeWrites).toHaveLength(1);
  expect(activityRpeWrites[0]).toMatchObject({ activityId: "1000", payload: { rpe: 6, note: "Kontroliran napor" } });
});

test("distinguishes an unavailable activity source from a genuine zero", async ({ page }) => {
  await mockDashboardApi(page, { activitySourceMode: "failed" });
  await page.goto("/");

  await expect(page.locator("#api-status")).toContainText("Garmin povezan");
  await expect(page.locator("#source-warning")).toHaveText("Povijest aktivnosti nije dostupna");
  await showView(page, "Trening & Load");
  await expect(page.locator("#load-7")).toHaveText("—");
  await openDisclosure(page, "weekly-plan-disclosure");
  await expect(page.locator("#weekly-run-summary")).toHaveText("Povijest nije dostupna");
  await expect(page.locator("#weekly-volume-distance")).toHaveText("—");
  await openDisclosure(page, "gear-activity-disclosure");
  await expect(page.locator("#activity-list .activity-select")).toHaveCount(0);
  await expect(page.locator("#activity-list")).toContainText("nije dostupna");
  await openDisclosure(page, "weekly-plan-disclosure");
  await expect(page.locator("#matched30-count")).toHaveText("Nedostupno");
  await expect(page.locator("#actual30-distance")).toHaveText("Nedostupno");

  await showView(page, "Pregled");
  await openDisclosure(page, "overview-details");
  await openDisclosure(page, "advanced-analytics-disclosure");
  await expect(page.locator('#monthly-review-grid [data-sport="running"]')).toHaveCount(0);
  await expect(page.locator("#monthly-review-grid")).toContainText("Nedostupno");
});

test("labels activity-derived metrics as partial when Garmin history is incomplete", async ({ page }) => {
  await mockDashboardApi(page, { activitySourceMode: "partial" });
  await page.goto("/");
  await expect(page.locator("#source-warning")).toHaveText("Povijest aktivnosti je djelomična");
  await showView(page, "Trening & Load");
  await openDisclosure(page, "weekly-plan-disclosure");
  await expect(page.locator("#weekly-run-summary")).toContainText("Najmanje");
  await openDisclosure(page, "performance-trends-disclosure");
  await expect(page.locator("#run-trend-note")).toContainText("djelomična");
  await openDisclosure(page, "gear-activity-disclosure");
  await expect(page.locator("#activity-list")).toContainText("povijest je djelomična");
  await showView(page, "Pregled");
  await openDisclosure(page, "overview-details");
  await openDisclosure(page, "advanced-analytics-disclosure");
  await expect(page.locator('#monthly-review-grid [data-sport="running"]')).toContainText("djelomična povijest");
});

test("keeps recorded zero hydration and activity values distinct from missing data", async ({ page }) => {
  await mockDashboardApi(page, { activitySourceMode: "empty", hydrationMode: "zero" });
  await page.goto("/");
  await showView(page, "Pregled");
  await openDisclosure(page, "overview-details");
  await openDisclosure(page, "sleep-disclosure");
  await page.locator("#lab-recovery-tab-recovery").click();
  await expect(page.locator("#hydration")).toHaveText("0 ml / —");
  await showView(page, "Trening & Load");
  await expect(page.locator("#load-7")).toHaveText("0");
  await showView(page, "Trening & Load");
  await openDisclosure(page, "weekly-plan-disclosure");
  await expect(page.locator("#weekly-run-summary")).toHaveText("0 trčanja");
  await openDisclosure(page, "gear-activity-disclosure");
  await expect(page.locator("#activity-list")).toContainText("Nema zabilježenih aktivnosti");
});

test("shows unavailable hydration instead of an unrecorded or zero value", async ({ page }) => {
  await mockDashboardApi(page, { hydrationMode: "unavailable" });
  await page.goto("/");
  await showView(page, "Pregled");
  await openDisclosure(page, "overview-details");
  await openDisclosure(page, "sleep-disclosure");
  await page.locator("#lab-recovery-tab-recovery").click();
  await expect(page.locator("#hydration")).toHaveText("Nije dostupno / —");
});

test("uploads, reviews, saves and deletes a blood report with explicit AI consent", async ({ page }) => {
  const { bloodLabWrites, bloodLabUploads, bloodLabReports } = await mockDashboardApi(page);
  await page.route("**/api/lab-reports", async route => {
    if(route.request().method()!=="GET")return route.fallback();
    await route.fulfill({ json:{ ok:true, aiConfigured:true, aiStatus:{state:"request_error"}, reports:bloodLabReports } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#blood-labs");
  await expect(page.getByRole("tab", { name: "Laboratorij" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#blood-lab-consent")).toHaveAccessibleName(/PDF nalazi šalju OpenAI/);
  await expectActiveViewCentered(page);

  await page.locator("#blood-lab-file").setInputFiles({ name: "krvna-slika.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 synthetic test document") });
  await expect(page.locator("#blood-lab-analyze")).toBeDisabled();
  await page.locator("#blood-lab-consent").check();
  await expect(page.locator("#blood-lab-analyze")).toBeEnabled();
  await page.locator("#blood-lab-analyze").click();

  await expect(page.locator("#blood-lab-review")).toBeVisible();
  await expect(page.locator("#blood-lab-availability")).toBeEmpty();
  await expect(page.getByRole("textbox", { name: "Naziv analize 1" })).toHaveValue("Hemoglobin");
  await expect(page.locator("#blood-lab-review")).toContainText("traži provjeru");
  await page.locator('#blood-lab-review [data-blood-field="valueText"]').fill("143");
  await page.locator("#blood-lab-save").click();

  await expect(page.locator("#blood-lab-review")).toBeHidden();
  await expect(page.locator("#blood-lab-history")).toContainText("Primjer laboratorija");
  expect(bloodLabUploads).toHaveLength(1);
  expect(bloodLabUploads[0].consent).toBe("true");
  expect(bloodLabUploads[0].byteLength).toBeGreaterThan(0);
  expect(bloodLabUploads[0].fileCount).toBe(1);
  expect(bloodLabUploads[0].namesExposed).toBe(false);
  expect(bloodLabWrites[0].results).toMatchObject([{ testName: "Hemoglobin", valueText: "143", numericValue: 143 }]);
  expect(bloodLabReports).toHaveLength(1);

  await page.locator(".blood-report > summary").click();
  await page.locator("[data-delete-blood-report]").click();
  await expect(page.locator("#blood-lab-history")).toContainText("Još nema spremljenih nalaza");
  expect(bloodLabReports).toHaveLength(0);
});

test("combines multiple PDF reports while preserving each measurement's source and date", async ({ page }) => {
  const { bloodLabWrites, bloodLabUploads } = await mockDashboardApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#blood-labs");
  const file = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.7 synthetic ${name}`) });
  await page.locator("#blood-lab-file").setInputFiles([file("nalaz-prvi.pdf"), file("nalaz-drugi.pdf")]);
  await expect(page.locator(".blood-lab-file-row")).toHaveCount(2);
  await page.locator("#blood-lab-consent").check();
  await page.locator("#blood-lab-file").setInputFiles(file("nalaz-treci.pdf"));
  await expect(page.locator(".blood-lab-file-row")).toHaveCount(3);
  await expect(page.locator("#blood-lab-consent")).not.toBeChecked();
  await page.getByRole("button", { name: "Ukloni nalaz 3" }).click();
  await expect(page.locator(".blood-lab-file-row")).toHaveCount(2);
  await page.locator("#blood-lab-consent").check();
  await page.locator("#blood-lab-analyze").click();
  await expect(page.locator("#blood-lab-review")).toContainText("Zajednička analiza");
  await expect(page.locator("#blood-lab-review .blood-result")).toHaveCount(2);
  await expect(page.locator("#blood-lab-review .blood-result-source").nth(0)).toContainText("Nalaz 1");
  await expect(page.locator("#blood-lab-review .blood-result-source").nth(1)).toContainText("Nalaz 2");
  await expect(page.locator("#blood-lab-review .blood-result-source").nth(1)).toContainText("Drugi laboratorij");
  await expect(page.locator('#blood-lab-review [data-blood-field="referenceRange"]')).toHaveCount(2);
  await expectActiveViewCentered(page);
  await page.locator("#blood-lab-save").click();
  await expect(page.locator("#blood-lab-history")).toContainText("Zajednička analiza · 2 PDF");
  expect(bloodLabUploads).toHaveLength(1);
  expect(bloodLabUploads[0]).toMatchObject({ fileCount: 2, namesExposed: false, filename: "", consent: "true" });
  expect(bloodLabWrites[0].results).toMatchObject([
    { testName: "Hemoglobin", valueText: "142", sourceDocument: 1, reportDate: "2026-11-02" },
    { testName: "Hemoglobin", valueText: "140", sourceDocument: 2, reportDate: "2026-11-03" },
  ]);
  await expect(page.locator(".blood-lab-file-row")).toHaveCount(0);
  await expect(page.locator("#blood-lab-analyze")).toBeDisabled();
});

test("rejects too many PDF files without sending them for analysis", async ({ page }) => {
  const { bloodLabUploads } = await mockDashboardApi(page);
  let finish!: () => void;
  const delayed = new Promise<void>(resolve => { finish = resolve; });
  await page.route("**/api/lab-reports", async route => {await delayed; await route.fallback()});
  await page.goto("/#blood-labs");
  await expect(page.locator("#startup-status")).toHaveCount(0);
  await page.locator("#blood-lab-file").setInputFiles(Array.from({ length: 11 }, (_, index) => ({ name: `nalaz-${index}.pdf`, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 test") })));
  await expect(page.locator("#blood-lab-status")).toContainText("najviše 10");
  const response = page.waitForResponse(r => new URL(r.url()).pathname === "/api/lab-reports");
  finish();
  await response;
  await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await expect(page.locator("#blood-lab-status")).toContainText("najviše 10");
  await expect(page.locator(".blood-lab-file-row")).toHaveCount(0);
  await expect(page.locator("#blood-lab-analyze")).toBeDisabled();
  expect(bloodLabUploads).toHaveLength(0);
});

test('manual pace and pulse range uses applied snapshot, handles races and expiry',async ({page})=>{
  await mockDashboardApi(page);
  let hold=false, release: (()=>void)|undefined, expired=false;
  await page.route('**/api/activities/*/pace-pulse?**',async route=>{
    const url=new URL(route.request().url()),id=url.pathname.split('/')[3];
    if(hold){hold=false;await new Promise<void>(r=>{release=r});}
    if(expired){expired=false;await route.fulfill({status:409,json:{ok:false}});return;}
    const start=Number(url.searchParams.get('start')),end=Number(url.searchParams.get('end'));
    await route.fulfill({json:{ok:true,activityId:id,snapshotId:'fixture-'+id,scope:'selected_range',method:'selected-range-speed-hr-v1',
      status:'available',startSeconds:start,endSeconds:end,durationSeconds:end-start,changePercent:2,limitations:[],reasons:[],sourceState:{summary:'available',chart:'available'},
      halves:[0,1].map(i=>({startSeconds:start+i*(end-start)/2,endSeconds:start+(i+1)*(end-start)/2,coverage:1,meanHR:140,meanSignal:3,
        activeSeconds:(end-start)/2,supportedSeconds:(end-start)/2,longestGap:0,pairedPoints:12,paceSecondsPerKm:333}))}});
  });
  await page.goto('/');await showView(page,'Trening & Load');await openDisclosure(page,'gear-activity-disclosure');
  const box=page.locator('#session-pace-pulse'),body=box.locator('.session-comparison-body');
  const choose=(id:string)=>page.locator('.activity-select[data-activity-id="'+id+'"]').click();
  await choose('1001');await openDisclosure(page,'session-pace-pulse');
  const open=box.getByRole('button',{name:'Odabrani dio'}),whole=box.getByRole('button',{name:'Cijeli trening'});
  const a=box.getByLabel('Od',{exact:true}),b=box.getByLabel('Do',{exact:true});
  await open.focus();await open.press('Enter');await expect(a).toBeFocused();
  for(const width of [320,360,390,1440]){
    await page.setViewportSize({width,height:720});
    expect(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  }
  await a.fill('1:00');await b.fill('8:00');await b.press('Tab');await page.keyboard.press('Enter');
  await expect(body).toContainText('Odabrani dio · 1:00–8:00');
  const graph=page.locator('#activity-hr-chart');
  await expect(graph).toHaveAttribute('aria-description',/60–480/);
  await a.fill('2:00');await expect(body).toContainText('1:00–8:00');
  hold=true;
  const started=page.waitForRequest(r=>r.url().includes('start=120'));
  await b.press('Enter');await started;
  await a.fill('3:00');await b.press('Enter');await expect(body).toContainText('3:00–8:00');release?.();
  await choose('1003');await expect(body).not.toContainText('3:00–8:00');
  await choose('1001');await expect(body).toContainText('3:00–8:00');
  expired=true;await b.fill('9:00');await b.press('Enter');await expect(box.getByRole('button',{name:'Ponovno učitaj detalje'})).toBeVisible();
  await box.getByRole('button',{name:'Ponovno učitaj detalje'}).click();await expect(body).toContainText('3:00–9:00');
  hold=true;const inflight=page.waitForRequest(r=>r.url().includes('end=600'));await b.fill('10:00');await b.press('Enter');await inflight;
  await whole.click();release?.();await expect(body).toContainText('Cijeli trening');await expect(graph).not.toHaveAttribute('aria-description',/Odabrani raspon/);
  await open.click();hold=true;const last=page.waitForRequest(r=>r.url().includes('pace-pulse?'));await b.press('Enter');await last;
  await choose('1003');release?.();await expect(body).toContainText('Granice pauze');await expect(body).not.toContainText('Odabrani dio ·');
});

test('steady pace suggestions edit the draft only, with snapshot and request isolation',async ({page})=>{
  await mockDashboardApi(page);
  let hold=false, expired=false, release: (()=>void)|undefined;
  const requests:string[]=[];
  await page.route('**/pace-pulse/suggestions?**',async route=>{
    requests.push(route.request().url());
    const query=new URL(route.request().url()),id=query.pathname.split('/')[3];
    if(hold){hold=false;await new Promise<void>(r=>{release=r});}
    if(expired){expired=false;await route.fulfill({status:409,json:{ok:false}});return;}
    await route.fulfill({json:{ok:true,activityId:id,snapshotId:query.searchParams.get('snapshot'),method:'steady-speed-window-v1',
      status:id==='1001'?'available':'unreliable_source',reasons:id==='1001'?[]:['pause_boundaries_unknown'],
      suggestions:id==='1001'?[{startSeconds:60,endSeconds:1260,durationSeconds:1200,paceSecondsPerKm:321,rank:1}]:[]}});
  });
  await page.route('**/pace-pulse?**',route=>{
    const query=new URL(route.request().url()).searchParams;
    return route.fulfill({json:{ok:true,activityId:'1001',snapshotId:query.get('snapshot'),method:'selected-range-speed-hr-v1',
      scope:'selected_range',status:'available',startSeconds:Number(query.get('start')),endSeconds:Number(query.get('end')),
      durationSeconds:Number(query.get('end'))-Number(query.get('start')),changePercent:1.5,halves:[],limitations:[],reasons:[],sourceState:{summary:'available',chart:'available'}}});
  });
  await page.goto('/');await showView(page,'Trening & Load');await openDisclosure(page,'gear-activity-disclosure');
  const box=page.locator('#session-pace-pulse'),body=box.locator('.session-comparison-body');
  const choose=(id:string)=>page.locator('.activity-select[data-activity-id="'+id+'"]').click();
  await choose('1001');await openDisclosure(page,'session-pace-pulse');
  const edit=box.getByRole('button',{name:'Odabrani dio'}),whole=box.getByRole('button',{name:'Cijeli trening'});
  const suggest=box.getByRole('button',{name:'Predloži dio ujednačenog tempa'}),first=box.getByRole('button',{name:/Glavni prijedlog/});
  const a=box.getByLabel('Od',{exact:true}),b=box.getByLabel('Do',{exact:true});
  await edit.click();expect(requests).toHaveLength(0);
  const pending=async()=>{hold=true;const started=page.waitForRequest(r=>r.url().includes('/pace-pulse/suggestions?'));await suggest.click();await started;};
  await pending();await a.fill('3:00');release?.();await expect(first).toHaveCount(0);await expect(a).toHaveValue('3:00');
  await pending();await suggest.click();await expect(first).toBeVisible();release?.();
  for(const width of [320,360,390,1440]){
    await page.setViewportSize({width,height:720});expect(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
  }
  await first.focus();await first.press('Enter');await expect(a).toBeFocused();await expect(a).toHaveValue('1:00');await expect(b).toHaveValue('21:00');
  await expect(body).toContainText('Cijeli trening');await expect(box.locator('[data-options]')).not.toContainText('1,5 %');
  await b.fill('22:00');await b.press('Enter');await expect(body).toContainText('Odabrani dio · 1:00–22:00');
  await expect(page.locator('#activity-hr-chart')).toHaveAttribute('aria-description',/60–1320/);
  await pending();await whole.click();release?.();await expect(body).toContainText('Cijeli trening');await expect(first).toHaveCount(0);
  await edit.click();await pending();await choose('1003');release?.();await edit.click();await suggest.click();
  await expect(box.locator('[role=status]')).toContainText('Granice pauze');await expect(first).toHaveCount(0);
  expired=true;await suggest.click();await expect(box.getByRole('button',{name:'Ponovno učitaj detalje'})).toBeVisible();
  await box.getByRole('button',{name:'Ponovno učitaj detalje'}).click();await expect(body).toContainText('Cijeli trening');
});
