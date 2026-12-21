import {test,expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
const d='2025-03-16',prior='2025-03-15'
const A={id:'a-run',sport:'run',period:'week',metric:'days',target:3}
const B={id:'b-ride',sport:'ride',period:'week',metric:'days',target:2}
async function setup(page:any,width:number){
 await page.setViewportSize({width,height:890});await page.clock.setFixedTime(new Date(d+'T13:00:00Z'))
 await page.route('**/api/**',(r:any)=>r.fulfill({status:404,json:{ok:false}}));await mockDashboardApi(page)
 await page.route('**/api/dashboard?**',(r:any)=>r.fulfill({json:dashboardPayload(new URL(r.request().url()).searchParams.get('date')||d)}))
}
for(const width of [393,1366]){
test('a single trusted click after editing the native date opens the intended goal in the new date scope '+width,async({page})=>{
 await setup(page,width)
 const initial={schemaVersion:1,revision:'a'.repeat(32),goals:[A,B]}
 let writes=0
 await page.route('**/api/analytics/summary-goals',r=>{if(r.request().method()!=='GET')writes++;return r.fulfill({json:initial})})
 await page.goto('/#training-load')
 const a=page.locator('[data-goal-id="a-run"]'),b=page.locator('[data-goal-id="b-ride"]'),dlg=page.locator('#training-load-goal-editor')
 const target=dlg.locator('[name=target]'),date=page.locator('#date')
 await b.click();await expect(target).toHaveValue('2');await dlg.locator('[data-goals-cancel]').click()
 const oldButton=await a.elementHandle(),oldLabel=await a.locator('.sg-name').elementHandle()
 await date.fill(prior)
 // Intentionally don't blur/dispatch change or retry the click. In WebKit the
 // native change occurs while the pointer is down on the goal label.
 await a.locator('.sg-name').click()
 await expect(dlg).toBeVisible();await expect(target).toHaveValue('3');await expect(dlg.locator('[name=sport]')).toHaveValue('run')
 await expect(date).toHaveValue(prior);await expect(dlg.locator('[data-goals-range]')).toContainText('15.')
 expect(await a.evaluate((node,old)=>node===old,oldButton)).toBe(true)
 expect(await a.locator('.sg-name').evaluate((node,old)=>node===old,oldLabel)).toBe(true)
 expect(writes).toBe(0)
})
test('a goal removed while pointer is down cannot open the next card; keyboard re-entry works '+width,async({page})=>{
 await setup(page,width)
 let state={schemaVersion:1,revision:'a'.repeat(32),goals:[A,B]},writes=0
 await page.route('**/api/analytics/summary-goals',r=>{if(r.request().method()!=='GET')writes++;return r.fulfill({json:state})})
 await page.goto('/#training-load')
 const a=page.locator('[data-goal-id="a-run"]'),b=page.locator('[data-goal-id="b-ride"]'),dlg=page.locator('#training-load-goal-editor')
 await a.scrollIntoViewIfNeeded()
 const box=await a.boundingBox();expect(box).not.toBeNull();await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height/2)
 await page.mouse.down()
 state={...state,revision:'b'.repeat(32),goals:[B]}
 await page.evaluate(()=>window.dispatchEvent(new Event('online')))
 await expect(a).toHaveCount(0);await expect(b).toBeVisible()
 await page.mouse.up()
 await expect(dlg).toBeHidden()
 await b.focus();await page.keyboard.press('Enter')
 await expect(dlg).toBeVisible();await expect(dlg.locator('[name=sport]')).toHaveValue('ride');await expect(dlg.locator('[name=target]')).toHaveValue('2')
 expect(writes).toBe(0)
})
}


