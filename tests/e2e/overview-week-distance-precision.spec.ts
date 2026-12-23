import {test,expect} from '@playwright/test';import {mockDashboardApi} from './fixtures';
const end='2026-12-13',start='2026-12-07';
const specs=[
  {date:'2026-12-09',id:'6609',name:'Normal distance',m:1234,text:'1,23 km'},
  {date:'2026-12-10',id:'6610',name:'Rounding boundary',m:5,text:'0,01 km'},
  {date:'2026-12-11',id:'6611',name:'Unknown distance',m:null,text:'Tr\u010danje'},
  {date:'2026-12-12',id:'6612',name:'Measured zero',m:0,text:'0 km'},
  {date:'2026-12-13',id:'6613',name:'Short measured run',m:4,text:'<0,01 km'}
];
test('weekly day and activity details distinguish a measured four metres, zero and no distance',async({page,hasTouch})=>{
  await page.clock.setFixedTime(new Date(end+'T11:00:00Z'));await mockDashboardApi(page,{expandedOverview:true});
  await page.route('**/api/analytics/overview-week?**',r=>{
    const d0=new URL(r.request().url()).searchParams.get('start')!;
    const days=Array.from({length:7},(_,i)=>{const date=new Date(Date.parse(d0+'T12:00Z')+i*86400000).toISOString().slice(0,10),s=specs.find(v=>v.date===date);
      const activities=s?[{id:s.id,date:date+'T07:30:00+01:00',name:s.name,isRun:true,type:'running',distanceMeters:s.m,durationSeconds:120}]:[];
      return {date,plans:[],activities,activityCoverage:'complete',planCoverage:'complete'}});
    return r.fulfill({json:{ok:true,start:d0,end:days[6].date,today:end,days,totals:{plannedKm:null,actualKm:null,remainingKm:null,planned:0,completed:0,seconds:600,partial:true}}});
  });
  const got=page.waitForResponse(r=>r.url().includes('/api/analytics/overview-week?start='+start)&&r.status()===200);
  await page.goto('/');const raw=(await(await got).json()).days;expect(raw.slice(2).map((d:any)=>d.activities[0].distanceMeters)).toEqual([1234,5,null,0,4]);
  for(const s of specs){
    const tile=page.locator('[data-wk-day][data-date="'+s.date+'"]');await expect.soft(tile.locator('strong')).toHaveText(s.text,{timeout:1600});
    if(s.m!=null)await expect.soft(tile).toHaveAttribute('title',new RegExp('Otr\u010dano '+s.text.replace('.','\\.')),{timeout:1200});
  }
  for(const s of specs.slice(2).reverse()){
    const tile=page.locator('[data-wk-day][data-date="'+s.date+'"]');await tile.evaluate((e:HTMLElement)=>e.scrollIntoView({block:'center',behavior:'instant'}));await expect.poll(()=>tile.evaluate((e:HTMLElement)=>{const b=e.getBoundingClientRect();return e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));})).toBe(true);
    if(hasTouch){const b=(await tile.boundingBox())!;await page.touchscreen.tap(b.x+b.width/2,b.y+b.height/2);}else{await tile.focus();await page.keyboard.press('Enter');}
    const sheet=page.locator('dialog:modal .wk-modal'),head=sheet.getByRole('heading',{name:new RegExp(s.name)});await expect(head).toBeVisible();
    const line=head.locator('..').locator('p').first();if(s.m===null)await expect.soft(line).not.toContainText(' km');else await expect.soft(line).toContainText(s.text,{timeout:1200});
    await expect(head.locator('..').locator('[data-wk-analysis]')).toHaveAttribute('href',new RegExp('activity='+s.id+'&'));
    await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);
  }
});
