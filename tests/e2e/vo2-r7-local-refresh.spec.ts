import {test,expect} from './vo2-offline-guard';
import {mockDashboardApi,dashboardPayload} from './fixtures';

const day='2026-03-10';
const dateAt=(d:string,offset:number)=>new Date(Date.parse(d+'T12:00Z')+offset*86400000).toISOString().slice(0,10);
function localArchive(anchor:string,rev:number){
 const history=Array.from({length:365},(_,i)=>({date:dateAt(anchor,i-364),value:i===364&&rev>1?52.7:i===363?51:null}));
 return {ok:true,sport:'running',source:'local-dated-archive',scope:'account-sport',initialized:true,
  windowEnd:anchor,windowDays:365,dataDays:rev===1?1:2,date:rev===1?dateAt(anchor,-1):anchor,watchValue:rev===1?51:53,history};
}
function dashboard(anchor:string){
 const data:any=dashboardPayload(anchor);
 data.normalized.overviewScope='a'.repeat(64);
 data.normalized.garminTraining.date=anchor;
 data.normalized.garminTraining.vo2Max={date:dateAt(anchor,-1),value:51,watchValue:51};
 data.sources.garminTraining={ok:true,configured:true,freshness:'fresh'};
 return data;
}
async function fixture(page:any,browserName:string){
 await page.setViewportSize({width:390,height:900});
 await page.clock.install({time:new Date(day+'T09:00:00Z')});
 await mockDashboardApi(page,{expandedOverview:true});
 await page.route('**/api/dashboard?**',(r:any)=>r.fulfill({json:dashboard(new URL(r.request().url()).searchParams.get('date')??day)}));
 let version=1,hold=false,release:()=>void=()=>{};const seen:{anchor:string;tag:string|undefined}[]=[];
 await page.route('**/api/analytics/vo2-history?**',async(r:any)=>{
   const anchor=new URL(r.request().url()).searchParams.get('day')!, tag=r.request().headers()['if-none-match'],rev=version,etag='"'+anchor+'@'+rev+'"';
   seen.push({anchor,tag});
   if(hold){hold=false;await new Promise<void>(r=>release=r);}
   try{
    // WebKit interception cannot synthesize a 304; the same ETag response body is equivalent.
    if(tag===etag&&browserName!=='webkit')return await r.fulfill({status:304,headers:{etag}});
    return await r.fulfill({headers:{etag},json:localArchive(anchor,rev)});
   }catch{/* Browser may abort an obsolete request. */}
 });
 return {seen,next:()=>version++,hold:()=>hold=true,release:()=>release()};
}
async function published(page:any,type:string,detail:unknown){
 await page.evaluate(async({type,detail}:{type:string;detail:unknown})=>{
  window.dispatchEvent(new CustomEvent(type,{detail}));
  await new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
 },{type,detail});
}
test('visible chart does not read confirmed gap per dashboard publication and still refreshes the annual dates',async({page,browserName})=>{
 const f=await fixture(page,browserName);
 await page.goto('/#vo2-max');
 const chart=page.locator('#vo2-max-root'),dots=chart.locator('circle[data-observed]');
 await expect(dots).toHaveCount(1);
 await chart.getByRole('button',{name:'28 dana',exact:true}).click();
 const initial=f.seen.length;
 for(let i=0;i<20;i++){await published(page,'analytics:dashboard',dashboard(day));await expect(dots).toHaveCount(1)}
 const duplicates=f.seen.length-initial;
 f.next();
 await page.clock.fastForward(31000);
 await expect(dots).toHaveCount(2);
 await expect(chart.getByRole('button',{name:'28 dana',exact:true})).toHaveAttribute('aria-pressed','true');
 expect(f.seen.at(-1)?.tag).toBe('"'+day+'@1"');
 console.log(JSON.stringify({fixture:'chart',initial,duplicates,reads:f.seen.length}));
 expect(duplicates).toBe(0);
});
test('Overview navigation and folding goals make no VO2 reads until the graph opens',async({page,browserName})=>{
 const f=await fixture(page,browserName);
 await page.goto('/#day-movement');
 const card=page.locator('#day-movement');
 const fold=card.locator(':scope > button.v1-fold');
 await expect(fold).toBeVisible();
 await expect(card.locator('.additional')).toHaveCount(0);
 for(let i=0;i<20;i++)await published(page,'dashboard:navigation',{view:'overview',hash:'#day-movement'});
 await fold.click();
 f.next();
 await fold.click();
 expect(f.seen).toHaveLength(0);
 await page.evaluate(()=>location.hash='vo2-max');
 await expect(page.locator('#vo2-max-root circle[data-observed]')).toHaveCount(2);
 expect(f.seen).toHaveLength(1);
 expect(f.seen[0].anchor).toBe(day);
});
test('a late graph response cannot change the prior selected day',async({page,browserName})=>{
 const f=await fixture(page,browserName);
 f.hold();
 await page.goto('/#vo2-max');
 await expect.poll(()=>f.seen.length).toBeGreaterThan(0);
 await page.evaluate(()=>location.hash='day-movement');
 await page.getByRole('button',{name:'Prethodni dan',exact:true}).first().click();
 const prior=dateAt(day,-1);
 await expect(page.locator('#date')).toHaveValue(prior);
 await expect(page.locator('.v1-date time')).toHaveAttribute('datetime',prior);
 f.next();
 await page.evaluate(()=>location.hash='vo2-max');
 const chart=page.locator('#vo2-max-root');
 await expect.poll(()=>f.seen.some(i=>i.anchor===prior)).toBe(true);
 await expect(chart.locator('circle[data-observed]')).toHaveCount(2);
 f.release();
 await page.evaluate(async()=>{await new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));});
 await expect(chart.locator('circle[data-observed]')).toHaveCount(2);
 await expect(page.locator('#date')).toHaveValue(prior);
 expect(f.seen.filter(i=>i.anchor===day)).toHaveLength(1);
});
