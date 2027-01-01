import { test, expect } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

for (const [width,height] of [[390,844],[1366,768]]) {
  test('wheel above VO2 and navigation in both directions at '+width, async ({page}) => {
    test.setTimeout(width < 600 ? 120_000 : 60_000);
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:'reduce'});
    await mockDashboardApi(page);
    await page.goto('/#vo2-max');
    const root=page.locator('#app-content');
    const active=page.locator('.quick-nav-links a[aria-current="location"]');
    const tabs=['Sažetak','Plan','Oprema','Aktivnosti','Analiza trčanja','Training Status','VO₂ Max','Endurance Score','Running Tolerance','Load Focus','Running Economy','Hill Score','Moja izvedba','Usporedbe','Trendovi','Spremnost','San','Health Status','Pulse Ox','ECG očitanja'];
    const chart=page.locator('.vo-plot').first();
    await chart.scrollIntoViewIfNeeded();
    await chart.hover();
    const before=await root.evaluate(e=>e.scrollTop);
    await page.mouse.wheel(0,100);
    await expect.poll(()=>root.evaluate(e=>e.scrollTop)).toBeGreaterThan(before);

    const links=page.locator('.quick-nav [data-ps-dest]');
    await expect(links).toHaveText(tabs);
    for(const direction of [tabs,[...tabs].reverse()]){
      for(const name of direction){
        const index=tabs.indexOf(name);
        if(width<1041){
          await page.locator('#ps-more').click();
          await page.locator('#ps-tools a').nth(index).click();
        }else await links.nth(index).click();
        await expect(active).toHaveText(name);
        const id=(await links.nth(index).getAttribute('href'))!.slice(1);
        await expect(page.locator('[data-nav-group="'+id+'"]')).toBeVisible();
      }
    }
  });
}

test('vertical touch on the training chart scrolls the content', async ({browser,browserName,baseURL}) => {
  test.skip(browserName !== 'chromium', 'Touch gesture uses Chromium DevTools input.');
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  try {
    await mockDashboardApi(page);
    await page.goto(baseURL+'/#vo2-max');
    const chart=page.locator('.vo-plot').first();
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
