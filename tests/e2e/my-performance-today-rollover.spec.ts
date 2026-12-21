import {test, expect} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';

// A historical report's "today" is accurate when fetched, not a clock for later actions.
for (const cross of [false, true]) test('My Performance returns to the current Zagreb day at activation; crosses year: '+cross, async ({page}) => {
  const prior='2026-12-30', opened='2026-12-31', next='2027-01-01';
  let calendar=opened; const days:string[]=[];
  await page.clock.setFixedTime(new Date('2026-12-31T22:59:40Z'));
  await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));
  await mockDashboardApi(page);
  await page.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(new URL(r.request().url()).searchParams.get('date')||calendar)}));
  await page.route('**/api/analytics/run-performance?**',r=>{
    const d=new URL(r.request().url()).searchParams.get('day')!;days.push(d);
    return r.fulfill({json:{ok:true,day:d,days:28,first:prior,start:prior,today:calendar,current:d===calendar,
      plan:null,saved:null,runs:[],comparisons:[],validation:[],error:{pace:{value:null,n:0},pulse:{value:null,n:0}}}});
  });
  await page.goto('/#my-performance');
  const date=page.locator('#date'),root=page.locator('#my-performance-root');
  const today=root.getByRole('button',{name:'Vrati se na danas'});
  await expect(root.locator('section.prep')).toBeVisible();await expect(date).toHaveValue(opened);
  if(await date.evaluate(e=>(e as HTMLInputElement).type)==='text'){
    await date.click();await page.keyboard.press('Control+a');await page.keyboard.type(prior);
  } else {
    const dayField=await date.evaluate(()=>new Intl.DateTimeFormat(undefined,{year:'numeric',month:'numeric',day:'numeric'})
      .formatToParts(new Date(2026,11,31)).filter(s=>s.type!=='literal').findIndex(s=>s.type==='day'));
    expect(dayField).toBeGreaterThanOrEqual(0);
    await date.click({position:{x:12,y:10}});
    for(let i=0;i<3;i++)await page.keyboard.press('ArrowLeft');
    for(let i=0;i<dayField;i++)await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
  }
  await expect(date).toHaveValue(prior);await page.keyboard.press('Tab');
  await expect(today).toBeVisible();expect(days).toContain(prior);
  if(cross){calendar=next;await page.clock.setFixedTime(new Date('2026-12-31T23:00:20Z'));}
  const at=days.length;
  await today.click();
  await expect(date).toHaveValue(calendar);await expect.poll(()=>days.slice(at)).toContain(calendar);
});
