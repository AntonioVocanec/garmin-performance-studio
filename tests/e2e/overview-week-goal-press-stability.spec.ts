import {test, expect} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';

const targets = {week:'[data-wk-info]',day:'[data-wk-day]',goal:'[data-goal="0"]'};
for (const kind of ['week','day','goal'] as const) {
  test('Overview ' + kind + ': recover only a stationary press lost to focus scroll', async ({page}) => {
    const date='2025-03-23';
    await page.setViewportSize({width:390,height:844});
    await page.clock.setFixedTime(new Date(date+'T11:00:00Z'));
    await mockDashboardApi(page,{expandedOverview:true});
    await page.route('**/api/dashboard?**', r=>r.fulfill({json:dashboardPayload(date)}));
    await page.goto('/#overview-today');
    const lab=page.locator('#dashboard-tab-lab'), ov=page.locator('#dashboard-tab-overview');
    await lab.click(); await ov.click(); await expect(ov).toHaveAttribute('aria-selected','true');
    const button=page.locator(targets[kind]).first(), modal=page.locator('dialog:modal');
    const point=()=>button.evaluate(b=>{
      const r=b.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
      return {x,y,hit:b.contains(document.elementFromPoint(x,y)),scroll:document.querySelector('#app-content')!.scrollTop};
    });
    for(const intent of ['drag','stationary'] as const){
      await button.evaluate(b=>b.scrollIntoView({block:'center',behavior:'instant'}));
      await expect.poll(async()=>{const p=await point();return p.hit&&p.scroll>100}).toBe(true);
      const p=await point(); await page.mouse.move(p.x,p.y); await page.mouse.down();
      try{
        // Recreate the observed native focus scroll while the original press is held.
        // Keep real mouse events throughout, including a deliberate drag control.
        await page.locator('#app-content').evaluate(el=>el.scrollTo({top:0,behavior:'instant'}));
        await expect.poll(()=>button.evaluate((b,p)=>b.contains(document.elementFromPoint(p.x,p.y)),p)).toBe(false);
        if(intent==='drag')await page.mouse.move(p.x+30,p.y+22,{steps:3});
      }finally{await page.mouse.up()}
      if(intent==='drag') await expect(modal).toHaveCount(0);
      else {
        await expect(modal).toHaveCount(1);
        await expect(modal).toContainText({week:'Tjedni zbrojevi',day:'Pregled dana',goal:'Koraci'}[kind]);
      }
    }
    await page.goBack(); await expect(lab).toHaveAttribute('aria-selected','true');
    await expect(modal).toHaveCount(0);
  });
}