for(const width of [393,1366])test('genuine pointer move after native date edit cancels the pressed goal; next keyboard click still works '+width,async({page})=>{
 await setup(page,width); const initial={schemaVersion:1,revision:'a'.repeat(32),goals:[A,B]}
 await page.route('**/api/analytics/summary-goals',r=>r.fulfill({json:initial}));await page.goto('/#training-load')
 const a=page.locator('[data-goal-id="a-run"]'),b=page.locator('[data-goal-id="b-ride"]'),dlg=page.locator('#training-load-goal-editor')
 await page.locator('#date').fill(prior); await a.scrollIntoViewIfNeeded();const box=(await a.boundingBox())!
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down()
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2-115,{steps:10});await page.mouse.up();await expect(dlg).toBeHidden()
 await b.focus();await page.keyboard.press('Enter');await expect(dlg).toBeVisible();await expect(dlg.locator('[name=sport]')).toHaveValue('ride')
})
test.describe('touch emulation',()=>{
 test.use({hasTouch:true})
 test('ordinary trusted touch tap after native date entry opens only the intended card',async({page})=>{
  await setup(page,393);await page.route('**/api/analytics/summary-goals',r=>r.fulfill({json:{schemaVersion:1,revision:'a'.repeat(32),goals:[A,B]}}));await page.goto('/#training-load')
  const a=page.locator('[data-goal-id="a-run"]'),dlg=page.locator('#training-load-goal-editor')
  await page.locator('#date').fill(prior);await a.tap();await expect(dlg).toBeVisible();await expect(dlg.locator('[name=sport]')).toHaveValue('run');await expect(dlg.locator('[data-goals-range]')).toContainText('15.')
 })
 test('browser-emulated touch gesture cancel does not activate a goal or break the next tap',async({page,browserName,context})=>{
  test.skip(browserName!=='chromium','playwright CDP touch movement supported in Chromium only')
  await setup(page,393);await page.route('**/api/analytics/summary-goals',r=>r.fulfill({json:{schemaVersion:1,revision:'a'.repeat(32),goals:[A,B]}}));await page.goto('/#training-load')
  const a=page.locator('[data-goal-id="a-run"]'),b=page.locator('[data-goal-id="b-ride"]'),dlg=page.locator('#training-load-goal-editor')
  await page.locator('#date').fill(prior);await a.scrollIntoViewIfNeeded();const box=(await a.boundingBox())!, x=box.x+box.width/2, y=box.y+box.height/2
  const client=await context.newCDPSession(page);await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]})
  await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-90}]})
  await client.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});await expect(dlg).toBeHidden();await client.detach()
  await b.tap();await expect(dlg).toBeVisible();await expect(dlg.locator('[name=sport]')).toHaveValue('ride')
 })
})

