import {test,expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
for(const width of [390,1366])test('Visible focused Lab save during deferred dashboard reply '+width,async ({baseURL,page},info)=>{
  const url=new URL(String(baseURL)),port=Number(url.port);
  if(url.hostname!=='127.0.0.1'||!(port===8878||(port>=18101&&port<=18236)))throw Error('Requires isolated localhost QA');
  const log:any[]=[];
  let release!:()=>void;
  const wait=new Promise<void>(r=>release=r);
  let outstanding=false;
  await page.setViewportSize({width,height:844});
  await page.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
  const api=await mockDashboardApi(page);
  await page.route('**/api/dashboard**',async r=>{
    const params=new URL(r.request().url()).searchParams;
    const final=params.has('continuation');
    if(final){outstanding=true;await wait}
    return r.fulfill({json:{...dashboardPayload(params.get('date')!),continuation:final?null:'a'.repeat(32)}});
  });
  await page.addInitScript(()=>{
    const trace:any[]=[];(window as any).qaEvents=trace;
    for(const ev of ['pointerdown','pointerup','click','dashboard:content-updated'])window.addEventListener(ev,(e:any)=>trace.push({event:e.type,target:e.target.id||e.target.tagName,t:Math.round(performance.now()),top:document.getElementById('app-content')?.scrollTop}),true);
  });
  try{
    // Start the day read on its owning tab; a direct Lab entry intentionally skips it.
    await page.goto('/#overview-today');
    await expect.poll(()=>outstanding).toBe(true);
    await page.locator('#dashboard-tab-lab').click();
    await page.locator('#blood-lab-file').setInputFiles({name:'QA.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic')});
    await page.locator('#blood-lab-consent').check();
    await page.locator('#blood-lab-analyze').click();
    const save=page.locator('#blood-lab-save');
    await expect(save).toBeVisible();
    for(let i=0;i<55;i++){
      await page.keyboard.press('Tab');
      if(await save.evaluate(el=>el===document.activeElement))break;
    }
    await expect(save).toBeFocused();
    const position=()=>save.evaluate(el=>{const b=el.getBoundingClientRect(),x=Math.round(b.x+b.width/2),y=Math.round(b.y+b.height/2);return {x,y,hit:el.contains(document.elementFromPoint(x,y)),top:document.getElementById('app-content')?.scrollTop}});
    await expect.poll(async()=>(await position()).hit).toBe(true);
    const before=await position();log.push({before});
    expect(before.hit).toBe(true);
    await page.mouse.move(before.x,before.y);await page.mouse.down();release();
    await page.waitForFunction(()=> (window as any).qaEvents.filter((e:any)=>e.event==='dashboard:content-updated').length>=2);
    await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))));
    const after=await position();log.push({after,utc:new Date().toISOString()});
    await page.mouse.up();
    await expect.poll(()=>api.bloodLabWrites.length).toBe(1);
    await expect(save).toBeHidden();
  }finally{release();await info.attach('actual events and position',{body:JSON.stringify({log,events:await page.evaluate(()=>(window as any).qaEvents).catch(()=>[])}),contentType:'application/json'})}
});