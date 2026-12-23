import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// An explicitly unknown structured number must not become a comparison's zero,
// even when the transcription text happens to look like zero. The archive still shows that text.
for(const width of [390,1366]) test('Lab numeric provenance: unknown is not a measured zero '+width,async({page})=>{
  const cases:[string,unknown,string][]=[
    ['explicit null',null,'0'],['missing',undefined,'0'],['blank',' ','0'],['empty','','0'],
    ['non-number','not known','0'],['boolean',false,'0'],['array',[],'0'],['hex string','0x0','0'],
    ['censored',0,'<1'],['mismatch',4,'5'],['true zero',0,'0'],
    ['decimal string',' 0.0 ','0'],['decimal exponential','1e-1','0,1'],['real decimal',2.5,'2,5'],
  ];
  const positive=['decimal exponential','decimal string','real decimal','true zero'];
  const row=([name,value,text]:[string,unknown,string],second:boolean)=>({
    testName:name,category:'QA',valueText:second?'7':text,...(second?{numericValue:7}:value===undefined?{}:{numericValue:value}),
    unit:'g/L',confidence:second?'high':'low',needsReview:!second,laboratory:'QA lab',interpretation:'QA only.'
  });
  const reports=[false,true].map((second,i)=>({id:String(i+1).repeat(32),createdAt:'2024-03-01T10:00:00Z',
    analysis:{reportDate:i?'2024-03-01':'2024-02-29',laboratory:'QA lab',documents:[],overview:'Synthetic',
      results:cases.map(c=>row(c,second)),questionsForClinician:[],explicitAlerts:[],limitations:'Synthetic only'}}));
  await page.setViewportSize({width,height:844});await mockDashboardApi(page);
  await page.route('**/api/lab-reports',r=>r.fulfill({json:{ok:true,reports,aiConfigured:false}}));
  await page.goto('/#blood-labs');await expect(page.locator('.saved-blood-result')).toHaveCount(cases.length*2);
  await page.locator('#blood-lab-comparisons > summary').click();const groups=page.locator('.blood-history-comparison');
  await expect(groups).toHaveCount(positive.length);expect((await groups.locator('summary strong').allTextContents()).sort()).toEqual(positive.map(name=>name+' · QA lab'));
  const zero=groups.filter({has:page.locator('summary strong',{hasText:/^true zero · QA lab$/})});await zero.locator('summary').click();
  await expect(zero.locator(':scope > div > span').first()).toContainText(/29\.\s*02\..*0 g\/L/);
  const dec=groups.filter({has:page.locator('summary strong',{hasText:/^decimal exponential · QA lab$/})});await dec.locator('summary').click();
  await expect(dec.locator(':scope > div > span').first()).toContainText('0,1 g/L');
  await page.locator('#blood-lab-status-filter').selectOption('review');await expect(page.locator('.saved-blood-result')).toHaveCount(cases.length);
  const unknown=page.locator('.saved-blood-result').filter({has:page.locator('.blood-result-top strong',{hasText:/^explicit null$/})});
  await expect(unknown.locator('.blood-result-value b')).toHaveText('0 g/L');
});
