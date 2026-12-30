import {test,expect,type Page,type Locator} from '@playwright/test'
import {readFileSync,readdirSync} from 'node:fs'
import {dashboardPayload,mockDashboardApi} from './fixtures'
const today='2026-12-19', historic='2026-09-11', manual='2026-12-18', empty='2026-12-17'
const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
const named=(id:string,date:string,name:string)=>({id,date,name,type:'running',isRun:true,isSauna:false,
  startedAt:date+'T09:05:00',distanceMeters:5720,durationSeconds:2000,elevationGain:30,trainingLoad:90,avgHeartRate:130,paceSecondsPerKm:321})
const oldRun=named('81001',historic,'September reference run')
const todayRun=named('81019',today,'Todays unique run')
const manualRun=named('81018',manual,'Manually selected yesterday run')
const rows=[todayRun,manualRun,oldRun]
const source='garmin-connect-sdk-0.3.20-daily'
const localDays=(value:string)=>({date:value,score:7400,periodAverage:7000,periodMax:7500,
  classification:{label:'Vrlo utreniran'},history:[]})
async function fixture(page:Page, extraLayers = false){
 const sameDay=[named('81021',today,'Evening running intervals'),
   {...named('81022',today,'Synthetic cycling only'),type:'cycling'},
   {...named('81023',today,'Sauna'),type:'indoor_cardio'}]
 const records=extraLayers?[...rows,...sameDay]:rows
 const details:string[]=[], calendar:string[]=[], analysis:string[]=[], logs:string[]=[]
 await page.clock.setFixedTime(new Date(today+'T15:00:00+01:00'))
 await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
 await mockDashboardApi(page)
 await page.route('**/api/dashboard?**',r=>{
  const on=new URL(r.request().url()).searchParams.get('date')!
  calendar.push(on)
  const p=dashboardPayload(on)
  Object.assign(p.normalized,{activity:records.find(x=>x.date===on),activities:records,activitiesOnDate:records.filter(x=>x.date===on)})
  Object.assign(p.normalized.garminTraining,{nativeDailyHistoryVersion:1,enduranceScore:localDays(on)})
  return r.fulfill({json:p})
 })
 await page.route('**/api/analytics/native-performance-history?**',r=>{
  const q=new URL(r.request().url()).searchParams, on=q.get('day')!,metric=q.get('metric')!
  return r.fulfill({json:{ok:true,metric,day:on,from:shift(on,-364),source,scope:'garmin-account',snapshotThrough:today,
     rows:[historic,empty,manual,on].filter((value,i,all)=>value<=on&&all.indexOf(value)===i)
       .map((date,i)=>metric==='tolerance'?{date,acuteImpactLoadKm:26,acuteToleranceKm:43}:{date,score:7000+100*i})}})
 })
 await page.route('**/api/analytics/training-log?**', r=>{
  const on=new URL(r.request().url()).searchParams.get('day')!
  logs.push(on)
  return r.fulfill({json:{ok:true,date:on,coverage:{[historic]:true,[today]:true,[manual]:true,[empty]:true},activities:records,history:[]}})
 })
 await page.route(/\/api\/activities\/\d+(?:\?|$)/,r=>{
  const id=new URL(r.request().url()).pathname.split('/').at(-1)!
  details.push(id)
  const activity=records.find(a=>a.id===id)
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
 return {details,calendar,analysis,logs}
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
  if(index<0||typeof options.series[0].data[index]!=='number')throw Error('Missing fixture measured old point')
  const [x,y]=instance.convertToPixel({seriesIndex:0},[historic,options.series[0].data[index]])
  const box=host.getBoundingClientRect();return {x:x+box.left,y:y+box.top}
 },{asset,member,historic})
}
async function scopeOld(page:Page,width:number,current:string){
 const box=page.locator('#endurance-score'),chart=box.locator('#endurance-score-chart')
 await expect(chart.locator('canvas')).toBeVisible()
 await box.getByRole('button',{name:'365 dana',exact:true}).click()
 await expect(chart).toHaveAttribute('aria-label',/365 dana/)
 await chart.scrollIntoViewIfNeeded()
 const p=await xy(chart)
 if(width<600)await page.touchscreen.tap(p.x,p.y)
 else await page.mouse.click(p.x,p.y)
 const button=box.locator('.native-tolerance-run-picker').getByRole('button',{name:/September reference run/})
 await expect(button).toBeVisible()
 await button.click()
 await expect(page).toHaveURL(/#activity-details$/)
 await expect(page.locator('#activity-name')).toHaveText(oldRun.name)
 await expect(page.locator('#date')).toHaveValue(current)
}
async function tab(page:Page,hash:string){
 const link=page.locator('a[data-dashboard-view="performance"][href="#'+hash+'"]').first()
 if(await link.isVisible())await link.click()
 else{
  const open=page.locator('#ps-more')
  if(await open.isVisible()){
   await open.click()
   await page.locator('#ps-tools a[href="#'+hash+'"]').click()
  }else await link.evaluate((a:HTMLElement)=>a.click())
 }
}
for(const width of [320,390,1366])for(const selected of [today,manual])test.describe(width+' retains day '+selected,()=>{
 test.use({hasTouch:width<600})
 test('historical Endurance detail stays local to the activity, while regular Analysis and other tabs retain their date',async({page,context,baseURL})=>{
  const origin=new URL(baseURL!).origin
  await context.route('**/*',r=>{
   const req=r.request(),url=new URL(req.url())
   return url.origin===origin&&req.method()==='GET'&&!url.pathname.startsWith('/api/')?r.continue():r.abort()
  })
  await page.setViewportSize({width,height:880})
  const calls=await fixture(page)
  await page.goto('/#endurance-score')
  const date=page.locator('#date')
  await expect(date).toHaveValue(today)
  if(selected!==today){
   await date.fill(selected)
   await date.dispatchEvent('change')
   await expect(page.locator('#endurance-score-chart')).toHaveAttribute('aria-label',/7 dana/)
  }
  expect(calls.logs).toEqual([])
  await scopeOld(page,width,selected)
  expect(calls.details.at(-1)).toBe(oldRun.id)
  expect(calls.logs.every(day=>day===selected)).toBe(true)
  await tab(page,'run-analysis')
  await expect(page).toHaveURL(/#run-analysis$/)
  await expect(date).toHaveValue(selected)
  await expect(page.locator('#run-analysis-root #activity-chooser option:checked')).toContainText(selected===today?todayRun.name:manualRun.name)
  await expect.poll(()=>calls.analysis.at(-1)).toBe(selected)
  expect(calls.calendar).not.toContain(historic)
  expect(calls.analysis).not.toContain(historic)
  await tab(page,'training-load')
  await expect(page.locator('#ps-summary')).toBeVisible()
  await expect(date).toHaveValue(selected)
  await tab(page,'performance-plan')
  await expect(page.locator('#performance-plan')).toBeVisible()
  await expect(date).toHaveValue(selected)
  await tab(page,'run-analysis')
  await expect(date).toHaveValue(selected)
  await page.locator('#run-analysis-root #activity-chooser').selectOption(oldRun.id)
  await expect(date).toHaveValue(historic)
  await expect(page.locator('#run-analysis-root #activity-chooser option:checked')).toContainText(oldRun.name)
  await expect.poll(()=>calls.analysis.at(-1)).toBe(historic)
  await tab(page,'training-load')
  await expect(date).toHaveValue(historic)
 })
})

test('Endurance has no activity markers in any range and exposes only optional exact-day run choices',async({page,context,baseURL})=>{
 const origin=new URL(baseURL!).origin
 await context.route('**/*',r=>{
  const req=r.request(),url=new URL(req.url())
  return url.origin===origin&&req.method()==='GET'&&!url.pathname.startsWith('/api/')?r.continue():r.abort()
 })
 await page.setViewportSize({width:390,height:900})
 const calls=await fixture(page,true)
 await page.goto('/#endurance-score')
 const box=page.locator('#endurance-score'),chart=box.locator('#endurance-score-chart')
 const chooser=box.locator('.native-tolerance-run-picker')
 await expect(chart.locator('canvas')).toBeVisible()
 await expect(box.locator('#endurance-score-value')).toHaveText(/7\D?400/)
 await expect(box.locator('#endurance-score-class')).toHaveText('Vrlo utreniran')
 expect(calls.logs).toEqual([])
 const chartAsset=readdirSync('dist/assets').find(x=>/^charts-[A-Za-z0-9_-]+\.js$/.test(x))!
 await page.evaluate(async({chartAsset,today})=>{
  const m=await import('/assets/'+chartAsset)
  m.setChartAnnotations([{id:'fixture-mark',date:today,kind:'activity',title:'Fixture marker',activityIds:['81019']}])
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
 },{chartAsset,today})
 for(const span of [7,28,90,365]){
  await box.getByRole('button',{name:span+' dana',exact:true}).click()
  await expect(chart).toHaveAttribute('aria-label',new RegExp(span+' dana'))
  const setting=await chart.evaluate(async(host,{asset,member})=>{
   const api=await import('/assets/'+asset)
   const o=api[member](host).getOption()
   return {span:o.xAxis[0].data.length,marks:o.series[0].markLine?.data?.length??0,
     strokes:o.series.length,fullLine:o.series[0].connectNulls,area:!!o.series[0].areaStyle,scored:o.series[0].data.filter(x=>x!=null).length}
  },{asset,member})
  expect(setting).toMatchObject({span,marks:0,strokes:1,fullLine:true,area:true})
  expect(setting.scored).toBeGreaterThan(0)
 }
 await box.getByRole('button',{name:'7 dana',exact:true}).click()
 // Range selection disposes and installs the interactive chart asynchronously.
 // Do not send a key to the instance from the prior 365-day window.
 await expect(chart).toHaveAttribute('aria-label',/7 dana/)
 await chart.focus()
 await page.keyboard.press('Home')
 await page.keyboard.press('Enter')
 await expect(chooser).toBeHidden()
 expect(calls.logs).toEqual([])
 await page.keyboard.press('End')
 await expect(chart).toHaveAttribute('aria-label',/Odabrano:.*Endurance Score:/)
 await expect(chart).not.toHaveAttribute('aria-label',/Fixture marker/)
 await page.keyboard.press('ArrowLeft')
 await page.keyboard.press('ArrowLeft')
 await page.keyboard.press('Enter')
 await expect(chooser).toContainText('Nema zabilježenih trčanja taj dan.')
 await expect(chooser.getByRole('button')).toHaveCount(0)
 await page.keyboard.press('End')
 await expect(chooser).toBeHidden()
 await page.keyboard.press('Enter')
 await expect(chooser.getByRole('button')).toHaveCount(2)
 await expect(chooser).not.toContainText('Sauna')
 await expect(chooser).not.toContainText('cycling')
 expect(calls.logs).toEqual([today])
 expect(calls.details).toEqual([])
 await expect(page).toHaveURL(/#endurance-score$/)
 await chooser.getByRole('button',{name:/Evening running intervals/}).click()
 await expect(page).toHaveURL(/#activity-details$/)
 await expect(page.locator('#activity-name')).toHaveText('Evening running intervals')
 await expect.poll(()=>calls.details).toEqual(['81021'])
 await expect(page.locator('#date')).toHaveValue(today)
})

test('native date controls: Endurance arrows visit recorded empty dates without changing the Studio date',async({page})=>{
 await fixture(page)
 await page.goto('/#endurance-score')
 const root=page.locator('#endurance-score'),steps=root.locator('.chart-date-steps'),dayText=steps.locator('time')
 const previous=steps.getByRole('button',{name:'Prethodni dan na grafu'})
 const next=steps.getByRole('button',{name:'Sljedeći dan na grafu'})
 const picker=root.locator('.native-tolerance-run-picker')
 await expect(dayText).toHaveAttribute('datetime',today)
 await expect(next).toBeDisabled()
 await previous.press('Enter')
 await expect(dayText).toHaveAttribute('datetime',manual)
 await expect(picker.getByRole('button',{name:/Manually selected yesterday run/})).toBeVisible()
 await previous.click()
 await expect(dayText).toHaveAttribute('datetime',empty)
 await expect(steps.locator('strong')).toContainText('Endurance Score:')
 await expect(picker).toContainText('Nema zabilježenih trčanja taj dan.')
 await previous.click()
 await expect(dayText).toHaveAttribute('datetime','2026-12-16')
 await expect(steps).toContainText('Bez Garminova zapisa')
 await expect(picker).toBeHidden()
 await next.click()
 await expect(dayText).toHaveAttribute('datetime',empty)
 await expect(page.locator('#date')).toHaveValue(today)
})

for(const width of [320,390])test.describe('Endurance 365 · '+width,()=>{
  test.use({hasTouch:true,viewport:{width,height:880},reducedMotion:'reduce'})
  test('a measured day without its own whole CSS pixel stays selectable without inventing data in a gap',async({page})=>{
    await fixture(page)
    await page.goto('/#endurance-score')
    const box=page.locator('#endurance-score'),chart=box.locator('#endurance-score-chart')
    const selected=box.locator('.chart-date-steps time')
    await box.getByRole('button',{name:'365 dana',exact:true}).press('Enter')
    await expect(chart).toHaveAttribute('aria-label',/365 dana/)
    await chart.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
    await expect(chart).toBeInViewport()
    const run=box.getByRole('button',{name:/September reference run/})
    for(const quantize of [Math.floor,Math.round]){
      const p=await xy(chart)
      await page.touchscreen.tap(quantize(p.x),quantize(p.y))
      await expect(selected).toHaveAttribute('datetime',historic)
      await expect(run).toBeVisible()
      const current=await xy(chart)
      await page.touchscreen.tap(quantize(current.x)-3,quantize(current.y)-8)
      await expect(selected).not.toHaveAttribute('datetime',historic)
      await expect(chart).toHaveAttribute('aria-label',/nema podatka/)
      await expect(run).toBeHidden()
    }
    await chart.press('Home');await chart.press('ArrowLeft')
    await expect(selected).toHaveAttribute('datetime',shift(today,-364))
    await chart.press('End');await chart.press('ArrowRight')
    await expect(selected).toHaveAttribute('datetime',today)
    await expect(page.locator('#date')).toHaveValue(today)
  })
  test('overlapping equal measured points keep the axis date',async({page})=>{
    await fixture(page)
    const from=shift(today,-364)
    await page.route('**/api/analytics/native-performance-history?**',r=>r.fulfill({json:{
      ok:true,metric:'endurance',day:today,from,source,scope:'garmin-account',snapshotThrough:today,
      rows:Array.from({length:365},(_,i)=>({date:shift(from,i),score:i===0?6900:i===364?7300:7100}))
    }}))
    await page.goto('/#endurance-score')
    const box=page.locator('#endurance-score'),chart=box.locator('#endurance-score-chart')
    await box.getByRole('button',{name:'365 dana',exact:true}).press('Enter')
    await expect(chart).toHaveAttribute('aria-label',/365 dana/)
    await chart.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
    await expect(chart).toBeInViewport()
    const tie=await chart.evaluate(async(host,{asset,member})=>{
      const mod=await import('/assets/'+asset),c=mod[member](host),labels=c.getOption().xAxis[0].data
      const b=host.getBoundingClientRect()
      const pixel=(i:number)=>c.convertToPixel({seriesIndex:0},[labels[i],7100])
      for(let i=40;i<320;i++){
        const [px,py]=pixel(i),x=Math.floor(px+b.left),y=Math.floor(py+b.top)
        if(x!==Math.floor(pixel(i+1)[0]+b.left))continue
        const index=c.convertFromPixel({xAxisIndex:0},x-b.left)
        return {x,y,date:typeof index==='number'?labels[Math.round(index)]:index}
      }
      throw Error('Expected two measurements in the same whole pixel')
    },{asset,member})
    await page.touchscreen.tap(tie.x,tie.y)
    await expect(box.locator('.chart-date-steps time')).toHaveAttribute('datetime',tie.date)
    await expect(page.locator('#date')).toHaveValue(today)
  })
})

for (const tool of ['endurance-score','running-tolerance']) for (const [width,edge] of [[390,false],[390,true],[1366,false]] as const) test.describe(tool+' direct entry at '+width+(edge?' near lower edge':''),()=>{
 test.use({hasTouch:width<600})
 if(edge)test.use({reducedMotion:'no-preference'})
 test('the heading and annual control stay in view when the date commits on mouse press',async({page,context,baseURL})=>{
  const origin=new URL(baseURL!).origin
  await context.route('**/*',r=>{
   const req=r.request(),url=new URL(req.url())
   return url.origin===origin&&req.method()==='GET'&&!url.pathname.startsWith('/api/')?r.continue():r.abort()
  })
  await page.setViewportSize({width,height:880})
  await fixture(page)
  await page.goto('/#'+tool)
  const section=page.locator('#'+tool)
  const heading=section.getByRole('heading',{level:3}).first()
  const date=page.locator('#date')
  await expect(date).toHaveValue(today)
  const panel=page.locator('#dashboard-view-performance')
  const chart=section.locator('#'+tool+'-chart')
  const coverage=section.locator('.native-performance-coverage')
  const annual=section.getByRole('button',{name:'365 dana',exact:true})
  await expect(chart).toBeVisible()
  await expect(coverage).toBeVisible()
  let release!:()=>void
  const waiting=new Promise<void>(resolve=>{release=resolve})
  await page.route('**/api/dashboard?**',async r=>{
    const day=new URL(r.request().url()).searchParams.get('date')
    if(day===empty)return r.fulfill({status:503,json:{ok:false}})
    if(day===manual)await waiting
    return r.fallback()
  })
  await expect(annual).toBeInViewport({ratio:1})
  await expect(heading).toBeInViewport({ratio:1})
  const positions=await annual.evaluateHandle(node=>{
    const points:{x:number,y:number}[]=[]
    for(const event of ['pointerdown','pointerup'])node.addEventListener(event,()=>{
      const {x,y}=node.getBoundingClientRect()
      points.push({x,y})
    },{once:true})
    return points
  })
  await date.fill(manual)
  const box=(await annual.boundingBox())!
  try{
    await page.mouse.click(box.x+box.width/2,box.y+(edge?box.height-2:box.height/2),{delay:110})
    await expect(panel).toHaveClass(/day-masked/)
    await expect(chart).toBeHidden()
    await expect(coverage).toBeHidden()
    await expect(annual).toHaveAttribute('aria-pressed','true')
    const points=await positions.jsonValue()
    expect(points).toHaveLength(2)
    expect(Math.abs(points[1].x-points[0].x)).toBeLessThan(1)
    expect(Math.abs(points[1].y-points[0].y)).toBeLessThan(1)
  }finally{release()}
  await expect(panel).toHaveAttribute('data-rendered-date',manual)
  await expect(chart).toBeVisible()
  await expect(date).toHaveValue(manual)
  await expect(annual).toHaveAttribute('aria-pressed','true')
  await expect(heading).toBeInViewport({ratio:1})
  if(width<600)await expect(page.locator('header.topbar')).toBeInViewport({ratio:1})
  await annual.focus()
  await page.keyboard.press('Shift+Tab')
  const previous=section.getByRole('button',{name:'90 dana',exact:true})
  await expect(previous).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(previous).toHaveAttribute('aria-pressed','true')
  await page.keyboard.press('Tab')
  await expect(annual).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(annual).toHaveAttribute('aria-pressed','true')
  await date.fill(empty)
  await date.press('Tab')
  await expect(panel).toHaveAttribute('data-ready-state','error')
  await expect(chart).toBeHidden()
  await expect(coverage).toBeHidden()
  await expect(section.locator('[data-native-performance-period="365"]')).toBeHidden()
 })
})

for(const width of [390,1366])test('R55 real Endurance chart retains its six working keyboard actions '+width,async({page})=>{
 await page.setViewportSize({width,height:900});await fixture(page,true);await page.goto('/#endurance-score');
 const panel=page.locator('#endurance-score'),chart=panel.locator('#endurance-score-chart'),picker=panel.locator('.native-tolerance-run-picker');
 await expect(chart.locator('canvas')).toBeVisible();await expect(chart).toHaveAttribute('aria-keyshortcuts','ArrowLeft ArrowRight Home End Enter Escape');
 await expect(chart).toHaveAttribute('aria-description',/Enter.*mjerenje/);
 await chart.focus();await chart.press('Home');const first=await chart.getAttribute('aria-label');
 await chart.press('End');const last=await chart.getAttribute('aria-label');expect(first).not.toEqual(last);
 await chart.press('ArrowLeft');expect(await chart.getAttribute('aria-label')).not.toBe(last);await chart.press('ArrowRight');await expect(chart).toHaveAttribute('aria-label',last!);
 await chart.press('Enter');await expect(picker.getByRole('button',{name:/Evening running intervals/})).toBeVisible();
 await chart.press('Escape');await expect(picker).toBeHidden();await expect(page.locator('#date')).toHaveValue(today);
});
