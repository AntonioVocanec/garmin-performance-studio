import {test,expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
for(const width of [390,1370]) for(const response of ['rejected','unconfirmed','accepted','lost-ack','conflict']) {
test('browser Back releases a pending Training goal without losing or replaying writes: '+response+' '+width,async({page})=>{
  const d='2025-02-28'
  await page.setViewportSize({width,height:850});await page.clock.setFixedTime(new Date(d+'T13:00:00Z'))
  await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));await mockDashboardApi(page)
  await page.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(d)}))
  const goal={id:'qa-goal',sport:'run',period:'month',metric:'days',target:3}
  let state={schemaVersion:1,revision:'a'.repeat(32),goals:[goal]},writes=0,release!:()=>void
  const gate=new Promise<void>(r=>release=r)
  await page.route('**/api/analytics/summary-goals',async r=>{
    if(r.request().method()==='GET')return r.fulfill({json:state})
    writes++;const cmd=r.request().postDataJSON();await gate
    if(response==='rejected')return r.fulfill({status:422,json:{ok:false}})
    if(response==='unconfirmed')return r.abort('connectionreset')
    if(response==='conflict'){
      state={...state,revision:'b'.repeat(32),goals:[{...goal,target:5}]}
      return r.fulfill({status:409,json:{reason:'revision',current:state}})
    }
    state={...state,revision:'b'.repeat(32),goals:[cmd.goal]}
    return response==='lost-ack'?r.abort('connectionreset'):r.fulfill({json:state})
  })
  await page.goto('/#overview-today')
  const over=page.locator('#dashboard-tab-overview'),train=page.locator('#dashboard-tab-performance'),lab=page.locator('#dashboard-tab-lab')
  const card=page.locator('[data-goal-id="qa-goal"]'),dlg=page.locator('#training-load-goal-editor')
  await train.click();await card.click();await dlg.locator('[name=target]').fill('2')
  await dlg.getByRole('button',{name:'Spremi',exact:true}).click();await expect.poll(()=>writes).toBe(1)
  await page.goBack();await expect(over).toHaveAttribute('aria-selected','true')
  await expect.poll(()=>dlg.evaluate((e:HTMLDialogElement)=>e.open||e.matches(':modal'))).toBe(false)
  await lab.click();await expect(lab).toHaveAttribute('aria-selected','true');await lab.focus()
  release()
  await expect.poll(()=>dlg.locator('[data-goals-save]').isEnabled()).toBe(true)
  await expect(lab).toBeFocused();await expect(lab).toHaveAttribute('aria-selected','true')
  await train.click();await expect(dlg).toBeHidden();await card.click()
  const expected=response==='conflict'?'5':'2'
  await expect(dlg.locator('[name=target]')).toHaveValue(expected)
  if(response==='unconfirmed'||response==='rejected')await expect(dlg.locator('[data-goals-feedback]')).not.toBeEmpty()
  await dlg.getByRole('button',{name:'Odustani',exact:true}).click();await expect(dlg).toBeHidden()
  expect(writes).toBe(1);expect(state.goals[0].target).toBe(response==='conflict'?5:response==='accepted'||response==='lost-ack'?2:3)
})
}
