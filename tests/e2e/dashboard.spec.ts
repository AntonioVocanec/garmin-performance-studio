import { expect, test, type Page } from "@playwright/test";
import { dashboardPayload, selectedStudioDay, mockDashboardApi } from "./fixtures";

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

test("orders all 20 tools in Trening & Load", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/#training-load");
  await showView(page, "Trening & Load");
  const tools = [
    "training-load", "performance-plan", "gear-overview", "activity-details", "run-analysis",
    "training-status", "vo2-max", "endurance-score", "running-tolerance", "load-focus", "running-economy", "hill-score", "my-performance", "running-comparison",
    "training-trends", "training-readiness", "sleep-analysis", "health-status", "pulse-ox-acclimation", "ecg-exams",
  ];
  const links = page.locator(".quick-nav [data-ps-dest]");
  await expect(links).toHaveCount(tools.length);
  expect(await links.evaluateAll(nodes => nodes.map(node => node.getAttribute("href"))))
    .toEqual(tools.map(id => "#" + id));
  const groups = page.locator("#dashboard-view-performance > [data-nav-group]");
  expect(await groups.evaluateAll(nodes => nodes.map(node => node.getAttribute("data-nav-group"))))
    .toEqual(tools);

  await page.getByRole("tab", { name: "Trening & Load" }).press("End");
  const profile = page.getByRole("tab", { name: "Moj profil" });
  await expect(profile).toHaveAttribute("aria-selected", "true");
  await profile.press("ArrowLeft");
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

async function openTrends(page:Page){
  await mockDashboardApi(page);
  await page.goto('/#training-trends');
  await expect(page.locator('#performance-timeline')).toBeVisible();
}

test('renders Garmin and Runna overview without browser errors',async({page})=>{
  const errors:string[]=[];
  page.on('pageerror',err=>errors.push(err.message));
  await mockOverviewAndTrends(page);await page.goto('/#overview-today');
  await showView(page,'Pregled');
  await expect(page.locator('[data-health=sleep]')).toContainText('6 h 30 min');
  await expect(page.locator('[data-health=hrv]')).toContainText('64');
  await expect(page.locator('#day-runna')).toContainText(/Runna/i);
  await expect(page.locator('#day-load')).toHaveCount(0);
  await expect(page.locator('#day-week')).toContainText('Kalendar treninga');
  await expect(page.locator('#day-movement')).toContainText('8.500');
  await expect(page.locator('#day-flow')).toContainText('Tijek dana');
  expect(errors).toEqual([]);
});

test('changing date uses a new daily receipt while the Runna schedule keeps its reference day',async({page})=>{
  await mockOverviewAndTrends(page);
  await page.goto('/#day-runna');
  await expect(page.locator('#day-runna')).toBeVisible();
  const next=page.waitForResponse(r=>r.url().includes('/api/dashboard?date=2026-12-16'));
  await page.locator('#date').fill('2026-12-16');
  const data=await (await next).json();
  expect(data.date).toBe('2026-12-16');
  expect(data.normalized.runnaSchedule.referenceDate).toBe('2026-12-17');
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date',data.date);
  await expect(page.locator('#day-runna')).toBeVisible();
});

test('chart table exports the actual visible range to CSV',async({page})=>{
  await openTrends(page);
  const table=page.locator('#performance-timeline .chart-data-inspector');
  await table.locator('summary').click();
  await expect(table.locator('tbody tr')).toHaveCount(7);
  const pending=page.waitForEvent('download');
  await table.locator('.chart-data-export').click();
  const download=await pending;
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  const text=await (await import('node:fs/promises')).readFile(await download.path(),'utf8');
  expect(text.trim().split(/\r?\n/)).toHaveLength(8);
  expect(text).toContain(await page.locator('#date').inputValue());
});

test('only the chosen activity metric owns a chart after repeated switches',async({page})=>{
  await mockDashboardApi(page);await page.goto('/#activity-details');
  await page.locator('.activity-select[data-activity-id="1001"]').click();
  const chart=page.locator('#activity-hr-chart');
  for(const name of ['Tempo','Snaga','Tempo']){
    await page.locator('#activity-trace-metrics').getByRole('button',{name,exact:true}).click();
    await expect(chart.locator('canvas')).toHaveCount(1);
    await chart.hover();
    await expect(page.locator('#activity-chart-title')).toContainText(name);
  }
});

test('keyboard inspection of VO₂ dates is isolated from dashboard navigation',async({page})=>{
  await mockDashboardApi(page);await page.goto('/#vo2-max');
  const chart=page.locator('#vo2-max-root').getByRole('slider').first();
  const day=await page.locator('#date').inputValue();
  await chart.press('Home');const first=await chart.inputValue();
  await chart.press('End');
  expect(Number(await chart.inputValue())).toBeGreaterThan(Number(first));
  await chart.press('ArrowLeft');expect(await page.locator('#date').inputValue()).toBe(day);
});

test('timeline shows activity, journal and record annotations separately',async({page})=>{
  await openTrends(page);
  await expect(page.locator('.trend-chart-legend').first()).toContainText('Događaj iz dnevnika');
  await expect(page.locator('.trend-chart-legend').first()).toContainText('Osobni rekord');
  await expect(page.locator('.trend-chart-legend').first()).toContainText('Aktivnost');
});

test('28 days use the selected endpoint and 28 distinct table rows',async({page})=>{
  await openTrends(page);
  await page.locator('#performance-timeline').getByRole('button',{name:'28 dana',exact:true}).click();
  const table=page.locator('#performance-timeline .chart-data-inspector');
  await table.locator('summary').click();
  await expect(table.locator('tbody tr')).toHaveCount(28);
  const labels=await table.locator('tbody tr > :first-child').allTextContents();
  expect(new Set(labels).size).toBe(28);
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
  await page.goto('/#training-load');
  const day=await selectedStudioDay(page);
  const link=page.locator('.training-card-detail[href="#vo2-max"]');
  await expect(link).toHaveAttribute("href", "#vo2-max");
  await link.click();
  await expect(page).toHaveURL(/#vo2-max$/);
  const root = page.locator("#vo2-max #vo2-max-panel[open] #vo2-max-root");
  await expect(root.locator(".vo-value")).toContainText("59,6");
  await root.getByRole('button',{name:'90 dana',exact:true}).click();
  await expect(root.locator('circle[data-observed]')).toHaveCount(3);

  await expect(page.locator("#garmin-vo2max-chart")).toHaveCount(0);
  await expect(root.locator(".vo-plot svg.vo-data")).toBeVisible();
  const slider = root.getByRole("slider", { name: "Odaberi dan na grafu" });
  await slider.press("End");
  // The range ends at the last measurement, not an artificial empty today.
  const finalDay=new Date(Date.parse(day)-86400000).toISOString().slice(0,10);
  await expect(root.locator('circle[data-observed]').last()).toHaveAttribute('data-observed',finalDay);
  await expect(slider).toHaveAttribute("aria-valuetext", /59,6 ml\/kg\/min/);
  await expect(page.locator("#date")).toHaveValue(day);
});

test("counts four VO₂ Max estimates from history despite three declared days", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto("/#vo2-max");
  const root = page.locator("#vo2-max-root");
  await expect(root.locator(".vo-value")).toContainText("59,6");
  await root.getByRole('button',{name:'90 dana',exact:true}).click();
  await expect(root.locator(".vo-change")).toContainText("+3,8");
  await expect(root.locator('circle[data-observed]')).toHaveCount(4);
});

test('comparison link keeps the selected day while opening the comparison tool',async({page})=>{
  await mockDashboardApi(page,{expandedOverview:true});
  await page.goto('/#day-load');
  const day=await selectedStudioDay(page);
  await expect(page.locator('#dashboard-tab-performance')).toHaveAttribute('aria-selected','true');
  await page.locator('a[href="#running-comparison"]:visible').first().click();
  await expect(page.locator('#running-comparison')).toBeVisible();
  await expect(page.locator('#date')).toHaveValue(day);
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

test('saves daily mood, fatigue and note through the journal API',async({page})=>{
  const {journalWrites}=await mockDashboardApi(page);
  await page.goto('/');await page.locator('#v1-write').click();
  await page.locator('[data-mood="4"]').click();
  await page.locator('#v1-fatigue').fill('6');
  await page.locator('#v1-note').fill('QA napor');
  await page.locator('#v1-save-entry').click();
  await expect.poll(()=>journalWrites.length).toBe(1);
  expect(journalWrites[0]).toMatchObject({mood:4,fatigue:6,notes:'QA napor'});
});

test('sleep and HRV details remain readable at phone and desktop sizes',async({page})=>{
  await mockDashboardApi(page);await page.goto('/');
  for(const width of [320,390,1366]){
    await page.setViewportSize({width,height:844});
    for(const key of ['sleep','hrv']){
      const trigger=page.locator('[data-health='+key+']');
      await trigger.click();
      const dialog=page.locator('dialog[open]');
      await expect(dialog).toBeVisible();
      expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3);
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
    }
  }
});

test('mobile layout keeps each tool within the viewport',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await mockDashboardApi(page);await page.goto('/#overview-today');
  for(const id of ['day-summary','training-load','activity-details','training-trends','day-flow']){
    await page.evaluate(id=>location.hash=id,id);
    await expect(page.locator('#'+id)).toBeVisible();
    await expectActiveViewCentered(page);
  }
});

test('quick navigation jumps to a section without covering its heading',async({page})=>{
  await mockDashboardApi(page,{expandedOverview:true});await page.goto('/');
  await page.locator('.quick-nav [href="#day-flow"]').click();
  await expect(page.locator('#day-flow h2').first()).toBeInViewport();
  await expect(page).toHaveURL(/#day-flow$/);
});

for (const width of [390,1440]) {
  test('overview section navigation follows the day in both directions at '+width,async({page})=>{
    await page.setViewportSize({width,height:844});
    await mockDashboardApi(page,{expandedOverview:true});await page.goto('/');
    const dock=page.locator('.quick-nav');
    for(const section of ['day-runna','day-flow','day-week','overview-today']){
      const link=dock.locator('[href="#'+section+'"]');
      await link.click();
      await expect(link).toHaveAttribute('aria-current','location');
      await expect(page.locator('#'+section)).toBeInViewport();
    }
  });
}

test('activity and goals stay reachable through the day movement link',async({page})=>{
  await mockDashboardApi(page,{expandedOverview:true});await page.goto('/#day-movement');
  await expect(page.locator('#day-movement')).toBeInViewport();
  await expect(page.locator('#day-movement')).toContainText('8.500 / 10.000');
  await page.locator('#day-movement .goals-list').getByRole('button',{name:/Koraci/}).click();
  await expect(page.locator('dialog[open]')).toContainText('Koraci');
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

test('keyboard switches between measurement panels without changing date',async({page})=>{
  await mockDashboardApi(page,{expandedOverview:true});await page.goto('/#day-measurements');
  await page.locator('#day-movement .additional summary').press('Enter');
  const group=page.locator('#day-movement [aria-label="Vrsta mjerenja"]');
  const day=await page.locator('#date').inputValue();
  for(const name of ['Oporavak','Kretanje','Zone pulsa']){
    const b=group.getByRole('button',{name,exact:true});
    await b.press('Enter');await expect(b).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('#date')).toHaveValue(day);
  }
  await expect(group.getByRole('button',{name:'San',exact:true})).toHaveCount(0);
});
test("lands on the final equipment section without opening activity details on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockDashboardApi(page);
  await page.goto("/#gear-overview");

  await expect(page.getByRole("tab", { name: "Trening & Load" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#gear-activity-disclosure")).not.toHaveAttribute("open", "");
  await expect(page.locator('.quick-nav-links a[href="#gear-overview"]')).toHaveAttribute("aria-current", "location");
  await expect(page.locator('#gear-overview h2')).toBeInViewport();
  await expect(page.locator('#activity-details')).toBeHidden();
  await expect(page.locator('#gear-active-list')).toContainText('Daily trainer');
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
  await expect(page.locator("#day-movement-panel")).toBeHidden();

  await overviewTab.focus();
  await page.keyboard.press("ArrowRight");
  await expect(performanceTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#training-load")).toBeVisible();
  await expect(page.locator("#performance-trends-disclosure")).toBeHidden();
  await expect(page.locator("#performance-trends-disclosure")).not.toHaveAttribute("open", "");
  await expect(page.locator("#performance-timeline-chart canvas")).toBeHidden();
  await page.locator('.quick-nav [href="#training-trends"]').click();
  await expect(page.locator('#performance-trends-disclosure')).toHaveAttribute('open','');
  const chart = page.locator("#performance-timeline-chart canvas");
  const initial = await chart.evaluate(node => node.clientWidth);
  expect(initial).toBeGreaterThan(0);
  await page.setViewportSize({ width: 1120, height: 800 });
  await expect.poll(() => chart.evaluate(node => node.clientWidth)).toBeLessThan(initial);
  await expect(chart).toBeVisible();

  await performanceTab.focus();
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", {name:"Moj profil"})).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(labTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#day-movement-panel")).toBeHidden();
  await expectLabWithoutEcg(page);
  await overviewTab.click();
  const measurements = page.locator("#day-movement");
  const fold = measurements.locator(".v1-fold");
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#day-flow-panel")).toBeHidden();
  await expect(page.locator("#day-movement-panel")).toBeHidden();
  await fold.press("Enter");
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#day-movement-panel")).toBeVisible();
  await measurements.locator('.additional summary').click();
  await measurements.getByText("Oporavak", { exact: true }).click();
  await expect(measurements.getByText("0 °C", { exact: true })).toBeVisible();
  await expect(measurements.getByRole("group",{name:"Vrsta mjerenja"})).not.toContainText("San");
  await expect(measurements).toContainText("Koraci");
  const sleep=page.locator('[data-health=sleep]');
  await sleep.click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toContainText("6 h 30 min");
  await expect(dialog).toContainText("Osobni medijan");
  await dialog.getByText("7 dana", { exact: true }).click();
  const sleepHistory=dialog.getByRole("slider",{name:"Dan mjerenja"});
  await expect(sleepHistory.locator('svg[width="100%"]')).toBeVisible();
  await expect(sleepHistory).toHaveAttribute("aria-valuemax", "7");
  await expect(overviewTab).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(sleep).toBeFocused();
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
  expect(manifest.theme_color).toBe("#171716");
  expect(manifest.background_color).toBe(manifest.theme_color);
  expect(manifest.icons.map((icon: { purpose: string }) => icon.purpose)).toEqual(["any", "any", "maskable"]);
  expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual(["192x192", "512x512", "512x512"]);

  for (const { src: source, sizes } of manifest.icons) {
    const size = Number(sizes.split("x")[0]);
    expect(new URL(source, "http://localhost").searchParams.get("v")).toBe("6");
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
  await expect(page.locator('[data-health=hrv]')).toContainText('64');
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
  const offlineStatus=page.locator('#startup-status .startup-content > [role="status"]');
  await expect(offlineStatus).toBeVisible();
  await expect(offlineStatus).toContainText('Nema mrežne veze');
  await expect(page.getByRole('button',{name:'Pokušaj ponovno'})).toBeVisible();
  await expect(page.locator('#offline-disclosure summary')).toHaveText('Otvori dan bez veze');
  await expect(page).toHaveTitle("Garmin Performance Studio");

  const offlineCacheEntries = await page.evaluate(async () => {
    const names = await caches.keys();
    const entries = await Promise.all(names.map(async (name) => (await (await caches.open(name)).keys()).map((request) => new URL(request.url).pathname)));
    return entries.flat().filter((pathname) => pathname.startsWith("/api/"));
  });
  expect(offlineCacheEntries).toEqual([]);
  await page.context().setOffline(false);
});


test('date navigation between measured and future Runna days never carries over recovery',async({page})=>{
  await mockOverviewAndTrends(page);await page.goto('/#day-runna');
  await expect(page.locator('[data-health=hrv]')).toContainText('64');
  await page.locator('#date').fill('2026-12-18');
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date','2026-12-18');
  await expect(page.locator('#day-runna')).toBeVisible();
  await expect(page.locator('[data-health=hrv]')).toBeHidden();
  await page.locator('#date').fill('2026-12-17');
  await expect(page.locator('[data-health=hrv]')).toContainText('64');
});

test('activity list keeps recorded pulse distinct from unavailable chart points',async({page})=>{
  await mockDashboardApi(page);await page.goto('/#activity-details');
  await expect(page.locator('#activity-grid')).toContainText('126 bpm');
  await page.locator('.activity-select[data-activity-id="1001"]').click();
  await expect(page.locator('#activity-name')).toHaveText('Easy run');
  await expect(page.locator('#activity-hr-chart canvas')).toBeVisible();
});
test("selects each recent activity and shows type-appropriate details", async ({ page }) => {
  await mockDashboardApi(page);
  await page.goto('/#activity-details');
  await showView(page, "Trening & Load");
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
  await page.goto('/#activity-details');await showView(page,'Trening & Load');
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

test('day flow opens the selected activity on desktop and mobile',async({page})=>{
  await mockDashboardApi(page,{expandedOverview:true});
  for(const width of [1366,390]){
    await page.setViewportSize({width,height:844});await page.goto('/#day-flow');
    const item=page.locator('#day-flow a[href="#activity-details"]').first();
    await item.click();
    await expect(page.locator('#activity-details')).toBeVisible();
    await expect(page.locator('#dashboard-tab-performance')).toHaveAttribute('aria-selected','true');
    await expect(page.locator('#activity-name')).not.toHaveText('');
  }
});

test('the run entry writes RPE only to the selected activity',async({page})=>{
  const {activityRpeWrites,journalWrites}=await mockDashboardApi(page,{expandedOverview:true});
  await page.clock.setFixedTime(new Date('2026-10-31T12:00:00+01:00'));
  await page.goto('/#day-runna');
  const runs=page.locator('#day-runna details').filter({hasText:'Trčanja za odabrani dan'});
  if(!await runs.evaluate((d:HTMLDetailsElement)=>d.open))await runs.locator('summary').click();
  await runs.locator('[data-rp=rpe]').first().click();
  await page.locator('#v1-rpe').selectOption({label:'7 / 10'});
  await page.locator('#v1-note').fill('QA aktivnost');
  await page.locator('#v1-save-entry').click();
  await expect.poll(()=>activityRpeWrites.length).toBe(1);
  expect(activityRpeWrites[0]).toMatchObject({activityId:'1001',payload:{rpe:7}});
  expect(journalWrites).toEqual([]);
});

for(const mode of ['failed','partial'] as const){
  test('incomplete activity source is distinguished from full coverage '+mode,async({page})=>{
    await mockDashboardApi(page,{activitySourceMode:mode});await page.goto('/');
    await expect(page.locator('#day-summary .source')).toContainText('Dio podataka nedostaje');
    await expect(page.locator('[data-health=hrv]')).toContainText('64');
  });
}
for(const mode of ['zero','unavailable'] as const){
  test('hydration receipt preserves '+mode+' without substituting a sweat measurement',async({page})=>{
    await mockDashboardApi(page,{hydrationMode:mode,expandedOverview:true});
    const receipt=page.waitForResponse(r=>r.url().includes('/api/dashboard?'));
    await page.goto('/#day-movement');
    const day=await (await receipt).json();
    expect(day.normalized.recovery.hydrationMl).toBe(mode==='zero'?0:null);
    expect(day.sources.dailySummaries.ok).toBe(mode==='zero');
    await expect(page.locator('#day-movement .goals-list')).toContainText('Gubitak znojem');
    await expect(page.locator('#day-movement .goals-list')).toContainText('Nema pouzdanog zapisa');
  });
}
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
  // A direct Lab entry is released by its first archive response.
  await expect(page.locator("#startup-status")).toHaveCount(1);
  finish();
  await expect(page.locator("#startup-status")).toHaveCount(0);
  await page.locator("#blood-lab-file").setInputFiles(Array.from({ length: 11 }, (_, index) => ({ name: `nalaz-${index}.pdf`, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 test "+index) })));
  await expect(page.locator("#blood-lab-status")).toContainText("najviše 10");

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
  await page.goto('/#activity-details');await showView(page,'Trening & Load');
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
  await page.goto('/#activity-details');await showView(page,'Trening & Load');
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
