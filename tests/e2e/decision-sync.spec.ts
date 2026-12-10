import {test,expect} from '@playwright/test';
import {dashboardPayload,mockDashboardApi} from './fixtures';

test('same-day return reads the selected history anchor and treadmill policy',async({page})=>{
 await mockDashboardApi(page);
 const runs=['101','102'].map(id=>({id,name:'Polazište '+id,date:'2026-10-30',type:'treadmill_running',isRun:true,distanceMeters:5000,paceSecondsPerKm:312,avgHeartRate:132,elevationGain:null}));
 await page.route('**/api/analytics/activities?**',route=>{
   const params=new URL(route.request().url()).searchParams;
   const run=runs.find(r=>r.id===params.get('reference'));
   return route.fulfill({json:{ok:true,items:runs,total:2,suggestions:[],comparison:run?{
     ...run,activityId:run.id,subtype:run.type,criteria:{days:Number(params.get('windowDays'))},groups:[],dynamics:{}
   }:null}});
 });
 await page.route('**/api/analytics/running-history/*',route=>{
   const id=new URL(route.request().url()).pathname.split('/').pop();
   return route.fulfill({json:{ok:true,anchor:runs.find(r=>r.id===id),start:'2026-08-08',end:'2026-10-30',criteria:{},missingAnchorFields:[],coverage:{completeDays:20,expectedDays:84},groups:['paceSecondsPerKm','avgHeartRate'].map(metric=>({metric,count:0,distinctDates:0,reasons:{},accepted:[]}))}});
 });
 const reads:{anchor:string|null;treadmill:boolean}[]=[];
 let delay=false,release!:()=>void,started!:()=>void;
 const gate=new Promise<void>(r=>release=r),seen=new Promise<void>(r=>started=r);
 await page.route('**/api/analytics/training-decision',async route=>{
   const body=route.request().postDataJSON();reads.push(body);
   const res=await route.fetch(),json=await res.json();
   if(body.anchor)json.longitudinal={id:body.anchor,date:'2026-10-30',findings:[{metric:'averagePower',delta:Number(body.anchor)+(body.treadmill?10:0),unit:'W'}]};
   if(delay&&body.anchor==='101'){started();await gate}
   await route.fulfill({json}).catch(()=>{});
 });
 await page.goto('/?scope=decision');
 const box=page.locator('#training-decision'),overview=page.locator('#dashboard-tab-overview'),training=page.locator('#dashboard-tab-performance');
 await box.locator(':scope > summary').click();await expect(box.getByLabel('Kako se danas osjećaš?')).toBeVisible();
 const day=await page.locator('#date').inputValue();
 await page.evaluate(()=>document.getElementById('app-content')!.scrollTo({top:320,behavior:'instant'}));
 const previousScroll=await page.evaluate(()=>document.getElementById('app-content')!.scrollTop);
 await training.click();await page.locator('#performance-trends-disclosure > summary').click();await page.locator('#running-comparison > summary').click();
 async function choose(id:string){
   await page.locator('#compare-run-'+id).check();
   await page.getByText('Povijest usporedivih trčanja',{exact:true}).click();
   await page.getByRole('button',{name:'Odaberi kao kontekst današnjeg treninga'}).click();
 }
 const n=reads.length;
 await choose('101');expect(reads).toHaveLength(n);await overview.click();
 await expect.poll(()=>reads.at(-1)?.anchor).toBe('101');
 await expect(overview).toBeFocused();
 await expect.poll(()=>page.evaluate(()=>document.getElementById('app-content')!.scrollTop)).toBeCloseTo(previousScroll,0);
 await box.getByText('Izvori i prethodni dani',{exact:true}).click();
 await expect(box).toContainText('101 W');
 delay=true;await box.getByRole('button',{name:'Ponovno pročitaj lokalne zapise'}).click();await seen;
 await training.click();await page.getByRole('button',{name:'Očisti odabir'}).click();await choose('102');
 await page.goBack();await expect(overview).toHaveAttribute('aria-selected','true');
 await expect.poll(()=>reads.at(-1)?.anchor).toBe('102');release();
 const details=box.getByText('Izvori i prethodni dani',{exact:true});
 if(await details.locator('..').getAttribute('open')===null)await details.click();
 await expect(box).toContainText('102 W');
 await page.goForward();await expect(training).toHaveAttribute('aria-selected','true');
 await page.getByRole('button',{name:'Usporedi zabilježene treninge na traci'}).click();
 await page.getByRole('button',{name:'Odaberi kao kontekst današnjeg treninga'}).click();
 await overview.click();await expect.poll(()=>reads.at(-1)?.treadmill).toBe(true);
 await expect(box).toContainText('112 W');await box.getByRole('button',{name:'Ukloni odabir'}).click();
 await expect.poll(()=>reads.at(-1)?.anchor).toBe(null);await expect(box).not.toContainText('112 W');
 await expect(page.locator('#date')).toHaveValue(day);
});

