import {test,expect,type Page} from '@playwright/test'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {dashboardPayload,mockDashboardApi} from './fixtures'

const day='2026-12-19',earlier='2026-12-18'
const goalPath='/api/analytics/summary-goals'
const preferences='performance-studio.training.summary.v1'
const overview='performance-studio.overview.v1.layout'
const goals=[
 {id:'sample1',sport:'run',period:'week',metric:'days',target:5},
 {id:'sample2',sport:'ride',period:'year',metric:'distance',target:1000},
 {id:'sample3',sport:'walk',period:'month',metric:'days',target:16},
 {id:'sample4',sport:'workout',period:'week',metric:'count',target:3},
 {id:'sample5',sport:'virtual',period:'month',metric:'duration',target:5},
 {id:'sample6',sport:'run',period:'year',metric:'days',target:160}
]
const date=(d:string,n:number)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10)
const yearOld='2026-01-01'
const row=(id:number,date:string,type:string,dist:number|null,secs:number)=>({
 id,date,type,isRun:type==='running',name:'Test '+type,distanceMeters:dist,durationSeconds:secs,elevationGain:0,trainingLoad:27,
})
const archiveRows=[
 row(1,'2026-12-15','running',5000,1800),row(2,'2026-12-15','running',1000,360),row(2,'2026-12-15','running',1000,360),
 row(3,'2026-12-16','running',8500,2700),row(4,'2026-12-18','running',10100,3300),
 row(5,'2026-12-17','road_biking',37500,4800),row(6,'2026-12-19','indoor_cycling',30500,3960),
 row(7,'2026-12-18','strength_training',null,2200),row(8,'2026-12-19','walking',4220,2300),
 row(9,'2026-12-18','virtual_cycling',15700,1800),row(10,'2026-12-20','running',12000,5000),
]
for(let i=0;i<345;i++){
 const d=date(yearOld,i)
 if(i%4===0)archiveRows.push(row(1000+i,d,'running',4300,2400))
 if(i%8===0)archiveRows.push(row(2000+i,d,'road_biking',16300,3600))
}
type Goal=typeof goals[number]
type Command={revision:string,action:'create'|'update'|'remove',id:string,day?:string,goal?:Goal}
async function fixture(page:Page,opts:{seed?:typeof goals,partial?:boolean,actualStore?:boolean,loseReply?:boolean,pauseSave?:()=>Promise<void>}={}){
 await page.clock.setFixedTime(new Date(day+'T15:00:00+01:00'))
 let authoritative={schemaVersion:1,revision:opts.seed?.length?'a'.repeat(32):'empty',goals:[...opts.seed??[]]}
 let counter=3,reads=0,writes=0
 if(!opts.actualStore)await page.route('**'+goalPath,async r=>{
  if(r.request().method()==='GET'){reads++;return r.fulfill({json:authoritative})}
  writes++
  const attempt=r.request().postDataJSON() as Command
  if(opts.pauseSave)await opts.pauseSave()
  const at=authoritative.goals.findIndex(g=>g.id===attempt.id)
  if(at<0&&attempt.action==='create'&&authoritative.goals.length>=6)return r.fulfill({status:409,json:{reason:'cap',current:authoritative}})
  if(attempt.revision!==authoritative.revision)return r.fulfill({status:409,json:{reason:'revision',current:authoritative}})
  const list=attempt.action==='create'?[...authoritative.goals,attempt.goal!]:attempt.action==='remove'?
    authoritative.goals.filter(g=>g.id!==attempt.id):authoritative.goals.map(g=>g.id===attempt.id?attempt.goal!:g)
  authoritative={...authoritative,revision:(counter++).toString(16).padStart(32,'0'),goals:list}
  if(opts.loseReply)return r.abort()
  return r.fulfill({json:authoritative})
 })
 await mockDashboardApi(page)
 let archiveReads=0
 await page.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(new URL(r.request().url()).searchParams.get('date')!)}))
 await page.route('**/api/analytics/training-log?*',r=>{
  const selected=new URL(r.request().url()).searchParams.get('day')!
  const coverage=Object.fromEntries(Array.from({length:365},(_,i)=>[date(selected,-i),true]))
  if(opts.partial)delete coverage[date(selected,-2)]
  archiveReads++
  return r.fulfill({json:{ok:true,date:selected,coverage,activities:archiveRows,history:[]}})
 })
 return {reads:()=>archiveReads,goalReads:()=>reads,goalWrites:()=>writes,state:()=>authoritative}
}
const card=(p:Page)=>p.locator('#training-load-goals')
const rail=(p:Page)=>card(p).locator('.sg-rail')
const dialog=(p:Page)=>p.locator('#training-load-goal-editor')
const options=(p:Page)=>dialog(p).locator('select[name=metric]')
const value=(p:Page)=>dialog(p).getByRole('spinbutton',{name:'Ciljna vrijednost'})
const plus=(p:Page)=>card(p).getByRole('button',{name:'Dodaj cilj',exact:true})
async function makeGoal(p:Page,target:string,id:'days'|'count'|'duration'|'distance'='days'){
 if(!await dialog(p).isVisible())await plus(p).click()
 await options(p).selectOption(id)
 await value(p).fill(target)
 await dialog(p).getByRole('button',{name:'Spremi',exact:true}).click()
 await expect(dialog(p)).toBeHidden()
}
async function preview(p:Page,name:string,full=false){
 if(process.env.GPS_GOALS_PREVIEWS!=='1')return
 const target=join(process.cwd(),'tmp','goals-app-previews')
 await mkdir(target,{recursive:true})
 if(full)await p.screenshot({path:join(target,name),fullPage:false,animations:'disabled'})
 else await card(p).screenshot({path:join(target,name),animations:'disabled'})
}

