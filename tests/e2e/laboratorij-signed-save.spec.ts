import {test,expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';

for (const width of [390,1366]) {
 test('Lab signed decimal: actual signs, explicit unknown and mismatch '+width, async({page})=>{
  const labels:[string,string,number|null,string][]=[
    ['positive','+2,5',2.5,'mmol/L'],['printed minus','\u22121,5',-1.5,'mmol/L'],['signed zero','+0',0,'mmol/L'],
    ['ASCII minus','-0,5',-0.5,'mmol/L'],['unknown','+0',null,'mmol/L'],['bound','<+2',2,'mmol/L'],
    ['doubled','++2',2,'mmol/L'],['tolerance','±2',2,'mmol/L'],['mismatch','+2,5',5.2,'mmol/L'],
    ['broken sign','+ 2',2,'mmol/L'],['unit change','+2',2,'mU/L'],
  ];
  const reports=[false,true].map((second,i)=>({id:String(i+1).repeat(32),createdAt:'2026-03-30T12:00:00Z',analysis:{
    reportDate:i?'2026-03-30':'2026-03-28',laboratory:'QA lab',overview:'Synthetic',documents:[],questionsForClinician:[],explicitAlerts:[],limitations:'Synthetic only.',
    results:labels.map(([testName,t,n,unit])=>({testName,category:'QA',valueText:second?'3':t,numericValue:second?3:n,
      unit:second&&testName==='unit change'?'MU/L':unit,interpretation:'QA only.',confidence:'high',needsReview:false}))}}));
  await page.setViewportSize({width,height:844});await mockDashboardApi(page);await page.route('**/api/lab-reports',r=>r.fulfill({json:{ok:true,reports,aiConfigured:false}}));
  await page.goto('/#blood-labs');const grp=page.locator('.blood-history-comparison');await page.locator('#blood-lab-comparisons >summary').click();await expect(grp).toHaveCount(4);
  expect((await grp.locator('summary strong').allTextContents()).sort()).toEqual(['ASCII minus','positive','printed minus','signed zero'].map(name=>name+' · QA lab'));
  const positive=grp.filter({has:page.locator('summary strong',{hasText:/^positive · QA lab$/})});await positive.locator('summary').click();
  await expect(positive).toContainText('+2,5 mmol/L');await expect(positive).toContainText('3 mmol/L');
 });
 for(const failure of [false,true]) test('Lab review controls: pending save, predelivery cancel and explicit retry '+width+' '+failure,async({page,request,baseURL})=>{
  const url=new URL(String(baseURL));if(url.hostname!=='127.0.0.1'||!(url.port==='8878'||(Number(url.port)>=18101&&Number(url.port)<=18236)))throw Error('Requires isolated localhost QA');
  const label='QA pending '+width+' '+failure;let posts=0,analyses=0;let mark!:()=>void,release!:()=>void;const pending=new Promise<void>(r=>mark=r),proceed=new Promise<void>(r=>release=r);
  const title='QA native archive',date='2026-03-30',payload={reportDate:date,laboratory:title,documents:[{documentNumber:1,reportDate:date,laboratory:title,note:'Synthetic only.'}],overview:'QA',results:[{testName:label,category:'QA',valueText:'+2,5',numericValue:2.5,unit:'mmol/L',referenceRange:'',labFlag:null,confidence:'high',needsReview:false,interpretation:'QA only.',pageNumber:1,sourceDocument:1,reportDate:date,laboratory:title}],explicitAlerts:[],questionsForClinician:[],limitations:'QA only.'};
  const owned=async()=>{const r=await request.get('/api/lab-reports');expect(r.ok()).toBe(true);return (await r.json()).reports.filter((x:{analysis:{results:{testName:string}[]}})=>x.analysis.results.some(v=>v.testName===label));};
  expect(await owned()).toEqual([]);try{
   await page.setViewportSize({width,height:844});await mockDashboardApi(page);
   await page.route('**/api/lab-reports**',async r=>{
    const rq=r.request(),u=new URL(rq.url());
    if(u.pathname.endsWith('/analyze')){expect(rq.headers()['x-health-analysis-consent']).toBe('true');analyses++;return r.fulfill({json:{ok:true,analysis:payload,model:'synthetic'}});}
    if(rq.method()==='POST'){posts++;if(posts===1){mark();await proceed;if(failure)return r.fulfill({status:503,json:{detail:'QA odbijeno prije spremanja'}});}const resp=await r.fetch();return r.fulfill({response:resp});}
    const resp=await r.fetch();if(rq.method()==='GET'){const d=await resp.json();d.aiConfigured=true;return r.fulfill({response:resp,json:d});}return r.fulfill({response:resp});
   });
   const firstRead=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/lab-reports'&&r.request().method()==='GET');await page.goto('/#blood-labs');await firstRead;await page.locator('#blood-lab-file').setInputFiles({name:'qa.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic placeholder')});
   const analyze=page.locator('#blood-lab-analyze'),discard=page.locator('#blood-lab-discard'),save=page.locator('#blood-lab-save'),value=page.locator('[data-blood-field="valueText"]'),notice=page.locator('#blood-lab-status');
   await expect(page.locator('.blood-lab-file-row')).toHaveCount(1);await expect(analyze).toBeDisabled();await page.locator('#blood-lab-consent').check();await analyze.click();await discard.click();await expect(page.locator('#blood-lab-review')).toBeHidden();expect(posts).toBe(0);expect(await owned()).toEqual([]);
   await analyze.click();await value.fill('+3,5');await save.click();await pending;
   try{await expect(save).toBeDisabled();await expect(discard).toBeDisabled();await expect(value).toBeDisabled();await expect(notice).toContainText('Spremam analizu');expect(await owned()).toEqual([]);}
   finally{release();}
   if(failure){await expect(save).toBeEnabled();await expect(discard).toBeEnabled();await expect(value).toBeEditable();await expect(value).toHaveValue('+3,5');await expect(notice).toHaveClass(/error/);expect(posts).toBe(1);expect(await owned()).toEqual([]);await save.click();}
   await expect(page.locator('#blood-lab-review')).toBeHidden();await expect(notice).toHaveText('Analiza je spremljena bez izvornih PDF-ova.');expect(analyses).toBe(2);expect(posts).toBe(failure?2:1);
   const saved=await owned();expect(saved).toHaveLength(1);expect(saved[0].analysis.results[0]).toMatchObject({valueText:'+3,5',numericValue:3.5});
  }finally{release();for(const r of await owned())expect((await removeTestReport(request,'/api/lab-reports/'+r.id)).ok()).toBe(true);}
 });
}

