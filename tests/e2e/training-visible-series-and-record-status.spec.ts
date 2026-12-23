import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import {readFileSync,readdirSync} from 'node:fs';
test.use({serviceWorkers:'block',reducedMotion:'reduce',hasTouch:true});
const day='2026-12-17';
const asset=readdirSync('dist/assets').find(x=>/^echarts-[A-Za-z0-9_-]+\.js$/.test(x))!,vendor=readFileSync('dist/assets/'+asset,'utf8');
const lookup=/(\w+)=\x60_echarts_instance_\x60/.exec(vendor)![1];const getter=new RegExp('function (\\w+)\\(\\w+\\)\\{return \\w+\\[\\w+\\(\\w+,'+lookup+'\\)\\]\\}').exec(vendor)![1];const member=new RegExp('\\b'+getter+' as (\\w+)').exec(vendor.slice(vendor.lastIndexOf('export{')))![1];
for(const width of [390,1366])test('R61 timeline tooltip follows the visible load series '+width,async({page})=>{
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(day+'T11:00Z'));await mockDashboardApi(page);
 const days=Array.from({length:50},(_,i)=>new Date(Date.parse(day)-(49-i)*864e5).toISOString().slice(0,10));
 const local={ok:true,date:day,coverage:Object.fromEntries(days.map(d=>[d,d!=='2026-12-13'])),history:[],activities:[{id:'811',name:'Synthetic ride',date:'2026-12-14',type:'cycling',isRun:false,isSauna:false,trainingLoad:90,durationSeconds:1200,distanceMeters:5000}]};
 await page.route('**/api/analytics/training-log?*',r=>r.fulfill({json:local}));
 await page.goto('/#performance-timeline');const g=page.locator('#performance-timeline-chart'),canvas=g.locator('canvas').first();
 await expect(canvas).toBeVisible();await g.evaluate(e=>e.scrollIntoView({block:'center'}));
 const hover=async(action:string,key:string)=>{
  const hit=await g.evaluate(async(host,{asset,member,action,key})=>{
   const c=(await import('/assets/'+asset))[member](host),o=c.getOption(),rect=host.getBoundingClientRect();let xy:number[]=[];
   if(action==='plot'){
    const idx=o.xAxis[0].data.indexOf(key);if(idx<0) throw Error('chart date not found '+key);
    const grid=c.getModel().getComponent('grid').coordinateSystem.getRect();xy=[c.convertToPixel({xAxisIndex:0},idx),grid.y+grid.height*.55];
   }else{
    const legend=c.getModel().getComponent('legend');c.getViewOfComponentModel(legend).group.traverse((el:any)=>{
      if(el.type!=='text'||el.style.text!==key)return;
      const b=el.getBoundingRect().clone();b.applyTransform(el.getComputedTransform());xy=[b.x+b.width/2,b.y+b.height/2];
    });
   }
   if(xy.length!==2)throw Error('Target missing: '+key+' '+JSON.stringify(o.legend[0].data));
   const x=rect.x+xy[0],y=rect.y+xy[1];return {x,y,canvas:document.elementFromPoint(x,y)?.tagName==='CANVAS'};
  },{asset,member,action,key});
  expect(hit.canvas).toBe(true);
  if(width===390)await page.touchscreen.tap(hit.x,hit.y);else if(action==='legend')await page.mouse.click(hit.x,hit.y);else{await page.mouse.move(hit.x,hit.y);await page.mouse.click(hit.x,hit.y);}
 };
 const names=await g.evaluate(async(h,{asset,member})=>(await import('/assets/'+asset))[member](h).getOption().series.map((v:any)=>v.name) as string[],{asset,member});
 const readout=page.locator('#performance-timeline-date-steps [data-timeline-value]'),tip=page.locator('.dashboard-chart-tooltip:visible').last();
 const check=async(date:string,expected:string[],omitted:string[])=>{
  await hover('plot',date);
  for(const name of expected){await expect(readout).toContainText(name);await expect(tip).toContainText(name);}
  console.log('visible series',width,date,'readout=',await readout.innerText(),'tooltip=',await tip.innerText());
  const spoken=await g.getAttribute('aria-label')||'';for(const name of expected)expect(spoken).toContain(name);
  for(const name of omitted){await expect(readout).not.toContainText(name);await expect(tip).not.toContainText(name);expect(spoken).not.toContain(name);}
 };
 await check('2026-12-14',names.slice(0,2),names.slice(2));await expect(tip).toContainText('0 load');
 await hover('legend',names[2]);await check('2026-12-14',names.slice(0,3),[names[3]]);await expect(tip).toContainText('90 load');
 await hover('legend',names[0]);await check('2026-12-14',[names[1],names[2]],[names[0],names[3]]);
 await hover('legend',names[0]);await hover('legend',names[2]);await check('2026-12-14',names.slice(0,2),names.slice(2));
 await hover('plot','2026-12-13');await expect(readout).toContainText('Bez zapisa');await expect.poll(async()=> (await tip.allTextContents()).some(t=>t.includes('0 load')||t.includes(names[2]))).toBe(false);
});

for(const width of [390,1366])for(const mode of ['unavailable','empty','present']) test('R61 existing records distinguishes '+mode+' '+width,async({page})=>{
 const d='2026-12-'+({unavailable:18,empty:19,present:20}[mode]);await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(d+'T11:00Z'));await mockDashboardApi(page);
 const profile={ok:true,partial:mode==='unavailable',data:{date:d,racePredictions:{date:d,predictions:[{label:'5K',timeSeconds:1200}]},personalRecordsUnavailable:mode==='unavailable',personalRecords:mode==='present'?[{typeId:3,label:'Najbrzih 5 km',timeSeconds:1190,date:d,activityName:'Synthetic record'}]:[],ecg:{readings:[]}}};
 await page.route('**/api/garmin-profile**',r=>r.fulfill({json:profile}));
 await page.goto('/#garmin-performance-profile');const c=page.locator('#personal-records-count'),g=page.locator('#personal-records-grid');
 await expect(g).toBeVisible();await expect(page.locator('#race-predictions-grid')).toContainText('20:00');
 if(mode==='unavailable'){await expect(g).toContainText(/nisu dostupni/i);await expect(c).not.toContainText(/0 prihva\u0107enih/);await expect(g).not.toContainText('Nema prihva\u0107enih');}
 if(mode==='empty'){await expect(g).toContainText('Nema prihva\u0107enih');await expect(c).toContainText('0 prihva\u0107enih');}
 if(mode==='present'){await expect(g).toContainText('19:50');await expect(c).toContainText('1 prihva\u0107enih');}
});
