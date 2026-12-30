import {compareRuns} from './run-navigation';
import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block'});

test('weight is opt-in and only verified pre-run measurements enter carbohydrate and pulse comparisons',async({page})=>{
 const iso=(n:number)=>'2026-10-'+n;
 const time=(n:number,hour:string)=>Date.parse(iso(n)+'T'+hour+':00:00Z');
 const day=iso(31);
 await page.clock.setFixedTime(new Date(time(31,'11')));
 await page.setViewportSize({width:320,height:820});
 await mockDashboardApi(page);
 const missing={value:null,knownSum:null,total:0,covered:0,estimated:false};
 const food={date:iso(30),complete:false,entryCount:0,targets:{},metrics:{carbs:{...missing,unit:'g',recorded:missing},kcal:{...missing,unit:'kcal'}}};
 const context={metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},
    previousTraining:{date:iso(30),load:null,activityCoverage:false,activityCount:0}};
 const run={id:'301',type:'running',date:day,name:'Lagana trka',distanceMeters:8000,isRun:true,paceSecondsPerKm:312,avgHeartRate:139,rpe:null};
 const workouts=[{run,groups:[],mixed:false,verdict:'unavailable'}];
 await page.route('**/api/analytics/training-nutrition?**',route=>route.fulfill({json:{
    ok:true,date:day,start:'2026-10-24',windowDays:7,food,context,workouts,coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}
 }}));
 const days=[28,29,30].map(n=>({day:iso(n),carbs:210,kcal:2000,load:0,count:0,issue:null}));
 const current={day,diary:iso(30),second:iso(29),carbs:210,km:8,pulse:139,pace:312,expected:8,measured:8,sleep:420};
 const overview={days,quality:'ok',weather:[],earlier:{n:1,delta:null},previous:null};
 const sensor={status:'ok',warnings:[],measured:8,expected:8};
 const facts={startMs:time(31,'08'),sensor,previousSensor:null,splits:null,longRun:null,previousLong:null,reference:{n:0,center:null},windows:[],bins:[]};
 const history=[21,22,23,24,25,26,27].map(n=>({...current,day:iso(n),diary:iso(n-1),second:iso(n-2),startMs:time(n,'08'),
    carbs:280,pulse:148,pace:n===25?319:312,diaryIssue:n===26?'estimate':null,partial:n===27}));
 await page.route('**/api/analytics/run-local?**',route=>route.fulfill({json:{
    ok:true,day,activityId:'301',facts,km:[],events:[],revision:0,work:[],duration:1700,
    diagnostics:{overview,current,history,parts:[],work:[],groups:[],contrasts:[{key:'carbs',outcome:'pulse',pairs:[],delta:null}]}
 }}));
 const record=(n:number,hour:string|null,weightKg=70)=>({date:iso(n),weightKg,measuredAtMs:hour?time(n,hour):null});
 let count=0;
 await page.route('**/api/nutrition/trends/weight?**',route=>{
   count++;
   expect(route.request().method()).toBe('GET');
   const query=new URL(route.request().url()).searchParams;
   expect(query.get('end')).toBe(day);
   expect(query.get('force')).toBe(count===1?null:'true');
   const entries=[record(28,null),record(30,'06',69),record(31,'09',73),record(31,'12',74),
     ...history.map((_,i)=>record(21+i,i===3?'09':'06'))];
   if(count>=2)entries.push(record(31,'06'));
   const weights=count===6?{status:'partial',historyAvailable:false,history:[],latest:record(31,'06')}:
     count===4?{status:'partial',historyAvailable:false,history:[],latest:record(30,'06',69)}:
     {status:'available',history:entries,stale:count===3};
   return route.fulfill({json:{ok:true,data:weights}});
 });
 await page.goto('/#run-analysis');
 await compareRuns(page.locator('#run-analysis-panel'),'similar');
 const method=page.locator('#run-analysis-panel .diagnostics .method');
 await method.locator(':scope > summary').press('Enter');
 const panel=method.locator('.mass');
 const button=panel.getByRole('button');
 await expect(button).toBeVisible();
 expect(count).toBe(0);
 await button.press('Enter');
 await expect(panel).toContainText('nakon starta');
 await expect(panel).toContainText('Vaganje prije starta imamo za 5 od 6');
 await expect(panel).toContainText('potvrđen unos UH dan prije za 4');
 await expect(panel).toContainText('Vrijeme nepoznato');
 await expect(panel.locator('.weigh').nth(1)).toContainText('Bez mjerenja');
 await expect(panel).not.toContainText('g/kg');
 await expect(button).toBeFocused();
 await button.press('Enter');
 await expect(panel).toContainText('prije starta');
 await expect(panel).toContainText('70 kg (+1 kg)');
 await expect(panel).toContainText('3 g/kg prema vaganju prije starta 31.10.2026.');
 await panel.getByText('Datumi vaganja prije starta · 3').press('Enter');
 await expect(panel.getByText('21.10.2026. · 70 kg · 4 g/kg')).toBeVisible();
 await expect(panel).toContainText('Broj ranijih datuma u usporedbi · 3');
 await expect(panel).toContainText('4 g/kg');
 await expect(panel).toContainText('148 bpm');
 expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
 await button.press('Enter');
 await expect(panel).toContainText('zastarjeli');
 await expect(panel.getByRole('table')).toHaveCount(0);
 await expect(panel).not.toContainText('g/kg');
 await expect(panel).not.toContainText('+1 kg');
 await button.press('Enter');
 await expect(panel).toContainText('Dio Garminovih podataka');
 await expect(panel).toContainText('Broj vaganja prije ranijih trčanja nije poznat');
 await expect(panel).not.toContainText('Vaganje prije starta imamo za');
 await expect(panel.locator('.weigh').last()).toContainText('Podatak nije dostupan');
 await expect(panel.locator('.weigh').nth(2)).toContainText('69 kg');
 await expect(panel).not.toContainText('g/kg');
 await button.press('Enter');
 await expect(panel.getByRole('table')).toContainText('148 bpm');
 await button.press('Enter');
 await expect(panel).toContainText('Broj vaganja prije ranijih trčanja nije poznat');
 await expect(panel).toContainText('3 g/kg');
 await expect(panel).not.toContainText('Usporedivi raniji datumi');
 await expect(panel.getByRole('table')).toHaveCount(0);
 expect(count).toBe(6);
});
