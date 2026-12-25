import {test,expect} from '@playwright/test';import {mockDashboardApi} from './fixtures';
test.use({hasTouch:true});
for(const logical of ['end','middle','manual-away','late-reflow'])test('Overview returns to its own reading position after rotating on Training: '+logical,async({page,browserName},info)=>{
  test.skip(browserName!=='chromium','CDP screen orientation exercise');const cdp=await page.context().newCDPSession(page);
  const orient=(w:number,h:number)=>cdp.send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:true,screenWidth:w,screenHeight:h,screenOrientation:{type:w<h?'portraitPrimary':'landscapePrimary',angle:w<h?0:90}});
  await orient(390,844);await mockDashboardApi(page);await page.goto('/?native-reading=1#overview-today');
  const dock=page.locator('.navigation-dock'),ov=dock.getByRole('tab',{name:'Pregled',exact:true}),perf=dock.getByRole('tab',{name:'Trening & Load',exact:true}),goal=dock.getByRole('link',{name:'Ciljevi',exact:true}),root=page.locator('#app-content');
  const read=()=>root.evaluate(r=>{const dock=document.querySelector('.navigation-dock')!.getBoundingClientRect();const last=Array.from(document.querySelectorAll('#dashboard-view-overview :is(button,h2,h3,p)')).filter(e=>e.textContent?.includes('ACWR')&&e.textContent.length<120).some(e=>{const b=e.getBoundingClientRect();return b.height>0&&b.top<dock.top&&b.bottom>r.getBoundingClientRect().top});return {body:window.scrollY,top:r.scrollTop,max:r.scrollHeight-r.clientHeight,gap:r.scrollHeight-r.clientHeight-r.scrollTop,w:innerWidth,h:innerHeight,angle:screen.orientation.angle,last}});
  // The Ciljevi jump is smooth. A one-pixel gap can precede the end of the animation.
  const atRest=await root.evaluateHandle(r=>{
    let done=false;
    function settled(){
      if(Math.abs(r.scrollHeight-r.clientHeight-r.scrollTop)>=1)return;
      done=true;r.removeEventListener('scrollend',settled);
    }
    r.addEventListener('scrollend',settled);
    return ()=>done;
  });
  await expect(ov).toHaveAttribute('aria-selected','true');await goal.tap();await expect(goal).toHaveAttribute('aria-current','location');
  await page.mouse.move(160,150);for(let n=0;n<40;n++){await page.mouse.wheel(0,550);await page.waitForTimeout(100);if((await read()).gap<2)break}
  await expect.poll(()=>atRest.evaluate(settled=>settled())).toBe(true);
  await atRest.dispose();
  await expect.poll(async()=>(await read()).gap).toBeLessThan(2);const end=await read();expect(end.last).toBe(true);expect(end.body).toBe(0);
  if(logical==='middle'){await page.mouse.wheel(0,-195);await expect.poll(async()=>(await read()).gap).toBeGreaterThan(100);await page.waitForTimeout(200)}
  const prior=await read();await perf.tap();await expect(perf).toHaveAttribute('aria-selected','true');await orient(844,390);await page.waitForTimeout(500);
  await ov.tap();await expect(ov).toHaveAttribute('aria-selected','true');await page.waitForTimeout(800);
  const returned=await read();expect(returned.body).toBe(0);expect(returned.angle).toBe(90);
  if(logical==='middle'){expect(Math.abs(returned.top-prior.top)).toBeLessThan(3);expect(returned.gap).toBeGreaterThan(100);return}
  await expect(goal).toHaveAttribute('aria-current','location');expect(returned.gap).toBeLessThan(2);expect(returned.last).toBe(true);
  if(logical==='manual-away'){await page.mouse.move(160,140);await page.mouse.wheel(0,-180);await expect.poll(async()=>(await read()).gap).toBeGreaterThan(100);await orient(800,365);await page.waitForTimeout(500);expect((await read()).gap).toBeGreaterThan(30)}
  if(logical==='late-reflow'){await orient(760,350);await expect.poll(async()=>(await read()).gap).toBeLessThan(2);await page.waitForTimeout(500);expect((await read()).last).toBe(true);expect((await read()).gap).toBeLessThan(2)}
});
