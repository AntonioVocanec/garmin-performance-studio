import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// The publisher's free-text flag stays verbatim. Styling is not a clinical classification.
for(const width of [390,1366])test('Lab preview uses whole affirmative source labels, neutral for negation and unrecognized words '+width,async({page})=>{
  const groups={
    alert:['Critical','critical LOW','Panic value','HITNO','Kritično','Kritična vrijednost'],
    caution:['High','Low','Abnormal','Povišeno','Snižena','Ispod referentnog raspona','Above reference range'],
    neutral:['Normal','Non-critical','NOT CRITICAL','nije hitno','Nije kritično','Not high','not abnormal','Below limit of quantification','follow-up','FLOW','HLA','L','nepoznata oznaka','High / low not specified'],
  };
  const labels=Object.values(groups).flat(),calls:string[]=[];
  await page.setViewportSize({width,height:840});await mockDashboardApi(page);
  await page.route('**/api/lab-reports/analyze',async route=>{
    calls.push(route.request().method());
    const analysis={laboratory:'QA lab',reportDate:'2024-02-29',overview:'Sintetska proba',documents:[{documentNumber:1,reportDate:'2024-02-29',laboratory:'QA lab'}],results:labels.map((labFlag,i)=>({testName:'QA simbol '+i,category:'QA',valueText:'1',numericValue:1,unit:'qaU',labFlag,interpretation:'QA only',confidence:'high',needsReview:false,sourceDocument:1,pageNumber:1})),explicitAlerts:[],questionsForClinician:[],limitations:'Synthetic only'};
    await route.fulfill({json:{ok:true,analysis}});
  });
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve});
  const opening=page.waitForRequest(req=>new URL(req.url()).pathname==='/api/lab-reports');
  await page.route('**/api/lab-reports**',async route=>{
    if(route.request().method()==='GET')await gate;
    await route.fallback();
  });
  await page.goto('/#blood-labs');const form=page.locator('#blood-lab-form');
  await opening;
  await expect(page.locator('#blood-lab-history')).not.toContainText('Još nema spremljenih nalaza');
  release();
  await expect(page.locator('#blood-lab-history')).toContainText('Još nema spremljenih nalaza');
  await expect(form).toBeVisible();
  await form.locator('#blood-lab-file').setInputFiles({name:'qa-flags.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic')});
  await form.locator('#blood-lab-consent').check();await form.locator('#blood-lab-analyze').click();
  const badge=page.locator('#blood-lab-review .blood-result-tag');await expect(badge).toHaveText(labels);
  const state=await badge.evaluateAll(els=>els.map(e=>({label:e.textContent,tone:e.getAttribute('data-tone'),color:getComputedStyle(e).color})));
  const values=new Map(state.map(x=>[x.label,x]));
  for(const [kind,words] of Object.entries(groups))for(const word of words){
    const value=values.get(word)!;expect(value.tone,word).toBe(kind==='neutral'?'':kind);
    expect(value.color,word).toBe(values.get(words[0])!.color);
  }
  expect(new Set([values.get('Critical')!.color,values.get('High')!.color,values.get('Normal')!.color]).size).toBe(3);
  expect(calls).toEqual(['POST']);
});
