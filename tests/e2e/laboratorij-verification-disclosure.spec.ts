import {test,expect, removeTestReport} from './laboratorij-fixture';import {mockDashboardApi} from './fixtures';
for(const w of [390,1366])for(const mode of ['confirm-no-fault','confirm-503-retry','confirm-503-repeat','second-category-save','second-category-cancel','first-edit-second-closed','second-save-first-closed'] as const)
test('Lab verification ACK and category intent '+mode+' '+w,async({page,request,baseURL},info)=>{
 const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires isolated localhost QA');const input='wheel', ep='/api/lab-reports',traffic:any[]=[],trace:any[]=[],ids:string[]=[];
 const moves:any[]=[];
 const key=async(p:any,l:any,type=false)=>{
  await p.bringToFront();await expect(l).toBeVisible();
  const first=await l.evaluate((e:any)=>{const b=e.getBoundingClientRect(),a=document.activeElement;return {target:e.outerHTML.slice(0,125),rect:[b.top,b.bottom],centerIsTarget:e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)),active:a?.tagName,activeID:a?.id,scroll:document.querySelector('#app-content')?.scrollTop}});moves.push({before:first,input});  await p.mouse.move(Math.min(170,p.viewportSize().width/2),410);
  for(let n=0;n<45;n++){const h=await l.evaluate((e:any)=>{const b=e.getBoundingClientRect(),x=Math.round(b.left+b.width/2),y=Math.round(b.top+b.height/2);return {x,y,hit:y>78&&y<innerHeight-62&&e.contains(document.elementFromPoint(x,y))}});
   if(h.hit){await p.mouse.move(h.x,h.y);expect(await l.evaluate((e:any,h:any)=>e.contains(document.elementFromPoint(h.x,h.y)),h)).toBe(true);await p.mouse.down();await p.waitForTimeout(76);await p.mouse.up();moves.push([p===page?'own':'peer','wheel-hit',n,h]);return;}
   await p.mouse.wheel(0,Math.max(-450,Math.min(450,h.y-374)));await p.waitForTimeout(85);
  }throw Error('Native wheel failed to reveal first hittable center')
 };
 const change=async(p:any,l:any,v:string)=>{await key(p,l,true);await expect(l).toBeFocused();await p.keyboard.press('Control+a');await p.keyboard.type(v);await expect(l).toHaveValue(v)};

 try{
 const confirm=mode.startsWith('confirm'),ep='/api/lab-reports',results=['Alpha','Beta'].map((testName,i)=>({testName,category:confirm?'QA':i?'Second category':'First category',valueText:'0',numericValue:0,unit:'qaU',interpretation:'QA only',confidence:'high',needsReview:true}));
 const a=await request.post(ep,{data:{results,laboratory:'Synthetic Iris',reportDate:'2024-02-29',overview:'Synthetic',documents:[],explicitAlerts:[],questionsForClinician:[],limitations:'Synthetic'}});expect(a.ok()).toBe(true);ids.push((await a.json()).report.id);
 const c=page.locator('.blood-report[data-report-id="'+ids[0]+'"]'),row=(i:number)=>c.locator('.saved-blood-result[data-result-index="'+i+'"]'),group=c.locator('.blood-result-group').nth(1),notice=page.locator('#blood-lab-status'),button=row(0).locator('[data-confirm-blood-result]'),retry=page.locator('#blood-lab-retry');
 let acknowledged=false,failed=false;await page.setViewportSize({width:w,height:840});await page.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());await mockDashboardApi(page);
 await page.route('**/api/lab-reports**',async r=>{const m=r.request().method();if(m==='GET'&&acknowledged&&!failed&&mode.includes('503')){failed=true;traffic.push([m,503]);return r.fulfill({status:503,json:{ok:false,error:'Synthetic unavailable'}})}
 const a=await r.fetch();traffic.push([m,a.status()]);if(m==='PUT'&&a.ok())acknowledged=true;return r.fulfill({response:a})});
 const saved=async()=>{const out=await request.get(ep);expect(out.ok()).toBe(true);const report=(await out.json()).reports.find((v:any)=>v.id===ids[0]);expect(report).toBeTruthy();return report.analysis.results.map((v:any)=>[v.valueText,v.rowRevision??0,v.userVerified??false])};
 await page.goto('/#blood-labs');await key(page,c.locator('>summary'));
 if(confirm){
  await key(page,button); await expect(notice).toContainText('Usporedba s izvornikom spremljena');
  if(mode.includes('503'))await expect(retry).toBeVisible();else await expect(retry).toBeHidden();
  const state={notice:await notice.innerText(),visible:await button.isVisible(),enabled:await button.isVisible()?await button.isEnabled():false,shown:await row(0).locator('.blood-result-user-status').innerText(),available:await page.locator('#blood-lab-availability').innerText(),sql:await saved()};trace.push({afterAck:state});
  expect(state.sql).toEqual([['0',1,true],['0',0,false]]);
  if(mode==='confirm-503-repeat'&&state.visible&&state.enabled){await key(page,button);await expect.poll(()=>traffic.filter(x=>x[0]==='PUT').length).toBe(2);await expect(notice).toContainText('nije spremljeno');trace.push({second:await notice.innerText(),sql:await saved()});}
  else if(mode.includes('503')){await key(page,retry);await expect(retry).toBeHidden();expect(traffic.filter(x=>x[0]!=='GET')).toEqual([['PUT',200]]); }
  await expect(row(0).locator('.blood-result-user-status')).toContainText('s originalom');
  expect(state.shown,'Acknowledged confirmation is immediately visible').toContain('s originalom');expect(state.enabled).toBe(false);
 }else if(mode!=='second-category-save'){
  const firstGroup=c.locator('.blood-result-group').first(),firstMode=mode==='first-edit-second-closed',target=row(firstMode?0:1);
  expect(await group.evaluate((e:any)=>e.open)).toBe(false);expect(await firstGroup.evaluate((e:any)=>e.open)).toBe(true);
  if(!firstMode)await key(page,group.locator('>summary'));
  if(mode==='second-save-first-closed')await key(page,firstGroup.locator('>summary'));
  await key(page,target.locator('[data-edit-blood-result]'));await change(page,target.locator('[data-saved-blood-field="valueText"]'),'17');
  if(mode==='second-category-cancel')await key(page,target.locator('[data-cancel-blood-edit]'));
  else{await key(page,target.locator('button[type=submit]'));await expect(notice).toContainText('Ispravak je spremljen');await expect.poll(()=>traffic.filter(x=>x[0]==='GET').length).toBe(2);await expect(target.locator('.blood-result-value b')).toContainText('17')}
  const after={first:await firstGroup.evaluate((e:any)=>e.open),second:await group.evaluate((e:any)=>e.open),sql:await saved(),traffic};trace.push(after);
  expect(after.sql).toEqual(mode==='second-category-cancel'?[['0',0,false],['0',0,false]]:firstMode?[['17',1,false],['0',0,false]]:[['0',0,false],['17',1,false]]);
  expect([after.first,after.second]).toEqual([mode!=='second-save-first-closed',!firstMode]);
 }else{
  expect(await group.evaluate((e:any)=>e.open)).toBe(false);
  await key(page,group.locator('>summary'));await key(page,row(1).locator('[data-edit-blood-result]'));await change(page,row(1).locator('[data-saved-blood-field="valueText"]'),'17');expect(await group.evaluate((e:any)=>e.open)).toBe(true);await key(page,row(1).locator('button[type=submit]'));
  await expect(notice).toContainText('Ispravak je spremljen');await expect.poll(()=>traffic.filter(x=>x[0]==='GET').length).toBe(2);await expect.poll(saved).toEqual([['0',0,false],['17',1,false]]);
  await expect(row(1).locator('.blood-result-value b')).toContainText('17');expect(traffic).toEqual([['GET',200],['PUT',200],['GET',200]]);
  const now={open:await group.evaluate((e:any)=>e.open),visible:await row(1).locator('.blood-result-value b').isVisible(),reportOpen:await c.evaluate((e:any)=>e.open),sql:await saved(),notice:await notice.innerText()};trace.push({after:now});
  expect(now.open,'User-opened second category should not close and hide the row they just corrected').toBe(true);
 }
 }finally{await info.attach('first fresh iris ordinary witness',{body:JSON.stringify({traffic,trace,moves}),contentType:'application/json'});for(const id of ids)await removeTestReport(request,ep+'/'+id)}
});
