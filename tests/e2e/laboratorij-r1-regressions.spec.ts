import { expect,test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

function measurement(testName: string, value: number, extra: Record<string,unknown> = {}) {
  return {testName,category:'Sintetska skupina',valueText:String(value),numericValue:value,unit:'g/L',
    sourceDocument:1,pageNumber:1,referenceRange:'1-5',labFlag:null,confidence:'high',needsReview:false,interpretation:'Sintetski opis',...extra};
}
function report(id:string,date:string,lab:string|null,results:ReturnType<typeof measurement>[]) {
  return {id,createdAt:date+'T12:00:00Z',analysis:{reportDate:date,laboratory:lab,overview:'Sintetska analiza',questionsForClinician:[],explicitAlerts:[],limitations:'Sintetski nalaz, ne klinicko tumacenje.',
    documents:[{documentNumber:1,reportDate:date,laboratory:lab}],results}};
}
const reports=[
  report('qa-a','2026-01-01',null,[measurement('Nepoznati izvor',1),measurement('Potvrdjen zapis',2,{userVerified:true,userVerifiedAt:'2026-01-01T10:00:00Z',needsReview:false,confidence:'low'}),measurement('Za provjeru',3,{confidence:'low',needsReview:true}),measurement('Pouzdan',4)]),
  report('qa-b','2026-02-01',null,[measurement('Nepoznati izvor',2)]),
  report('qa-c','2026-03-01','Lab QA',[measurement('Isti poznati izvor',2)]),
  report('qa-d','2026-04-01','Lab QA',[measurement('Isti poznati izvor',5)]),
  report('qa-e','2026-04-11','Drugi QA',[measurement('Nepoznati izvor',4)]),
];
for (const width of [390,1366]) {
  test('Laboratorij: provjeren zapis nije za provjeru, nepoznati izvori nisu usporedivi '+width, async ({page})=>{
    await page.setViewportSize({width,height:844});
    await mockDashboardApi(page);
    await page.route('**/api/lab-reports**',route=>route.fulfill({json:{ok:true,aiConfigured:false,reports}}));
    await page.goto('/#blood-labs');
    const status=page.locator('#blood-lab-status-filter'),rows=page.locator('.saved-blood-result');
    await expect(rows).toHaveCount(8);
    await status.selectOption('review');
    await expect(rows.locator('strong')).toHaveText(['Za provjeru']);
    await expect(page.locator('#blood-lab-filter-count')).toContainText('1 od 8');
    await status.selectOption('verified');
    await expect(rows.locator('strong')).toHaveText(['Potvrdjen zapis']);
    await status.selectOption('');
    await expect(rows).toHaveCount(8);
    const groups=page.locator('#blood-lab-comparison-list .blood-history-comparison');
    await expect(groups).toHaveCount(1);
    await expect(groups.locator('summary strong')).toHaveText('Isti poznati izvor · Lab QA');
    await page.locator('#blood-lab-comparisons > summary').click();
    await groups.locator('summary').click();
    await expect(groups).toContainText('2 g/L');
    await expect(groups).toContainText('5 g/L');
  });
}

for(const width of [390,1366]) {
  test('Laboratorij: višestruke mjere, odustajanje i nestala kategorija/izvor '+width,async({page})=>{
    const a=report('11'.repeat(16),'2026-01-03','Alpha',[measurement('Primjer M',11,{reportDate:'2026-01-01',sourceDocument:1}),measurement('Primjer M',22,{reportDate:'2026-01-03',sourceDocument:2})]);
    a.analysis.documents[0].reportDate='2026-01-01';
    a.analysis.documents.push({documentNumber:2,reportDate:'2026-01-03',laboratory:'Alpha'});
    const b=report('22'.repeat(16),'2026-02-01','Alpha',[measurement('Primjer M',33)]);
    const c=report('33'.repeat(16),'2026-02-02','Beta',[measurement('Primjer K',44,{category:'KategorijaX'})]);
    let data=[a,b,c]; let deletes=0;const edits:string[]=[];
    await page.setViewportSize({width,height:844});await mockDashboardApi(page);
    await page.route('**/api/lab-reports**',async r=>{
      const req=r.request();
      if(req.method()==='DELETE' && new URL(req.url()).pathname.endsWith(c.id)){++deletes;data=[a,b];}
      if(req.method()==='PUT')edits.push(req.postData()||'');
      return r.fulfill({json:{ok:true,aiConfigured:false,reports:data}});
    });
    await page.goto('/#blood-labs');const rows=page.locator('.saved-blood-result');
    await expect(rows).toHaveCount(4);await page.locator('#blood-lab-comparisons > summary').click();
    const group=page.locator('#blood-lab-comparison-list .blood-history-comparison');
    await group.locator('summary').click();await expect(group).toContainText('11 g/L');await expect(group).toContainText('22 g/L');await expect(group).toContainText('33 g/L');
    const cat=page.locator('#blood-lab-category-filter'),source=page.locator('#blood-lab-source-filter');
    await cat.selectOption('KategorijaX');await source.selectOption('Beta');await expect(rows).toHaveCount(1);
    const card=page.locator('.blood-report').first();await card.locator('> summary').click();const edit=card.locator('[data-edit-blood-result]').first();
    await edit.click();const input=card.locator('[data-saved-blood-field="valueText"]');await input.fill('99');await card.locator('[data-cancel-blood-edit]').click();
    await edit.click();await expect(input).toHaveValue('44');await card.locator('[data-cancel-blood-edit]').click();await card.locator('[data-delete-blood-report]').click();
    await expect(rows).toHaveCount(3);await expect(cat).toHaveValue('');await expect(source).toHaveValue('');await expect(page.locator('#blood-lab-filter-count')).toContainText('3 od 3');expect(deletes).toBe(1);expect(edits).toEqual([]);
  });
}

