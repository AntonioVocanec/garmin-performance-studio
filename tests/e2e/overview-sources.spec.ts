import {test, expect} from '@playwright/test';
import {dashboardPayload, mockDashboardApi} from './fixtures';
import {overviewActivity} from '../../frontend/src/lib/overviewActivity';

test('only selected-day steps and goals can supplement one another', () => {
  const day = '2026-03-30';
  const summary = {date:day, steps:800, stepGoal:8000};
  expect(overviewActivity(day, {steps:0}, summary)).toMatchObject({steps:0, stepGoal:8000});
  expect(overviewActivity(day, {stepGoal:9000}, summary)).toMatchObject({steps:800, stepGoal:9000});
  expect(overviewActivity(day, {}, {...summary, date:'2026-03-29'})).toMatchObject({steps:null, stepGoal:null});
  expect(overviewActivity(day, {}, {...summary, date:day+'-bad'})).toMatchObject({steps:null, stepGoal:null});
  expect(overviewActivity(day, {}, {moderateMinutes7d:0, vigorousMinutes7d:0}, {ok:true,count:0}).minutes).toBeNull();
  const week = {moderateMinutes7d:10, vigorousMinutes7d:5, intensityDays7d:7};
  expect(overviewActivity(day, {}, {...week, vigorousMinutes7d:1e308}).minutes).toBeNull();
  expect(overviewActivity(day, {}, {...week, intensityDays7d:3})).toMatchObject({minutes:20,partial:true});
  expect(overviewActivity(day, {}, {...week, intensityCompleteDays7d:7},{ok:true,partial:true}).partial).toBe(true);
});

test('duplicate and malformed dates cannot inflate the seven-day comparison', async ({page}) => {
  await mockDashboardApi(page);
  const day = '2026-03-30';
  await page.clock.setFixedTime(new Date(day+'T12:00:00Z'));
  await page.route('**/api/dashboard?**', route => {
    const payload = dashboardPayload(day);
    Object.assign(payload.normalized.sleep,{history:[
      {date:day,totalSeconds:25200}, {date:day,totalSeconds:10000},
      {date:'2026-03-29-bad',totalSeconds:600}, {date:'2026-03-23',totalSeconds:21600},
    ]});
    return route.fulfill({json:payload});
  });
  await page.goto('/#health-overview');
  const trend = page.locator('#health-weekly-trends').getByRole('link',{name:/Trajanje sna/});
  await expect(trend).toContainText('1/7 sada · 1/7 prije');
  await expect(trend).toContainText('7 h 00 min');
});

test('weekly coverage and goal rings agree for missing, zero, partial and fallback data', async ({page}) => {
  await mockDashboardApi(page);
  await page.clock.setFixedTime(new Date('2026-03-30T12:00:00Z'));
  await page.setViewportSize({width:320,height:800});
  await page.route('**/api/dashboard?**', route => {
    const date = new URL(route.request().url()).searchParams.get('date')!;
    const payload = dashboardPayload(date);
    const {dailySummary, recovery} = payload.normalized;
    Object.assign(recovery, {steps:null,stepGoal:null});
    Object.assign(dailySummary, {date, steps:null, moderateMinutes7d:null, vigorousMinutes7d:null,
      intensityDays7d:0, intensityCompleteDays7d:0});
    if (date === '2026-03-29') Object.assign(dailySummary, {steps:0, stepGoal:8000});
    if (date === '2026-03-28') Object.assign(dailySummary, {
      moderateMinutes7d:0, vigorousMinutes7d:0, intensityDays7d:7, intensityCompleteDays7d:7});
    if (date === '2026-03-27') Object.assign(dailySummary, {
      moderateMinutes7d:12, vigorousMinutes7d:15, intensityDays7d:3, intensityCompleteDays7d:1});
    return route.fulfill({json:payload});
  });
  await page.goto('/');
  await page.locator('.ov-more > summary').filter({hasText:'Ciljevi i potrošnja energije'}).click();
  const steps = page.locator('#steps-goal-ring'), minutes = page.locator('#exercise-goal-ring');
  await expect(steps).toBeVisible();
  const coverage = page.locator('#health-overview-coverage');
  await expect(coverage).toHaveText('2/3');
  await expect(page.locator('.health-overview-coverage')).toContainText('San, oporavak i aktivnost');
  await expect(steps).toContainText('Nema mjerenja');
  await expect(minutes.locator('.goal-ring-center b')).toHaveText('—');
  await expect(minutes).toHaveAccessibleDescription(/Zapisi za 0\/7 dana/);
  await page.locator('#date').fill('2026-03-29');
  await expect(steps).toHaveAccessibleName(/0 \/ 8.000 koraka.*0% cilja/);
  await expect(coverage).toHaveText('3/3');
  await page.locator('#date').fill('2026-03-28');
  await expect(minutes.locator('.goal-ring-center b')).toHaveText('0');
  await expect(minutes).toHaveAccessibleName(/0 \/ 150 min.*0% cilja/);
  await expect(minutes).toHaveAccessibleDescription(/Zapisi za 7\/7 dana/);
  await expect(coverage).toHaveText('3/3');
  await page.locator('#date').fill('2026-03-27');
  await expect(minutes).toHaveAccessibleName(/42 \/ 150 min.*Djelomičan zbroj/);
  await expect(minutes).not.toContainText(/Još|% cilja/);
  await expect(minutes).toHaveAccessibleDescription(/Zapisi za 3\/7 dana.*Obje vrste minuta za 1\/7 dana/);
  await expect(coverage).toHaveText('3/3');
  for (const selector of ['#app-content','.health-deep-summary','#activity-goals']) {
    expect(await page.locator(selector).evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test('different titles on one date keep their own Runna source and timestamp in Zagreb', async ({page}) => {
  await mockDashboardApi(page);
  const day = '2026-03-30';
  await page.clock.setFixedTime(new Date(day+'T12:00:00Z'));
  await page.route('**/api/dashboard?**', route => {
    const payload = dashboardPayload(day);
    Object.assign(payload.sources.runnaCalendar, {fetchedAt:day+'T05:30:00Z'});
    const next = {title:'Tempo 8 km', date:day, allDay:true, distanceKm:8};
    Object.assign(payload.normalized.runnaSchedule, {nextRun:next, upcomingRuns:[next], referenceDate:day});
    return route.fulfill({json:payload});
  });
  await page.route('**/api/analytics/training-decision', route => route.fulfill({json:{
    ok:true,date:day,mode:'current',anchorId:null,treadmill:false,metrics:{},loads:[],rules:[],alternatives:[],
    plans:[{title:'Easy Run 5 km',distanceKm:5,durationMinSeconds:null,lastSeen:'2026-03-29T22:15:00Z'}],
  }}));
  await page.goto('/#training-plan');
  const archive = page.locator('#training-decision .plan'), live = page.locator('#schedule .next-run');
  await expect(archive).toContainText('Easy Run 5 km');
  await expect(archive).toContainText(/Runna · lokalna arhiva · zadnji zapis 30\.\s*0?3\..*00:15/);
  await expect(live).toContainText('Tempo 8 km');
  await expect(live).toContainText(/Runna · aktualni raspored.*30\.\s*0?3\..*07:30/);
  await expect(live).not.toContainText('Easy Run');
});
