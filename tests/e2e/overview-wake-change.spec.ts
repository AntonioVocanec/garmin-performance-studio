import {test,expect,type Page} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
type Value=[string,number,string?];
async function seed(page:Page,points:Value[],wake:string|null='07:00',stale=false,day='2026-12-12',wakeZone='+01:00'){
 const at=(tm:string,z=wakeZone)=>Date.parse(day+'T'+tm+':00'+z);
 await page.clock.setFixedTime(new Date(day+'T08:30:00+01:00'));
 await mockDashboardApi(page);
 await page.addInitScript(()=>{const profile={collapsed:[],metrics:['bb'],detail:{bb:0}};localStorage.setItem('performance-studio.overview.v1.layout',JSON.stringify({desktop:profile,mobile:profile}));});
 const p=dashboardPayload(day);
 Object.assign(p.normalized.sleep,{date:day,startAt:at('00:10'),endAt:wake?at(wake):null});
 Object.assign(p.sources,{sleep:{ok:true,count:1,freshness:stale?'stale':'fresh'},bodyBattery:{ok:true,count:1},bodyBatteryIntraday:{ok:true,count:1}});
 Object.assign(p.normalized.recovery,{date:day,heartRateHistory:{date:day,points:[]},stressHistory:{date:day,points:[]},bodyBatteryHistory:{date:day,latestSource:'bodyBatteryIntraday',points:points.map(([time,level,zone])=>({timestamp:at(time,zone),time,level}))}});
 await page.route('**/api/dashboard?**',r=>r.fulfill({json:p})); await page.goto('/#day-flow');
 // The flow is an events list. The measurements dialog now owns the
 // accessible timeline; only the summary card shows a wake-time delta.
 const battery=page.locator('[data-health=bb]');
 await battery.click();
 await page.locator('[data-hx-span="1"]').click();
 return {card:battery.locator('.metric-caption'),read:page.locator('dialog[open] .hx-top')};
}
test('pre-wake last measurement does not become a post-wake energy change', async({page})=>{
 const x=await seed(page,[['06:45',65],['06:55',70]]);
 await expect(x.read).toContainText('06:55');await expect(x.read.locator('strong')).toHaveText(/^70\b/);
 await expect(x.card).toHaveText('Zadnji uzorak prethodi buđenju');
 await expect(x.read).not.toContainText('Od buđenja');
});
test('the measurement selector displays both pre-wake observations without a wake delta',async({page})=>{
 const x=await seed(page,[['06:45',65],['06:55',70]]);
 const slider=page.getByRole('slider',{name:'Vrijeme uzorka'});
 await slider.press('Home');await expect(slider).toHaveAttribute('aria-valuetext',/06:45.*65/);
 await expect(x.read).not.toContainText('Od buđenja');
 await slider.press('End');await expect(slider).toHaveAttribute('aria-valuetext',/06:55.*70/);
 await expect(x.card).toHaveText('Zadnji uzorak prethodi buđenju');
});
test('a near-wake observation remains usable and a measured zero difference is not missing',async({page})=>{
 const x=await seed(page,[['06:55',70],['07:25',70]]);
 await expect(x.read).toContainText('07:25');await expect(x.card).toHaveText('0 od buđenja');
});
test('real bedtime and wake timestamps without a nearby observed value do not fabricate a change',async({page})=>{
 const x=await seed(page,[['05:45',65],['07:25',80]]);
 await expect(x.read).toContainText('07:25');await expect(x.card).toHaveText('Nema uzorka buđenja');
});
test('at the instant of waking: measured zero and later real change stay present',async({page})=>{
 const x=await seed(page,[['07:00',70],['07:10',75]]);
 await expect(x.read).toContainText('07:10');await expect(x.card).toHaveText('5 od buđenja');
});
for(const stale of [false,true])test((stale?'stale':'missing')+' wake source leaves the level usable without a wake delta',async({page})=>{
 const x=await seed(page,[['07:00',75],['07:25',66]],stale?'07:00':null,stale);
 await expect(x.read).toContainText('07:25');
 await expect(x.read.locator('strong')).toHaveText('66 /100');
 await expect(x.card).toHaveText('Nema uzorka buđenja');
});
test('selecting a genuine pre-wake sample on a complete day never labels it as a waking change',async({page})=>{
 const x=await seed(page,[['06:55',69],['07:25',71]]);
 await expect(x.read).toContainText('07:25');await expect(x.card).toHaveText('2 od buđenja');
 const plot=page.getByRole('slider',{name:'Vrijeme uzorka'});
 await plot.press('Home');await expect(x.read).toContainText('06:55');
 await expect(plot).toHaveAttribute('aria-valuetext',/06:55.*69/);
 await expect(x.read).not.toContainText('Od buđenja');
 await plot.press('End');await expect(plot).toHaveAttribute('aria-valuetext',/07:25.*71/);
});
test('a measured level of zero at the exact confirmed wake remains a real zero change',async({page})=>{
 const x=await seed(page,[['06:45',5],['07:00',0]]);
 await expect(x.read).toContainText('07:00');await expect(x.read.locator('strong')).toHaveText('0 /100');
 await expect(x.card).toHaveText('0 od buđenja');
});
for (const [day,wake,late,wZone,lZone] of [
 ['2026-03-29','03:05','01:59','+02:00','+01:00'],
 ['2026-10-25','02:02','02:57','+01:00','+02:00']
])test('DST: a genuinely earlier observation is not a waking change on '+day,async({page})=>{
 const x=await seed(page,[[late,68,lZone]],wake,false,day,wZone);await expect(x.read).toContainText(late);
 await expect(x.card).toHaveText('Zadnji uzorak prethodi buđenju');await expect(x.read).not.toContainText('Od buđenja');
});