for(const width of [393,1366])test('archive status stays readable and keyboard retry does not move the focused area above goals '+width,async({page})=>{
 await setup(page,width); let outcomes=0, letThrough=false
 await page.route('**/api/analytics/summary-goals',r=>r.fulfill({json:{schemaVersion:1,revision:'a'.repeat(32),goals:[A,B]}}))
 await page.route('**/api/analytics/training-log?**',r=>{
  const day=new URL(r.request().url()).searchParams.get('day')||d;outcomes++
  return letThrough?r.fulfill({json:{date:day,activities:[],history:[],coverage:{[day]:true},ok:true}}):r.fulfill({status:503,json:{ok:false}})
 })
 await page.goto('/#training-load'); const a=page.locator('[data-goal-id="a-run"]'),m=page.locator('#training-load-archive-marker+.ps-verify'),b=m.getByRole('button')
 await expect(m).toBeVisible();await expect(m).toContainText('Arhiva nije');await expect(a).toBeVisible()
 expect(await m.evaluate(n=>!!(document.getElementById('training-load-goals')!.compareDocumentPosition(n)&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true)
 letThrough=true; const past=outcomes; await b.focus();await expect(b).toBeFocused();await page.keyboard.press('Enter');await expect.poll(()=>outcomes).toBeGreaterThan(past)
 await expect(m).toBeHidden()
 // Now exercise a healthy archive → new-day loading with real native input.
 await page.locator('#date').fill(prior); await a.locator('.sg-name').click()
 const dlg=page.locator('#training-load-goal-editor');await expect(dlg).toBeVisible();await expect(dlg.locator('[name=sport]')).toHaveValue('run');await expect(dlg.locator('[data-goals-range]')).toContainText('15.')
})

for(const width of [393,1366])for(const outcome of ['success','failure'])test('during a delayed '+outcome+' only account goals stay available, with no previous-day progress '+width,async({page})=>{
 await setup(page,width); let release!:()=>void, loading=0
 const gate=new Promise<void>(r=>release=r)
 await page.route('**/api/dashboard?**',async r=>{
  const day=new URL(r.request().url()).searchParams.get('date')||d
  if(day===prior){loading++;await gate;if(outcome==='failure')return r.fulfill({status:503,json:{ok:false}})}
  return r.fulfill({json:dashboardPayload(day)})
 })
 await page.route('**/api/analytics/summary-goals',r=>r.fulfill({json:{schemaVersion:1,revision:'a'.repeat(32),goals:[A,B]}}))
 await page.route('**/api/analytics/training-log?**',r=>{
  const day=new URL(r.request().url()).searchParams.get('day')||d
  const activities=day===d?[{id:136,date:day,type:'running',name:'Synthetic confirmation run',isRun:true,durationSeconds:1200,distanceMeters:5000}]:[]
  const coverage=Object.fromEntries(Array.from({length:7},(_,i)=>[new Date(Date.parse(day)-i*86400000).toISOString().slice(0,10),true]))
  return r.fulfill({json:{date:day,activities,history:[],coverage,ok:true}})
 })
 await page.goto('/#training-load');const a=page.locator('[data-goal-id="a-run"]'),dlg=page.locator('#training-load-goal-editor')
 await expect(a.locator('.sg-amount')).toHaveText('1 / 3 dana');try{
  await page.locator('#date').fill(prior);await a.locator('.sg-name').click()
  await expect.poll(()=>loading).toBeGreaterThan(0)
  const slot=page.locator('#training-load-essentials [data-load-summary-slot=indicators]');expect(await slot.evaluate(n=>n.style.minBlockSize)).toBe('');
  const panel=page.locator('#dashboard-view-performance');await expect(panel).toHaveAttribute('aria-busy','true')
  await expect(page.locator('#training-load-essentials')).toHaveCSS('visibility','visible');await expect(a).toBeVisible()
  await expect(slot.locator('[data-week-phase]')).toHaveAttribute('data-week-phase','loading')
  await expect(slot.locator('.load-summary-week-note')).toHaveText(/U[cč]itavam tjedne pokazatelje/)
  await expect(a).toHaveAttribute('data-goal-state','unknown');await expect(a.locator('.sg-amount')).not.toContainText('1 / 3')
  await expect(dlg).toBeVisible();await expect(dlg.locator('[data-goals-range]')).toContainText('15.')
  release();await expect(panel).toHaveAttribute('aria-busy','false')
  if(outcome==='failure'){
   await expect(page.locator('.shell')).toHaveAttribute('data-day-load','error')
   await expect(page.locator('#training-load-essentials')).toHaveCSS('visibility','visible')
   await expect(slot.locator('[data-week-phase]')).toHaveAttribute('data-week-phase','error')
   await expect(slot.locator('.load-summary-week-note')).toHaveText(/nisu dostupni/)
   await expect(a).toHaveAttribute('data-goal-state','unknown');await expect(a.locator('.sg-note')).toHaveText(/Nema potvr[đd]enog podatka/);await expect(dlg).toBeVisible()
  }else await expect(a.locator('.sg-amount')).toHaveText('0 / 3 dana')
  await expect.poll(()=>slot.evaluate(n=>n.style.minBlockSize)).toBe('')
  await page.keyboard.press('Escape');await expect(dlg).toBeHidden();await expect(a).toBeFocused()
 }finally{release()}
})

for(const width of [393,1366])for(const outcome of ['success','failure','abandon'])test('selected-date footprint releases after a native held goal '+outcome+' '+width,async({page})=>{
 await setup(page,width); let release!:()=>void, loading=0
 const gate=new Promise<void>(r=>release=r)
 await page.route('**/api/dashboard?**',async r=>{
  const day=new URL(r.request().url()).searchParams.get('date')||d
  if(day===prior){loading++;await gate;if(outcome!=='success')return r.fulfill({status:503,json:{ok:false}})}
  return r.fulfill({json:dashboardPayload(day)})
 })
 await page.route('**/api/analytics/summary-goals',r=>r.fulfill({json:{schemaVersion:1,revision:'a'.repeat(32),goals:[A,B]}}))
 await page.route('**/api/analytics/training-log?**',r=>{
  const day=new URL(r.request().url()).searchParams.get('day')||d
  const activities=day===d?[{id:136,date:day,type:'running',name:'Synthetic confirmation run',isRun:true,durationSeconds:1200,distanceMeters:5000}]:[]
  const coverage=Object.fromEntries(Array.from({length:7},(_,i)=>[new Date(Date.parse(day)-i*86400000).toISOString().slice(0,10),true]))
  return r.fulfill({json:{date:day,activities,history:[],coverage,ok:true}})
 })
 await page.goto('/#training-load');const a=page.locator('[data-goal-id="a-run"]'),dlg=page.locator('#training-load-goal-editor')
 await expect(a.locator('.sg-amount')).toHaveText('1 / 3 dana');try{
  await page.locator('#date').fill(prior);const click=a.locator('.sg-name');await click.scrollIntoViewIfNeeded();const box=(await click.boundingBox())!;await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down()
  await expect.poll(()=>loading).toBeGreaterThan(0)
  const slot=page.locator('#training-load-essentials [data-load-summary-slot=indicators]');expect(await slot.evaluate(n=>n.style.minBlockSize)).toBe('');
  const panel=page.locator('#dashboard-view-performance');await expect(panel).toHaveAttribute('aria-busy','true')
  await expect(page.locator('#training-load-essentials')).toHaveCSS('visibility','visible');await expect(a).toBeVisible()
  await expect(slot.locator('[data-week-phase]')).toHaveAttribute('data-week-phase','loading')
  await expect(slot.locator('.load-summary-week-note')).toHaveText(/U[cč]itavam tjedne pokazatelje/)
  await expect(a).toHaveAttribute('data-goal-state','unknown');await expect(a.locator('.sg-amount')).not.toContainText('1 / 3')
  await expect(dlg).toBeHidden()
  release();await expect(panel).toHaveAttribute('aria-busy','false')
  if(outcome!=='success'){
   await expect(page.locator('.shell')).toHaveAttribute('data-day-load','error')
   await expect(page.locator('#training-load-essentials')).toHaveCSS('visibility','visible')
   await expect(slot.locator('[data-week-phase]')).toHaveAttribute('data-week-phase','error')
   await expect(slot.locator('.load-summary-week-note')).toHaveText(/nisu dostupni/)
   await expect(a).toHaveAttribute('data-goal-state','unknown');await expect(a.locator('.sg-note')).toHaveText(/Nema potvr[đd]enog podatka/)
  }else await expect(a.locator('.sg-amount')).toHaveText('0 / 3 dana')
  await page.evaluate(()=>new Promise<void>(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok())))))
  expect(await slot.evaluate(n=>n.style.minBlockSize)).toBe('')
  if(outcome==='abandon')await page.mouse.move(box.x+box.width/2,box.y+box.height/2-115,{steps:10})
  await page.mouse.up()
  if(outcome==='abandon')await expect(dlg).toBeHidden()
  else{
   await expect(dlg).toBeVisible();await expect(dlg.locator('[data-goals-range]')).toContainText('15.')
   await page.keyboard.press('Escape');await expect(dlg).toBeHidden();await expect(a).toBeFocused()
  }
  await expect.poll(()=>slot.evaluate(n=>n.style.minBlockSize)).toBe('')
 }finally{release()}
})

