import {test,expect} from '@playwright/test'
import {mockDashboardApi} from './fixtures'
test.use({serviceWorkers:'block',reducedMotion:'reduce'})
test('Opened Hill chart checks local archive on existing poll and accepts new dated point without manual action',async({page})=>{
 const end='2026-12-24';const day=(n:number)=>new Date(Date.parse(end)-n*86400000).toISOString().slice(0,10)
 await page.clock.install({time:new Date(end+'T10:00:00Z')})
 await page.route('**/api/**',r=>r.fulfill({json:{ok:false}})); await mockDashboardApi(page)
 const native=Array.from({length:90},(_,i)=>({date:day(89-i),score:i===87?47:null,strength:null,endurance:null,vo2:null}))
 let localCalls=0,nativeCalls=0,present=false,denied=false
 await page.route('**/api/analytics/hill-score**',r=>{nativeCalls++;return r.fulfill({json:{ok:true,updated:end+'T08:00:00+01:00',refreshing:false,progress:null,retryAfter:0,issues:[],message:null,stale:false,snapshot:{start:day(89),end,days:native,activities:[]}}})})
 await page.route('**/api/analytics/hill-history?**',r=>{localCalls++;return denied?r.fulfill({status:503,headers:{'X-Studio-Archive-Scope':'unavailable'},json:{detail:'unavailable'}}):r.fulfill({json:{ok:true,contract:'hill-dated-v1',scope:'account',initialized:true,end,days:Array.from({length:365},(_,i)=>({date:day(364-i),score:present&&i===363?52:null,strength:null,endurance:null,vo2:null}))}})})
 await page.goto('/#hill-score');const root=page.locator('#hill-score-root'), slider=root.getByRole('slider',{name:'Odaberi dan na grafu'})
 await expect(slider).toHaveAttribute('max','4');await expect(root.locator('.hill-score b')).toHaveText('47')
 await expect.poll(()=>localCalls).toBe(1)
 present=true
 await page.clock.fastForward(61000)
 await expect(slider).toHaveAttribute('max','5');await expect(root.locator('.hill-score b')).toHaveText('52')
 expect(localCalls).toBe(2)
 expect(nativeCalls).toBe(2)
 denied=true
 await page.clock.fastForward(61000)
 await expect(slider).toHaveAttribute('max','4');await expect(root.locator('.hill-score b')).toHaveText('47')
 expect(localCalls).toBe(3)
})

test('Rapid sequential pageshow and navigation reuse scheduled Hill poll, explicit force still works',async({page})=>{
 const end='2026-12-24';const day=(n:number)=>new Date(Date.parse(end)-n*86400000).toISOString().slice(0,10);
 await page.clock.install({time:new Date(end+'T10:00:00Z')});
 await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}));await mockDashboardApi(page);
 const native=Array.from({length:90},(_,i)=>({date:day(89-i),score:i===87?47:null,strength:null,endurance:null,vo2:null}));
 let nativeCalls=0,localCalls=0;
 await page.route('**/api/analytics/hill-score**',r=>{nativeCalls++;return r.fulfill({json:{ok:true,updated:end+'T08:00:00+01:00',refreshing:false,progress:null,retryAfter:0,issues:[],message:null,stale:false,snapshot:{start:day(89),end,days:native,activities:[]}}})});
 await page.route('**/api/analytics/hill-history?**',r=>{localCalls++;return r.fulfill({json:{ok:true,contract:'hill-dated-v1',scope:'account',initialized:true,end,days:Array.from({length:365},(_,i)=>({date:day(364-i),score:null,strength:null,endurance:null,vo2:null}))}})});
 await page.goto('/#hill-score');const root=page.locator('#hill-score-root');await expect(root.locator('.hill-score b')).toHaveText('47');
 const refresh=root.locator('.hill-sync button');await expect(refresh).toBeEnabled();await expect.poll(()=>localCalls).toBe(1);
 const before=nativeCalls;
 await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));await page.clock.runFor(1000);
 await page.evaluate(()=>window.dispatchEvent(new Event('dashboard:navigation')));await page.clock.runFor(1000);
 expect(nativeCalls).toBe(before);expect(localCalls).toBe(1);
 const explicit=page.waitForRequest(r=>r.url().includes('/api/analytics/hill-score?force=true'));
 await refresh.click();await explicit;await expect.poll(()=>nativeCalls).toBe(before+1);
 await expect(refresh).toBeEnabled();
 await page.clock.setSystemTime(new Date('2026-12-25T10:00:00Z'));
 await page.evaluate(()=>window.dispatchEvent(new Event('dashboard:navigation')));
 await expect.poll(()=>nativeCalls).toBe(before+2);
});

for(const newest of [false,true]) test('Dated VO2 overrides native snapshot and only real newer measurements extend the chart: '+newest,async({page})=>{
 const end='2026-12-24';const day=(n:number)=>new Date(Date.parse(end)-n*86400000).toISOString().slice(0,10);
 await page.clock.install({time:new Date(end+'T10:00:00Z')});
 await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}));await mockDashboardApi(page);
 const native=Array.from({length:90},(_,i)=>({date:day(90-i),score:i===89?47:null,strength:null,endurance:null,vo2:i===89?59:null}));
 let localCalls=0;
 await page.route('**/api/analytics/hill-score**',r=>r.fulfill({json:{ok:true,updated:day(1)+'T08:00:00+01:00',refreshing:false,progress:null,retryAfter:0,issues:[],message:null,stale:false,snapshot:{start:day(90),end:day(1),days:native,activities:[]}}}));
 await page.route('**/api/analytics/hill-history?**',r=>{localCalls++;expect(new URL(r.request().url()).searchParams.get('day')).toBe(end);return r.fulfill({json:{ok:true,contract:'hill-dated-v1',scope:'account',initialized:true,end,days:Array.from({length:365},(_,i)=>({date:day(364-i),score:null,strength:null,endurance:null,vo2:i===363?61:i===364&&newest?62:null}))}});});
 await page.goto('/#hill-score');const root=page.locator('#hill-score-root');await expect.poll(()=>localCalls).toBe(1);
 await root.locator('.hill-part').last().click();const slider=root.getByRole('slider',{name:'Odaberi dan na grafu'});
 await slider.press('End');await expect(root.locator('.hill-hero time')).toHaveAttribute('datetime',newest?end:day(1));
 await expect(slider).toHaveAttribute('aria-valuetext',new RegExp(newest?'62':'61'));
 if(newest){await slider.press('ArrowLeft');await expect(root.locator('.hill-hero time')).toHaveAttribute('datetime',day(1));await expect(slider).toHaveAttribute('aria-valuetext',/61/);}
 await expect(root.locator('.hill-day-dot')).toHaveCount(newest?2:1);
});
