import {test,expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';

// No production reads or writes: native SQLite in an isolated synthetic QA server only.
for(const width of [390,1366]) test('Lab grouped readings: preserve raw, require real groups, include only like-for-like history '+width,async({page,request,baseURL})=>{
 const u=new URL(String(baseURL));
 if(u.hostname!=='127.0.0.1'||!(u.port==='8878'||(Number(u.port)>=18101&&Number(u.port)<=18236)))throw Error('Requires isolated localhost QA');
 const cases:[string,number|null][]=[
  ['4 6',null],['03 21',null],['1 23,4',null],['1\t234',null],['1 234.56,7',null],['1.23.456,7',null],['1,23,456.78',null],['1.23.456',null],['+ 1',null],['<0',null],['\u00b10',null],
  ['0,0',0],['+0,0',0],['\u22120,5',-0.5],['1 234,5',1234.5],['1\u00a0234.5',1234.5],['+1\u202f234,5',1234.5],['1.234.567,25',1234567.25],['1,234,567.25',1234567.25],['1,234,567',1234567],["-12'345.5",-12345.5],['0,125',0.125]
 ];
 const base='QA grouping '+width+' ';const names=cases.map((_,i)=>base+i);
 names.push(base+'source pair',base+'unknown');
 const mk=(d:string)=>({reportDate:d,laboratory:'QA lab',overview:'QA',documents:[{documentNumber:1,reportDate:d,laboratory:'QA lab'}],results:names.map(testName=>({testName,category:'QA',valueText:'7',numericValue:7 as number|null,unit:'u',sourceDocument:1,pageNumber:1,reportDate:d,laboratory:'QA lab',confidence:'high',needsReview:false,interpretation:'QA only'})),questionsForClinician:[],explicitAlerts:[],limitations:'QA only'});
 const ids:string[]=[]; await page.setViewportSize({width,height:844});await mockDashboardApi(page);
 await page.route('**/api/lab-reports**',async r=>{
  const q=r.request(),path=new URL(q.url()).pathname;if(path.endsWith('/analyze')){
   expect(q.headers()['x-health-analysis-consent']).toBe('true');const data=mk('2026-03-26');
   Object.assign(data.results[cases.length],{valueText:'4 6',numericValue:46});Object.assign(data.results[cases.length+1],{valueText:'0',numericValue:null});
   return r.fulfill({json:{ok:true,analysis:data,model:'synthetic'}});
  }
  const resp=await r.fetch();if(q.method()==='GET'){const d=await resp.json();return r.fulfill({response:resp,json:{...d,aiConfigured:true}});}
  if(q.method()==='POST'&&resp.ok())ids.push((await resp.json()).report.id);return r.fulfill({response:resp});
 });
 const write=async(data:ReturnType<typeof mk>)=>{const res=await request.post('/api/lab-reports',{data});expect(res.ok()).toBe(true);const id=(await res.json()).report.id;ids.push(id);return id;};
 try{
  // Existing older record intentionally retains the historically incorrect 46; never migrate it here.
  const baseline=mk('2026-03-21');Object.assign(baseline.results[0],{valueText:'4 6',numericValue:46}); const old=await write(baseline);
  const firstRead=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/lab-reports'&&r.request().method()==='GET');await page.goto('/#blood-labs');await firstRead;const file=page.locator('#blood-lab-file'),go=page.locator('#blood-lab-analyze');
  await file.setInputFiles({name:'qa-groups.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic')});await expect(page.locator('.blood-lab-file-row')).toHaveCount(1);await page.locator('#blood-lab-consent').check();await expect(go).toBeEnabled();await go.click();
  const inputs=page.locator('[data-blood-field="valueText"]');await expect(inputs).toHaveCount(names.length);
  for(let i=0;i<cases.length;i++)await inputs.nth(i).fill(cases[i][0]);
  await page.locator('#blood-lab-save').click();await expect(page.locator('#blood-lab-status')).toHaveText('Analiza je spremljena bez izvornih PDF-ova.');
  const get=async()=>(await(await request.get('/api/lab-reports')).json()).reports;
  const report=(await get()).find((v:any)=>v.id===ids[1]);expect(report).toBeTruthy();
  const actual=report.analysis.results;expect(actual.slice(0,cases.length).map((v:any)=>[v.valueText,v.numericValue])).toEqual(cases);
  for(let i=0;i<cases.length;i++)if(cases[i][1]===null)expect(actual[i].needsReview).toBe(true);
  expect(actual[cases.length]).toMatchObject({valueText:'4 6',numericValue:null,needsReview:true});expect(actual[cases.length+1]).toMatchObject({valueText:'0',numericValue:null});
  const oldAfter=(await get()).find((v:any)=>v.id===old);expect(oldAfter.analysis.results[0]).toMatchObject({valueText:'4 6',numericValue:46});
  // A third, valid reading does not make the older ambiguous value a valid comparison.
  const later=mk('2026-03-28');await write(later);await page.reload();await expect(page.locator('.blood-report')).toHaveCount(3);
  await page.locator('#blood-lab-comparisons >summary').click();const groups=page.locator('.blood-history-comparison');
  const bad=groups.filter({has:page.locator('summary strong',{hasText:new RegExp('^'+names[0]+' · QA lab$')})});await expect(bad).toHaveCount(0);
  const grp=groups.filter({has:page.locator('summary strong',{hasText:new RegExp('^'+names[14]+' · QA lab$')})});await grp.locator('summary').click();await expect(grp).toContainText('1 234,5 u');
  const earlier=page.locator('.blood-report[data-report-id="'+old+'"]');await earlier.locator('> summary').click();const row=earlier.locator('.saved-blood-result').first();await row.locator('[data-edit-blood-result]').click();await row.locator('[data-saved-blood-field="valueText"]').fill('4 7');await row.getByRole('button',{name:'Spremi ispravak'}).click();await expect(page.locator('#blood-lab-status')).toContainText('Ispravak je spremljen');const updated=(await get()).find((v:any)=>v.id===old).analysis.results[0];expect(updated).toMatchObject({valueText:'4 7',numericValue:null});
 }finally{for(const id of ids){expect((await removeTestReport(request,'/api/lab-reports/'+id)).ok()).toBe(true)}}
});
