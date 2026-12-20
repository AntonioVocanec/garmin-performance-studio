import {test, expect, type Page, type Locator} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
import {readdirSync,readFileSync} from 'node:fs'
import {mkdir} from 'node:fs/promises'
import {resolve} from 'node:path'

const day='2026-12-19'
const shift=(on:string,n:number)=>new Date(Date.parse(on)+n*86400000).toISOString().slice(0,10)
const multiple=shift(day,-2),single=shift(day,-1),gap=shift(day,-3),unknown=shift(day,-4)
const tolSource='garmin-connect-sdk-0.3.20-daily'
const act=(id:number,date:string,name:string,type='running',stamp='15:10')=>({
 id,date,name,type,isRun:true,isSauna:false,startedAt:date+'T'+stamp+':00',
 distanceMeters:5720,durationSeconds:2000,elevationGain:30,trainingLoad:90,avgHeartRate:130
})
const runs=[act(81001,multiple,'Jutarnji lagani', 'running','06:10'),
 act(81002,multiple,'Vecernji intervali','running','18:10'),act(81003,single,'Samostalni tempo'),
 act(81004,multiple,'Sauna','indoor_cardio'),act(81005,multiple,'Probna voznja','cycling'),
 act(81006,shift(day,-5),'Starije trcanje'),act(81007,day,'Sauna','sauna'),act(81008,gap,'Graf nema mjerenje')]
type Counter={logs:string[],details:string[],days:string[]}

async function setup(page:Page):Promise<Counter>{
 const calls={logs:[],details:[],days:[]} as Counter
 await mockDashboardApi(page)
 await page.clock.setFixedTime(new Date(day+'T15:00:00+01:00'))
 await page.route('**/api/dashboard?**', r=>{
  const on=new URL(r.request().url()).searchParams.get('date')!
  calls.days.push(on)
  const p=dashboardPayload(on)
  const native=p.normalized.garminTraining as any
  native.date=on
  native.nativeDailyHistoryVersion=1
  native.toleranceHistory=[]
  native.runningTolerance={date:on,acuteImpactLoadKm:28.2,acuteToleranceKm:40,acuteDistanceKm:25,
    usedPercent:70.5,status:'within',feedback:'MEDIUM_LOAD',history:[]}
  const n=p.normalized as any
  n.activities=[act(81818,on,'Default (ne otvarati)'),...runs].map(a=>({...a,id:String(a.id)}))
  return r.fulfill({json:p})
 })
 await page.route('**/api/analytics/native-performance-history?**', r=>{
  const q=new URL(r.request().url()).searchParams
  const on=q.get('day')!,metric=q.get('metric')!
  const rows=Array.from({length:205},(_,i)=>({date:shift(day,i-204),
    acuteImpactLoadKm:i===198?0:26+i%2,acuteToleranceKm:45+i%2,acuteDistanceKm:25}))
   .filter(row=>row.date<=on&&row.date!==gap)
  return r.fulfill({json:{ok:true,metric,day:on,from:shift(on,-364),source:tolSource,scope:'garmin-account',snapshotThrough:day,rows}})
 })
 await page.route('**/api/analytics/training-log?**',r=>{
  const on=new URL(r.request().url()).searchParams.get('day')!
  calls.logs.push(on)
  return r.fulfill({json:{ok:true,date:on,coverage:{[multiple]:true,[single]:true,[day]:true,[unknown]:false,[gap]:true},activities:runs,history:[]}})
 })
 await page.route(/\/api\/activities\/\d+(?:\?|$)/,r=>{
  const id=new URL(r.request().url()).pathname.split('/').at(-1)!
  calls.details.push(id)
  const activity=runs.find(a=>String(a.id)===id)
  return activity?r.fulfill({json:{ok:true,activity,detail:{},localRpe:null,message:null}}):r.fulfill({status:404,json:{ok:false}})
 })
 return calls
}

async function annotate(page:Page,root='dist'){
 const file=readdirSync(resolve(root,'assets')).find(x=>/^charts-[A-Za-z0-9_-]+\.js$/.test(x))
 if(!file)throw Error('Missing local rendered chart asset')
 await page.evaluate(async ({date,file})=>{
  const module=await import('/assets/'+file)
  module.setChartAnnotations([{id:'fixture-mark',date,kind:'activity',title:'Fixture marker',activityIds:['81008']}])
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
 },{date:gap,file})
}