for(const width of [320,390,1366])test('real Sažetak entry, date-aware rings, native dialog and accessible row '+width,async({browser,baseURL})=>{
 const page=await browser.newPage({baseURL,viewport:{width,height:900},hasTouch:width<1041,isMobile:width<1041,deviceScaleFactor:width<1041?2:1,serviceWorkers:'block'})
 const f=await fixture(page,{seed:goals})
 await page.goto('/#training-load')
 const r=rail(page), g=card(page)
 await expect(g.getByRole('heading',{name:'Ciljevi',exact:true})).toBeVisible()
 await expect(r.locator('[data-goal-id]')).toHaveCount(6)
 const one=r.locator('[data-goal-id=sample1]')
 await expect(one.locator('line[data-state=active]')).toHaveCount(3)
 await expect(one.locator('line[data-date]')).toHaveCount(7)
 await expect(one.locator('line[data-date="2026-12-15"]')).toHaveAttribute('data-state','active')
 await expect(one.locator('line[data-date="2026-12-20"]')).toHaveAttribute('data-state','later')
 await expect(one.locator('.sg-amount')).toHaveText('3 / 5 dana')
 await expect(one.locator('.sg-note')).toHaveText('Još 2 dana')
 const second=r.locator('[data-goal-id=sample2]')
 await expect(second.locator('svg')).toHaveAttribute('data-goal-shape','continuous')
 await expect(second.locator('.sg-arc')).toHaveCount(1)
 await expect(second.locator('.sg-glyph')).toHaveCount(1)
 await expect(second.locator('line[data-state]')).toHaveCount(0)
 await expect(r.locator('[data-goal-id=sample3] line')).toHaveCount(31)
 await expect(g.getByRole('button',{name:'Najviše šest ciljeva'})).toBeDisabled()
 await expect(g.locator('[data-goals-window]')).toHaveText('1–3 od 6')
 expect(await r.evaluate(el=>el.scrollWidth>el.clientWidth&&el.scrollHeight<=el.clientHeight+1&&document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
 if(width===390)await preview(page,'Ciljevi - Sažetak mobitel.png')
 if(width===1366)await preview(page,'Ciljevi - Sažetak računalo.png',true)
 await r.scrollIntoViewIfNeeded()
 const bounds=(await r.boundingBox())!
 if(width<1041){
  const cdp=await page.context().newCDPSession(page)
  const x=Math.round(bounds.x+bounds.width*.83), y=Math.round(bounds.y+48)
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1})
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]})
  for(let i=1;i<=12;i++){
   await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-bounds.width*.63*i/12,y}]})
   await page.waitForTimeout(22)
  }
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 }else{
  await page.mouse.move(bounds.x+bounds.width*.82,bounds.y+47)
  await page.mouse.down()
  await page.mouse.move(bounds.x+bounds.width*.12,bounds.y+47,{steps:10})
  await page.mouse.up()
 }
 await expect.poll(()=>r.evaluate(e=>e.scrollLeft)).toBeGreaterThan(0)
 await expect(dialog(page)).toBeHidden()
 if(width<1041){
  const app=page.locator('#app-content')
  const before=await app.evaluate(e=>e.scrollTop)
  const vb=(await r.boundingBox())!
  const client=await page.context().newCDPSession(page)
  const x=Math.round(vb.x+vb.width/2),y=Math.round(vb.y+vb.height*.68)
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]})
  for(let i=1;i<=12;i++){
   await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-i*8}]})
   await page.waitForTimeout(15)
  }
  await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  await expect.poll(()=>app.evaluate(e=>e.scrollTop)).toBeGreaterThan(before)
 }
 await r.focus()
 await r.press('Home')
 await expect(g.locator('[data-goals-window]')).toHaveText('1–3 od 6')
 await g.getByRole('button',{name:'Sljedeći ciljevi'}).click()
 await expect(g.locator('[data-goals-window]')).toHaveText('2–4 od 6')
 await r.focus();await r.press('End')
 await expect(g.locator('[data-goals-window]')).toHaveText('4–6 od 6')
 if(width===390){
  await r.evaluate(e=>e.blur())
  await preview(page,'Ciljevi - nakon povlačenja.png')
 }
 await r.locator('[data-goal-id=sample6]').click()
 await expect(dialog(page)).toBeVisible()
 await expect(dialog(page).getByRole('heading',{name:'Uredi cilj'})).toBeVisible()
 await expect(dialog(page).locator('line[data-date]')).toHaveCount(365)
 if(width===390)await preview(page,'Ciljevi - godišnji kalendar.png',true)
 await dialog(page).getByRole('button',{name:'Odustani'}).click()
 await r.locator('[data-goal-id=sample4]').click()
 await expect(options(page).locator('option[value=distance]')).toHaveCount(0)
 await dialog(page).getByRole('button',{name:'Ukloni cilj'}).click()
 await expect(r.locator('[data-goal-id]')).toHaveCount(5)
 await r.focus();await r.press('Home');await r.evaluate(e=>e.blur())
 if(width===390)await preview(page,'Ciljevi - Sažetak mobitel.png')
 await plus(page).click()
 await expect(value(page)).toHaveValue('')
 await expect(dialog(page).getByRole('heading',{name:'Dodaj novi cilj'})).toBeVisible()
 if(width===390)await preview(page,'Ciljevi - Dodaj novi cilj.png',true)
 await value(page).fill('8')
 expect(await value(page).evaluate((i:HTMLInputElement)=>i.validity.rangeOverflow)).toBe(true)
 await makeGoal(page,'4','count')
 await expect(r.locator('[data-goal-id]')).toHaveCount(6)
 await expect(r.locator('[data-goal-id]').last().locator('.sg-amount')).toHaveText('4 / 4')
 await expect(r.locator('[data-goal-id]').last().locator('svg')).toHaveAttribute('data-goal-shape','continuous')
 expect(f.reads()).toBe(1)
 await page.locator('#ps-prev').click()
 await expect(page.locator('#date')).toHaveValue(earlier)
 await expect(one.locator('[data-date="2026-12-19"]')).toHaveAttribute('data-state','later')
 await expect(one.locator('.sg-amount')).toHaveText('3 / 5 dana')
 await page.reload()
 await expect(r.locator('[data-goal-id]')).toHaveCount(6)
 await g.scrollIntoViewIfNeeded()
 const before=await page.evaluate(k=>localStorage.getItem(k),overview)
 await page.getByRole('button',{name:'Prilagodi',exact:true}).click()
 await page.getByRole('checkbox',{name:'Ciljevi',exact:true}).uncheck()
 await expect(g).toBeHidden()
 expect(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!).hidden,preferences)).toContain('goals')
 expect(f.state().goals.length).toBe(6)
 expect(await page.evaluate(k=>localStorage.getItem(k),overview)).toBe(before)
 await page.reload()
 await expect(g).toBeHidden()
 await page.getByRole('button',{name:'Prilagodi',exact:true}).click()
 await page.getByRole('checkbox',{name:'Ciljevi',exact:true}).check()
 await expect(g).toBeVisible()
 await page.close()
})

