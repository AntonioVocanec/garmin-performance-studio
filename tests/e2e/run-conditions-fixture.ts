import {expect, type Page} from '@playwright/test';

export async function refreshDuringSelection(page:Page){
  await page.evaluate(()=>new Promise<void>(resolve=>{
    window.dispatchEvent(new Event('dashboard:content-updated'));
    requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
  }));
}

export async function selectOutdoorRun(page:Page){
  // Tab must reveal the real selection without a test-driven scroll or refocus.
  await expect(page.locator('#activity-name')).toHaveText('Sauna');
  await expect(page.locator('#startup-status')).toBeHidden();
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  const activity=page.locator('.activity-select[data-activity-id="1001"]');
  await page.locator('.activity-select[data-activity-id="1000"]').press('Tab');
  await refreshDuringSelection(page);
  await expect(activity).toBeFocused();
  await expect(activity).toBeInViewport({ratio:.99});
  await page.keyboard.press('Enter');
  await expect(page.locator('#activity-name')).toHaveText('Easy run');
}

export async function mockOutdoorPair(page:Page,days:string[]=[]){
  await page.route('**/api/analytics/training-nutrition?**',route=>{
    const date=new URL(route.request().url()).searchParams.get('day')!;
    days.push(date);
    const metric={value:null,knownSum:null,total:0,covered:0,estimated:false};
    const food={date:'2026-10-30',complete:false,entryCount:0,targets:{},
      metrics:{carbs:{...metric,unit:'g',recorded:metric},kcal:{...metric,unit:'kcal'}}};
    return route.fulfill({json:{ok:true,date,start:food.date,windowDays:7,food,
      context:{metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},
        previousTraining:{date:food.date,load:null,activityCoverage:false,activityCount:0}},
      workouts:['1001','1002'].map(id=>({run:{id,type:'running',date,name:'Trčanje '+id,isRun:true,
        paceSecondsPerKm:312,avgHeartRate:139,rpe:null},groups:[],mixed:false,verdict:'unavailable'})),
      coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}}});
  });
}