test('published dashboard replaces a local read, coalesces events and stays lazy when closed',async({page})=>{
 await mockDashboardApi(page);
 const reads:string[]=[];
 let slow=false,release!:()=>void,started!:()=>void;
 const gate=new Promise<void>(r=>release=r),seen=new Promise<void>(r=>started=r);
 await page.route('**/api/analytics/training-decision',async route=>{
   const body=route.request().postDataJSON(); reads.push(body.day);
   const rev=reads.length, res=await route.fetch(),json=await res.json();
   if(slow){slow=false;started();await gate}
   json.plans=[{title:'Snimka '+rev,distanceKm:null,durationMinSeconds:null,lastSeen:body.day}];
   await route.fulfill({json}).catch(()=>{});
 });
 await page.goto('/');const box=page.locator('#training-decision'),summary=box.locator(':scope > summary');
 await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-ready-state','ready');
 expect(reads).toHaveLength(0);await summary.click();await expect(box).toContainText('Snimka 1');
 await box.getByLabel('Namjera treninga').selectOption('easy');await expect(box).toContainText('Snimka 2');
 await box.getByLabel('Kako se danas osjećaš?').selectOption('well');await expect(box).toContainText('Snimka 3');
 const stamp=await box.getByText(/^Potvrda osjećaja/).innerText();
 // Resume completes a local read before the dashboard's newer source payload arrives.
 await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await expect(box).toContainText('Snimka 4');
 await page.locator('#refresh').click();await expect(box).toContainText('Snimka 5');
 slow=true;const button=box.getByRole('button',{name:'Ponovno pročitaj lokalne zapise'});
 await button.click();await seen;
 const publish=()=>page.evaluate(()=>{
   const payload={date:(document.getElementById('date') as HTMLInputElement).value};
   for(let i=0;i<4;i++)window.dispatchEvent(new CustomEvent('analytics:dashboard',{detail:payload}));
 });
 await publish();await expect(box).toContainText('Snimka 7');release();
 await expect(button).toBeFocused();await expect(box.getByLabel('Namjera treninga')).toHaveValue('easy');
 await expect(box.getByText(/^Potvrda osjećaja/)).toHaveText(stamp.replace(/\s+/g,' '));
 await expect(button).toBeInViewport();
 await summary.click();await publish();await page.waitForTimeout(150);expect(reads).toHaveLength(7);
 await summary.click();await expect(box).toContainText('Snimka 8');
});

test('open decision rechecks freshness and midnight without advancing the selected date',async({page})=>{
 await mockDashboardApi(page);let count=0;
 await page.route('**/api/analytics/training-decision',async route=>{
   const res=await route.fetch(),json=await res.json();count++;
   const start=count===1?'2026-03-28T22:54:59Z':count===2?'2026-03-28T22:59:59Z':'2026-03-28T23:00:00Z';
   json.calculatedAt=start; json.nextReviewAt=count<=2?new Date(Date.parse(start)+1500).toISOString():null;
   json.mode=count===3?'historical':'current';
   json.status=['context_available','insufficient','retrospective'][count-1];
   await route.fulfill({json});
 });
 await page.goto('/');const box=page.locator('#training-decision'),date=page.locator('#date');
 await expect(date).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
 const day=await date.inputValue();await box.locator(':scope > summary').click();
 await expect(box).toContainText('Dostupan je kontekst');
 await expect(box).toContainText('Nedovoljno aktualnih podataka');
 await expect(box).toContainText('Retrospektivni kontekst');await expect(date).toHaveValue(day);
 await expect(box.getByLabel('Kako se danas osjećaš?')).toHaveCount(0);expect(count).toBe(3);
});

test('a retained dashboard still publishes the source attempt to the open local decision',async({page})=>{
 await mockDashboardApi(page);
 await page.route('**/api/dashboard**',async route=>{
   const args=new URL(route.request().url()).searchParams;
   if(args.get('force')!=='1')return route.fallback();
   const payload=dashboardPayload(args.get('date')!);
   return route.fulfill({json:{...payload,sources:{dailySummaries:{ok:false}}}});
 });
 let attempts=0;
 page.on('request',req=>{if(new URL(req.url()).pathname==='/api/analytics/training-decision')attempts++});
 await page.setViewportSize({width:320,height:740});await page.goto('/');
 const box=page.locator('#training-decision');
 await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-ready-state','ready');
 await box.locator(':scope > summary').click();await expect(box.getByText(/^Izračunato/)).toBeVisible();
 expect(attempts).toBe(1);await page.locator('#refresh').click();await expect.poll(()=>attempts).toBe(2);
 await expect(box.getByText(/^Izračunato/)).toBeVisible();
 const read=box.getByRole('button',{name:'Ponovno pročitaj lokalne zapise'});
 await read.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 const button=await read.boundingBox(),dock=await page.locator('.navigation-dock').boundingBox();
 expect(button!.y+button!.height).toBeLessThan(dock!.y);
});