test('empty startup and an interrupted acknowledgement reconcile the confirmed server state without resending',async({page})=>{
 const f=await fixture(page,{loseReply:true})
 await page.goto('/#training-load')
 await expect(rail(page)).toBeHidden()
 await expect(card(page).getByRole('button',{name:'Dodaj novi cilj',exact:true})).toBeEnabled()
 await card(page).getByRole('button',{name:'Dodaj novi cilj',exact:true}).click()
 await expect(dialog(page)).toBeVisible()
 await makeGoal(page,'5')
 await expect(rail(page).locator('[data-goal-id]')).toHaveCount(1)
 await expect(card(page).locator('[data-goals-storage]')).toHaveText('Cilj je spremljen.')
 expect(f.goalWrites()).toBe(1)
 expect(f.goalReads()).toBeGreaterThanOrEqual(2)
 expect(f.state().goals.length).toBe(1)
 expect(await page.evaluate(()=>localStorage.getItem('performance-studio.training.goals.v1'))).toBe(null)
})

test('open offline draft is retained, no automatic save or replay, on reconnect sync only reads',async({page,context})=>{
 const f=await fixture(page)
 await page.goto('/#training-load')
 await plus(page).click()
 await value(page).fill('5')
 await context.setOffline(true)
 await dialog(page).getByRole('button',{name:'Spremi',exact:true}).click()
 await expect(dialog(page).locator('[data-goals-feedback]')).toContainText('nije spremljena')
 await expect(value(page)).toHaveValue('5')
 expect(f.goalWrites()).toBe(0)
 await context.setOffline(false)
 await expect.poll(f.goalReads).toBeGreaterThanOrEqual(2)
 expect(f.goalWrites()).toBe(0)
 await makeGoal(page,'5')
 expect(f.goalWrites()).toBe(1)
})
test('partial coverage retains both actual calendar ticks and missing dates without a false complete badge',async({page})=>{
 await fixture(page,{seed:[{...goals[0],target:3}],partial:true})
 await page.goto('/#training-load')
 const ring=rail(page).locator('[data-goal-id]')
 await expect(ring).toHaveAttribute('data-goal-state','partial')
 await expect(ring.locator('.sg-amount')).toHaveText('Najmanje 3 / 3 dana')
 await expect(ring.locator('[data-state=active]')).toHaveCount(3)
 await expect(ring.locator('[data-state=unknown]')).toHaveCount(1)
 await expect(ring.locator('.sg-note')).toHaveText('Cilj dosegnut po dostupnim podacima')
})

