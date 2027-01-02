import {test,expect,type Page} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
import {existsSync,statSync} from 'node:fs'
import {mkdir} from 'node:fs/promises'
import {join,resolve,sep} from 'node:path'

const day = '2026-12-19'
const previous = (d:string,n:number)=>new Date(Date.parse(d)-n*86400000).toISOString().slice(0,10)
const archive=(d:string,mode='sample')=>{
  const a=(id:number,offset:number,type:string,distanceMeters:number|null,durationSeconds:number|null,elevationGain:number|null,isSauna=false)=>({
    id,date:previous(d,offset),name:'Test activity '+id,type,isRun:type.endsWith('running'),isSauna,distanceMeters,durationSeconds,elevationGain
  })
  const run=a(10,0,'running',8_000,2400,90)
  const rides=a(20,1,'indoor_cycling',25_000,3600,null)
  const rows=[run,{...run},rides,a(11,2,'trail_running',5_000,1800,120),a(12,9,'running',3_000,900,20),
    a(21,8,'road_biking',20_000,3600,110),a(30,3,'strength_training',null,1800,null),
    a(31,4,'walking',2_000,1200,0),a(40,5,'cycling',null,300,null),{...a(99,0,'indoor_cardio',400_000,7_200,1250,true),name:' Sauna '},
    a(68,-1,'running',90_000,9000,1700)]
  const coverage=Object.fromEntries(Array.from({length:365},(_,i)=>[previous(d,i),true]))
  if(mode==='gap')delete coverage[previous(d,5)]
  if(mode==='ambiguous')rows.push({...a(61,1,'indoor_cardio',null,600,null,true),name:'Sauna mobilnost'})
  if(mode==='conflict')rows.push(a(10,2,'running',1_000,600,0))
  if(mode==='onlyride')return {ok:true,date:d,activities:rows.filter(r=>r.type.includes('cycling')),coverage,history:[]}
  if(mode==='missing-distance')return {ok:true,date:d,activities:rows.map(r=>r.isRun?{...r,distanceMeters:null}:r),coverage,history:[]}
  return {ok:true,date:d,activities:mode==='empty'?[]:rows,coverage,history:[]}
}

async function setup(page:Page,mode:()=>string=()=> 'sample'){
  await mockDashboardApi(page)
  await page.clock.setFixedTime(new Date(day+'T15:00:00+01:00'))
  let reads=0
  await page.route('**/api/dashboard?**',r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    const p=dashboardPayload(d)
    Object.assign(p.sources.activities,{ok:true,partial:true,freshness:'stale'})
    return r.fulfill({json:p})
  })
  await page.route('**/api/analytics/training-log?*',r=>{
    reads++
    const d=new URL(r.request().url()).searchParams.get('day')!
    return mode()==='fail'?r.fulfill({status:503,json:{ok:false}}):r.fulfill({json:archive(d,mode())})
  })
  return ()=>reads
}

const pointSelector='[data-plot="weekly-progress"]'
const metricValue=(page:Page,key:string)=>page.locator('#gps-activity-progress [data-progress-metric='+key+'] strong')

