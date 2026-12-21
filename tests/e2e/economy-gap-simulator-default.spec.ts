import {test, expect, type Locator} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';

for(const width of [390,1366])test('economy simulator default and manual reset follow a measured or unmeasured day '+width,async({page},info)=>{
  const day='2026-07-26',dates=['2026-07-20','2026-07-23',day],scores=[190,201,224];
  await page.setViewportSize({width,height:844});await page.clock.setFixedTime(new Date(day+'T09:00:00Z'));
  const writes:string[]=[];page.on('request',r=>{if(!['GET','OPTIONS','HEAD'].includes(r.method()))writes.push(r.method());});
  await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));await mockDashboardApi(page);
  await page.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(new URL(r.request().url()).searchParams.get('date')||day)}));
  await page.route('**/api/garmin-profile**',r=>r.fulfill({json:{ok:true,data:{date:day,runningEconomy:{date:day,score:224,history:dates.map((date,i)=>({date,score:scores[i]}))}}}}));
  const card=page.locator('#running-economy-root'), graph=card.getByRole('slider',{name:'Odaberi zapis na grafu'}),
    aside=card.locator('aside'),sample=aside.locator('.sample strong'),simulation=aside.getByRole('slider'),reset=aside.getByRole('button',{name:'Vrati',exact:true}),
    headline=card.locator('.headline'),at=headline.locator('time'),help=aside.locator('details');
  async function tabTo(loc:Locator){
    for(let i=0;i<190;i++){const move=await loc.evaluate(e=>{const a=document.activeElement;return a===e?'here':a&&a!==document.body&&(e.compareDocumentPosition(a)&Node.DOCUMENT_POSITION_FOLLOWING)?'back':'forward';});if(move==='here')return;await page.keyboard.press(move==='back'?'Shift+Tab':'Tab');}
    throw Error('Could not reach control with native Tab');
  }
  async function gap(side:'Home'|'End'){
    await tabTo(graph);await page.keyboard.press(side);await expect(at).toHaveAttribute('datetime',side==='Home'?dates[0]:day);
    for(let n=0;n<(side==='Home'?2:4);n++)await page.keyboard.press(side==='Home'?'Shift+ArrowRight':'Shift+ArrowLeft');
    await expect(at).toHaveAttribute('datetime','2026-07-22');await expect(headline).toContainText('Bez Garminove procjene');await expect(headline.locator('.measure')).toHaveCount(0);
  }
  await page.goto('/#running-economy');await expect(headline.locator('.measure strong')).toHaveText('224');await expect(sample).toHaveText('224');
  await tabTo(help.locator('summary'));await page.keyboard.press('Enter');await expect(help.locator('p')).toBeVisible();
  expect(await help.locator('p').innerText()).toMatch(/Kad nema procjene,[^.]*205 ml O\u2082\/kg\/km\./u);
  const seen:string[]=[];
  for(const side of ['Home','End'] as const){await gap(side);await expect(reset).toBeDisabled();seen.push(await sample.innerText());}
  await info.attach('both-approaches',{body:JSON.stringify(seen),contentType:'application/json'});
  expect(seen).toEqual(['205','205']);
  await tabTo(simulation);await page.keyboard.press('ArrowRight');await expect(sample).toHaveText('206');
  await tabTo(graph);await page.keyboard.press('End');await expect(at).toHaveAttribute('datetime',day);await expect(sample).toHaveText('206');
  await tabTo(reset);await page.keyboard.press('Enter');await expect(sample).toHaveText('224');
  await gap('Home');await expect(sample).toHaveText('205');await tabTo(simulation);await page.keyboard.press('ArrowRight');await expect(sample).toHaveText('206');
  await tabTo(reset);await page.keyboard.press('Enter');await expect(sample).toHaveText('205');await expect(reset).toBeDisabled();await expect(page.locator('#date')).toHaveValue(day);expect(writes).toEqual([]);
});