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
  await mockDashboardApi(page,{expandedOverview:true});
  const day = '2026-03-30';
  await page.clock.setFixedTime(new Date(day+'T12:00:00Z'));
  await page.route('**/api/dashboard?**', r=>{
    const p=dashboardPayload(day);
    Object.assign(p.normalized.sleep,{totalSeconds:25200});
    Object.assign(p.normalized,{recoveryTrends:[
      {date:day,sleepSeconds:25200}, {date:day,sleepSeconds:10000},
      {date:'2026-03-29-bad',sleepSeconds:600}, {date:'2026-03-23',sleepSeconds:21600}]});
    return r.fulfill({json:p});
  });
  await page.goto('/#health-overview');
  await expect(page).toHaveURL(/#overview-today$/);
  await page.locator('[data-health=sleep]').first().click();
  await page.locator('[data-hx-span="28"]').click();
  const chart=page.getByRole('slider',{name:'Dan mjerenja'});
  await expect(chart).toHaveAttribute('aria-valuemax','28');
  await chart.press('End');
  const weeks:string[][]=[[],[]];
  for(let i=0;i<14;i++){
    const expected=28-i;
    await expect(chart).toHaveAttribute('aria-valuenow',String(expected));
    const label=(await chart.getAttribute('aria-valuetext'))!;
    if(!label.includes('nema mjerenja'))weeks[Math.floor(i/7)].push(label);
    if(i<13)await chart.press('ArrowLeft');
  }
  expect(weeks.map(values=>values.length)).toEqual([1,1]);
  expect(weeks[0][0]).toMatch(/30\..*7\s*h/);
  expect(weeks[1][0]).toMatch(/23\..*6\s*h/);
});

test('weekly coverage and goal rings agree for missing, zero, partial and fallback data', async ({page}) => {
  await mockDashboardApi(page,{expandedOverview:true});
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
  await page.goto('/#day-movement');
  const goals=page.locator('#day-movement'), steps=goals.locator('[data-goal="0"] b'), minutes=goals.locator('[data-goal="2"] b');
  const setDay=async(day:string)=>{
    const date=page.locator('#date');await date.fill(day);await date.press('Tab');
    await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date',day);
  };
  await expect(steps).toHaveText('—');await expect(minutes).toHaveText('—');
  await setDay('2026-03-29');
  await expect(steps).toHaveText('0');await expect(goals.locator('[data-goal="0"]')).toContainText('8.000');
  await expect(minutes).toHaveText('—');
  await setDay('2026-03-28');
  await expect(minutes).toHaveText('0');
  await goals.locator('[data-goal="2"]').click();
  const detail=page.getByRole('dialog',{name:/Intenzitet/});
  await expect(detail).toContainText(/0\s*% cilja/);
  await page.keyboard.press('Escape');
  await setDay('2026-03-27');
  await expect(minutes).toHaveText('42');await expect(goals).toContainText('3/7 dana');
  await goals.locator('[data-goal="2"]').click();
  await expect(detail).toContainText('Prema dostupnim zapisima');
  await expect(detail).toContainText('Točan broj preostalih minuta nije poznat');
  await page.keyboard.press('Escape');
  for(const scope of [goals,page.locator('#app-content')]){
    expect(await scope.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test('different titles on one date keep their own Runna source and timestamp in Zagreb', async ({page}) => {
  await mockDashboardApi(page,{expandedOverview:true});
  const day='2026-03-30';
  await page.clock.setFixedTime(new Date(day+'T12:00:00Z'));
  const session=(id:string,title:string,start:string,archived:boolean,distanceKm:number)=>({
    id,revision:'q1',date:day,title,start,allDay:false,distanceKm,archived,lastSeen:start,
    durationRangeSeconds:null,durationSeconds:null,description:'',distanceStatus:'known',
    intervalDistanceKm:null,runnaUrl:null,previousKm:null,changed:false,
    link:{state:'none',activityId:null,version:0,candidates:[]}
  });
  const plans=[session('archive','Easy Run 5 km','2026-03-29T22:15:00Z',true,5),
    session('live','Tempo 8 km','2026-03-30T05:30:00Z',false,8)];
  await page.route('**/api/analytics/overview-week?**',r=>{
    const start=new URL(r.request().url()).searchParams.get('start')!;
    const days=Array.from({length:7},(_,i)=>{
      const date=new Date(Date.parse(start+'T12:00Z')+86400000*i).toISOString().slice(0,10);
      return {date,plans:date===day?plans:[],activities:[],planCoverage:'complete',activityCoverage:'complete'};
    });
    return r.fulfill({json:{ok:true,start,end:days[6].date,today:day,days,
      totals:{plannedKm:13,actualKm:0,planned:2,completed:0,remainingKm:13,partial:false}}});
  });
  await page.goto('/#training-plan');
  await expect(page).toHaveURL(/#day-runna$/);
  const card=page.locator('#day-runna .v1-runna');
  await expect(card.locator('h2')).toHaveText('Easy Run 5 km');
  await expect(card.locator('.top')).toContainText('Arhiva');await expect(card.locator('.top')).toContainText('00:15');
  await card.locator('[data-rp="schedule"]').click();
  const choice=page.locator('[data-rp-index]').filter({hasText:'Tempo 8 km'});
  await expect(choice).toContainText('07:30');await choice.click();
  await expect(card.locator('h2')).toHaveText('Tempo 8 km');
  await expect(card.locator('.top')).toContainText('Planirano');await expect(card.locator('.top')).toContainText('07:30');
  await expect(card.locator('.top')).not.toContainText('00:15');
});
