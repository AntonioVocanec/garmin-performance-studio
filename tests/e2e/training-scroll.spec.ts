import { test, expect } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

for (const [width,height] of [[390,844],[1366,768]]) {
  test('training tabs follow continuous scrolling in both directions at '+width, async ({page}) => {
    // Two full sweeps at 24 px per wheel event wait two animation frames per step.
    // The full mobile stack now takes over a minute at 24 px per step on slower machines.
    test.setTimeout(width < 600 ? 120_000 : 60_000);
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:'reduce'});
    await mockDashboardApi(page);
    await page.goto('/#view-performance');
    const root=page.locator('#app-content');
    const active=page.locator('.quick-nav-links a[aria-current="location"]');
    const tabs=['Plan','Aktivnosti','Analiza trčanja','Running Economy','Moja izvedba','Spremnost','Hill Score','Health Status','Opterećenje','Pulse Ox','Usporedbe','Trendovi','Oprema'];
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

test('vertical touch on the training chart scrolls the content', async ({browser,browserName,baseURL}) => {
  test.skip(browserName !== 'chromium', 'Touch gesture uses Chromium DevTools input.');
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  try {
    await mockDashboardApi(page);
    await page.goto(baseURL+'/#view-performance');
    const chart=page.locator('#garmin-vo2max-chart canvas').first();
    await chart.scrollIntoViewIfNeeded();
    const rect=(await chart.boundingBox())!;
    const x=rect.x+rect.width/2, y=rect.y+rect.height*0.7;
    const client=await page.context().newCDPSession(page);
    const root=page.locator('#app-content');
    const start=await root.evaluate(e=>e.scrollTop);
    await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    for(let i=1;i<=12;i++){
      await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-i*8}]});
    }
    await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await expect.poll(()=>root.evaluate(e=>e.scrollTop)).toBeGreaterThan(start);
  } finally { await page.close(); }
});
