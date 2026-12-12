import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// Keep mocked date ranges on the intercepted API in WebKit too.
test.use({serviceWorkers:'block',reducedMotion:'reduce'});

test('one carb history uses complete totals and compares lower intake with higher intake in either order',async({page})=>{
 await mockDashboardApi(page);
 await page.route('**/api/analytics/nutrition-patterns?**',async route=>{
  const response=await route.fetch();
  const data=await response.json();
  const food=data.rows.at(-1).food;
  Object.assign(food,{complete:true,entryCount:11});
  Object.assign(food.metrics.carbs,{total:11,covered:1,knownSum:'0.8',estimated:true,value:null,
   recorded:{covered:11,value:'324.1',knownSum:'324.1',estimated:false}});
  const partial=data.rows.at(-2).food;
  Object.assign(partial,{complete:false,entryCount:3});
  Object.assign(partial.metrics.carbs,{total:3,covered:0,value:null,knownSum:null,
    recorded:{covered:2,value:null,knownSum:'0',estimated:true}});
  const base={metric:'avgHeartRate',runDays:25,nutritionDays:7,contextDays:5,pairs:0,
    spanDays:0,direction:null,counts:{lowerAfterHigher:0,neutral:0,higherAfterHigher:0},evidence:[]};
  const pair=(prior:string,day:string,priorIntake:number,intake:number,delta:number)=>({prior,day,priorIntake,intake,delta});
  const pulse={...base,pairs:2,spanDays:12,counts:{lowerAfterHigher:2,neutral:0,higherAfterHigher:0}};
  const pace={...base,metric:'paceSecondsPerKm'};
  data.performancePatterns=[
   {...base,nutrient:'kcal'},
   {...pulse,nutrient:'carbs',evidence:[pair('01','02',80,240,-13),pair('04','05',210,120,7)]},
   {...pulse,nutrient:'recordedCarbs',evidence:[pair('01','02',200,260,-4),pair('04','05',310,200,6)]},
   {...pace,nutrient:'recordedCarbs'},
   {...pace,nutrient:'carbs',pairs:5,spanDays:20,direction:'lowerAfterHigher',
    counts:{lowerAfterHigher:4,neutral:1,higherAfterHigher:0},evidence:[
     pair('01','02',100,100.01,-20),pair('05','06',250,180,7),pair('09','10',210,260,-8),
     pair('13','14',140,170,-9),pair('19','21',140,140,12)]},
   {...pace,nutrient:'kcal'}
  ];
  await route.fulfill({response,json:data});
 });
 await page.setViewportSize({width:320,height:844});
 await page.goto('/#run-analysis');
 const heading=page.getByText('Povijest prehrane i oporavka',{exact:true});
 await heading.click();
 const history=heading.locator('../..');
 await history.getByText('Obrasci prehrane i usporedivih trčanja',{exact:true}).click();
 const card=history.getByRole('region',{name:'Osobni obrazac'});
 await expect(card).toHaveCount(1);
 await history.getByLabel('Pokazatelj izvedbe').selectOption('avgHeartRate');
 await expect(card).toContainText('5 bpm viši puls');
 await expect(card).toContainText('Premalo parova');
 await card.getByText('Upareni treninzi',{exact:true}).click();
 await expect(card.locator('li')).toHaveCount(2);
 await expect(card.locator('li').last()).toContainText('200 → 310 g');
 await expect(card.locator('li').last()).toContainText('6 bpm viši puls');
 await expect(history.locator('.daily-carbs')).toHaveText('Ugljikohidrati · 324,1 g · 11/11 zapisa');
 await expect(history).not.toContainText('0,8 g');
 await history.getByText('Pokrivenost pojedinih mjerenja').click();
 await expect(history.getByRole('rowheader',{name:/Ugljikohidrati/})).toHaveCount(1);
 await history.getByLabel('Pokazatelj izvedbe').selectOption('paceSecondsPerKm');
 await expect(card).toContainText('8 s/km sporije');
 await expect(card).toContainText('Smjer nije dosljedan');
 await expect(card).not.toContainText('brži tempo u 4 od 5');
 await expect(card.locator('li').first()).toContainText('Jednak unos');
 expect(await history.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
 await history.getByLabel('Dan prije trčanja',{exact:true}).selectOption('kcal');
 await expect(card).toContainText('Energija i tempo');
 await expect(card).toContainText('Još nema para');
 await expect(card.locator('dd')).toHaveText(['25','7','5','0']);
 await history.getByLabel('Datum oporavka i izvedbe').selectOption({index:1});
 await expect(history.locator('.daily-carbs')).toContainText('najmanje 0 g · 2/3 zapisa · djelomični zbroj · s procjenom');
 await history.getByLabel('Datum oporavka i izvedbe').selectOption({index:2});
 await expect(history.locator('.daily-carbs')).toContainText('nepoznato');
});

test('patterns only load on disclosure and keep the latest period and date',async({page})=>{
 await mockDashboardApi(page);
 const calls:string[]=[];
 await page.route('**/api/analytics/nutrition-patterns?**',async route=>{
  calls.push(route.request().url());
  const response=await route.fetch();
  if(calls.length===1)await new Promise(r=>setTimeout(r,350));
  const payload=await response.json();
  for(const row of payload.rows){
    Object.assign(row.health.sleepSeconds.reference,{current:23400,median28d:27000,delta:-3600});
  }
  await route.fulfill({response,json:payload}).catch(()=>{});
 });
 await page.goto('/#run-analysis');
 const summary=page.locator('#run-analysis-panel summary').filter({hasText:'Povijest prehrane i oporavka'});
 await expect(summary).toBeVisible();
 expect(calls).toHaveLength(0);
 await summary.focus();await summary.press('Enter');
 const panel=summary.locator('..');
 await panel.getByLabel('Razdoblje evidencije').selectOption('90');
 const dates=panel.getByLabel('Datum oporavka i izvedbe');
 await expect(dates.locator('option')).toHaveCount(90);
 await dates.selectOption({index:2});
 await expect(panel).toContainText('Trajanje sna · 6 h 30 min · osobni medijan 7 h 30 min · odstupanje −1 h 0 min');
 await panel.getByText('Opisne usporedbe unosa').click();
 await expect(panel).toContainText('dokumentiranih dana');
 expect(calls).toHaveLength(2);
 const day=await dates.inputValue();
 const prev=new Date(day+'T12:00:00Z');prev.setUTCDate(prev.getUTCDate()-1);
 await panel.getByRole('link',{name:/Otvori dnevnik za/}).click();
 const previous=prev.toISOString().slice(0,10);
 await expect(page).toHaveURL(/#nutrition-diary$/);
 await expect(page.locator('#date')).toHaveValue(previous);
 await page.getByRole('tab',{name:'Trening & Load',exact:true}).click();
 await page.locator('.navigation-dock a[href="#run-analysis"]').click();
 await expect(summary).toBeVisible();
 if(!await panel.getByLabel('Razdoblje evidencije').isVisible())await summary.click();
 await expect(panel.getByLabel('Razdoblje evidencije')).toHaveValue('90');
 await expect(panel.getByLabel('Datum oporavka i izvedbe').locator('option')).toHaveCount(90);
 await expect(panel.getByLabel('Datum oporavka i izvedbe')).toHaveValue(previous);
 await page.unrouteAll({behavior:'wait'});
});
