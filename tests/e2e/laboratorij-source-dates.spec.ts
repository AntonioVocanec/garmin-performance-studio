import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
const M=(n:number,s:number|null,date:string|null=null)=>({testName:'QA mjera',category:'QA',valueText:String(n),numericValue:n,unit:'g/L',referenceRange:'1-50',labFlag:null,confidence:'high',needsReview:false,interpretation:'QA',pageNumber:1,sourceDocument:s,reportDate:date,laboratory:'QA lab'});
const D=(i:number,date:string|null)=>({documentNumber:i,reportDate:date,laboratory:'QA lab'});
const R=(id:string,date:string|null,documents:object[],results:object[])=>({id,createdAt:'2026-03-19T12:00:00Z',analysis:{reportDate:date,laboratory:'QA lab',overview:'QA',documents,results,questionsForClinician:[],explicitAlerts:[],limitations:'Synthetic only'}});
for(const width of [390,1366]) test('Lab datumi: retci i usporedba dijele isti izvor datuma '+width,async({page})=>{
  const batch=R('a'.repeat(32),'2026-03-29',[D(1,'2026-03-01'),D(2,'2026-03-09'),D(3,null),D(4,'2026-02-31')],[
    M(10,1),M(20,2),M(25,2,'2026-03-12'),M(111,8),M(112,null),M(113,3),M(114,4),M(115,1,'bad')]);
  const next=R('b'.repeat(32),'2026-03-18',[D(1,'2026-03-18')],[M(30,1)]);
  const legacy=R('c'.repeat(32),'2026-03-21',[],[M(40,null)]);
  await page.setViewportSize({width,height:844});await mockDashboardApi(page);
  await page.route('**/api/lab-reports**',route=>route.fulfill({json:{ok:true,reports:[batch,next,legacy],aiConfigured:false}}));
  await page.goto('/#blood-labs');const card=page.locator('.blood-report').first();
  await card.locator('> summary').click();const labels=card.locator('.saved-blood-result .blood-result-source');
  for(const [idx,d] of [[0,'01'],[1,'09'],[2,'12']] as const) await expect(labels.nth(idx)).toContainText(new RegExp(d+'\\.\\s*03\\.' ));
  for(const idx of [3,4,5,6,7])await expect(labels.nth(idx)).toContainText(/datum nije o/i);
  await page.locator('#blood-lab-comparisons > summary').click();const group=page.locator('.blood-history-comparison');
  await expect(group).toHaveCount(1);await group.locator('summary').click();const timeline=group.locator(':scope > div > span');
  await expect(timeline).toHaveCount(5);
  for(const [idx,[d,n]] of [['01',10],['09',20],['12',25],['18',30],['21',40]].entries()){
    await expect(timeline.nth(idx)).toContainText(new RegExp(d+'\\.\\s*03\\..*'+n+' g/L'));
  }
});
