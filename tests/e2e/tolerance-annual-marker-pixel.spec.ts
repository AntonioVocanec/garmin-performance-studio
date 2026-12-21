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
 
for(const mode of ['hybrid-touch','pointer'] as const)for(const selected of [today,manual])test.describe('390 '+mode+' '+selected,()=>{
 test.use({hasTouch:mode==='hybrid-touch'});
 test('ordinary annual control then accurate native historical point at fixed visible geometry',async({page,context,baseURL},info)=>{
  test.setTimeout(60000);
  const origin=new URL(baseURL!).origin;
  await context.route('**/*',r=>{const q=r.request(),u=new URL(q.url());return u.origin===origin&&q.method()==='GET'&&!u.pathname.startsWith('/api/')?r.continue():r.abort();});
  await page.setViewportSize({width:390,height:880});const calls=await fixture(page);

  const box=page.locator('#running-tolerance'),chart=box.locator('#running-tolerance-chart'),year=box.getByRole('button',{name:'365 dana',exact:true}),date=page.locator('#date');
  const geo=async(l:Locator,p?:{x:number,y:number})=>l.evaluate((e,pt)=>{const a=e.getBoundingClientRect(),c=document.querySelector('#app-content')!.getBoundingClientRect(),x=pt?.x??a.x+a.width/2,y=pt?.y??a.y+a.height/2,el=document.elementFromPoint(x,y);return {x,y,hit:e.contains(el),target:el?.id||el?.tagName,scroll:document.querySelector('#app-content')!.scrollTop,delta:y-(c.y+c.height*.46)}} ,p);
  const tabTo=async(l:Locator)=>{for(let i=0;i<220;i++){const move=await l.evaluate(e=>{const a=document.activeElement;return a===e?'here':a&&a!==document.body&&(e.compareDocumentPosition(a)&Node.DOCUMENT_POSITION_FOLLOWING)?'back':'forward';});if(move==='here')return;await page.keyboard.press(move==='back'?'Shift+Tab':'Tab');}throw Error('control not reached');};
  const real=async(l:Locator,at?:()=>Promise<{x:number,y:number}>)=>{if(mode==='pointer')await page.mouse.move(195,355);for(let n=0;n<36;n++){const q=await geo(l,at?await at():undefined);if(q.hit){await page.waitForTimeout(140);const v=await geo(l,at?await at():undefined);if(!v.hit||Math.abs(q.y-v.y)>1||Math.abs(q.x-v.x)>1)continue;if(mode==='pointer'){await page.mouse.move(v.x,v.y);await page.mouse.down();await page.waitForTimeout(70);await page.mouse.up();}else await page.touchscreen.tap(v.x,v.y);return;}
   if(mode==='pointer')await page.mouse.wheel(0,q.delta||1);else await page.keyboard.press(q.delta<0?'ArrowUp':'ArrowDown');await page.waitForTimeout(95);}
   throw Error('control never visible in hit');};
  await page.goto('/#running-tolerance');await expect(chart.locator('canvas')).toBeVisible();await expect(date).toHaveValue(today);
  if(selected===manual){
    // Establish a known historical fixture before the gesture under test. Native
    // segmented date editors vary by engine/locale; this test targets chart input.
    await date.fill(manual);await expect(date).toHaveValue(manual);await date.blur();
    await expect.poll(()=>calls.calendar.at(-1)).toBe(manual);await expect(chart).toHaveAttribute('aria-label',/18\. prosinca 2026/);}
  await expect(chart).toHaveAttribute('aria-label',/7 dana/);if(mode==='hybrid-touch')await tabTo(year);await real(year);await expect(chart).toHaveAttribute('aria-label',/365 dana/);await expect.poll(()=>xy(chart).then(()=>true).catch(()=>false)).toBe(true);
  // Inputs on these backends can only report whole CSS pixels. A plotted reading
  // must remain directly reachable without turning the line on other days into a reading.
  const atPixel=async()=>{const p=await xy(chart);return {x:Math.floor(p.x),y:Math.floor(p.y)};};
  await real(chart,atPixel);await expect(chart).toHaveAttribute('aria-label',/11\. rujna 2026/);const row=box.locator('.native-tolerance-run-picker').getByRole('button',{name:/September reference run/});await expect(row).toBeVisible();
  await tabTo(chart);await page.keyboard.press('ArrowLeft');await expect(chart).toHaveAttribute('aria-label',/10\. rujna 2026/);await expect(row).not.toBeVisible();
  await page.keyboard.press('Enter');await expect(row).not.toBeVisible();await expect(chart).toHaveAttribute('aria-label',/bez zapisa/i);
  await real(chart,async()=>{const p=await atPixel();return {x:p.x-3,y:p.y+12};});await expect(row).not.toBeVisible();await expect(chart).toHaveAttribute('aria-label',/bez zapisa/i);
  await real(chart,atPixel);await expect(row).toBeVisible();if(mode==='hybrid-touch')await tabTo(row);await real(row);
  await expect(page).toHaveURL(/#activity-details$/);await expect(page.locator('#activity-name')).toHaveText(oldRun.name);await expect(date).toHaveValue(selected);expect(calls.details.at(-1)).toBe(oldRun.id);

 });});
