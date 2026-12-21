import {test,expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
for(const width of [393,1366])for(const scenario of ['cancel-other','save-other','external-A','external-revision','different-day','create-then-browse']){
test('unconfirmed Training goal draft belongs to its own editor, day and authoritative snapshot: '+width+'/'+scenario,async({page})=>{
 const d='2025-03-16',A={id:'a-run',sport:'run',period:'week',metric:'days',target:3},B={id:'b-ride',sport:'ride',period:'week',metric:'days',target:2}
 const creating=scenario==='create-then-browse'
 let state={schemaVersion:1,revision:'a'.repeat(32),goals:creating?[B]:[A,B]},writes=0,reads=0,release!:()=>void
 const pause=new Promise<void>(r=>release=r)
 await page.setViewportSize({width,height:890});await page.clock.setFixedTime(new Date(d+'T13:00:00Z'))
 await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));await mockDashboardApi(page)
 await page.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(new URL(r.request().url()).searchParams.get('date')||d)}))
 await page.route('**/api/analytics/summary-goals',async r=>{
  if(r.request().method()==='GET'){reads++;return r.fulfill({json:state})}
  const cmd=r.request().postDataJSON();writes++
  if(writes===1){expect(cmd.goal.target).toBe(4);await pause;return r.abort('connectionreset')}
  expect(scenario).toBe('save-other');expect(cmd.id).toBe(B.id);expect(cmd.revision).toBe(state.revision)
  state={...state,revision:'b'.repeat(32),goals:state.goals.map(x=>x.id===B.id?cmd.goal:x)}
  return r.fulfill({json:state})
 })
 await page.goto('/#vo2-max')
 if(width<=1040)await page.locator('#ps-more').click()
 await page.locator(width<=1040?'#ps-tools a[href="#training-load"]':'#ps-rail a[href="#training-load"]').click()
 const a=page.locator(creating?'#training-load-goals [data-goals-add]':'[data-goal-id="a-run"]'),b=page.locator('[data-goal-id="b-ride"]'),dlg=page.locator('#training-load-goal-editor')
 const target=dlg.locator('[name=target]'),save=dlg.locator('[data-goals-save]'),cancel=dlg.locator('[data-goals-cancel]'),feedback=dlg.locator('[data-goals-feedback]')
 await a.click();await target.fill('4');await save.click();await expect.poll(()=>writes).toBe(1);await page.goBack();await expect(page).toHaveURL(/#vo2-max$/);await expect(dlg).toBeHidden()
 const read=reads;release();await expect.poll(()=>reads).toBeGreaterThan(read);await expect(save).toBeEnabled();await page.goForward();await expect(page).toHaveURL(/#training-load$/);await expect(page.locator('#date')).toHaveValue(d)
 await b.click();await expect(target).toHaveValue('2');await expect(feedback).toBeEmpty()
 if(scenario==='save-other'){await target.fill('5');await save.click()}else await cancel.click()
 await expect(dlg).toBeHidden()
 const stale=scenario.startsWith('external')
 if(stale){
  if(scenario==='external-A')state={...state,goals:state.goals.map(x=>x.id===A.id?{...x,target:6}:x)}
  state={...state,revision:'c'.repeat(32)};const prev=reads
  const get=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/api/analytics/summary-goals')
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));await get;await expect.poll(()=>reads).toBeGreaterThan(prev)
 }
 if(scenario==='different-day'){const date=page.locator('#date');await date.fill('2025-03-15');await date.dispatchEvent('change');await expect(date).toHaveValue('2025-03-15')}
 await a.click();const eligible=!stale&&scenario!=='different-day'
 await expect(target).toHaveValue(eligible?'4':scenario==='external-A'?'6':'3')
 if(eligible)await expect(feedback).not.toBeEmpty();else await expect(feedback).toBeEmpty()
 await cancel.click();await a.click();await expect(target).toHaveValue(creating?'':scenario==='external-A'?'6':'3');await expect(feedback).toBeEmpty()
 expect(writes).toBe(scenario==='save-other'?2:1);expect(state.goals.find(x=>x.id===B.id)?.target).toBe(scenario==='save-other'?5:2)
})
}

