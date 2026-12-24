import {test,expect} from './vo2-offline-guard';
import {mockDashboardApi,dashboardPayload} from './fixtures';
test('izvorni dan vidi se, nepostojeći završni dan ne; unutarnja rupa nema ni točku ni aktivnost',async({page})=>{
 const day='2026-12-24', earlier='2026-12-21', latest='2026-12-23',gap='2026-12-22', scope='b'.repeat(64);
 await page.clock.setFixedTime(new Date(day+'T11:00:00Z')); await mockDashboardApi(page);
 await page.route('**/api/dashboard?**', r=>{const p=dashboardPayload(day);Object.assign(p.normalized.garminTraining.vo2Max,{
   date:latest,representationScope:scope,history:[{date:earlier,value:45},{date:latest,value:39}],watchValue:null});return r.fulfill({json:p});});
 const history=Array.from({length:365},(_,i)=>({date:new Date(Date.parse(day)-(364-i)*864e5).toISOString().slice(0,10),value:null as number|null}));
 Object.assign(history.at(-4)!,{value:45});Object.assign(history.at(-2)!,{value:45,source:'get_max_metrics',reportedByMcp:true,carriedForward:true,sourceDate:earlier});
 await page.route('**/api/analytics/vo2-history?**', r=>r.fulfill({json:{sport:'running',scope:'account-sport',source:'local-dated-archive',representationScope:scope,initialized:true,windowEnd:day,windowDays:365,dataDays:2,date:latest,watchValue:null,history}}));
 let requests=0;await page.route('**/api/analytics/training-log?**',r=>{++requests;return r.fulfill({json:{ok:true,date:day,coverage:{[latest]:true},history:[],activities:[
 {id:'931',name:'Zadnji testni trening',date:latest,type:'running',isRun:true},
 {id:'932',name:'Drugi testni trening',date:day,type:'running',isRun:true}]}});});
 await page.goto('/#vo2-max'); const root=page.locator('#vo2-max-root'),chart=root.locator('svg.vo-data'),sl=root.getByRole('slider',{name:'Odaberi dan na grafu',exact:true});
 await expect(chart.locator('circle[data-observed]')).toHaveCount(2);
 await expect(chart.locator('[data-observed="'+latest+'"]')).toHaveAttribute('cx','100%');
 await expect(chart.locator('[data-observed="'+gap+'"]')).toHaveCount(0);await expect(chart.locator('line[data-join="visual-gap"]')).toHaveCount(1);
 await expect(root.getByRole('button',{name:'Sljedeći dan na grafu'})).toBeDisabled();
 await expect(sl).toHaveAttribute('aria-valuetext',/23\. 12\. 2026\..*45/);
 await root.getByRole('button',{name:'Prethodni dan na grafu'}).click();await expect(sl).toHaveAttribute('aria-valuetext',/22\. 12\. 2026\..*bez zapisa/);await expect(root.locator('[data-chart-day-activities]')).toBeHidden();expect(requests).toBe(0);
 await root.getByRole('button',{name:'Na zadnji zapis'}).click();await expect(root.getByRole('button',{name:/Otvori Zadnji testni trening/})).toBeVisible();await expect(root.getByRole('button',{name:/Drugi testni trening/})).toHaveCount(0);
 await root.getByRole('button',{name:'Svi dani',exact:true}).click();
 await expect(root.locator('tbody tr')).toHaveCount(6);await expect(root.locator('tbody')).not.toContainText('24. 12. 2026.');
});
