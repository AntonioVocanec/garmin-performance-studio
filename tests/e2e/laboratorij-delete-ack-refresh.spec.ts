import {test,expect, removeTestReport} from './laboratorij-fixture';import {mockDashboardApi} from './fixtures';
for(const w of [390,1366])for(const failedRead of [true,false])test('Acknowledged delete truth before first read-only retry '+w+' failedRead='+failedRead,async({page,request,baseURL},info)=>{
 const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires isolated localhost QA');
 const ep='/api/lab-reports',traffic:any[]=[],trace:any[]=[],moves:any[]=[],mk=(x:string)=>({overview:'Synthetic QA',documents:[],reportDate:'2024-02-29',laboratory:'QA Delete',results:[{testName:'Synthetic '+x,category:'QA',valueText:'0',numericValue:0,unit:'qaU',interpretation:'QA only',confidence:'high',needsReview:true}],explicitAlerts:[],questionsForClinician:[],limitations:'QA only'});const ids:string[]=[];let deleted=false,failed=false;
 const act=async(l:any)=>{await expect(l).toBeVisible(); const pos=await l.evaluate((e:any)=>{const a=e.getBoundingClientRect();return [a.y,a.bottom]});await page.mouse.move(110,380);for(let n=0;n<65;n++){const q=await l.evaluate((e:any)=>{const b=e.getBoundingClientRect(),x=Math.round(b.x+b.width/2),y=Math.round(b.y+b.height/2);return {x,y,hit:y>78&&y<innerHeight-62&&e.contains(document.elementFromPoint(x,y))}});if(q.hit){await page.mouse.move(q.x,q.y);await page.mouse.down();await page.waitForTimeout(70);await page.mouse.up();moves.push({pos,action:q,n});return}await page.mouse.wheel(0,Math.max(-450,Math.min(450,q.y-375)));await page.waitForTimeout(80)}throw Error('no real hit')};
 const archive=async()=>{const res=await request.get(ep);expect(res.ok()).toBe(true);return (await res.json()).reports.map((item:{id:string})=>item.id)};
 try{
 for(const x of ['keeper','target']){const res=await request.post(ep,{data:mk(x)});expect(res.ok()).toBe(true);ids.push((await res.json()).report.id)}
 const [other,id]=ids;const card=(i:string)=>page.locator('.blood-report[data-report-id="'+i+'"]');const target=card(id),keep=card(other),del=target.locator('[data-delete-blood-report]'),edit=target.locator('[data-edit-blood-result]'),retry=page.locator('#blood-lab-retry');
 await page.setViewportSize({width:w,height:840});await page.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());await mockDashboardApi(page);
 await page.route('**/api/lab-reports**',async r=>{const m=r.request().method();if(m==='GET'&&failedRead&&deleted&&!failed){failed=true;traffic.push([m,503]);return r.fulfill({status:503,json:{ok:false,error:'Synthetic unavailable'}})}
 const res=await r.fetch();traffic.push([m,res.status()]);if(m==='DELETE'&&res.ok())deleted=true;return r.fulfill({response:res})});
 await page.goto('/#blood-labs');await act(target.locator('>summary'));await act(del);
 if(failedRead)await expect(retry).toBeVisible();else await expect(target).toHaveCount(0);
 const old=await target.count(),st={old,editVisible:old?await edit.isVisible():false,editEnabled:old?await edit.isEnabled():false,deleteText:old?await del.innerText():null,availability:await page.locator('#blood-lab-availability').innerText(),notice:await page.locator('#blood-lab-status').innerText(),beforeRetry:structuredClone(traffic),archiveIds:await archive(),utc:new Date().toISOString()};trace.push(st);
 expect(st.archiveIds).not.toContain(id);expect(st.archiveIds).toContain(other);
 if(failedRead){await act(retry);await expect(retry).toBeHidden();await expect(target).toHaveCount(0)}await expect(keep).toBeVisible();
 expect(traffic).toEqual(failedRead?[['GET',200],['DELETE',200],['GET',503],['GET',200]]:[['GET',200],['DELETE',200],['GET',200]]);
 expect(st.editVisible&&st.editEnabled,'Acknowledged deleted report cannot remain openly editable while waiting for archive retry').toBe(false)
 }finally{await info.attach('first witnessed local archive operation',{body:JSON.stringify({traffic,trace,moves}),contentType:'application/json'});for(const id of ids)await removeTestReport(request,ep+'/'+id)}
});
