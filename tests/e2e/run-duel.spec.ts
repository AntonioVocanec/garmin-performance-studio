import {expect, test, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',hasTouch:true});

const day='2026-10-31';
const otherDay='2026-10-30';

async function open(page:Page){
 await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
 await page.setViewportSize({width:320,height:820});
 await mockDashboardApi(page);
 const missing={value:null,knownSum:null,total:0,covered:0,estimated:false};
 const food={date:otherDay,complete:false,entryCount:0,targets:{},metrics:{carbs:{...missing,unit:'g',recorded:missing},kcal:{...missing,unit:'kcal'}}};
 const context={metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},
    previousTraining:{date:otherDay,load:null,activityCoverage:false,activityCount:0}};
 const run={id:'301',type:'running',date:day,name:'Lagana trka',distanceMeters:3000,isRun:true,paceSecondsPerKm:312,avgHeartRate:139,rpe:null};
 const workouts=[{run,groups:[],mixed:false,verdict:'unavailable'}];
 await page.route('**/api/analytics/training-nutrition?**',route=>route.fulfill({json:{
    ok:true,date:day,start:'2026-10-24',windowDays:7,food,context,workouts,coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}
 }}));
 await page.route('**/api/analytics/run-performance?**',route=>{
   const end=new URL(route.request().url()).searchParams.get('day');
   const runs=end!==day?[]:[run,{id:'302',date:otherDay,km:3,name:'Jutarnje trčanje'},{id:'303',date:otherDay,km:3,name:'Večernje trčanje'},{id:'304',date:otherDay,km:3,name:'Dužina'}];
   return route.fulfill({json:{ok:true,day:end,runs}});
 });
 const requests:string[]=[];
 await page.route('**/api/analytics/run-duel?**',route=>{
   expect(route.request().method()).toBe('GET');
   const param=new URL(route.request().url()).searchParams;
   const peer=param.get('otherId')!;
   requests.push(peer);
   expect(Object.fromEntries(param)).toEqual({day,activityId:'301',otherId:peer,otherDay});
   const first={activityId:'301',day,intent:'easy',pulse:139,pace:312,km:3,
     food:[{day:otherDay,carbs:0,kcal:null}],change:{pulse:7},sensor:{warnings:[],measured:2,expected:3}};
   const second={...first,activityId:peer,day:otherDay,change:null,pulse:146,km:2,
     sensor:{warnings:['Provjeri zapis na satu.'],measured:2,expected:2}};
   const km=[
     {km:1,first:{pulse:139,pace:312,power:280,head:0},second:{pulse:146,pace:314,power:300,head:-1},comparable:true},
     {km:2,first:null,second:{pulse:147,pace:313},comparable:false},
     {km:3,first:{pulse:146,pace:308},second:null,comparable:false}
   ];
   if(peer==='303'){
     km[0].second!.pulse=130;
     second.pulse=130;
   }
   const matched=peer==='304'?0:1;
   return route.fulfill({json:{ok:true,first,second,matched,lower:peer==='302'?1:0,higher:peer==='303'?1:0,warnings:[],km:matched?km:[]}});
 });
 await page.goto('/#run-analysis');
 const card=page.locator('#run-analysis-panel .duel');
 const summary=card.locator(':scope > summary');
 await expect(summary).toBeVisible();
 expect(requests).toHaveLength(0);
 await summary.press('Enter');
 await expect(card.locator('.pair')).toContainText('146 bpm');
 return {card,requests};
}

test('two runs show aligned splits and missing measurements without inventing zero',async({page})=>{
 const {card,requests}=await open(page);
 const picker=card.getByRole('combobox',{name:'Drugo trčanje za usporedbu'});
 expect(requests).toContain('302');
 await expect(picker.locator('option')).toHaveCount(3);
 await expect(picker.locator('option').first()).toContainText('#1 · Jutarnje trčanje');
 await expect(card.locator('.pair')).toContainText('#1 · Jutarnje trčanje');
 await expect(card.locator('.pair')).toContainText('Lagana trka');
 await expect(card).toContainText('Uključen u usporedbu pulsa.');
 await expect(card).toContainText('Tempo A 5:12 · B 5:14 min/km. Dopuštena razlika ≤ 6 s/km.');
 await expect(card.locator('.ticks')).toBeVisible();
 await expect(card).toContainText('B · Provjeri zapis na satu.');
 const diff=card.locator('.picked');
 await expect(diff).toContainText('−7 bpm');
 const graph=card.getByRole('slider');
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:820});
  await expect(card.locator('.plot svg')).toBeVisible();
  await expect.poll(()=>card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  await graph.tap();
  await expect(card.locator('.nav')).toContainText('2. km');
  await expect(graph).toHaveAttribute('aria-valuetext',/A nema mjerenja · B 147 bpm/);
  await expect(card).toContainText('Izostavljen iz usporedbe pulsa.');
  await graph.press('Home');
 }
 await graph.press('ArrowRight');
 await expect(diff).toContainText('B · 147 bpm');
 await expect(diff).toContainText('nema obaju mjerenja');
 await graph.press('End');
 await expect(diff).toContainText('A · 146 bpm');
 await expect(graph).toHaveAttribute('aria-valuetext',/B nema mjerenja/);
 await graph.press('Home');
 await card.getByText('Promjena od prvog',{exact:false}).press('Enter');
 await expect(card).toContainText('+7 bpm');
 const measure=card.getByRole('combobox',{name:'Pokazatelj za oba trčanja'});
 await measure.selectOption('pace');
 await expect(diff).toContainText('−2 s/km');
 await measure.selectOption('head');
 await expect(diff).toContainText('A · 0 km/h');
 await expect(diff).toContainText('+1 km/h');
 await measure.selectOption('cadence');
 await expect(graph).toHaveCount(0);
 await expect(card).toContainText('nema mjerenja po kilometrima');
 await card.getByText('Prehrana prije oba trčanja').press('Enter');
 await expect(card.locator('.food').first()).toContainText('0 g UH');
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:820});
  expect(await card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
 }
 await picker.selectOption('303');
 await expect(card.locator('.pair')).toContainText('#2 · Večernje trčanje');
 await expect(card).toContainText('bio je viši na 1 od 1');
 await picker.selectOption('304');
 await expect(card).toContainText('nema punih kilometara');
 const until=card.getByLabel('Kraj razdoblja za drugo trčanje');
 await until.focus();
 await until.fill('2026-09-10');
 await until.blur();
 await expect(card).toContainText('nema drugog trčanja');
 await expect(card.locator('.pair')).toHaveCount(0);
});
