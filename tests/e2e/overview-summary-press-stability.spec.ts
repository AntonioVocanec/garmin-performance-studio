import {test,expect} from '@playwright/test';import {mockDashboardApi,dashboardPayload} from './fixtures';
for(const [id,form] of [['v13-about','summary'],['v1-write','journal']])for(const intent of ['stationary','drag'] as const)test('summary '+form+' '+intent+' press during native scroll displacement',async({page})=>{
 const d='2025-03-23';await page.setViewportSize({width:1366,height:844});await page.clock.setFixedTime(new Date(d+'T11:00:00Z'));await mockDashboardApi(page,{expandedOverview:true});
 await page.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(d)}));await page.goto('/#overview-today');
 const lab=page.locator('#dashboard-tab-lab'),ov=page.locator('#dashboard-tab-overview');
 await lab.click();await ov.click();await expect(ov).toHaveAttribute('aria-selected','true');
 const btn=page.locator('#'+id);await expect(btn).toBeVisible();
 await btn.evaluate(b=>b.scrollIntoView({block:'center',behavior:'instant'}));
 const center=()=>btn.evaluate(b=>{const r=b.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;return {x,y,hit:b.contains(document.elementFromPoint(x,y)),top:document.querySelector('#app-content')!.scrollTop}});
 await expect.poll(async()=>{const p=await center();return p.hit&&p.top>100}).toBe(true);
 const p=await center();await page.mouse.move(p.x,p.y);await page.mouse.down();
 try{
  // Exercise the same observable displacement as WebKit restoring focus to the
  // containing tabpanel. Do not synthesize any mouse or click event.
  await page.locator('#app-content').evaluate(el=>el.scrollTo({top:0,behavior:'instant'}));
  await expect.poll(()=>btn.evaluate((b,p)=>b.contains(document.elementFromPoint(p.x,p.y)),p)).toBe(false);
  if(intent==='drag')await page.mouse.move(p.x+32,p.y+22,{steps:3});
 }finally{await page.mouse.up()}
 const modal=page.locator('dialog:modal');
 if(intent==='drag'){await expect(modal).toHaveCount(0);await btn.focus();await page.keyboard.press('Enter')}
 await expect(modal).toHaveCount(1);if(form==='journal')await expect(page.locator('#v1-note')).toBeVisible();
 await page.goBack();await expect(lab).toHaveAttribute('aria-selected','true');await expect(modal).toHaveCount(0);
});