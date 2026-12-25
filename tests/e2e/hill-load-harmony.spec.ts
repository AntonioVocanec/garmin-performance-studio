import {test, expect, type Page} from '@playwright/test'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {dashboardPayload,mockDashboardApi} from './fixtures'

// No network server. Only this candidate's static build or an in-memory synthetic
// API fixture may satisfy a request, including requests made by background views.
const origin='http://chart-harmony.invalid'
const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
test.use({serviceWorkers:'block',reducedMotion:'reduce',hasTouch:true})
async function prepare(page:Page){
  const root=path.resolve(process.env.HARMONY_STATIC_DIR||'dist')
  const mime: Record<string,string>={'.html':'text/html','.js':'application/javascript','.css':'text/css',
    '.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.woff2':'font/woff2'}
  await page.context().setOffline(true)
  await page.route('**/*',async r=>{
    const url=new URL(r.request().url())
    if(url.origin!==origin)return r.abort()
    if(url.pathname.startsWith('/api/'))return r.fulfill({status:404,json:{error:'No synthetic fixture'}})
    const file=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname))
    if(!file.startsWith(root+path.sep))return r.abort()
    try{return await r.fulfill({body:await readFile(file),contentType:mime[path.extname(file)]||'application/octet-stream'})}
    catch{return r.fulfill({status:404,body:''})}
  })
  await mockDashboardApi(page)
  await page.route('**/api/dashboard?**', r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    const p=dashboardPayload(d)
    p.normalized.garminTraining.loadFocus={date:shift(d,-1),feedback:'BALANCED',bands:{aerobicLow:{load:20,targetMin:10,targetMax:25}}}
    Object.assign(p.normalized.garminTraining.trainingStatus,{date:d,acuteLoad:100,loadRatio:.9})
    return r.fulfill({json:p})
  })
  await page.route('**/api/analytics/training-log?*',r=>{
    const date=new URL(r.request().url()).searchParams.get('day')!, prev=shift(date,-1)
    return r.fulfill({json:{ok:true,date,coverage:{[date]:true,[prev]:true,[shift(date,-4)]:true},history:[{date:prev,acuteLoad:90},{date:shift(date,-3),acuteLoad:0}],
      activities:[
        {id:'4001',date:prev,type:'running',isRun:true,name:'Ogledni uspon',trainingLoad:14},
        {id:'4002',date:prev,type:'cycling',name:'Ogledna vožnja',trainingLoad:29},
        {id:'4003',date:prev,type:'sauna',isSauna:true,name:'Sauna',trainingLoad:null},
        {id:'4004',date:prev,type:'cycling',name:'Bez bodova',trainingLoad:0},
        {id:'4006',date:prev,type:'other',isSauna:true,name:'Oporavak',trainingLoad:12},
        {id:'4008',date:shift(date,-2),type:'cycling',name:'Aktivnost na dan bez mjerenja',trainingLoad:11},
        {id:'4005',date,type:'running',isRun:true,name:'Današnja aktivnost',trainingLoad:20},
      ]}})
  })
  await page.route('**/api/analytics/garmin-load-ratio-history?*',r=>{
    const date=new URL(r.request().url()).searchParams.get('day')!
    return r.fulfill({json:{ok:true,date,state:'cached',observations:[{date,ratio:.9},{date:shift(date,-1),ratio:.85},{date:shift(date,-3),ratio:.78}]}})
  })
  await page.addInitScript(()=>{(window as any).activityPicks=[]
    document.addEventListener('analytics:activity-select',event=>{(window as any).activityPicks.push((event as CustomEvent).detail)})
  })
}
for (const width of [390,1366]) test('Izvedba: Hill Score opens only a measured day and never selects a bike at '+width,async({page},info)=>{
  await page.setViewportSize({width,height:860});await prepare(page)
  // End is deliberately independent of the dashboard date; no matching by display labels.
  const end='2026-03-30'
  const days=Array.from({length:90},(_,i)=>({date:shift(end,i-89),score:i===87?null:60,strength:40,endurance:30,vo2:50}))
  await page.route('**/api/analytics/hill-score**',r=>r.fulfill({json:{ok:true,refreshing:false,stale:false,
    progress:null,retryAfter:0,issues:[],updated:'2026-03-30T10:00:00Z',snapshot:{start:days[0].date,end,days,activities:[]}}}))
  await page.goto(origin+'/#hill-score')
  const tool=page.locator('#hill-score-root'), slider=tool.getByRole('slider',{name:'Odaberi dan na grafu'})
  await expect(slider).toBeVisible()
  const plot=tool.locator('.hill-plot'), trace=plot.locator('.hill-series-line'), area=plot.locator('.hill-series-area')
  await expect(trace).toHaveCount(1)
  await expect(trace).not.toHaveAttribute('stroke-dasharray',/.+/)
  await expect(area).toHaveCount(1)
  await expect(area).toHaveAttribute('fill',/^url/)
  await expect(plot.locator('.hill-day-dot')).toHaveCount(6)
  await expect(plot.locator('.hill-day-dot[data-i="4"]')).toHaveCount(0)
  await expect(plot.locator('.hill-gap')).toHaveCount(1)
  await expect(tool.getByText('Crta povezuje dostupna mjerenja', {exact:false})).toBeVisible()
  const day=await page.locator('#date').inputValue(),links=tool.locator('.chart-day-activity')
  await expect(links).toHaveCount(0)
  const controls=tool.locator('.chart-date-steps')
  const prev=controls.getByRole('button',{name:/Prethodni dan/}),next=controls.getByRole('button',{name:/Sljedeći dan/})
  await expect(controls).toHaveCount(1)
  await expect(next).toBeDisabled()
  await expect(controls.locator('time')).toHaveAttribute('datetime',end)
  if(width===390){
    const bounds=(await slider.boundingBox())!
    await slider.tap({position:{x:Math.floor(bounds.width)-2,y:Math.floor(bounds.height/2)}})
    await expect(links).toHaveText([/Današnja aktivnost/])
  }
  await prev.click()
  await expect(controls.locator('time')).toHaveAttribute('datetime',shift(end,-1))
  await expect(links).toHaveCount(1);await expect(links).toContainText('Ogledni uspon')
  await prev.click()
  await expect(controls.locator('time')).toHaveAttribute('datetime',shift(end,-2))
  await expect(links).toHaveCount(0)
  await expect(slider).toHaveAttribute('aria-valuetext',/Bez mjerenja/)
  await expect(plot.locator('.hill-cursor i')).toHaveCount(0)
  await next.click()
  await expect(slider).toHaveValue('5')
  expect(await page.evaluate(()=>(window as any).activityPicks)).toEqual([])
  await slider.blur()
  await tool.locator('.hill-trend').screenshot({path:info.outputPath('hill-day-'+width+'.png')})
  const opened=page.waitForRequest(r=>new URL(r.url()).pathname==='/api/activities/4001')
  await links.click()
  await opened
  await expect(page).toHaveURL(/#activity-details$/)
  await expect.poll(()=>page.evaluate(()=>(window as any).activityPicks.at(-1)?.id)).toBe('4001')
  expect(await page.evaluate(()=>(window as any).activityPicks.at(-1)?.detailOnly)).toBe(true)
  await expect(page.locator('#date')).toHaveValue(day)
})
for (const width of [390,1366]) test('Forma: dated Focus snapshot and measured daily load points at '+width,async({page},info)=>{
  await page.setViewportSize({width,height:860});await prepare(page)
  await page.goto(origin+'/#load-focus-summary')
  await page.locator('#load-focus-summary').getByRole('link',{name:'Detalji za Load Focus'}).click()
  const tool=page.locator('#load-focus-tool')
  const day=await page.locator('#date').inputValue()
  const picks=(key:string)=>tool.locator('[data-lf-day-slot="'+key+'"] .chart-day-activity')
  const nav=(key:string)=>tool.locator('[data-lf-date-steps="'+key+'"]')
  const left=(key:string)=>nav(key).getByRole('button',{name:/Prethodni dan/})
  const right=(key:string)=>nav(key).getByRole('button',{name:/Sljedeći dan/})
  const shown=async(key:string,n:number)=>expect(nav(key).locator('time')).toHaveAttribute('datetime',shift(day,n))
  const press=async(button:ReturnType<Page['locator']>)=>width===390?button.tap():button.click()
  await expect(tool.getByRole('tabpanel',{name:'Load Focus',exact:true}).locator('.chart-date-steps')).toHaveCount(0)
  await expect(picks('focus')).toHaveCount(0)
  await tool.locator('[data-lf-focus-day]').click()
  await expect(picks('focus')).toHaveCount(2)
  await expect(picks('focus')).toHaveText([/Ogledni uspon/,/Ogledna vožnja/])
  await tool.getByRole('tab',{name:'Exercise Load',exact:true}).click()
  const exercise=tool.locator('[data-plot=lf-exercise-chart]')
  await expect(exercise.locator('.tl-column[data-i="2"]')).toHaveCount(1) // confirmed day with no activities = zero
  await expect(exercise.locator('.tl-column[data-i="4"]')).toHaveCount(0) // incomplete coverage ≠ zero
  await expect(exercise.locator('.tl-series-line,.tl-series-area')).toHaveCount(0)
  await shown('exercise',0)
  await expect(right('exercise')).toBeDisabled()
  await press(left('exercise'));await expect(picks('exercise')).toHaveCount(2)
  await shown('exercise',-1)
  await expect(exercise).toHaveAttribute('aria-valuenow','6')
  await expect(tool.getByRole('combobox',{name:'Datum aktivnosti'})).toHaveValue(shift(day,-1))
  await press(left('exercise'));await expect(picks('exercise')).toHaveCount(0)
  await shown('exercise',-2)
  await tool.getByRole('combobox',{name:'Datum aktivnosti'}).selectOption(shift(day,-4))
  await shown('exercise',-4)
  await expect(nav('exercise')).toContainText('0,0 bodova')
  await expect(exercise).toHaveAttribute('aria-valuenow','3')
  await exercise.press('Home');await expect(left('exercise')).toBeDisabled()
  await exercise.press('End');await expect(right('exercise')).toBeDisabled()
  // The offline state prevents all history reads. Only the in-memory local
  // responses above may resolve while this pair of archived charts is opened.
  await page.context().setOffline(false)
  await tool.getByRole('tab',{name:'Training Load',exact:true}).click()
  for(const key of ['acute','ratio']){
    const chart=tool.locator('[data-plot="lf-'+key+'-chart"]')
    await expect.poll(async()=>JSON.parse((await chart.getAttribute('data-chart'))!).rows[0].data.at(-2)).not.toBeNull()
    const series=chart.locator('.tl-series-line'), area=chart.locator('.tl-series-area')
    await expect(series).toHaveCount(1)
    await expect(series).toHaveAttribute('d',/^M[^M]*L[^M]*C/) // one solid bridge then actual adjacent readings
    await expect(series).not.toHaveAttribute('stroke-dasharray',/.+/)
    await expect(area).toHaveAttribute('d',/^M[^M]*Z$/)
    expect(await chart.locator('svg > text[text-anchor="middle"]').evaluateAll(ticks =>
      ticks.every((tick,i) => !i || tick.getBoundingClientRect().left >= ticks[i-1].getBoundingClientRect().right)
    )).toBe(true)
    await expect(chart.locator('.tl-day-dot')).toHaveCount(3)
    await expect(chart.locator('.tl-day-dot[data-i="4"]')).toHaveCount(0)
    await expect(chart.locator('.tl-day-dot[data-i="3"]')).toHaveCount(1) // includes actual Acute 0
    await expect(picks(key)).toHaveCount(0)
    if(width===390){
      const b=(await chart.boundingBox())!,x=b.x+b.width-5,y=b.y+22
      await chart.dispatchEvent('pointerdown',{pointerType:'touch',pointerId:5,clientX:x,clientY:y})
      await chart.dispatchEvent('pointerup',{pointerType:'touch',pointerId:5,clientX:x,clientY:y+33})
      await expect(picks(key)).toHaveCount(0)
    }
    await chart.press('Home');await expect(picks(key)).toHaveCount(0)
    await expect(left(key)).toBeDisabled()
    await shown(key,-6)
    await chart.press('End');await expect(picks(key)).toHaveCount(1)
    await expect(right(key)).toBeDisabled()
    await shown(key,0)
    await expect(picks(key)).toContainText('Današnja aktivnost')
    await press(left(key));await expect(picks(key)).toHaveCount(2)
    await shown(key,-1)
    await press(left(key));await expect(picks(key)).toHaveCount(0)
    await shown(key,-2)
    await expect(nav(key)).toContainText('Nema očitanja')
    await expect(chart).toHaveAttribute('aria-valuetext',/nema očitanja/)
    await expect(chart.locator('svg > g > circle')).toHaveCount(0)
    await press(right(key));await expect(picks(key)).toHaveCount(2)
    await shown(key,-1)
    if(width===390)expect((await left(key).boundingBox())!.width).toBeGreaterThanOrEqual(44)
    if(key==='acute'){
      await chart.blur()
      await tool.locator('.lf-acute-panel').screenshot({path:info.outputPath('acute-day-'+width+'.png')})
    }
  }
  expect(await page.evaluate(()=>(window as any).activityPicks)).toEqual([])
  await tool.locator('[data-plot="lf-ratio-chart"]').blur()
  await tool.locator('.lf-training section').filter({has:page.locator('[data-plot="lf-ratio-chart"]')}).screenshot({path:info.outputPath('load-ratio-day-'+width+'.png')})
  const opened=page.waitForRequest(r=>new URL(r.url()).pathname==='/api/activities/4002')
  await picks('ratio').filter({hasText:'Ogledna vožnja'}).click()
  await opened
  await expect(page).toHaveURL(/#activity-details$/)
  await expect.poll(()=>page.evaluate(()=>(window as any).activityPicks.at(-1)?.id)).toBe('4002')
  expect(await page.evaluate(()=>(window as any).activityPicks.at(-1)?.detailOnly)).toBe(true)
  await expect(page.locator('#date')).toHaveValue(day)
})

test('Dnevni podaci arrows move only the local daily chart, not Napredak or the archive day',async({page},info)=>{
  await page.setViewportSize({width:390,height:860})
  const archiveCalls:string[]=[]
  page.on('request',req=>{
    const url=new URL(req.url())
    if(url.pathname==='/api/analytics/training-log')archiveCalls.push(url.searchParams.get('day')??'')
  })
  await prepare(page)
  await page.goto(origin+'/#daily-training-data')
  const box=page.locator('#daily-training-data'), graph=box.locator('[data-plot="ps-history"]')
  const date=await page.locator('#date').inputValue()
  await box.locator('[data-ps-series="load"]').click()
  const nav=box.locator('.chart-date-steps'), previous=nav.getByRole('button',{name:/Prethodni dan/})
  const next=nav.getByRole('button',{name:/Sljedeći dan/})
  await expect(nav).toHaveCount(1)
  await expect(nav.locator('time')).toHaveAttribute('datetime',date)
  await expect(nav.locator('strong')).toHaveText(/: 20$/)
  const reads=archiveCalls.length
  await previous.tap()
  await expect(nav.locator('time')).toHaveAttribute('datetime',shift(date,-1))
  await expect(nav.locator('strong')).toHaveText(/: 43$/)
  await box.locator('.ps-graph').screenshot({path:info.outputPath('daily-data-390.png')})
  await previous.tap()
  await expect(nav.locator('time')).toHaveAttribute('datetime',shift(date,-2))
  await expect(nav).toContainText('nema očitanja')
  await graph.press('ArrowLeft')
  await graph.press('ArrowLeft')
  await expect(nav.locator('time')).toHaveAttribute('datetime',shift(date,-4))
  await expect(nav.locator('strong')).toHaveText(/: 0$/)
  await graph.press('Home');await expect(previous).toBeDisabled()
  await graph.press('End');await expect(next).toBeDisabled()
  expect(archiveCalls).toHaveLength(reads)
  expect(await page.evaluate(()=>(window as any).activityPicks)).toEqual([])
  await expect(page.locator('#date')).toHaveValue(date)
  await expect(page.locator('#training-load-volume .chart-date-steps')).toHaveCount(0)
})
