import {test,expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
const day='2025-03-23';
for(const width of [1366,390])for(const method of ['tab','wheel'])for(const k of ['[data-health=hrv]'])test('Overview visible press during deferred dashboard reply '+width+' '+method+' '+k,async ({baseURL,page})=>{
  let release!:()=>void;
  const wait=new Promise<void>(r=>release=r);
  let outstanding=false;
  await page.setViewportSize({width,height:844});
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
  await page.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
  await mockDashboardApi(page,{expandedOverview:true});
  await page.route('**/api/dashboard**',async r=>{
    const params=new URL(r.request().url()).searchParams;
    const final=params.has('continuation');
    if(final){outstanding=true;await wait}
    return r.fulfill({json:{...dashboardPayload(day),continuation:final?null:'a'.repeat(32)}});
  });
  await page.addInitScript(()=>{
    (window as any).qaUpdates=0;
    window.addEventListener('dashboard:content-updated',()=>{(window as any).qaUpdates++});
  });
  const button=page.locator(k).first();
  const position=()=>button.evaluate(el=>{const b=el.getBoundingClientRect(),x=Math.round(b.x+b.width/2),y=Math.round(b.y+b.height/2);return {x,y,hit:el.contains(document.elementFromPoint(x,y)),top:document.getElementById('app-content')?.scrollTop}});
  const frames=()=>page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))));
  try{
    await page.goto('/#overview-today');
    await expect.poll(()=>outstanding).toBe(true);
    await expect(button).toBeVisible();
    if(method==='tab'){
      for(let i=0;i<70;i++){
        if(await button.evaluate(el=>el===document.activeElement))break;
        await page.keyboard.press('Tab');
      }
      await expect(button).toBeFocused({timeout:1800});
    }else{
      await page.mouse.move(width/2,450);
      for(let i=0;i<4;i++){const pos=await position();if(pos.hit)break;await page.mouse.wheel(0,pos.y-420);await frames()}
    }
    await frames();
    const before=await position();

    expect(before.hit).toBe(true);
    await page.mouse.move(before.x,before.y);await page.mouse.down();release();
    await page.waitForFunction(()=> (window as any).qaUpdates>=2,undefined,{timeout:8500});
    await frames();
    const after=await position();
    await page.mouse.up();
    expect(after.hit).toBe(true);
    await expect(page.locator('dialog:modal')).toHaveCount(1,{timeout:2400});
  }finally{release()}
});
