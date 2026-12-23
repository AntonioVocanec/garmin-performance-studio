import {test,expect,type Page} from '@playwright/test'
import {mkdir,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {dashboardPayload,mockDashboardApi} from './fixtures'

const day='2026-12-19'
const shift=(date:string,n:number)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10)
const title='Prikaz: Lagano trčanje uz rijeku s dovoljno dugim naslovom da se lijepo prelomi i na uskom telefonu'
const examples=[
 {id:'24001',date:day,startedAt:day+' 17:20:45',name:title,type:'running',isRun:true,isSauna:false,trainingLoad:12.5,distanceMeters:5050,durationSeconds:2403},
 {id:'24002',date:day,startedAt:day+' 16:10:00',name:'Prikaz: Biciklizam uz nasip',type:'road_biking',isRun:false,isSauna:false,trainingLoad:18.25,distanceMeters:14230,durationSeconds:3500},
 {id:'24003',date:day,startedAt:day+' 15:06:00',name:'Sauna',type:'indoor_cardio',isRun:false,isSauna:true,trainingLoad:0,distanceMeters:null,durationSeconds:1200},
 {id:'24004',date:day,startedAt:day+' 14:01:00',name:'Prikaz: Obični kardio nakon saune',type:'indoor_cardio',isRun:false,isSauna:true,trainingLoad:null,distanceMeters:null,durationSeconds:3560},
 {id:'24005',date:day,startedAt:day,name:'Prikaz: Trening snage',type:'strength_training',isRun:false,isSauna:false,trainingLoad:2,distanceMeters:null,durationSeconds:3600},
 {id:'24006',date:day,startedAt:day+' 12:00',name:'Večernje opuštanje',type:'sauna',isRun:false,isSauna:false,trainingLoad:null,distanceMeters:null,durationSeconds:0},
 ...Array.from({length:8},(_,i)=>({id:String(25001+i),date:shift(day,-1-i),startedAt:shift(day,-1-i)+' 09:00:00',
    name:'Različito hodanje '+(i+1),type:'walking',isRun:false,isSauna:false,trainingLoad:4+i,distanceMeters:6000,durationSeconds:2500})),
]
async function stub(p:Page){
 await p.clock.setFixedTime(new Date(day+'T19:00:00+01:00'))
 await p.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}))
 await mockDashboardApi(p)
 await p.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(new URL(r.request().url()).searchParams.get('date')!)}))
 await p.route('**/api/analytics/summary-goals',r=>r.fulfill({json:{schemaVersion:1,revision:'empty',goals:[]}}))
 await p.route('**/api/analytics/training-log?*',r=>{
  const selected=new URL(r.request().url()).searchParams.get('day')!
  return r.fulfill({json:{ok:true,date:selected,activities:examples.filter(x=>x.date<=selected),
   coverage:Object.fromEntries(Array.from({length:90},(_,i)=>[shift(selected,-i),true])),history:[]}})
 })
 await p.addInitScript(()=>document.addEventListener('analytics:activity-select',e=>{
  sessionStorage.setItem('test-last-archive-activity',String((e as CustomEvent).detail.id))
 }))
}
async function preview(p:Page,width:number){
 if(process.env.GPS_ARCHIVE_PREVIEWS!=='1'||width===320)return
 const path=join(process.cwd(),'tmp','archive-row-previews')
 await mkdir(path,{recursive:true})
 await p.locator('#ps-items').screenshot({path:join(path,width===390?'Sve aktivnosti - mobitel.png':'Sve aktivnosti - računalo.png'),animations:'disabled',
  style:'#ps-items .ps-archive-row:nth-of-type(n+6){display:none!important}'})
}

