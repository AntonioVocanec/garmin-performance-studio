import {test,expect, removeTestReport} from './laboratorij-fixture';import {mockDashboardApi} from './fixtures';import {writeFileSync,mkdirSync} from 'node:fs';import {join} from 'node:path';
for(const w of [390,1366])for(const mode of ['equivalent','still-visible','cancel-control','exclude-clear','match-clear']){
 test('Lab retains still-matching correction during an archive search: '+mode+' '+w,async({page,request,baseURL},info)=>{
  const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires synthetic isolated localhost QA');
  const endpoint='/api/lab-reports';const writes:any[]=[],ids:string[]=[],events:any[]=[];
  const loc=()=>page.locator('.blood-report[data-report-id="'+ids[0]+'"]');const row=()=>loc().locator('.saved-blood-result[data-result-index="0"]');const f=()=>row().locator('[data-saved-blood-field="valueText"]');
  const get=async()=>{const q=(await(await request.get(endpoint)).json()).reports.find((a:any)=>a.id===ids[0]);return q?.analysis.results.map((a:any)=>[a.testName,a.valueText,a.rowRevision??0,a.userVerified])};
  try{
   for(const names of [['Alpha','Zulu'],['Echo']]){
    const s=await request.post(endpoint,{data:{reportDate:'2024-02-29',laboratory:'QA lab system',overview:'QA',results:names.map(testName=>({testName,category:'QA',valueText:'0',numericValue:0,unit:'qaU',interpretation:'Fixture',confidence:'high',needsReview:true})),documents:[],explicitAlerts:[],questionsForClinician:[],limitations:'QA'}});expect(s.ok()).toBe(true);ids.push((await s.json()).report.id)
   }
   await page.setViewportSize({width:w,height:820});await page.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());await mockDashboardApi(page);
   await page.route('**/api/lab-reports**',async r=>{const s=await r.fetch();if(r.request().method()!=='GET')writes.push([r.request().method(),s.status()]);return r.fulfill({response:s})});
   await page.addInitScript(()=>{(window as any).__r18gest=[];for(const t of ['keydown','input','click'])window.addEventListener(t,(e:any)=>{(window as any).__r18gest.push([t,e.isTrusted,e.key,e.target?.id,e.target?.dataset?.savedBloodField])},true)});
   await page.goto('/#blood-labs');if(mode==='match-clear'){const start=page.locator('#blood-lab-search');await expect(start).toBeVisible();await page.mouse.move(Math.min(180,w/2),410);
    for(let i=0;i<32;i++){const m=await start.evaluate(e=>{const b=e.getBoundingClientRect(),x=Math.round(b.left+b.width/2),y=Math.round(b.top+b.height/2);return {x,y,hit:y>75&&y<innerHeight-65&&e.contains(document.elementFromPoint(x,y))}});if(m.hit){await page.mouse.click(m.x,m.y);break}await page.mouse.wheel(0,Math.max(-450,Math.min(450,m.y-365)));await page.waitForTimeout(80)}
    await expect(start).toBeFocused();await page.keyboard.type('Alpha');await expect(start).toHaveValue('Alpha');await expect(loc().locator('.saved-blood-result')).toHaveCount(1)} const sum=loc().locator('>summary');await sum.focus();await page.keyboard.press('Enter');await expect(loc()).toHaveAttribute('open','');
   const edit=row().locator('[data-edit-blood-result]');await edit.focus();await page.keyboard.press('Enter');await f().focus();await page.keyboard.press('Control+a');await page.keyboard.type('12,7');
   await expect(f()).toHaveValue('12,7');expect(await get()).toEqual([['Alpha','0',0,false],['Zulu','0',0,false]]);events.push({phase:'before search',draft:await f().inputValue(),open:await f().isVisible(),sqlViaNative:await get()});
   if(mode==='cancel-control'){const c=row().locator('[data-cancel-blood-edit]');await c.focus();await page.keyboard.press('Enter');await expect(f()).toBeHidden();await expect(f()).toHaveValue('0')}
   const q=page.locator('#blood-lab-search');await q.focus();
   if(mode==='match-clear'){await page.keyboard.press('Control+a');await page.keyboard.press('Backspace');await expect(q).toHaveValue('')}
   else{const query=mode==='equivalent'?' ':mode==='exclude-clear'?'Echo':'Alpha';await page.keyboard.type(query);await expect(q).toHaveValue(query)}
   if(mode==='exclude-clear'){await expect(row()).toHaveCount(0);events.push({phase:'excluded',rowCount:await row().count(),stored:await get()});await page.keyboard.press('Control+a');await page.keyboard.press('Backspace');await expect(q).toHaveValue('');await expect(row()).toHaveCount(1);await expect(f()).toBeHidden();await expect(f()).toHaveValue('0')}
   else {await expect(row().locator('.blood-result-top strong')).toHaveText('Alpha');await expect(loc()).toHaveAttribute('open','')}
   const after={draft:await f().count()?await f().inputValue():null,open:await f().isVisible(),shown:await page.locator('#blood-lab-filter-count').textContent(),rowCount:await row().count(),stored:await get(),writes:[...writes]};events.push({phase:'after search',...after});
   expect(after.writes).toEqual([]);expect(after.stored).toEqual([['Alpha','0',0,false],['Zulu','0',0,false]]);
   if(mode==='equivalent'||mode==='still-visible'||mode==='match-clear'){expect(after).toMatchObject({draft:'12,7',open:true,rowCount:1})}
  }finally{events.push({gestures:await page.evaluate(()=>(window as any).__r18gest).catch(()=>[])});mkdirSync(info.outputDir,{recursive:true});writeFileSync(join(info.outputDir,'search.json'),JSON.stringify(events,null,2),{flag:'wx'});for(const id of ids)await removeTestReport(request,endpoint+'/'+id)}
 })
}