async function probe(chart:Locator,on:string,root='dist'){
 const assets=resolve(root,'assets')
 const file=readdirSync(assets).find(x=>/^echarts-[A-Za-z0-9_-]+\.js$/.test(x))!
 const vendor=readFileSync(resolve(assets,file),'utf8')
 // Resolve the installed bundle's public ECharts getInstanceByDom export.
 const key=/(\w+)=\x60_echarts_instance_\x60/.exec(vendor)![1]
 const getter=new RegExp('function (\\w+)\\(\\w+\\)\\{return \\w+\\[\\w+\\(\\w+,'+key+'\\)\\]\\}').exec(vendor)![1]
 const member=new RegExp('\\b'+getter+' as (\\w+)').exec(vendor.slice(vendor.lastIndexOf('export{')))![1]
 return await chart.evaluate(async(host,{on,file,member})=>{
  const module=await import('/assets/'+file)
  const instance=module[member](host)
  const options=instance.getOption()
  const labels=options.xAxis[0].data
  const i=labels.indexOf(on)
  if(i<0)throw Error('Missing fixture date on chart')
  const y=options.series[1].data[i]
  const pixel=instance.convertToPixel({seriesIndex:1},[on,y??40])
  const frame=host.getBoundingClientRect()
  return {x:frame.left+pixel[0],y:frame.top+pixel[1],measured:typeof y==='number',
   marks:options.series.reduce((n:number,s:any)=>n+(s.markLine?.data?.length??0),0),count:labels.length,
   continuity:options.series.map((s:any)=>[s.connectNulls,!!s.areaStyle,s.data[i]])}
 },{on,file,member})
}

