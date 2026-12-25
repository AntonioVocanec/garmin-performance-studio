import {test,expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';
const ep='/api/lab-reports',day='2015-03-19',lab='QA izvor',nd='Datum nije naveden',nl='Laboratorij nije naveden';
type Source={documentNumber:number,reportDate:string|null,laboratory:string|null};
const doc=(i:number,d:string|null,l:string|null):Source=>({documentNumber:i,reportDate:d,laboratory:l});
const row=(i:number,d:string|null=null,l:string|null=null)=>({sourceDocument:i,reportDate:d,laboratory:l,testName:'QA mjera',category:'QA',valueText:'3',numericValue:3,unit:'u',interpretation:'QA',confidence:'high',needsReview:true});
for(const mode of ['single','partial','controls'] as const) test('Lab saved report header keeps explicit single-source metadata: '+mode,async({page,request,baseURL,hasTouch},info)=>{
  const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||n>=18101&&n<=18236))throw Error('Requires disposable local QA');
  const ids:string[]=[];
  async function save(docs:Source[],rows:ReturnType<typeof row>[],globalDay:string|null=null,globalLab:string|null=null){
    const res=await request.post(ep,{data:{reportDate:globalDay,laboratory:globalLab,documents:docs,results:rows,overview:'Synthetic QA',questionsForClinician:[],explicitAlerts:[],limitations:'QA'}});
    expect(res.status()).toBe(200);const id=(await res.json()).report.id;ids.push(id);return id;
  }
  try{
    if(mode==='single') await save([doc(1,day,lab)],[row(1)]);
    else if(mode==='partial'){await save([doc(1,day,null)],[row(1)]);await save([doc(1,null,lab)],[row(1)]);await save([doc(1,day,lab)],[row(1,day,'QA drugi')]);await save([doc(1,day,lab)],[row(1,'2026-04-04',lab)]);}
    else{
      await save([doc(1,null,null)],[row(1,'2026-04-04','QA samo redak')]);
      await save([doc(1,day,lab),doc(2,'2026-04-04','QA drugi')],[row(1),row(2)]);
      await save([doc(1,day,lab)],[row(1)],'2023-02-02','QA globalni');
      await save([doc(1,day,lab)],[row(1,'2026-04-04','QA drugi')]);
    }
    await mockDashboardApi(page);await page.route('**/api/lab-reports**',r=>r.continue());
    const ready=page.waitForResponse(r=>new URL(r.url()).pathname===ep&&r.request().method()==='GET');await page.goto('/#blood-labs');const json=await(await ready).json();expect(json.reports.length).toBe(ids.length);
    const card=(i:number)=>page.locator('.blood-report[data-report-id="'+ids[i]+'"]'),title=(i:number)=>card(i).locator(':scope > summary b');
    await expect(title(0)).toBeVisible();
    await info.attach('synthetic-headers',{body:JSON.stringify(await page.locator('.blood-report-title b').allTextContents()),contentType:'application/json'});
    if(mode==='controls'){
      await expect(title(0)).toContainText(nd);await expect(title(0)).toContainText(nl);
      await expect(title(1)).toContainText('2 PDF');await expect(title(1)).not.toContainText(lab);
      await expect(title(2)).toContainText('2023');await expect(title(2)).toContainText('QA globalni');
      await expect(title(3)).toContainText(nd);await expect(title(3)).toContainText(nl);
    }else if(mode==='partial'){
      await expect.soft(title(0)).toContainText('2015',{timeout:1500});await expect(title(0)).toContainText(nl);
      await expect(title(1)).toContainText(nd);await expect.soft(title(1)).toContainText(lab,{timeout:1500});
      await expect.soft(title(2)).toContainText('2015',{timeout:1500});await expect(title(2)).toContainText(nl);
      await expect(title(3)).toContainText(nd);await expect.soft(title(3)).toContainText(lab,{timeout:1500});
    }else{
      const payload=json.reports[0].analysis;expect(payload.reportDate).toBeNull();expect(payload.laboratory).toBeNull();expect(payload.documents[0]).toMatchObject({reportDate:day,laboratory:lab});
      const see=card(0).locator(':scope > summary');await see.evaluate((e:HTMLElement)=>e.scrollIntoView({block:'center',behavior:'instant'}));await expect(see).toBeInViewport();if(hasTouch)await see.tap();else await see.press('Enter');
      await expect(card(0).locator('.blood-lab-source')).toContainText(lab);await expect(card(0).locator('.blood-lab-source')).toContainText(/19\.\s*03\./);
      await expect.soft(title(0)).toContainText('2015',{timeout:1500});await expect.soft(title(0)).toContainText(lab,{timeout:1500});
      expect((await(await request.get(ep)).json()).reports[0].analysis).toEqual(payload);
    }
  }finally{for(const id of ids)expect((await removeTestReport(request,ep+'/'+id)).status()).toBe(200);}
});