test('trusted context menu cannot activate a goal or strand the temporary week footprint',async({page})=>{
 await setup(page,393);let release!:()=>void, loading=0
 const gate=new Promise<void>(r=>release=r)
 await page.addInitScript(()=>{(window as any).__trustedGoalContexts=0;document.addEventListener('contextmenu',e=>{if(e.isTrusted&&(e.target as Element).closest('#training-load-goals .sg-card'))(window as any).__trustedGoalContexts++})})
 await page.route('**/api/dashboard?**',async r=>{
  const day=new URL(r.request().url()).searchParams.get('date')||d
  if(day===prior){loading++;await gate;return r.fulfill({status:503,json:{ok:false}})}
  return r.fulfill({json:dashboardPayload(day)})
 })
 await page.route('**/api/analytics/summary-goals',r=>r.fulfill({json:{schemaVersion:1,revision:'a'.repeat(32),goals:[A,B]}}))
 await page.goto('/#training-load');const a=page.locator('[data-goal-id="a-run"]'),dlg=page.locator('#training-load-goal-editor')
 const slot=page.locator('#training-load-essentials [data-load-summary-slot=indicators]')
 try{
  await a.waitFor();await page.locator('#date').fill(prior);await page.keyboard.press('Tab')
  await expect.poll(()=>loading).toBeGreaterThan(0)
  expect(await slot.evaluate(n=>n.style.minBlockSize)).toBe('')
  await a.click({button:'right'});await expect.poll(()=>page.evaluate(()=>(window as any).__trustedGoalContexts)).toBe(1)
  await expect(dlg).toBeHidden();release();await expect.poll(()=>slot.evaluate(n=>n.style.minBlockSize)).toBe('')
  await a.focus();await page.keyboard.press('Enter');await expect(dlg).toBeVisible()
  await expect(dlg.locator('[name=sport]')).toHaveValue('run')
 }finally{release()}
})
