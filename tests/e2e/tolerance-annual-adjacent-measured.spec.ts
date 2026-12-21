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
 test.use({hasTouch:mode==='tap'});test('two neighboring measured dates, native integer coordinates and separate visible peaks',async({page},info)=>{
 await page.setViewportSize({width:390,height:880});await fixture(page);
 await page.route('**/api/analytics/native-performance-history?**',r=>{const q=new URL(r.request().url()).searchParams,on=q.get('day')!,metric=q.get('metric')!,from=shift(on,-364);
 const rows=Array.from({length:365},(_,i)=>i).filter(i=>i%13===1||i%13===2||i===364).map(i=>({date:shift(from,i),acuteToleranceKm:i%13===1?52:39,acuteImpactLoadKm:28,acuteDistanceKm:25}));return r.fulfill({json:{ok:true,metric,day:on,from,source,scope:'garmin-account',snapshotThrough:today,rows}});});
 const box=page.locator('#running-tolerance'),chart=box.locator('#running-tolerance-chart'),year=box.getByRole('button',{name:'365 dana',exact:true}),date=page.locator('#date'),selected=box.locator('.chart-date-steps time');
 async function tabTo(l:Locator){for(let j=0;j<230;j++){const v=await l.evaluate(e=>{const a=document.activeElement;return a===e?'here':a&&a!==document.body&&(e.compareDocumentPosition(a)&Node.DOCUMENT_POSITION_FOLLOWING)?'back':'forward'});if(v==='here')return;await page.keyboard.press(v==='back'?'Shift+Tab':'Tab');}throw Error('Control not reached by Tab');}
 await page.goto('/#running-tolerance');await expect(chart.locator('canvas')).toBeVisible();await tabTo(year);await page.keyboard.press('Enter');await expect(chart).toHaveAttribute('aria-label',/365 dana/);await tabTo(chart);
 const geom=()=>chart.evaluate(async(host,{asset,member})=>{const api=await import('/assets/'+asset),c=api[member](host),o=c.getOption(),labels=o.xAxis[0].data,v=o.series[1].data,b=host.getBoundingClientRect();const found:any[]=[];const inverse=(x:number)=>{const a=c.convertFromPixel({xAxisIndex:0},x-b.x);return typeof a==='number'?Math.round(a):labels.indexOf(a)};
 for(let i=20;i<labels.length-20;i++){if(typeof v[i]!=='number')continue;const p=c.convertToPixel({seriesIndex:1},[labels[i],v[i]]),x=Math.floor(b.x+p[0]),y=Math.floor(b.y+p[1]);const axis=inverse(x);if(axis===i||typeof v[axis]!=='number'||Math.abs(axis-i)!==1||v[axis]===v[i])continue;
 const py=c.convertToPixel({seriesIndex:1},[labels[axis],v[axis]])[1];if(Math.abs(py-p[1])<10)continue;const xi=[x-2,x-1,x,x+1,x+2];if(xi.some(k=>inverse(k)===i))continue;
 const hit=host.contains(document.elementFromPoint(x,y))&&c.containPixel({gridIndex:0},[x-b.x,y-b.y]);
 found.push({i,axis,hit,x,y,day:labels[i],axisDay:labels[axis],v:v[i],adjacent:v[axis],deltaY:Math.abs(py-p[1]),inverse:xi.map(k=>labels[inverse(k)])});}
 return found.find(q=>q.hit)??found[0]??null;},{asset,member});
 let best:any;for(let i=0;i<30;i++){best=await geom();if(best?.hit)break;const rect=await chart.boundingBox();if(!rect)throw Error('chart missing');if(mode==='pointer'){await page.mouse.move(170,405);await page.mouse.wheel(0,(best?.y??rect.y+rect.height*.5)-430);}else{await page.keyboard.press((best?.y??rect.y)>430?'PageDown':'PageUp');}await page.waitForTimeout(100);}
 expect(best?.hit,'Unique separate measured plot extremum can be reached from inside chart').toBe(true);
 const x=best.x,y=best.y;await page.waitForTimeout(200);const again=await geom();expect(again?.x).toBe(x);expect(again?.y).toBe(y);
 if(mode==='pointer'){await page.mouse.move(x,y);await page.mouse.down();await page.waitForTimeout(75);await page.mouse.up();}else await page.touchscreen.tap(x,y);
 await expect(selected).not.toHaveAttribute('datetime',today);let chosen=await selected.getAttribute('datetime');const after=await chart.getAttribute('aria-label');const stamp=new Date().toISOString();
 await info.attach('distinct-native-mark',{body:JSON.stringify({mode,best,chosen,after,stamp}),contentType:'application/json'});
 if(chosen===best.axisDay){await tabTo(chart);await page.keyboard.press(best.i>best.axis?'ArrowRight':'ArrowLeft');await expect(selected).toHaveAttribute('datetime',best.day);await page.keyboard.press('Enter');await expect(selected).toHaveAttribute('datetime',best.day); }
 await expect(date).toHaveValue(today);expect(chosen,'Physically isolated measured peak (different day at different height, no whole x returns this date): keyboard reachable, direct actual contact should pick the visible measurement').toBe(best.day);
 });});


