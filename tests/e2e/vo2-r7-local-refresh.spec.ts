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
test('Overview internal navigation causes no redundant read; reopening the actual fold immediately sees new measured point',async({page,browserName})=>{
 const f=await fixture(page,browserName);
 await page.goto('/#day-movement');
 const card=page.locator('#day-movement');
 await card.locator('.additional summary').click();
 await card.getByRole('button',{name:'Kretanje',exact:true}).click();
 const row=card.locator('dl div').filter({has:page.locator('dt').filter({hasText:/VO[2\u2082] max/i})});
 await expect(row).toContainText('51 ml/kg/min');
 await expect.poll(()=>f.seen.length).toBeGreaterThan(0);
 const initial=f.seen.length;
 for(let i=0;i<20;i++)await published(page,'dashboard:navigation',{view:'overview',hash:'#day-movement'});
 const duplicates=f.seen.length-initial;
 const fold=card.locator(':scope > button.v1-fold');
 await fold.click();await expect(row).not.toBeVisible();
 f.next();
 const closed=f.seen.length;
 await fold.click();
 let immediate=false;
 try{await expect(row).toContainText('53 ml/kg/min',{timeout:1500});immediate=true;}catch{/* Keep the independently measured duplicate count. */}
 console.log(JSON.stringify({fixture:'overview-fold',initial,duplicates,immediate,reopenReads:f.seen.length-closed}));
 expect(duplicates).toBe(0);expect(immediate).toBe(true);
 expect(f.seen.length-closed).toBe(1);expect(f.seen.at(-1)?.tag).toBe('"'+day+'@1"');
});
test('changing actual selected date while Overview passive read is pending does not display previous date after its late response',async({page,browserName})=>{
 const f=await fixture(page,browserName);
 await page.goto('/#day-movement');
 f.next();f.hold();
 const card=page.locator('#day-movement');
 await card.locator('.additional summary').click();
 await card.getByRole('button',{name:'Kretanje',exact:true}).click();
 await expect.poll(()=>f.seen.length).toBeGreaterThan(0);
 await page.getByRole('button',{name:'Prethodni dan',exact:true}).first().click();
 const prior=dateAt(day,-1);
 await expect(page.locator('#date')).toHaveValue(prior);
 await expect(page.locator('.v1-date time')).toHaveAttribute('datetime',prior);
 await card.locator('.additional summary').click();
 await card.getByRole('button',{name:'Kretanje',exact:true}).click();
 const row=card.locator('dl div').filter({has:page.locator('dt').filter({hasText:/VO[2\u2082] max/i})});
 await expect.poll(()=>f.seen.some(i=>i.anchor===prior)).toBe(true);
 await expect(row).toContainText('53 ml/kg/min');
 f.release();await page.evaluate(async()=>{await new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));});
 await expect(row).toContainText(/9\. 03\./);
 await expect(row).not.toContainText(/10\. 03\./);
 expect(f.seen.filter(i=>i.anchor===day)).toHaveLength(1);
});