test('unverified days with no matching activities never show a false zero',async({page})=>{
 const seed=[{...goals[0],sport:'swim'},{...goals[0],id:'swim-count',sport:'swim',metric:'count'}]
 await fixture(page,{seed,partial:true})
 await page.goto('/#training-load')
 const r=rail(page),active=r.locator('[data-goal-id=sample1]'),count=r.locator('[data-goal-id=swim-count]')
 for(const item of [active,count]){
  await expect(item.locator('.sg-note')).toHaveText('Nema potvrđenog podatka')
  await expect(item.locator('.sg-amount')).toContainText('— / 5')
  await expect(item).toHaveAttribute('data-goal-state','unknown')
 }
 await expect(active.locator('[data-state=active]')).toHaveCount(0)
 await expect(active.locator('[data-state=unknown]')).toHaveCount(1)
 await expect(active.locator('[data-state=rest]')).toHaveCount(5)
 await expect(active.locator('[data-state=later]')).toHaveCount(1)
})

test('an in-flight edit holds its identity and cannot be cancelled by escape or backdrop',async({page})=>{
 let release!:()=>void
 const pause=new Promise<void>(resolve=>{release=resolve})
 await fixture(page,{seed:[goals[0]],pauseSave:()=>pause})
 await page.goto('/#training-load')
 const record=rail(page).locator('[data-goal-id=sample1]')
 await record.click()
 await value(page).fill('6')
 try{
  await dialog(page).getByRole('button',{name:'Spremi',exact:true}).click()
  const cancel=dialog(page).getByRole('button',{name:'Odustani'})
  await expect(cancel).toBeDisabled()
  await cancel.dispatchEvent('click')
  await page.keyboard.press('Escape')
  await page.mouse.click(4,4)
  await expect(dialog(page)).toBeVisible()
 }finally{release()}
 await expect(dialog(page)).toBeHidden()
 await expect(rail(page).locator('[data-goal-id]')).toHaveCount(1)
 await expect(record.locator('.sg-amount')).toHaveText('3 / 6 dana')
})

