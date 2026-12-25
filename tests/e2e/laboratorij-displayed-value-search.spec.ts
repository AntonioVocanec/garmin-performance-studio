import {test, expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';
const ep='/api/lab-reports';
for(const mode of ['padded','source-nbsp','ordinary'] as const) test('Lab search: displayed reading with unit remains findable: '+mode,async({page,request,baseURL,hasTouch},info)=>{
  const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||n>=18101&&n<=18236))throw Error('Requires disposable local QA');
  const a={testName:'QA mjera A',valueText:mode==='source-nbsp'?' 7,5\u00a0':mode==='padded'?' 7,5  ':'7,5',unit:mode==='source-nbsp'?'\u00a0mg/L  ':mode==='padded'?' mg/L  ':'mg/L',numericValue:7.5,category:'QA',confidence:'high',needsReview:false,interpretation:'QA'};
  const b={...a,testName:'QA mjera B',valueText:'7,5',unit:'mg/mL'},c={...a,testName:'QA mjera C',valueText:'17,52',unit:'mg/L',numericValue:17.52};
  const source={reportDate:'2026-03-19',laboratory:'QA izvor',overview:'QA',documents:[],results:[a,b,c],questionsForClinician:[],explicitAlerts:[],limitations:'QA'};
  const res=await request.post(ep,{data:source});expect(res.status()).toBe(200);const id=(await res.json()).report.id;
  try{
    await mockDashboardApi(page);let writes=0;await page.route('**/api/lab-reports**',async r=>{if(r.request().method()!=='GET')writes++;await r.continue();});
    const ready=page.waitForResponse(r=>new URL(r.url()).pathname===ep&&r.request().method()==='GET');await page.goto('/#blood-labs');const initial=(await(await ready).json()).reports.find((r:any)=>r.id===id);
    const card=page.locator('.blood-report[data-report-id="'+id+'"]'),open=card.locator(':scope > summary'),input=page.locator('#blood-lab-search'),rows=card.locator('.saved-blood-result');
    await open.evaluate((el:HTMLElement)=>el.scrollIntoView({block:'center',behavior:'instant'}));if(hasTouch)await open.tap();else await open.press('Enter');
    await expect(rows).toHaveCount(3);
    const shown=await rows.first().locator('.blood-result-value > b').innerText();expect(shown.trim().replace(/\s+/gu,' ')).toBe('7,5 mg/L');
    const observed:Record<string,string[]>={};const counts:Record<string,string>={};
    await input.evaluate((el:HTMLElement)=>el.scrollIntoView({block:'center',behavior:'instant'}));if(hasTouch)await input.tap();else await input.click();
    for(const [query,names] of [[shown.trim(),['QA mjera A']],...(mode!=='ordinary'?[['7,5 mg/L',['QA mjera A']],['7,5\u00a0mg/L',['QA mjera A']]]:[]),['7,5 mg/mL',['QA mjera B']],['17,52 mg/L',['QA mjera C']],['7,5 g/L',[]],['QA mjera',['QA mjera A','QA mjera B','QA mjera C']]] as [string,string[]][]){
      await input.fill(query);observed[query]=await rows.locator('.blood-result-top strong').allTextContents();
      counts[query]=await page.locator('#blood-lab-filter-count').innerText();expect.soft(counts[query],query).toContain('Prikazano '+names.length+' od 3');expect.soft(observed[query],query).toEqual(names);
    }
    await info.attach('displayed-vs-filtered-reading',{body:JSON.stringify({shown,observed,counts,writes}),contentType:'application/json'});
    expect(writes).toBe(0);
    const after=(await(await request.get(ep)).json()).reports.find((r:any)=>r.id===id);expect(after).toEqual(initial);expect(after.analysis.results[0].valueText).toBe(a.valueText);expect(after.analysis.results[0].unit).toBe(a.unit);
  }finally{expect((await removeTestReport(request,ep+'/'+id)).status()).toBe(200);}
});
