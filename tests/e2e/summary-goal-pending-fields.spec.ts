import {test, expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
for(const width of [393,1366])for(const action of ['update','create','remove'])for(const accepted of [true,false]){
test('Goal values stay locked to the submitted snapshot '+width+'/'+action+'/'+accepted,async({page})=>{
  const day='2025-03-16',goal={id:'fields-run',sport:'run',period:'week',metric:'days',target:3}
  let state={schemaVersion:1,revision:'a'.repeat(32),goals:action==='create'?[]:[goal]},writes=0,release!:()=>void
  const gate=new Promise<void>(r=>release=r)
  await page.setViewportSize({width,height:840});await page.clock.setFixedTime(new Date(day+'T13:00:00Z'))
  await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));await mockDashboardApi(page)
  await page.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(day)}))
  await page.route('**/api/analytics/summary-goals',async r=>{
    if(r.request().method()==='GET')return r.fulfill({json:state})
    const cmd=r.request().postDataJSON();expect(cmd.action).toBe(action);writes++;await gate
    if(!accepted)return r.fulfill({status:422,json:{ok:false}})
    state={schemaVersion:1,revision:'b'.repeat(32),goals:action==='remove'?[]:[cmd.goal]};return r.fulfill({json:state})
  })
  await page.goto('/#training-load')
  const dlg=page.locator('#training-load-goal-editor')
  const controls=['sport','period','metric','target'].map(n=>dlg.locator('[name='+n+']'))
  if(action==='create')await page.getByRole('button',{name:'Dodaj cilj',exact:true}).click()
  else await page.locator('[data-goal-id="fields-run"]').click()
  for(const ctl of controls)await expect(ctl).toBeEnabled()
  if(action!=='remove')await controls[3].fill('4')
  await dlg.locator(action==='remove'?'[data-goals-remove]':'[data-goals-save]').click()
  await expect.poll(()=>writes).toBe(1)
  try { for(const ctl of controls)await expect(ctl).toBeDisabled() } finally {release()}
  if(accepted){
    await expect(dlg).toBeHidden();expect(state.goals.length).toBe(action==='remove'?0:1)
    if(state.goals.length)expect(state.goals[0].target).toBe(4)
    if(state.goals.length)await page.locator('[data-goal-id]').first().click()
    else await page.getByRole('button',{name:'Dodaj cilj',exact:true}).click()
  } else {
    await expect(dlg).toBeVisible()
    await expect(controls[3]).toHaveValue(action==='remove'?'3':'4')
  }
  for(const ctl of controls)await expect(ctl).toBeEnabled()
  await controls[3].fill('5');await expect(controls[3]).toHaveValue('5');expect(writes).toBe(1)
})
}