test('two actual private Studio browser contexts share saved goals and cannot overwrite a stale edit or exceed six',async({browser,baseURL})=>{
 const origin=new URL(baseURL!).origin
 const headers={Origin:origin,'Sec-Fetch-Site':'same-origin'}
 const pc=await browser.newContext({baseURL,viewport:{width:1366,height:900},serviceWorkers:'block'})
 const phone=await browser.newContext({baseURL,viewport:{width:390,height:900},hasTouch:true,isMobile:true,serviceWorkers:'block'})
 try{
  const a=await pc.newPage(),b=await phone.newPage()
  await fixture(a,{actualStore:true})
  await fixture(b,{actualStore:true})
  const start=await pc.request.get(goalPath)
  expect(start.headers()['cache-control']).toBe('private, no-store')
  expect(await start.json()).toEqual({schemaVersion:1,revision:'empty',goals:[]})
  await a.goto('/#training-load')
  await b.goto('/#training-load')
  await expect(plus(a)).toBeEnabled()
  await expect(plus(b)).toBeEnabled()
  const posted=a.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===goalPath)
  await makeGoal(a,'5')
  expect((await posted).status()).toBe(200)
  await expect(rail(a).locator('[data-goal-id]')).toHaveCount(1)
  await expect(card(a).locator('[data-goals-storage]')).toHaveText('Cilj je spremljen.')
  await b.goto('/#training-load-volume')
  // An in-panel deep link need not refetch. Returning from a different panel must.
  await b.goto('/#vo2-max')
  await b.goto('/#training-load')
  await expect(rail(b).locator('[data-goal-id]')).toHaveCount(1)
  const id=await rail(a).locator('[data-goal-id]').getAttribute('data-goal-id')
  expect(id).toBe(await rail(b).locator('[data-goal-id]').getAttribute('data-goal-id'))
  await rail(a).locator('[data-goal-id]').click()
  await rail(b).locator('[data-goal-id]').tap()
  await value(a).fill('6')
  await dialog(a).getByRole('button',{name:'Spremi',exact:true}).click()
  await expect(dialog(a)).toBeHidden()
  await value(b).fill('4')
  const conflict=b.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===goalPath)
  await dialog(b).getByRole('button',{name:'Spremi',exact:true}).tap()
  expect((await conflict).status()).toBe(409)
  await expect(dialog(b)).toBeVisible()
  await expect(value(b)).toHaveValue('4')
  await expect(dialog(b).locator('[data-goals-feedback]')).toContainText('drugom uređaju')
  await dialog(b).getByRole('button',{name:'Odustani'}).tap()
  await expect(rail(b).locator('.sg-amount')).toHaveText('3 / 6 dana')
  await rail(b).locator('[data-goal-id]').tap()
  await value(b).fill('3')
  let mutatedRequests=0
  await b.route('**'+goalPath,async r=>{
   if(r.request().method()!=='POST')return r.continue()
   const result=await r.fetch()
   if(result.status()!==200)return r.fulfill({response:result})
   mutatedRequests++
   return r.abort()
  })
  await dialog(b).getByRole('button',{name:'Spremi',exact:true}).tap()
  await expect(dialog(b)).toBeHidden()
  await expect(rail(b).locator('.sg-amount')).toHaveText('3 / 3 dana')
  expect(mutatedRequests).toBe(1)
  await a.reload()
  await expect(rail(a).locator('.sg-amount')).toHaveText('3 / 3 dana')
  await preview(a,'Sinkronizirani cilj - računalo.png')
  await preview(b,'Sinkronizirani cilj - mobitel.png')
  let state=await (await pc.request.get(goalPath)).json()
  for(let i=1;i<5;i++){
   const goal={...goals[i],id:'first-'+i}
   const r=await pc.request.post(goalPath,{headers,data:{revision:state.revision,action:'create',id:goal.id,day,goal}})
   expect(r.status()).toBe(200)
   state=await r.json()
  }
  expect(state.goals).toHaveLength(5)
  const candidate=(n:number)=>{
   const goal={...goals[n],id:'attempt-'+n}
   return {revision:state.revision,action:'create',id:goal.id,day,goal}
  }
  const simultaneous=await Promise.all([
   pc.request.post(goalPath,{headers,data:candidate(1)}),
   phone.request.post(goalPath,{headers,data:candidate(2)})
  ])
  expect(simultaneous.map(r=>r.status()).sort()).toEqual([200,409])
  const final=await (await pc.request.get(goalPath)).json()
  expect(final.goals).toHaveLength(6)
  expect(final.goals[0].id).toBe(id)
  const rejected=await phone.request.post(goalPath,{headers:{...headers,Origin:'https://outside.example'},data:{...candidate(2),revision:final.revision}})
  expect(rejected.status()).toBe(403)
  expect(rejected.headers()['cache-control']).toBe('private, no-store')
  const isolated=await browser.newContext({baseURL,serviceWorkers:'block'})
  try{
   const fresh=await isolated.newPage()
   await fixture(fresh,{actualStore:true})
   await fresh.goto('/#training-load')
   await expect(rail(fresh).locator('[data-goal-id]')).toHaveCount(6)
   await expect(card(fresh).getByRole('button',{name:'Najviše šest ciljeva'})).toBeDisabled()
  }finally{await isolated.close()}
 }finally{await phone.close();await pc.close()}
})