test.use({serviceWorkers:'block',reducedMotion:'reduce'})
for(const width of [320,390,1366])test(`Running Tolerance ${width}: exact measured taps, no annotation bars or arbitrary activity`,async({browser,baseURL})=>{
 const page=await browser.newPage({baseURL,viewport:{width,height:840},isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'})
 try{
  const calls=await setup(page)
  await page.goto('/#running-tolerance')
  const box=page.locator('#running-tolerance'),chart=box.locator('#running-tolerance-chart')
  const picker=box.locator('.native-tolerance-run-picker')
  await expect(chart.locator('canvas')).toBeVisible()
  await expect(box.locator('.native-performance-coverage')).toContainText('6/7')
  await annotate(page)
  await expect(box.locator('#running-tolerance-distance')).toHaveText('25 km')
  await expect(picker).toBeHidden()
  const activate=async(x:number,y:number)=>width<600?page.touchscreen.tap(x,y):page.mouse.click(x,y)
  await chart.scrollIntoViewIfNeeded()
  const missing=await probe(chart,gap)
  expect(missing.measured).toBe(false)
  expect(missing.marks).toBe(0)
  expect(missing.continuity).toEqual([[true,true,null],[true,true,null]])
  await activate(missing.x,missing.y)
  await expect(picker).toBeHidden()
  await expect(chart).toHaveAttribute('aria-label',/bez zapisa/)
  await chart.focus()
  await page.keyboard.press('Home')
  for(let i=0;i<3;i++)await page.keyboard.press('ArrowRight')
  await expect(chart).not.toHaveAttribute('aria-label',/Fixture marker/)
  await expect(picker).toBeHidden()
  const valid=await probe(chart,multiple)
  expect(valid.measured).toBe(true)
  await activate(valid.x,valid.y)
  await expect(picker).toBeVisible()
  await expect(picker.getByRole('button')).toHaveCount(2)
  await expect(picker).not.toContainText('Sauna')
  await expect(picker).not.toContainText('voznja')
  await expect(picker).not.toContainText('Starije')
  await expect(picker).toContainText('17. prosinca')
  await expect(page).toHaveURL(/#running-tolerance$/)
  expect(calls.details).toEqual([])
  expect(calls.logs).toEqual([day])
  for(const span of [28,90,365]){
   await box.getByRole('button',{name:span+' dana',exact:true}).click()
   await expect(chart).toHaveAttribute('aria-label',new RegExp(span+' dana'))
   const max=span===365?204:span-1
   await expect(box.locator('.native-performance-coverage')).toContainText(max+'/'+span)
   await expect(picker.getByRole('button')).toHaveCount(2)
   const props=await probe(chart,gap)
   expect(props).toMatchObject({measured:false,marks:0,count:span})
  }
  const button=picker.getByRole('button',{name:/Vecernji intervali.*18:10/})
  await expect(button).toBeVisible()
  expect(await picker.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
  expect(await picker.evaluate(e=>getComputedStyle(e).overflowY)).not.toMatch(/auto|scroll/)
  if(width===390&&process.env.GPS_TOLERANCE_PREVIEW==='1'){
   await mkdir('tmp/tolerance-link-previews',{recursive:true})
   await box.locator('.garmin-performance-card').screenshot({path:'tmp/tolerance-link-previews/running-tolerance-activity-chooser.png',animations:'disabled'})
  }
  await button.click()
  await expect(page).toHaveURL(/#activity-details$/)
  await expect.poll(()=>calls.details).toEqual(['81002'])
  await expect(page.locator('#date')).toHaveValue(day)
  expect(new Set(calls.days)).toEqual(new Set([day]))
 }finally{await page.close()}
})

test('keyboard inspection, exact single direct detail, known empty and unconfirmed archive',async({page})=>{
 const calls=await setup(page)
 await page.goto('/#running-tolerance-chart')
 const box=page.locator('#running-tolerance'), chart=box.locator('#running-tolerance-chart')
 const picker=box.locator('.native-tolerance-run-picker')
 await expect(chart.locator('canvas')).toBeVisible()
 await chart.focus()
 await page.keyboard.press('End')
 await expect(chart).toHaveAttribute('aria-label',/Odabrano:.*19.*Akutni impact load/)
 await expect.poll(()=>calls.logs).toEqual([day]) // Visible Running Tolerance prewarms one local archive.
 await page.keyboard.press('Enter')
 await expect(picker).toContainText('Nema zabilježenih trčanja taj dan')
 await expect(picker.getByRole('button')).toHaveCount(0)
 for(let i=0;i<4;i++)await page.keyboard.press('ArrowLeft')
 await page.keyboard.press('Enter')
 await expect(picker).toContainText('Nema potvrđenog zapisa')
 await expect(picker.getByRole('button')).toHaveCount(0)
 await page.keyboard.press('ArrowRight')
 await page.keyboard.press('Enter')
 await expect(picker).toBeHidden()
 await page.keyboard.press('ArrowRight')
 await page.keyboard.press('ArrowRight')
 await page.keyboard.press('Enter')
 const direct=picker.getByRole('button',{name:/Samostalni tempo/})
 await expect(direct).toBeVisible()
 await expect(picker.getByRole('button')).toHaveCount(1)
 expect(calls.logs).toEqual([day])
 expect(calls.details).toEqual([])
 await direct.focus()
 await page.keyboard.press('Enter')
 await expect(page).toHaveURL(/#activity-details$/)
 await expect.poll(()=>calls.details).toEqual(['81003'])
})

test('swiping or touching a blank grid spot does not select or navigate',async({browser,baseURL})=>{
 const page=await browser.newPage({baseURL,viewport:{width:390,height:700},isMobile:true,hasTouch:true,serviceWorkers:'block'})
 try{
  const calls=await setup(page)
  await page.goto('/#running-tolerance')
  const chart=page.locator('#running-tolerance-chart')
  await expect(chart.locator('canvas')).toBeVisible()
  await chart.scrollIntoViewIfNeeded()
  const p=await probe(chart,multiple)
  expect(p.measured).toBe(true)
  const frame=(await chart.boundingBox())!
  await page.touchscreen.tap(p.x,frame.y+frame.height-8)
  await expect(page.locator('.native-tolerance-run-picker')).toBeHidden()
  const client=await page.context().newCDPSession(page)
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y}]})
  await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:p.x+24,y:p.y-65}]})
  await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  await expect(page.locator('.native-tolerance-run-picker')).toBeHidden()
  await expect(page).toHaveURL(/#running-tolerance$/)
  expect(calls.logs).toEqual([day]) // A scroll does not select or fetch a second time.
  expect(calls.details).toEqual([])
 }finally{await page.close()}
})

