import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// Keep WebKit requests inside the synthetic routes after the first page loads.
test.use({serviceWorkers:'block'});

for(const route of ['overview','nutrition-overview'] as const){
  test(`${route}: passive navigation does not admit a source refresh; explicit action is coalesced`, async ({page})=>{
    await page.setViewportSize({width:390,height:844});
    await mockDashboardApi(page);
    await page.clock.setFixedTime(new Date('2026-12-24T12:00:00Z'));
    const sourceCalls:string[]=[], forceCalls:string[]=[], dashboardReads:string[]=[];
    const errors:string[]=[];page.on('pageerror',err=>errors.push(err.message));
    page.on('request',req=>{
      const endpoint=new URL(req.url());
      if(endpoint.pathname==='/api/dashboard'||endpoint.pathname==='/api/nutrition/energy'||endpoint.pathname==='/api/nutrition/diary'){
        dashboardReads.push(endpoint.pathname);
        if(endpoint.searchParams.get('force'))forceCalls.push(req.url());
      }
    });
    await page.route('**/api/source-refresh',r=>{
      sourceCalls.push(r.request().method());
      const pending=r.request().method()==='POST';
      return r.fulfill({json:{ok:true,enabled:true,pending,running:false,state:pending?'idle':'received',completedCycles:pending?0:1,registered:6,accepted:true}});
    });
    if(route==='nutrition-overview'){
      await page.route('**/api/nutrition/profile',r=>r.fulfill({json:{ok:true,data:{version:1}}}));
      await page.route('**/api/nutrition/diary?**',r=>{
        const date=new URL(r.request().url()).searchParams.get('date');
        const nutrients={kcal:'401',protein:'28',carbs:'70',fat:'13',fiber:'5'};
        return r.fulfill({json:{ok:true,data:{date,complete:false,entries:[],nutrients,
          comparableNutrients:nutrients,targets:{calories:2000,calorieGoalMode:'garmin'}}}});
      });
      await page.route('**/api/nutrition/energy?**',r=>{
        const date=new URL(r.request().url()).searchParams.get('date');
        return r.fulfill({json:{ok:true,data:{date,source:'Garmin test',status:'available',workoutStatus:'available',
          provisional:true,fetchedAt:null,totalCalories:2200,activeCalories:400,restingCalories:1800,
          localEstimate:null,history:[]}}});
      });
    }
    await page.goto(route==='overview'?'/':'/#nutrition-overview');
    if(route==='overview'){
      await expect(page.locator('#dashboard-view-overview')).toBeVisible();
      await expect(page.locator('#startup-status')).toHaveCount(0);
      await page.locator('#date').fill('2026-12-23');
      await page.locator('#date').dispatchEvent('change');
      await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date','2026-12-23');
    }else{
      await expect(page.getByRole('heading',{name:'Moj dan'})).toBeVisible();
    }
    expect(sourceCalls).toEqual([]);
    const button=route==='overview'?page.locator('#refresh'):page.getByRole('button',{name:/Osvje.i prehranu/i});
    await expect(button).toBeVisible();
    const readsBefore=dashboardReads.length;
    // Same event loop: even before a disable state paints, one explicit action.
    await button.evaluate(el=>{el.dispatchEvent(new MouseEvent('click',{bubbles:true}));el.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
    await expect.poll(()=>sourceCalls,{timeout:12_000}).toEqual(['POST','GET']);
    await expect.poll(()=>dashboardReads.length).toBeGreaterThan(readsBefore);
    expect(forceCalls).toEqual([]);
    expect(errors).toEqual([]);
  });
}
