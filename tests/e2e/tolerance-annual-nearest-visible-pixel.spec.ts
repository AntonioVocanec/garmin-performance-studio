import {test,expect,type Page,type Locator} from '@playwright/test'
import {readFileSync,readdirSync} from 'node:fs'
import {dashboardPayload,mockDashboardApi} from './fixtures'
const today='2026-12-19', historic='2026-09-11', manual='2026-12-18'
const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
const named=(id:string,date:string,name:string)=>({id,date,name,type:'running',isRun:true,isSauna:false,
  startedAt:date+'T09:05:00',distanceMeters:5720,durationSeconds:2000,elevationGain:30,trainingLoad:90,avgHeartRate:130,paceSecondsPerKm:321})
const oldRun=named('81001',historic,'September reference run')
const todayRun=named('81019',today,'Todays unique run')
const manualRun=named('81018',manual,'Manually selected yesterday run')
const rows=[todayRun,manualRun,oldRun]
const source='garmin-connect-sdk-0.3.20-daily'
const localDays=(value:string)=>({date:value,acuteImpactLoadKm:28.2,acuteToleranceKm:40,acuteDistanceKm:25,
  usedPercent:70.5,status:'within',feedback:'MEDIUM_LOAD',history:[]})
async function fixture(page:Page){
 const details:string[]=[], calendar:string[]=[], analysis:string[]=[]
 await page.clock.setFixedTime(new Date(today+'T15:00:00+01:00'))
 await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
 await mockDashboardApi(page)
 await page.route('**/api/dashboard?**',r=>{
  const on=new URL(r.request().url()).searchParams.get('date')!
  calendar.push(on)
  const p=dashboardPayload(on)
  Object.assign(p.normalized,{activity:rows.find(x=>x.date===on),activities:rows,activitiesOnDate:rows.filter(x=>x.date===on)})
  Object.assign(p.normalized.garminTraining,{nativeDailyHistoryVersion:1,toleranceHistory:[],runningTolerance:localDays(on)})
  return r.fulfill({json:p})
 })
 await page.route('**/api/analytics/native-performance-history?**',r=>{
  const q=new URL(r.request().url()).searchParams, on=q.get('day')!,metric=q.get('metric')!
  return r.fulfill({json:{ok:true,metric,day:on,from:shift(on,-364),source,scope:'garmin-account',snapshotThrough:today,
     rows:[historic,on].map(date=>({date,acuteImpactLoadKm:26,acuteToleranceKm:43,acuteDistanceKm:26}))}})
 })
 await page.route('**/api/analytics/training-log?**', r=>{
  const on=new URL(r.request().url()).searchParams.get('day')!
  return r.fulfill({json:{ok:true,date:on,coverage:{[historic]:true,[today]:true,[manual]:true},activities:rows,history:[]}})
 })
 await page.route(/\/api\/activities\/\d+(?:\?|$)/,r=>{
  const id=new URL(r.request().url()).pathname.split('/').at(-1)!
  details.push(id)
  const activity=rows.find(a=>a.id===id)
  return activity?r.fulfill({json:{ok:true,activity,detail:{},localRpe:null,message:null}}):r.fulfill({status:404,json:{ok:false}})
 })
 await page.route('**/api/analytics/training-nutrition?**',r=>{
  const d=new URL(r.request().url()).searchParams.get('day')!,prev=shift(d,-1)
  analysis.push(d)
  const metric={value:null,knownSum:null,total:0,covered:0,estimated:false}
  const food={date:prev,complete:false,entryCount:0,targets:{},
    metrics:{carbs:{...metric,unit:'g',recorded:metric},kcal:{...metric,unit:'kcal'}}}
  const context={metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},
    previousTraining:{date:prev,load:null,activityCoverage:false,activityCount:0}}
  const workouts=rows.filter(x=>x.date===d).map(run=>({run,groups:[],mixed:false,verdict:'unavailable'}))
  return r.fulfill({json:{ok:true,date:d,start:shift(d,-6),windowDays:7,food,context,workouts,
    coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}}})
 })
 return {details,calendar,analysis}
}
const asset=readdirSync('dist/assets').find(x=>/^echarts-[A-Za-z0-9_-]+\.js$/.test(x))!
const vendor=readFileSync('dist/assets/'+asset,'utf8')
const lookup=/(\w+)=\x60_echarts_instance_\x60/.exec(vendor)![1]
const getter=new RegExp('function (\\w+)\\(\\w+\\)\\{return \\w+\\[\\w+\\(\\w+,'+lookup+'\\)\\]\\}').exec(vendor)![1]
const member=new RegExp('\\b'+getter+' as (\\w+)').exec(vendor.slice(vendor.lastIndexOf('export{')))![1]
async function xy(chart:Locator){
 return chart.evaluate(async(host,{asset,member,historic})=>{
  const api=await import('/assets/'+asset), instance=api[member](host), options=instance.getOption()
  const labels=options.xAxis[0].data, index=labels.indexOf(historic)
  if(index<0||typeof options.series[1].data[index]!=='number')throw Error('Missing fixture measured old point')
  const [x,y]=instance.convertToPixel({seriesIndex:1},[historic,options.series[1].data[index]])
  const box=host.getBoundingClientRect();return {x:x+box.left,y:y+box.top}
 },{asset,member,historic})
}
 