for(const width of [320,390,1366])test('archive rows preserve actual time/load, exact sauna, search, CSV and detail entry '+width,async({browser,baseURL})=>{
 const page=await browser.newPage({baseURL,viewport:{width,height:900},hasTouch:width!==1366,isMobile:width!==1366,deviceScaleFactor:width!==1366?2:1,serviceWorkers:'block',reducedMotion:'reduce'})
 await stub(page)
 await page.goto('/#training-load')
 const recent=page.locator('#ps-summary .ps-latest')
 await expect(recent.locator('.ps-row')).toHaveCount(3)
 await expect(recent.locator('.ps-archive-row')).toHaveCount(0)
 const date=await page.locator('#date').inputValue()
 await recent.getByRole('link',{name:'Sve aktivnosti'}).click()
 await expect(page).toHaveURL(/#activity-details$/)
 const host=page.locator('#ps-archive'),items=page.locator('#ps-items'),rows=items.locator('.ps-archive-row')
 await expect(rows).toHaveCount(12)
 const exact=(id:string)=>items.locator('[data-ps-activity="'+id+'"]')
 const run=exact('24001'),ride=exact('24002'),sauna=exact('24003'),cardio=exact('24004'),strength=exact('24005')
 await expect(run.locator('strong')).toHaveText(title)
 await expect(run.locator('[data-archive-start]')).toHaveText('19. prosinca 2026. · 17:20')
 await expect(run.locator('[data-archive-start]')).toHaveAttribute('datetime','2026-12-19T17:20:45')
 await expect(run.locator('[data-archive-duration]')).toHaveText('Trajanje 40:03')
 await expect(run.locator('[data-archive-load]')).toHaveText('Load 12,5')
 await expect(run.locator('[data-archive-distance]')).toHaveText('5,05 km')
 await expect(run.locator('[role=img]')).toHaveAttribute('aria-label','Trčanje')
 await expect(ride.locator('[role=img]')).toHaveAttribute('aria-label','Biciklizam')
 await expect(sauna.locator('[role=img]')).toHaveAttribute('aria-label','Sauna')
 await expect(cardio.locator('[role=img]')).toHaveAttribute('aria-label','Vježbanje')
 await expect(sauna.locator('[data-archive-load]')).toHaveText('Load 0')
 await expect(cardio.locator('[data-archive-load]')).toHaveCount(0)
 await expect(strength.locator('[data-archive-start]')).toHaveText('19. prosinca 2026.')
 await expect(strength.locator('[data-archive-duration]')).toHaveText('Trajanje 1:00:00')
 await expect(exact('24006').locator('[data-archive-duration]')).toHaveText('Trajanje 0:00')
 for(const entry of [run,ride,sauna,cardio,strength]){
  expect(await entry.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
 }
 const filter=host.getByRole('combobox',{name:'Vrsta aktivnosti'})
 await filter.selectOption('sauna')
 await expect(rows).toHaveCount(2)
 await expect(sauna).toBeVisible()
 await expect(exact('24006')).toBeVisible()
 await expect(cardio).toHaveCount(0)
 await filter.selectOption('other')
 await expect(cardio).toBeVisible()
 await expect(sauna).toHaveCount(0)
 await filter.selectOption('')
 const search=host.getByRole('searchbox',{name:'Pretraži aktivnosti'})
 await preview(page,width)
 await search.fill('Prikaz')
 await expect(rows).toHaveCount(4)
 await search.fill('obični kardio')
 await expect(rows).toHaveCount(1)
 await expect(cardio).toBeVisible()
 await search.fill('')
 await items.getByRole('button',{name:'Sljedeće aktivnosti'}).click()
 await expect(rows).toHaveCount(2)
 await expect(exact('25008')).toBeVisible()
 await items.getByRole('button',{name:'Prethodne aktivnosti'}).click()
 const download=page.waitForEvent('download')
 await items.getByRole('button',{name:'Izvezi rezultate u CSV'}).click()
 const csv=await readFile((await (await download).path())!,'utf-8')
 expect(csv).toContain('"Opterećenje"')
 expect(csv).toContain('"Sauna";"indoor_cardio";"";"1200";"0"')
 expect(csv).toContain('Različito hodanje 8')
 await run.scrollIntoViewIfNeeded()
 const detail=page.waitForRequest(r=>new URL(r.url()).pathname==='/api/activities/24001')
 await run.focus()
 expect(await run.evaluate(e=>e.matches(':focus'))).toBe(true)
 await page.keyboard.press('Enter')
 await detail
 await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem('test-last-archive-activity'))).toBe('24001')
 await expect(page).toHaveURL(/#activity-details$/)
 await expect(page.locator('#date')).toHaveValue(date)
 await page.close()
})


test('switching a summary to the full plan preserves the open Runna workout',async({page})=>{
 await stub(page)
 const projections:string[]=[]
 await page.route('**/api/analytics/training-log?*',r=>{
  projections.push(new URL(r.request().url()).searchParams.get('includeOlder')??'true')
  return r.fulfill({json:{ok:true,date:day,activities:[],history:[],coverage:{}}})
 })
 await page.route('**/api/analytics/overview-week?*',r=>{
  const start=new URL(r.request().url()).searchParams.get('start')!
  const days=Array.from({length:7},(_,i)=>({date:shift(start,i),activities:[],planCoverage:'complete',
   plans:i===5?[{id:'p5',allDay:true,title:'Easy',distanceKm:6,description:'Lagano trčanje',
    link:{state:'none',activityId:null}}]:[]}))
  return r.fulfill({json:{ok:true,start,today:day,days,totals:{plannedKm:6}}})
 })
 await page.goto('/#training-load')
 const summary=page.locator('#ps-summary [data-plan-key=p5]')
 await expect(summary).toBeVisible()
 await summary.click()
 await expect.poll(()=>projections).toEqual(['false','true'])
 await expect(page.locator('#ps-agenda details[open][data-plan-key=p5]')).toBeVisible()
 await expect(page.locator('#ps-agenda > p').first()).toHaveText('U planu 1 · 6,0 km')
})

test('chart projections never truncate a concurrent archive search',async({page})=>{
 await stub(page)
 await page.setViewportSize({width:390,height:844})
 const old={...examples[0],id:'999999',date:'2023-02-01',name:'Stariji trening'}
 const requests:string[]=[]
 let release!:()=>void
 const held=new Promise<void>(resolve=>{release=resolve})
 await page.route('**/api/analytics/training-log?*',async route=>{
  const params=new URL(route.request().url()).searchParams
  expect(params.get('day')).toBe(day)
  const chart=params.get('includeOlder')==='false'
  requests.push(chart?'chart':'full')
  if(chart)await held
  await route.fulfill({json:{ok:true,date:day,activities:[examples[0]],coverage:{},history:[],
   ...(chart?{}:{olderActivities:[old]})}})
 })
 await page.goto('/#load-focus-tool')
 await expect.poll(()=>requests).toEqual(['chart'])
 await page.goto('/#activity-details')
 const archive=page.locator('#ps-archive')
 await archive.getByRole('searchbox').fill('Stariji trening')
 const matches=archive.locator('.ps-archive-row')
 await expect(matches).toHaveAttribute('data-ps-activity',old.id)
 const late=page.waitForResponse(resp=>resp.url().includes('includeOlder=false'))
 release()
 await late
 await page.goto('/#load-focus-tool')
 await page.goto('/#activity-details')
 await expect(matches).toHaveAttribute('data-ps-activity',old.id)
 expect(requests).toEqual(['chart','full'])
})

test('old activity opens verified measurements without a new provider read',async({page})=>{
 await stub(page)
 const old={...examples[0],id:'999999',date:'2023-02-01',startedAt:'2023-02-01 11:10:00',name:'Stariji trening'}
 await page.route('**/api/analytics/training-log?*',r=>r.fulfill({json:{ok:true,date:day,activities:[examples[0]],olderActivities:[old],coverage:{},history:[]}}))
 let reads=0
 await page.route('**/api/activities/999999/archive',r=>{
   reads++
   return r.fulfill({json:{ok:true,id:old.id,date:old.date,summary:{watchFeel:0,calories:127},km:[{km:1,pace:305,pulse:131}],
   sets:{recordedSets:[{setNumber:1,type:'ACTIVE',repetitions:13,weightKg:7,exercises:[{name:'ROW'}]}]},
   track:{bins:[{fromSeconds:15,metrics:{heartRate:{v:123,n:9},power:{v:0,n:2}}}]}}})
 })
 for(const width of [320,1366]){
  await page.setViewportSize({width,height:844})
  await page.goto('/#activity-details')
  const root=page.locator('#ps-archive')
  await root.getByRole('searchbox').fill('Stariji trening')
  await expect(root.locator('.ps-archive-row')).toHaveCount(1)
  await expect(root.locator('.ps-archive-row')).toHaveAttribute('data-ps-activity',old.id)
  const panel=root.locator('.ps-measured')
  if(!(await panel.evaluate(e=>e.hasAttribute('open'))))await panel.locator('summary').click()
  for(const s of ['127','5:05','ROW','123 (9)','0 (2)'])await expect(panel).toContainText(s)
  expect(await root.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1)
  await panel.locator('summary').click()
  await panel.locator('summary').click()
  await root.getByRole('searchbox').fill('')
  await expect(root.locator('.ps-archive-row')).toHaveCount(2)
 }
 expect(reads).toBe(2)
})

