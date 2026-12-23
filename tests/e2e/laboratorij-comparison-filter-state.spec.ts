import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
const report=(day:number)=>({id:(''+day).padStart(32,'0'),createdAt:'2026-03-20T12:00:00Z',analysis:{reportDate:'2026-03-0'+day,laboratory:'Synthetic lab',documents:[],overview:'Synthetic',results:['Marker A','Marker B'].map(testName=>({testName,category:'QA',valueText:String(day),numericValue:day,unit:'u',confidence:'high',needsReview:false,interpretation:'QA',sourceDocument:null,pageNumber:null,rowRevision:0,userVerified:false})),questionsForClinician:[],explicitAlerts:[],limitations:'QA only'}});
for(const width of [390,1366]) test('archive filters do not close unrelated open comparisons '+width,async({page})=>{
 await page.setViewportSize({width,height:844});await mockDashboardApi(page);
 await page.route('**/api/lab-reports',r=>r.fulfill({json:{ok:true,reports:[report(1),report(2)],aiConfigured:false}}));
 await page.goto('/#blood-labs');const panel=page.locator('#blood-lab-comparisons');
 await panel.locator(':scope > summary').click(); const groups=panel.locator('.blood-history-comparison');await expect(groups).toHaveCount(2);
 const a=groups.filter({has:page.locator('summary strong',{hasText:'Marker A'})}),b=groups.filter({has:page.locator('summary strong',{hasText:'Marker B'})});
 await a.locator('summary').focus();await a.locator('summary').press('Enter');
 await expect(a.locator(':scope > div > span')).toHaveCount(2);await expect(a.locator(':scope > div')).toBeVisible();await expect(b.locator(':scope > div')).toBeHidden();
 const search=page.locator('#blood-lab-search'); await search.fill('Marker B');await expect(page.locator('#blood-lab-filter-count')).toContainText('2 od 4');
 await expect(a.locator(':scope > div')).toBeVisible({timeout:2000});await expect(b.locator(':scope > div')).toBeHidden();await expect(search).toBeFocused();
 await search.fill('');await expect(a.locator(':scope > div')).toBeVisible();
});