test('harmony: 10/11 prosinca delayed lookup, same-page repeat and warm reopen never show a stale run',async({page})=>{
 await page.setViewportSize({width:390,height:900})
 const reads:string[]=[], picked=['2026-12-10','2026-12-11']
 await setup(page)
 let release!:()=>void
 const gate=new Promise<void>(resolve=>{release=resolve})
 await page.route('**/api/analytics/training-log?**',async r=>{
  const on=new URL(r.request().url()).searchParams.get('day')!
  reads.push(on);await gate
  await r.fulfill({json:{ok:true,date:on,coverage:Object.fromEntries(picked.map(d=>[d,true])),
   activities:picked.map((d,i)=>act(88201+i,d,'Sintetičko trčanje '+(10+i))),history:[]}})
 })
 await page.goto('/#running-tolerance')
 const box=page.locator('#running-tolerance'),chart=box.locator('#running-tolerance-chart'),picker=box.locator('.native-tolerance-run-picker')
 await expect(chart.locator('canvas')).toBeVisible()
 await box.getByRole('button',{name:'28 dana',exact:true}).click()
 await expect(chart).toHaveAttribute('aria-label',/28 dana/)
 async function choose(d:string){await chart.scrollIntoViewIfNeeded();const p=await probe(chart,d);await page.mouse.click(p.x,p.y)}
 await choose(picked[0])
 await expect(picker.locator('[role=status]')).toContainText(/Tra[zž]im/i)
 await choose(picked[1])
 await expect(picker).toContainText('11. prosinca')
 await expect(picker.locator('button')).toHaveCount(0)
 release()
 await expect(picker.getByRole('button',{name:/trčanje 11/})).toBeVisible()
 await expect(picker).not.toContainText('trčanje 10')
 await choose(picked[0]);await expect(picker).toContainText('trčanje 10')
 await expect(picker).not.toContainText('trčanje 11')
 await page.evaluate(()=>location.hash='endurance-score');await expect(box).toBeHidden()
 await page.evaluate(()=>location.hash='running-tolerance');await expect(chart.locator('canvas')).toBeVisible()
 await choose(picked[1]);await expect(picker).toContainText('trčanje 11')
 expect(reads).toEqual([day]);await expect(page.locator('#date')).toHaveValue(day)
 if(process.env.GPS_HARMONY_PREVIEW==='1'){
  await mkdir('qa-harmony-previews',{recursive:true})
  await box.locator('.native-performance-trend').screenshot({path:'qa-harmony-previews/tolerance-390.png',animations:'disabled'})
 }
})

test('harmony: failed archive is unavailable rather than a false empty and can be retried on the selected day',async({page})=>{
 await setup(page)
 let reads=0, restore=false
 await page.route('**/api/analytics/training-log?**', r=>{
  const on=new URL(r.request().url()).searchParams.get('day')!
  reads++
  return restore?r.fulfill({json:{ok:true,date:on,coverage:{[multiple]:true},activities:[act(88240,multiple,'Povratak zapisa')]}}):
    r.fulfill({status:503,json:{ok:false}})
 })
 await page.goto('/#running-tolerance')
 const box=page.locator('#running-tolerance'),chart=box.locator('#running-tolerance-chart'),picker=box.locator('.native-tolerance-run-picker')
 await expect(chart.locator('canvas')).toBeVisible();await chart.scrollIntoViewIfNeeded()
 const p=await probe(chart,multiple);await page.mouse.click(p.x,p.y)
 await expect(picker.locator('[role=status]')).toContainText('nije dostupna')
 const retry=picker.getByRole('button',{name:'Pokušaj ponovno'})
 await expect(retry).toBeVisible()
 const before=reads;restore=true;await retry.click()
 await expect(picker.getByRole('button',{name:/Povratak zapisa/})).toBeVisible()
 expect(reads).toBe(before+1);await expect(page.locator('#date')).toHaveValue(day)
})
