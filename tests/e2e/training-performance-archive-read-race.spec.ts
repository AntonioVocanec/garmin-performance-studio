import {test, expect} from '@playwright/test';import {mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});const day='2026-03-10';
const session=(id:string)=>({id,name:id==='661'?'Synthetic A':'Synthetic B',date:id==='661'?day:'2026-03-09',type:'running',intent:'easy',km:6,stored:0,repeats:0,start:null,pace:300,pulse:128});
const empty=(id:string)=>({ok:true,activityId:id,day:session(id).date,revision:0,events:[],duration:1800,km:[],work:[],easy:[],fatigue:null});
const filled={...empty('661'),km:Array.from({length:6},(_,i)=>({km:i+1,elapsed:300*(i+1),pace:300,pulse:128,coverage:1}))};
const wire:any={performance:{ok:true,day,days:28,first:'2026-02-11',start:'2026-01-14',comparisons:[],error:{pace:{value:null,n:0},pulse:{value:null,n:0}},plan:null,runs:[session('661'),session('662')]},empty661:empty('661'),empty662:empty('662'),saved661:filled,fresh661:filled,fresh662:empty('662')};
for(const width of [390,1366])for(const mode of ['old-data','old-failure','write-failure','different-run'])test('R66 manual archive refresh '+mode+' '+width,async({page},info)=>{
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));await mockDashboardApi(page);
 let getsA=0,getsB=0,writes=0,held=false,saved=false;let finishOld!:()=>void,doPost!:()=>void;const holdRead=new Promise<void>(r=>finishOld=r),holdPost=new Promise<void>(r=>doPost=r);
 await page.route('**/api/analytics/run-performance?*',r=>r.fulfill({json:wire.performance}));
 let delayedRequest:any=null;let settle!:()=>void;const settled=new Promise<void>(r=>settle=r);for(const evt of ['requestfinished','requestfailed'] as const)page.on(evt,r=>{if(r===delayedRequest)settle()});
 await page.route('**/api/analytics/run-local?*',async r=>{const key=new URL(r.request().url()).searchParams.get('activityId');expect(['661','662']).toContain(key);const n=key==='661'?++getsA:++getsB;if((mode==='different-run'?key==='662'&&n===1:key==='661'&&n===2)){
  delayedRequest=r.request();held=true;await holdRead;
  try{await r.fulfill(mode==='old-failure'?{status:503,json:{ok:false}}:{json:key==='661'?wire.empty661:wire.empty662})}catch(e){if(!/closed|handled|abort|no resource|invalid|intercept/i.test(String(e)))throw e;}return;}
 return r.fulfill({json:key==='661'?(saved?wire.fresh661:wire.empty661):wire.empty662});});
 await page.route('**/api/analytics/run-archive',async r=>{expect(r.request().method()).toBe('POST');expect(r.request().postDataJSON()).toEqual({day,activityId:'661'});writes++;await holdPost;saved=mode!=='write-failure';await r.fulfill(saved?{json:wire.saved661}:{status:503,json:{ok:false}})});
 try {await page.goto('/#my-performance');const root=page.locator('#my-performance-root');const a=root.locator('button.record').filter({hasText:'Synthetic A'}),b=root.locator('button.record').filter({hasText:'Synthetic B'});const panel=root.locator('.archive-actions'),count=panel.locator('small'),save=panel.getByRole('button',{name:/Dohvati mjerenja/});await a.click();await expect(count).toContainText('0 km');await save.click();await expect.poll(()=>writes).toBe(1);
 if(mode==='different-run'){await b.click()}else{await a.click();await expect(a).toHaveAttribute('aria-expanded','false');await a.click()}
 await expect.poll(()=>held).toBe(true);doPost();
 if(mode==='different-run'){await expect(a).toContainText('6 km spremljeno');await expect(b).toHaveAttribute('aria-expanded','true')}
 else if(mode==='write-failure'){await expect(panel.getByRole('status')).toContainText(/nije uspio/)}
 else {await expect(a).toContainText('6 km spremljeno');await expect(count).toContainText('6 km');}
 finishOld();await settled;await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));await info.attach('actual archive response order',{body:JSON.stringify({mode,writes,getsA,getsB,visible:await panel.innerText()}),contentType:'application/json'});
 if(mode==='write-failure'){await expect(count).toContainText('0 km');await expect(a).not.toContainText('6 km spremljeno');}
 else if(mode==='different-run'){await expect(count).toContainText('0 km');await a.click();await expect(count).toContainText('6 km');}
 else {await expect(count).toContainText('6 km');await expect(panel.getByRole('status')).not.toContainText(/nisu dostupna/);}
 expect(writes).toBe(1);
 }finally{doPost();finishOld();}
});
