import {compareRuns,runTab} from './run-navigation';
import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// Keep the direct navigation and cached return on the same mocked API in WebKit.
test.use({serviceWorkers:'block'});

test('a direct run analysis visit opens the linked reference, then the selected run on a cached return', async ({page}) => {
  const day = '2026-10-31';
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
  await mockDashboardApi(page);

  const run = {id:'1001', date:day, name:'Lagano trčanje', type:'running', isRun:true,
    distanceMeters:5000, durationSeconds:1575, paceSecondsPerKm:315, avgHeartRate:122, rpe:null};
  // The dashboard fixture starts with a sauna and only lists IDs 1000–1011.
  const prior = {...run, id:'2001', date:'2026-10-24', name:'Ranije trčanje uz rijeku',
    durationSeconds:1635, paceSecondsPerKm:327};
  const empty = {value:null, knownSum:null, covered:0, total:0, estimated:false};
  const metrics = {kcal:{...empty,unit:'kcal'}, carbs:{...empty,unit:'g',recorded:empty}};
  const food = {date:'2026-10-30', complete:false, entryCount:0, metrics, targets:{}};
  const context = {metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},
    previousTraining:{date:food.date,load:null,activityCoverage:false,activityCount:0}};
  const nutrition = (referenceDays:number) => {
    const contrast = {reference:null,delta:null,availableDays:0,referenceDays,estimatedDays:0,reason:'empty_current_diary'};
    return {carbs:{...contrast,current:metrics.carbs,basis:'eu'}, kcal:{...contrast,current:metrics.kcal},
      recordedCarbs:{...contrast,current:metrics.carbs,basis:'recorded'}};
  };
  const pace = {metric:'paceSecondsPerKm', count:1, distinctDates:1, current:315, reference:327, delta:-12,
    threshold:5, unit:'s/km', status:'available', mad:0, notable:false, carbBasis:'recordedCarbs',nutrition:nutrition(1),
    references:[{run:prior,food:{...food,date:'2026-10-23'},context}]};
  const pulse = {metric:'avgHeartRate', count:0, distinctDates:0, current:122, reference:null, delta:null,
    threshold:3, unit:'bpm', status:'noReference', mad:null, notable:false, carbBasis:'recordedCarbs',
    nutrition:nutrition(0), references:[]};
  await page.route('**/api/analytics/training-nutrition?**', route=>route.fulfill({json:{
    ok:true, date:day, start:prior.date, windowDays:7, food, context,
    coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true},
    workouts:[{run,groups:[pace,pulse],mixed:false,verdict:'inconclusive'}],
  }}));
  const requests:string[] = [];
  const analysisLink=page.locator('#activity-conditions-root').getByRole('link',{name:'Otvori analizu trčanja'});
  await page.route('**/api/activities/*', route => {
    const id = new URL(route.request().url()).pathname.split('/').pop()!;
    requests.push(id);
    const activity = [run,prior].find(item=>item.id===id);
    if (!activity) return route.fallback();
    return route.fulfill({json:{ok:true,activity:{...activity,name:'Detalji · '+activity.name},detail:{}}});
  });

  await page.goto('/#run-analysis');
  const panel = page.locator('#dashboard-view-performance section#run-analysis #run-analysis-panel');
  await expect(panel.getByRole('link',{name:'Detalji aktivnosti'})).toBeVisible();
  await compareRuns(panel,'similar');
  await panel.getByText('Referentna trčanja, dnevnik i pokrivenost',{exact:true}).click();
  await panel.getByRole('link',{name:prior.name}).click();
  await expect(page).toHaveURL(/#activity-details$/);
  await expect(page.locator('#activity-name')).toHaveText('Detalji · '+prior.name);
  await expect(analysisLink).toHaveAttribute('href','#run-analysis');
  await expect(page.locator('#activity-date')).toContainText(/24\.\s*10/);
  await expect(page.locator('#date')).toHaveValue(day);

  await page.goBack();
  await expect(page).toHaveURL(/#run-analysis$/);
  await runTab(panel,'Pregled');
  await panel.getByRole('link',{name:'Detalji aktivnosti'}).click();
  await expect(page.locator('#activity-name')).toHaveText('Detalji · '+run.name);
  await expect(analysisLink).toBeVisible();
  await expect(page.locator('#activity-date')).toContainText(/31\.\s*10/);
  await expect(page.locator('.activity-select[aria-pressed="true"]')).toHaveAttribute('data-activity-id',run.id);
  expect(requests).toEqual([prior.id,run.id]);
});