for(const width of [320,390,1366])test('Napredak uses calendar weeks in the 90-day range and honest independent fields, '+width,async({page})=>{
  await page.setViewportSize({width,height:900})
  const getReads=await setup(page)
  await page.goto('/#training-load-volume')
  const panel=page.locator('#gps-activity-progress')
  const root=page.locator('#training-load-volume')
  const dropdown=panel.getByRole('combobox',{name:'Sport za napredak'})
  const control=(name:string)=>panel.getByRole('button',{name,exact:true})
  const chart=panel.locator(pointSelector)
  const values=()=>chart.evaluate(node=>JSON.parse((node as HTMLElement).dataset.chart!).rows[0].data)
  await expect(root).toHaveAttribute('open','')
  await expect(root.locator('summary strong')).toHaveText('Napredak')
  await expect(dropdown).toHaveValue('run')
  await expect(control('Udaljenost')).toHaveAttribute('aria-pressed','true')
  await dropdown.selectOption('all')
  await expect(control('90 dana')).toHaveAttribute('aria-pressed','true')
  await control('90 dana').click()
  const insight=panel.locator('.gp-insight')
  await expect(insight.locator('.gp-insight-span')).toHaveText('90 dana')
  await expect(insight.locator('.gp-insight-value')).toHaveCSS('font-weight','650')
  expect(await insight.evaluate(n=>!!(document.querySelector('#volume-chart')!.compareDocumentPosition(n)&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true)
  if(process.env.GPS_HARMONY_PREVIEW==='1'&&[390,1366].includes(width)){
   await mkdir('qa-harmony-previews',{recursive:true})
   await insight.screenshot({path:'qa-harmony-previews/napredak-'+width+'.png',animations:'disabled'})
   const frame=panel.locator('#volume-chart');await frame.scrollIntoViewIfNeeded()
   const upper=await frame.boundingBox(),lower=await insight.boundingBox()
   if(upper&&lower){
    const sy=await page.evaluate(()=>window.scrollY),clip={x:Math.min(upper.x,lower.x),y:upper.y+sy,width:Math.max(upper.x+upper.width,lower.x+lower.width)-Math.min(upper.x,lower.x),height:lower.y+lower.height-upper.y}
    const overlays=await panel.evaluateHandle(el=>Array.from(document.querySelectorAll('body *')).filter(n=>!el.contains(n)&&!n.contains(el)&&['sticky','fixed'].includes(getComputedStyle(n).position)))
    await overlays.evaluate(nodes=>nodes.forEach(n=>n.setAttribute('data-harmony-proof-hide','')))
    try{await page.screenshot({path:'qa-harmony-previews/napredak-chart-'+width+'.png',clip,animations:'disabled',style:'[data-harmony-proof-hide]{visibility:hidden!important}'})}
    finally{await overlays.evaluate(nodes=>nodes.forEach(n=>n.removeAttribute('data-harmony-proof-hide')));await overlays.dispose()}
   }
  }
  await expect(panel.locator('.gp-period')).toHaveText('Zadnjih 90 dana · po tjednu')
  await expect(panel.locator('.gp-week-state')).toHaveText('Tjedan u tijeku · 6/7 dana')
  await expect(panel.locator('.gp-foot')).toHaveText('Aktivnosti: 6')
  await expect(chart.locator('svg')).toBeVisible()
  expect(await chart.locator('.tl-column').count()).toBe(0)
  expect((await values()).length).toBe(13)
  await expect(chart.locator('.tl-day-dot')).toHaveCount(13)
  await expect(chart.locator('path[stroke="var(--ui-teal)"]')).toHaveAttribute('d',/^M[\d. ]+(?:L[\d. ]+){12}$/)
  await expect(chart.locator('path[fill^="url(#tl-shade-"]')).toHaveAttribute('d',/^M[\d. ]+(?:L[\d. ]+){13}H[\d.]+Z$/)
  await expect(chart.locator('line')).toHaveCSS('opacity','1')
  const theme=page.getByRole('button',{name:'Svijetla tema',exact:true})
  await theme.click()
  await expect(chart.locator('path[stroke="var(--ui-teal)"]')).toHaveCSS('stroke','rgb(0, 102, 95)')
  await expect(chart.locator('.tl-day-dot').first()).toHaveCSS('fill','rgb(0, 102, 95)')
  await theme.click()
  await expect(chart.locator('path[stroke="var(--ui-teal)"]')).toHaveCSS('stroke','rgb(129, 214, 203)')
  await expect(chart.locator('.tl-day-dot').first()).toHaveCSS('fill','rgb(129, 214, 203)')
  await expect(metricValue(page,'distance')).toHaveText('40,0 km')
  await expect(metricValue(page,'time')).toHaveText('3 h 5 min')
  await expect(metricValue(page,'elevation')).toHaveText('210 m')
  await expect(panel.locator('.gp-coverage')).toContainText('bez saune')
  await control('Udaljenost').click()
  expect((await values()).slice(-2)).toEqual([23,40])
  await expect(panel.locator('.gp-comparison')).toHaveText('Nema potpune usporedbe prema istim danima prethodnog tjedna.')
  await expect(panel.locator('.gp-coverage')).toContainText('4/6')
  await dropdown.selectOption('ride')
  await expect(metricValue(page,'distance')).toHaveText('25,0 km')
  await expect(metricValue(page,'time')).toHaveText('1 h 5 min')
  await expect(metricValue(page,'elevation')).toHaveText('—')
  await expect(panel.locator('.gp-foot')).not.toContainText('tempo')
  await control('Uspon').click()
  expect((await values()).slice(-2)).toEqual([110,null])
  await chart.focus()
  await chart.press('Home')
  await expect(metricValue(page,'elevation')).toHaveText('0 m')
  await chart.press('End')
  await expect(metricValue(page,'elevation')).toHaveText('—')
  await chart.press('ArrowLeft')
  await expect(metricValue(page,'elevation')).toHaveText('110 m')
  await expect(panel.locator('.gp-week-state')).toBeEmpty()
  await dropdown.selectOption('run')
  await expect(metricValue(page,'elevation')).toHaveText('20 m')
  await chart.focus(); await chart.press('End')
  await expect(metricValue(page,'elevation')).toHaveText('210 m')
  await expect(panel.locator('.gp-foot')).toContainText('Prosječni tempo trčanja (zadnjih 7 dana):')
  await dropdown.selectOption('sauna')
  await expect(panel.locator('[data-progress-metric]')).toHaveCount(1)
  await expect(metricValue(page,'time')).toHaveText('2 h')
  await expect(panel.locator('.gp-foot')).toHaveText('Aktivnosti: 1')
  await expect(panel.locator('.gp-coverage')).toContainText('potvrđeni zapisi saune')
  expect(getReads()).toBe(1)
  await expect(page.locator('#date')).toHaveValue(day)
  expect(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
  expect(await panel.evaluate(n=>[...n.querySelectorAll('*')].every(e=>!['scroll','auto'].includes(getComputedStyle(e).overflowY)))).toBe(true)
  await page.locator('#ps-prev').click()
  await expect(page.locator('#date')).not.toHaveValue(day)
  await expect(dropdown).toHaveValue('sauna')
  await expect(panel.locator('.gp-week-state')).toHaveText('Tjedan u tijeku · 5/7 dana')
})

test('Napredak distinguishes missing dates, zero, true duplicate and exact Sauna title',async({page})=>{
  let mode='gap'
  await setup(page,()=>mode)
  await page.goto('/#volume-chart')
  const panel=page.locator('#gps-activity-progress')
  const chart=panel.locator(pointSelector)
  const values=()=>chart.evaluate(node=>JSON.parse((node as HTMLElement).dataset.chart!).rows[0].data)
  await expect(panel.getByRole('combobox',{name:'Sport za napredak'})).toHaveValue('run')
  await panel.getByRole('combobox',{name:'Sport za napredak'}).selectOption('all')
  await panel.getByRole('button',{name:'90 dana',exact:true}).click()
  await expect(panel.locator('.gp-coverage')).toContainText('5/6 dana')
  await expect(metricValue(page,'distance')).toHaveText('40,0 km')
  expect((await values()).at(-1)).toBeNull()
  mode='conflict'
  await page.locator('#ps-prev').click()
  await expect(panel.locator('.gp-coverage')).toContainText('3/5 dana')
  await expect(metricValue(page,'distance')).toHaveText('32,0 km')
  mode='ambiguous'
  await page.locator('#ps-prev').click()
  await expect(panel.locator('.gp-foot')).toHaveText('Aktivnosti: 5')
  await panel.getByRole('combobox',{name:'Sport za napredak'}).selectOption('sauna')
  await expect(metricValue(page,'time')).toHaveText('2 h')
  await expect(panel.locator('.gp-foot')).toHaveText('Aktivnosti: 1')
  mode='empty'
  await page.locator('#ps-prev').click()
  await expect(metricValue(page,'time')).toHaveText('0 min')
  await expect(panel.locator('.gp-coverage')).toContainText('Nema zabilježenih aktivnosti')
  mode='fail'
  await page.locator('#ps-prev').click()
  await expect(panel.locator('.gp-empty')).toHaveText('Arhiva aktivnosti nije dostupna.')
  await expect(metricValue(page,'time')).toHaveText('—')
})

test('native recorded sport taxonomy adds and drops options without overlap or inferred steps',async({page})=>{
  await mockDashboardApi(page)
  await page.clock.setFixedTime(new Date(day+'T15:00:00+01:00'))
  let mode='complete'
  await page.route('**/api/dashboard?**',r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    const p=dashboardPayload(d)
    ;(p.normalized as any).summary={steps:22000}
    return r.fulfill({json:p})
  })
  await page.route('**/api/analytics/training-log?*',r=>{
    const d=new URL(r.request().url()).searchParams.get('day')!
    const payload=archive(d)
    payload.activities=payload.activities.filter(a=>mode!=='nodynamic'||a.type!=='walking')
    if(mode!=='nodynamic')payload.activities.push({
      id:500,date:d,name:'Synthetic virtual ride',type:'virtual_ride',isRun:false,isSauna:false,
      distanceMeters:14_000,durationSeconds:1200,elevationGain:60
    })
    return r.fulfill({json:payload})
  })
  await page.goto('/#training-load-volume')
  const box=page.locator('#gps-activity-progress')
  const select=box.getByRole('combobox',{name:'Sport za napredak'})
  await expect(select.locator('option')).toHaveText(['Svi sportovi','Trčanje','Biciklizam','Virtualna vožnja','Hodanje','Vježbanje','Sauna'])
  await select.selectOption('all')
  await box.getByRole('button',{name:'90 dana',exact:true}).click()
  await expect(metricValue(page,'distance')).toHaveText('54,0 km')
  await select.selectOption('ride')
  await expect(metricValue(page,'distance')).toHaveText('25,0 km')
  await select.selectOption('virtual')
  await expect(metricValue(page,'distance')).toHaveText('14,0 km')
  await expect(metricValue(page,'time')).toHaveText('20 min')
  await select.selectOption('walk')
  await expect(metricValue(page,'distance')).toHaveText('2,0 km')
  await select.selectOption('workout')
  await expect(box.locator('[data-progress-metric]')).toHaveCount(1)
  await expect(metricValue(page,'time')).toHaveText('30 min')
  await expect(box.locator('.gp-foot')).toHaveText('Aktivnosti: 1')
  mode='nodynamic'
  await page.locator('#ps-prev').click()
  await expect(select.locator('option')).toHaveText(['Svi sportovi','Trčanje','Biciklizam','Vježbanje','Sauna'])
  await expect(select).toHaveValue('workout')
})
test.describe('phone interaction',()=>{
  test.use({hasTouch:true,viewport:{width:390,height:900}})
  test('tap selects one observed week and keeps its vertical guide',async({page})=>{
    await setup(page)
    await page.goto('/#training-load-volume')
    const panel=page.locator('#gps-activity-progress')
    const select=panel.getByRole('combobox',{name:'Sport za napredak'})
    await expect(select).toHaveValue('run')
    await select.selectOption('all')
    await panel.getByRole('button',{name:'90 dana',exact:true}).click()
    const dots=panel.locator(pointSelector+' .tl-day-dot')
    await expect(dots).toHaveCount(13)
    await panel.locator(pointSelector).scrollIntoViewIfNeeded()
    const older=await dots.nth(11).boundingBox()
    expect(older).not.toBeNull()
    await page.touchscreen.tap(older!.x+older!.width/2,older!.y+older!.height/2)
    await expect(metricValue(page,'distance')).toHaveText('23,0 km')
    await expect(panel.locator(pointSelector)).toHaveAttribute('aria-valuenow','12')
    await expect(panel.locator(pointSelector+' line')).toHaveCSS('opacity','1')
    await expect(panel.locator('.gp-week-state')).toBeEmpty()
  })
})


for(const width of [320,390,1366])test('native Studio surface, sport defaults, manual metrics, exact ranges and copy '+width,async({page})=>{
 await page.setViewportSize({width,height:900})
 let mode='sample'
 const reads=await setup(page,()=>mode)
 await page.goto('/#training-load-volume')
 const box=page.locator('#gps-activity-progress')
 const sport=box.getByRole('combobox',{name:'Sport za napredak'})
 const metric=(name:string)=>box.getByRole('button',{name,exact:true})
 const range=(days:number)=>box.getByRole('button',{name:days+' dana',exact:true})
 const chart=box.locator(pointSelector)
 const count=async()=>await chart.getAttribute('aria-valuemax')
 await expect(sport).toHaveValue('run')
 await expect(metric('Udaljenost')).toHaveAttribute('aria-pressed','true')
 await expect(range(90)).toHaveAttribute('aria-pressed','true')
 await expect(chart).toHaveAttribute('aria-valuemax','13')
 await expect(box).toHaveCSS('background-image','none')
 await expect(box).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
 await range(7).click()
 await expect(chart).toHaveAttribute('aria-valuemax','7')
 const ticks=await chart.locator('svg text[text-anchor="middle"]').evaluateAll(nodes=>nodes.map(el=>{
  const {left,right}=el.getBoundingClientRect();return {left,right}
 }))
 expect(ticks.length).toBeGreaterThan(1)
 expect(ticks.every(({left},i)=>!i||left>=ticks[i-1].right+1)).toBe(true)
 await expect(box.locator('.gp-period')).toHaveText('Zadnjih 7 dana · po danu')
 await expect(box.locator('.gp-insight-value')).toHaveText('Udaljenost: 13,0 km')
 await expect(box.locator('.gp-insight-compare')).toContainText('333,3 % više')
 await expect(box.locator('.gp-insight-dates')).toContainText('6. prosinca 2026. – 12. prosinca 2026.')
 await expect(box.locator('.gp-insight-dates')).toContainText('13. prosinca 2026. – 19. prosinca 2026.')
 await expect(chart.locator('path[stroke="var(--ui-blue)"]')).toHaveAttribute('d',/^M[\d. ]+(?:L[\d. ]+){6}$/)
 await range(28).click()
 await expect(chart).toHaveAttribute('aria-valuemax','5')
 await range(90).click()
 await expect(chart).toHaveAttribute('aria-valuemax','13')
 await range(365).click()
 await expect(chart).toHaveAttribute('aria-valuemax','53')
 await expect(box.locator('.gp-insight-compare')).toContainText('Nema dovoljno povijesnih podataka za usporedbu s prethodnih 365 dana.')
 expect(await count()).toBe('53')
 await sport.selectOption('ride')
 await expect(metric('Udaljenost')).toHaveAttribute('aria-pressed','true')
 await metric('Vrijeme').click()
 await range(7).click()
 await expect(metric('Vrijeme')).toHaveAttribute('aria-pressed','true')
 await sport.selectOption('walk')
 await expect(metric('Udaljenost')).toHaveAttribute('aria-pressed','true')
 await sport.selectOption('workout')
 await expect(metric('Vrijeme')).toHaveAttribute('aria-pressed','true')
 await expect(box.locator('[data-progress-metric]')).toHaveCount(1)
 await sport.selectOption('sauna')
 await expect(metric('Vrijeme')).toHaveAttribute('aria-pressed','true')
 await sport.selectOption('all')
 await expect(metric('Vrijeme')).toHaveAttribute('aria-pressed','true')
 await sport.selectOption('run')
 await expect(metric('Udaljenost')).toHaveAttribute('aria-pressed','true')
 await metric('Uspon').click()
 expect(reads()).toBe(1)
 mode='sample'
 await page.locator('#ps-prev').click()
 await expect(page.locator('#date')).not.toHaveValue(day)
 await expect(sport).toHaveValue('run')
 await expect(metric('Uspon')).toHaveAttribute('aria-pressed','true')
 await expect(box.locator('.gp-insight-value')).toContainText('Uspon:')
 await expect(range(7)).toHaveAttribute('aria-pressed','true')
 await page.route('**/api/analytics/training-status-history?*',r=>{
   const date=new URL(r.request().url()).searchParams.get('day')!
   return r.fulfill({json:{ok:true,date,observations:[{date:previous(date,1),code:'RECOVERY'}]}})
 })
 await page.evaluate(()=>location.hash='training-status')
 await expect(page.locator('#training-status-root').getByRole('button',{name:'7 dana',exact:true})).toHaveAttribute('aria-pressed','true')
 await page.evaluate(()=>location.hash='training-load-volume')
 await expect(range(7)).toHaveAttribute('aria-pressed','true')
 expect(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
})

test('fallback when no verified run or no measured running distance, with truthful zero and gaps',async({page})=>{
 let mode='onlyride'
 await setup(page,()=>mode)
 await page.goto('/#training-load-volume')
 const box=page.locator('#gps-activity-progress')
 const sport=box.getByRole('combobox',{name:'Sport za napredak'})
 const time=box.getByRole('button',{name:'Vrijeme',exact:true})
 const distance=box.getByRole('button',{name:'Udaljenost',exact:true})
 await expect(sport).toHaveValue('all')
 await expect(time).toHaveAttribute('aria-pressed','true')
 mode='missing-distance'
 await page.locator('#ps-prev').click()
 await expect(sport).toHaveValue('run')
 await expect(distance).toHaveCount(0)
 await expect(time).toHaveAttribute('aria-pressed','true')
 mode='gap'
 await page.locator('#ps-prev').click()
 await expect(sport).toHaveValue('run')
 await box.getByRole('button',{name:'7 dana',exact:true}).click()
 await expect(box.locator('.gp-insight-compare')).not.toContainText('%')
 await expect(box.locator('.gp-insight-value')).toContainText('6/7 dana')
})

test('private synthetic paired crop of existing vs native progress',async({browser,baseURL})=>{
 test.skip(process.env.GPS_PROGRESS_PREVIEWS!=='1','Visual proof requested separately.')
 const old='C:\\Users\\carti\\.codex\\worktrees\\gps-summary-goals-sync-astra-20261219\\Garmin Performance Studio\\dist'
 const dir=join(process.cwd(),'tmp','progress-native-previews')
 await mkdir(dir,{recursive:true})
 for(const width of [390,1366]){
  for(const baseline of [true,false]){
   const page=await browser.newPage({baseURL,viewport:{width,height:940},deviceScaleFactor:width===390?2:1,isMobile:width===390,hasTouch:width===390,serviceWorkers:'block'})
   if(baseline)await page.route('**/*',r=>{
    const url=new URL(r.request().url())
    if(url.origin!==new URL(baseURL!).origin||r.request().method()!=='GET')return r.abort()
    if(url.pathname.startsWith('/api/'))return r.fulfill({status:404,json:{ok:false}})
    const file=resolve(old,url.pathname==='/'?'index.html':'.'+url.pathname)
    if(!file.startsWith(old+sep)||!existsSync(file)||!statSync(file).isFile())return r.fulfill({status:404})
    return r.fulfill({path:file})
   })
   await setup(page)
   await page.goto('/#training-load-volume')
   const box=page.locator('#gps-activity-progress')
   const sport=box.getByRole('combobox',{name:'Sport za napredak'})
   if(baseline)await expect(sport).toHaveValue('all')
   else await expect(sport).toHaveValue('run')
   await sport.selectOption('run')
   await box.getByRole('button',{name:'Udaljenost',exact:true}).click()
   await expect(box.locator(pointSelector+' svg')).toBeVisible()
   await page.mouse.move(0,0)
   await page.locator('#training-load-volume').screenshot({path:join(dir,(baseline?'Napredak - prije ':'Napredak - nakon ')+(width===390?'mobitel.png':'računalo.png')),animations:'disabled'})
   if(!baseline&&width===390){
    await box.getByRole('button',{name:'7 dana',exact:true}).click()
    await expect(box.locator('.gp-insight-compare')).toContainText('333,3 % više')
    await page.mouse.move(0,0)
    await page.locator('#training-load-volume').screenshot({path:join(dir,'Napredak - 7 dana mobitel.png'),animations:'disabled'})
   }
   await page.close()
  }
 }
})
