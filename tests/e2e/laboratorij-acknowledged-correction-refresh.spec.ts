import {test,expect, removeTestReport} from './laboratorij-fixture';import {mockDashboardApi} from './fixtures';
for(const w of [390,1366])for(const mode of ['uninterrupted','retry','retry-with-new-edit'] as const)
test('R21 own acknowledged correction status after '+mode+' '+w,async({page,request,baseURL},info)=>{
 const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires isolated localhost QA');const input=w===390?'wheel':'keyboard', ep='/api/lab-reports',traffic:any[]=[],trace:any[]=[],ids:string[]=[];
 const moves:any[]=[];
 const key=async(p:any,l:any,type=false)=>{
  await p.bringToFront();await expect(l).toBeVisible();
  if(input==='keyboard'){
   // Retry and the earlier row precede the active editor. Use the same
   // reverse route as a keyboard user, without relying on browser chrome wrapping.
   const reverse=await l.evaluate((e:Element)=>e.id==='blood-lab-retry'||Boolean(
     document.activeElement && (document.activeElement.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_PRECEDING)));
   let n=0;for(;n<220 && !(await l.evaluate((e:any)=>e===document.activeElement));n++)await p.keyboard.press(reverse?'Shift+Tab':'Tab');
   await expect(l).toBeFocused();moves.push([p===page?'own':'peer','keyboard',n]);if(!type)await p.keyboard.press('Enter');return;
  }
  await p.mouse.move(Math.min(170,p.viewportSize().width/2),410);
  for(let n=0;n<45;n++){const h=await l.evaluate((e:any)=>{const b=e.getBoundingClientRect(),x=Math.round(b.left+b.width/2),y=Math.round(b.top+b.height/2);return {x,y,hit:y>78&&y<innerHeight-62&&e.contains(document.elementFromPoint(x,y))}});
   if(h.hit){await p.mouse.move(h.x,h.y);expect(await l.evaluate((e:any,h:any)=>e.contains(document.elementFromPoint(h.x,h.y)),h)).toBe(true);await p.mouse.down();await p.waitForTimeout(76);await p.mouse.up();moves.push([p===page?'own':'peer','wheel-hit',n,h]);return;}
   await p.mouse.wheel(0,Math.max(-450,Math.min(450,h.y-374)));await p.waitForTimeout(85);
  }throw Error('Native wheel failed to reveal first hittable center')
 };
 const change=async(p:any,l:any,v:string)=>{await key(p,l,true);await expect(l).toBeFocused();await p.keyboard.press('Control+a');await p.keyboard.type(v);await expect(l).toHaveValue(v)};

 try{
 const results=['Synthetic Alpha','Synthetic Beta'].map(testName=>({testName,category:'Group QA',valueText:'0',numericValue:0,unit:'qaU',interpretation:'QA only',confidence:'high',needsReview:true}));
 const a=await request.post(ep,{data:{results,laboratory:'Synthetic lab',reportDate:'2024-02-29',overview:'Synthetic',documents:[],explicitAlerts:[],questionsForClinician:[],limitations:'Synthetic'}});expect(a.ok()).toBe(true);ids.push((await a.json()).report.id);
 const c=page.locator('.blood-report[data-report-id="'+ids[0]+'"]'),row=(i:number)=>c.locator('.saved-blood-result[data-result-index="'+i+'"]'),edit=(i:number)=>row(i).locator('[data-edit-blood-result]'),f=(i:number)=>row(i).locator('[data-saved-blood-field="valueText"]'),notice=page.locator('#blood-lab-status'),retry=page.locator('#blood-lab-retry');
 let acknowledged=false,failed=false;await page.setViewportSize({width:w,height:840});await page.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());await mockDashboardApi(page);
 await page.route('**/api/lab-reports**',async r=>{const m=r.request().method();if(m==='GET'&&acknowledged&&!failed&&mode!=='uninterrupted'){failed=true;traffic.push([m,503]);return r.fulfill({status:503,json:{ok:false,error:'Synthetic unavailable'}})}
 const a=await r.fetch();traffic.push([m,a.status()]);if(m==='PUT'&&a.ok())acknowledged=true;return r.fulfill({response:a})});
 await page.goto('/#blood-labs');await key(page,c.locator('>summary'));await key(page,edit(1));await change(page,f(1),'23');await key(page,edit(0));await change(page,f(0),'11');await key(page,row(0).locator('button[type=submit]'));
 await expect(notice).toContainText('Ispravak je spremljen');const db=async()=>(await(await request.get(ep)).json()).reports.find((r:any)=>r.id===ids[0]).analysis.results;
 if(mode!=='uninterrupted'){
  await expect(retry).toBeVisible();const ownDuring=await f(0).isVisible(),enabled=await f(0).isEnabled();trace.push({during:{notice:await notice.innerText(),ownDuring,enabled,values:(await db()).map((x:any)=>[x.valueText,x.rowRevision??0])}});
  if(mode==='retry-with-new-edit'){if(!ownDuring)await key(page,edit(0));await change(page,f(0),'12')}await key(page,retry);await expect(retry).toBeHidden();
 }
 await expect(row(0).locator('.blood-result-value b')).toContainText('11');await expect(f(1)).toBeVisible();await expect(f(1)).toHaveValue('23');
 const actual=await db(),rest=(await(await request.get(ep)).json()).reports.find((r:any)=>r.id===ids[0]).analysis.results;expect(rest).toEqual(actual);expect(rest.map((z:any)=>[z.valueText,z.rowRevision??0,z.userVerified])).toEqual([['11',1,false],['0',0,false]]);
 expect(traffic.filter(q=>q[0]!=='GET')).toEqual([['PUT',200]]);const result={notice:await notice.innerText(),classes:await notice.getAttribute('class'),sibling:await f(1).inputValue(),stored:actual,traffic};trace.push({after:result});
 if(mode==='retry-with-new-edit'){await expect(f(0)).toBeVisible();await expect(f(0)).toHaveValue('12')}expect(result.notice,'Own acknowledged correction is not a lost draft').not.toMatch(/nespremljen|nije spremljen/i)
 }finally{await info.attach('first fresh owner control',{body:JSON.stringify({traffic,trace,moves}),contentType:'application/json'});for(const id of ids)await removeTestReport(request,ep+'/'+id)}
});