for(const mode of ['pointer','tap'] as const)test.describe('390 '+mode,()=>{
 test.use({hasTouch:mode==='tap'});test('native contact closest whole pixel to a single clearly separated visible annual symbol',async({page},info)=>{
 await page.setViewportSize({width:390,height:880});await fixture(page);
 const A=shift(today,-1),B=today;
 await page.route('**/api/analytics/native-performance-history?**',r=>{const q=new URL(r.request().url()).searchParams,on=q.get('day')!,metric=q.get('metric')!,from=shift(on,-364);
 return r.fulfill({json:{ok:true,metric,day:on,from,source,scope:'garmin-account',snapshotThrough:today,rows:[{date:A,acuteImpactLoadKm:28},{date:B,acuteToleranceKm:42}]}});});
 const box=page.locator('#running-tolerance'),chart=box.locator('#running-tolerance-chart'),year=box.getByRole('button',{name:'365 dana',exact:true}),week=box.getByRole('button',{name:'7 dana',exact:true}),selected=box.locator('.chart-date-steps time'),global=page.locator('#date');
 async function tabTo(l:Locator){for(let j=0;j<230;j++){const v=await l.evaluate(e=>{const a=document.activeElement;return a===e?'here':a&&a!==document.body&&(e.compareDocumentPosition(a)&Node.DOCUMENT_POSITION_FOLLOWING)?'back':'forward'});if(v==='here')return;await page.keyboard.press(v==='back'?'Shift+Tab':'Tab');}throw Error('Control not reached by Tab');}
 async function open(){await page.goto('/#running-tolerance');await tabTo(year);await page.keyboard.press('Enter');await expect(chart.locator('canvas')).toBeVisible();await expect(chart).toHaveAttribute('aria-label',/365 dana/);await tabTo(chart);}
 await open();
 // Keep both neighbours at the measured end of a full 365-day window.
 // A fractional layout origin makes rounding the marker land on its neighbour.
 await page.addStyleTag({content:'#running-tolerance-chart { transform: translateX(.35px) }'});
 const geom=()=>chart.evaluate(async(host,{asset,member,A,B})=>{const api=await import('/assets/'+asset),c=api[member](host),o=c.getOption(),labels=o.xAxis[0].data,b=host.getBoundingClientRect(); const dayAt=(x:number)=>{const a=c.convertFromPixel({xAxisIndex:0},x-b.x);return typeof a==='number'?labels[Math.round(a)]:a};return [A,B].map((day,k)=>{const v=o.series[k].data[labels.indexOf(day)],p=c.convertToPixel({seriesIndex:k},[day,v]);const cx=b.x+p[0],cy=b.y+p[1],x=Math.round(cx),y=Math.round(cy);return {cx,cy,x,y,v,day,axis:dayAt(x),near:[x-2,x-1,x,x+1,x+2].map(dayAt),symbol:o.series[k].showSymbol,meas:o.series[k].data.filter((v:any)=>typeof v==='number').length,hit:host.contains(document.elementFromPoint(x,y))&&c.containPixel({gridIndex:0},[x-b.x,y-b.y])};});},{asset,member,A,B});
 await expect(selected).toHaveAttribute('datetime',B);await page.keyboard.press('ArrowLeft');await expect(selected).toHaveAttribute('datetime',A);await page.keyboard.press('Enter');await expect(chart).toHaveAttribute('aria-label',/28/);await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');await expect(selected).toHaveAttribute('datetime',B);await expect(box.getByRole('button',{name:'Sljedeći dan na grafu'})).toBeDisabled();
 for(let i=0;i<24;i++){const zs=await geom();if(zs.every(z=>z.hit))break;if(mode==='pointer'){await page.mouse.move(170,405);await page.mouse.wheel(0,(zs[0].y-430)||50);}else{await page.keyboard.press(zs[0].y>430?'PageDown':'PageUp');}await page.waitForTimeout(100);}
 const zs=await geom();for(const z of zs){expect(z.symbol).toBe(true);expect(z.meas).toBe(1);expect(z.hit).toBe(true);}
 const z=zs[0];expect(Math.abs(z.cy-zs[1].cy)).toBeGreaterThan(10);expect(z.near).not.toContain(A);expect(z.axis).toBe(B);expect(z.x).toBeGreaterThan(Math.floor(z.cx));expect(Math.hypot(z.x-z.cx,z.y-z.cy)).toBeLessThan(0.71);
 await page.waitForTimeout(220);expect(await geom()).toEqual(zs);await chart.evaluate(el=>{(window as any).__actual=[];for(const e of ['pointerdown','pointerup','click'])el.addEventListener(e,(ev:any)=>(window as any).__actual.push({type:ev.type,clientX:ev.clientX,clientY:ev.clientY,isTrusted:ev.isTrusted}));});
 if(mode==='pointer'){await page.mouse.move(z.x,z.y);await page.mouse.down();await page.waitForTimeout(75);await page.mouse.up();}else await page.touchscreen.tap(z.x,z.y);
 await page.waitForTimeout(300);const chosen=await selected.getAttribute('datetime'),after=await chart.getAttribute('aria-label');const actual=await page.evaluate(()=>(window as any).__actual);
 await info.attach('nearest-visible-contact',{body:JSON.stringify({mode,A,B,zs,chosen,after,actual,stamp:new Date().toISOString()}),contentType:'application/json'});
 expect(actual.some((e:any)=>e.isTrusted&&e.clientX===z.x&&e.clientY===z.y)).toBe(true);await expect(global).toHaveValue(today);expect(chosen,'nearest native integer pixel to visible uniquely isolated marker selects its own day').toBe(A);
 });});
