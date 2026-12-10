import { test, expect } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

for (const [width,height] of [[390,844],[1366,768]]) {
  test('training tabs follow continuous scrolling in both directions at '+width, async ({page}) => {
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:'reduce'});
    await mockDashboardApi(page);
    await page.goto('/#view-performance');
    const root=page.locator('#app-content');
    const active=page.locator('.quick-nav-links a[aria-current="location"]');
    const tabs=['Plan','Aktivnosti','Opterećenje','Usporedbe','Trendovi','Oprema'];
    const chart=page.locator('#garmin-vo2max-chart canvas').first();
    await chart.scrollIntoViewIfNeeded();
    await chart.hover();
    const before=await root.evaluate(e=>e.scrollTop);
    await page.mouse.wheel(0,100);
    await expect.poll(()=>root.evaluate(e=>e.scrollTop)).toBeGreaterThan(before);

    await root.focus();
    await page.keyboard.press('Control+Home');
    await expect(active).toHaveText('Plan');
    // Keep a record of what users actually see highlighted while scrolling continuously.
    for(const direction of [1,-1]){
      const seen=[await active.innerText()];
      await root.hover({position:{x:12,y:120}});
      const limit=await root.evaluate(e=>Math.ceil(e.scrollHeight/24)+8);
      for(let i=0;i<limit;i++){
        await page.mouse.wheel(0,24*direction);
        const pos=await root.evaluate(async e=>{
          await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
          return {top:e.scrollTop,remaining:e.scrollHeight-e.scrollTop-e.clientHeight};
        });
        const label=await active.innerText();
        if(seen.at(-1)!==label) seen.push(label);
        if(direction===1?pos.remaining<2:pos.top<2) break;
      }
      expect(seen).toEqual(direction===1?tabs:[...tabs].reverse());
    }
  });
}
