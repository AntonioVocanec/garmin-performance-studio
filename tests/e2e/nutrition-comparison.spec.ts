import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import {shift} from '../../frontend/src/lib/analyticsApi';
import {micronutrientReferences} from '../../frontend/src/nutrition/micronutrientReferences';
import {dailyEnergy,visibleMetrics,type TrendMetricKey} from '../../frontend/src/lib/nutritionTrends';
import {diaryCarbs,summarize,type DiaryDay} from '../../frontend/src/lib/trendComparison';

const today='2026-03-31';
const fixture=(index:number):DiaryDay=>{
  const date=shift(today,index-6);
  const nutrients={kcal:'2180',protein:'110',fat:index===0?'162':'58',carbs:index===0?'380':'230',
    fiber:null,sugars:null,saturatedFat:null};
  const known=index<2?'32':'22';
  return {date,nutrients,complete:index<6,targets:{calories:'2300',protein:'150',fat:'68',carbs:'300',fiber:'30'},
    partialNutrients:{fiber:known},items:[
      {meal:'breakfast',name:'Testni obrok',estimated:false,euCarbs:null,nutrients:{...nutrients,fiber:known},missingFiber:[]},
      {meal:'lunch',name:'Testna porcija',estimated:false,euCarbs:'0',
       nutrients:{...nutrients,kcal:'0',carbs:'0',protein:'0',fat:'0'},missingFiber:[
         {name:'Testna namirnica',reason:'Bez podatka',reference:{fdcId:172420,grams:'100',per100g:'10.7',fiber:'10.7'}},
         {name:'Testni sastojak',reason:'Bez podatka'}]},
    ]};
};
test('separates recorded amounts, estimates, open days, missing values and dated goals',()=>{
  const days=Array.from({length:7},(_,i)=>fixture(i));
  const result=(key:'carbs'|'fiber')=>summarize(days,dailyEnergy(days,[],null),key,today,diaryCarbs(days));
  expect(result('fiber').reached).toHaveLength(2);
  expect(result('fiber').likely).toHaveLength(4);
  expect(result('fiber').avg).toBeCloseTo((32*2+22*5)/7);
  expect(result('fiber').assess).toHaveLength(0);
  expect(result('carbs').below).toHaveLength(5);
  expect(result('carbs').above).toHaveLength(1);
  days[2].items![1].missingFiber[0].reference=undefined;
  days[3].targets.fiber=null;
  days[4].complete=false;
  expect(result('fiber').likely).toHaveLength(1);
  days[0].items![0].nutrients.carbs=null;
  days[1].targets.carbs=null;
  days[2].nutrients.carbs='0';
  expect(result('carbs').assess).toHaveLength(3);
  expect(result('carbs').rows[2].gap).toBe(-300);
  expect(result('carbs').rows[0].gap).toBeNull();
  expect(result('carbs').rows[1].gap).toBeNull();
  expect(result('carbs').rows[6].gap).toBe(-70);
  for(const d of days){
    d.comparableNutrients={...d.nutrients,carbs:'210'};
    d.items![0].euCarbs='210';
  }
  expect(result('carbs').rows[3].value).toBe(210);
  days[1].comparableNutrients!.carbs=null;
  expect(result('carbs').rows[3].value).toBe(230);
});

test('V3 compares food and energy locally, shows the fiber source and opens today',async({page},info)=>{
  await mockDashboardApi(page);
  await page.clock.setFixedTime(new Date(today+'T12:00:00Z'));
  const calls:string[]=[];
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/nutrition/analytics?**',async route=>{
    const params=new URL(route.request().url()).searchParams;
    calls.push(params.get('trendDetails')!);
    const data=Array.from({length:params.get('start')===shift(today,-6)?7:31},(_,i)=>fixture(i-(params.get('start')===shift(today,-6)?0:24)));
    const latest=data.at(-1)!;
    latest.partialNutrients!.fiber=latest.items![0].nutrients.fiber='20.35';
    latest.items![1].missingFiber[0].reference={fdcId:172420,grams:'80',per100g:'10.7',fiber:'8.56'};
    latest.items![1].missingFiber.push({name:'Testna salata',reason:'Bez podatka',reference:{fdcId:169248,grams:'300',per100g:'1.2',fiber:'3.6'}});
    await route.fulfill({json:{ok:true,data}});
  });
  await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{date:today,
    status:'available',provisional:true,totalCalories:1400,history:Array.from({length:6},(_,i)=>({date:shift(today,i-6),totalCalories:2370}))}}}));
  await page.route('**/api/nutrition/trends/*?**',route=>route.fulfill({json:{ok:true,data:{status:'available',history:[]}}}));
  await page.goto('/#nutrition-trends');
  const panel=page.locator('article.composition');
  const note=panel.locator('.insight');
  const chosen=panel.locator('.row[aria-pressed=true] time');
  await expect(chosen).toHaveAttribute('datetime',today);
  await expect(note).toContainText('ispod cilja 5 od 6 dana');
  await expect(note).toContainText('≈');
  await panel.getByRole('button',{name:/^Vlakna/}).click();
  await expect(note).toContainText('2 od 6 dana');
  await expect(note).toContainText('još 4 od 6 dana');
  await expect(note).toContainText('suha leća');
  await expect(panel.locator('.day .meter').last()).toContainText('≥ 20,3 g');
  await expect(panel.locator('.fiber')).toContainText('20,35 g evidentirano · dodatna procjena 12,16 g');
  await expect(panel.locator('.fiber')).toContainText('32,5 g');
  await panel.getByText('Izvori i izračun vlakana').click();
  await expect(panel.locator('.fiber a').first()).toHaveAttribute('href','https://fdc.nal.usda.gov/food-details/172420/nutrients');
  await expect(panel.locator('.fiber')).toContainText('80 g × 10,7 g / 100 g ≈ 8,56 g');
  await expect(panel.locator('.fiber')).toContainText('Testni sastojak');
  await panel.getByText('Namirnice i recepti').click();
  await panel.getByText('Kako je dobiven ovaj zaključak?').click();
  for(const width of [320,360,390,430,768,862,1366]){
    await page.setViewportSize({width,height:width<600?844:1080});
    await expect.poll(()=>panel.evaluate(el=>[el,...el.querySelectorAll('button,.day,.entry,.fiber,.meter,.meal')]
      .filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+1).map(n=>n.className))).toEqual([]);
    if([320,390,862].includes(width)){
      await panel.evaluate(n=>n.scrollIntoView({block:'start'}));
      await page.screenshot({path:info.outputPath('insight-'+width+'.png')});
      await panel.locator('.day').evaluate(n=>n.scrollIntoView({block:'start'}));
      await page.screenshot({path:info.outputPath('day-'+width+'.png')});
    }
  }
  await panel.locator('button.row').first().press('Enter');
  for(const m of ['Proteini','Ugljikohidrati','Šećeri','Zasićene masti','Ukupne masti']){
    await panel.getByRole('button',{name:new RegExp('^'+m)}).click();
    await expect(page.getByRole('heading',{name:m+' · 7 dana',exact:true})).toBeVisible();
    await expect(page.locator('details[data-chart-inspector-for="nutrition-macro-chart"] summary')).toHaveText(new RegExp('^'+m+' · '));
    await expect(chosen).toHaveAttribute('datetime',shift(today,-6));
  }
  await panel.getByRole('button',{name:'Količine'}).click();
  await panel.getByRole('button',{name:/Usporedi bez/}).click();
  await expect(panel.locator('button.row')).toHaveCount(6);
  await expect(panel.locator('.impact')).toContainText('Odstupanje');
  await panel.getByText('Vrati dan',{exact:true}).click();
  await expect(chosen).toHaveAttribute('datetime',shift(today,-6));
  await panel.getByRole('button',{name:/^Potvrđeni/}).click();
  await expect(chosen).toHaveAttribute('datetime',shift(today,-1));
  await panel.getByRole('button',{name:'Danas',exact:true}).click();
  await expect(chosen).toHaveAttribute('datetime',today);
  expect(calls).toEqual(['true']);
  await page.getByRole('button',{name:'1 mjesec',exact:true}).click();
  await panel.getByRole('button',{name:'Prethodni dani'}).click();
  await expect(chosen).toHaveAttribute('datetime',shift(today,-7));
  await panel.getByRole('button',{name:'Sljedeći dani'}).click();
  await expect(chosen).toHaveAttribute('datetime',shift(today,-6));
  expect(calls).toEqual(['true','true']);
  expect(errors).toEqual([]);
});

test('only chosen goals appear and coverage respects forms, dates, partial limits and unknown amounts',()=>{
  const days=Array.from({length:7},(_,i)=>fixture(i));
  expect(visibleMetrics(days)).toHaveLength(6);
  const all=Object.keys(micronutrientReferences);
  expect(all).toHaveLength(27);
  days[2].micronutrientGoals=Object.fromEntries(all.map(k=>[k,'3']));
  days[2].targets.addedSugars='12';
  expect(visibleMetrics(days)).toHaveLength(6+1+all.length);
  const reading={name:'Vitamin B12',unit:'mg',value:'0.003',food:'0.001',supplements:'0.002',partial:false,estimated:false};
  days[2].goalMicros=[reading,{...reading,name:'Vitamin A (RAE)'},{...reading,name:'Folat (DFE)'}];
  const result=(key:TrendMetricKey)=>summarize(days,dailyEnergy(days,[],null),key,today,true);
  expect(result('vitamin-b12').avg).toBe(3);
  expect(result('vitamin-b12').hits).toHaveLength(1);
  expect(result('vitamin-b12').rows[2].micro?.supplements).toBe(2);
  expect(result('vitamin-a').avg).toBeNull();
  expect(result('folic-acid').avg).toBeNull();
  expect(result('iron').goal).toBe(3);
  expect(result('iron').avg).toBeNull();
  days[2].goalMicros.push({...reading,unit:'ug'});
  expect(result('vitamin-b12').avg).toBeNull();
  days[2].goalMicros=[{...reading,value:null}];
  expect(result('vitamin-b12').avg).toBeNull();
  days[2].goalMicros=[{...reading,value:'0',partial:true}];
  expect(result('vitamin-b12').avg).toBe(0);
  expect(result('vitamin-b12').conclusive).toHaveLength(0);
  days[2].partialNutrients!.addedSugars='11';
  expect(result('addedSugars').conclusive).toHaveLength(0);
  days[2].partialNutrients!.addedSugars='13';
  expect(result('addedSugars').hits).toHaveLength(1);
  expect(result('addedSugars').assess).toHaveLength(0);
});

test('personal daily averages use dated units, supplements, opt-in sugar limits and the selected chart',async({page},info)=>{
  await mockDashboardApi(page);
  await page.clock.setFixedTime(new Date(today+'T12:00:00Z'));
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  let queries=0;
  await page.route('**/api/nutrition/analytics?**',async route=>{
    queries++;
    const data=Array.from({length:7},(_,i)=>{
      const day=fixture(i);
      if(i<2||queries>1)return day;
      day.targets.addedSugars='10';
      day.nutrients.addedSugars=i===6?'0':'15';
      for(const row of day.items!)row.nutrients.addedSugars='0';
      day.items![0].nutrients.addedSugars=day.nutrients.addedSugars;
      day.micronutrientGoals={'vitamin-b12':i===6?'2.5':'2',magnesium:'300',iron:'12',
        'pantothenic-acid':'6'};
      day.goalMicros=[
        {name:'Vitamin B12',unit:'ug',food:'1.25',supplements:'1.875',value:'3.125',partial:false,estimated:false},
        {name:'Magnezij',unit:'mg',food:'100',supplements:'50',value:'150',partial:true,estimated:false},
      ];
      return day;
    });
    await route.fulfill({json:{ok:true,data}});
  });
  await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{status:'unavailable',history:[]}}}));
  await page.route('**/api/nutrition/trends/*?**',r=>r.fulfill({json:{ok:true,data:{status:'available',history:[]}}}));
  await page.goto('/#nutrition-trends');
  const panel=page.locator('article.composition');
  const card=(label:string)=>panel.locator('.metric').filter({hasText:label});
  const day=panel.locator('.day');
  await expect(panel.locator('.metric')).toHaveCount(11);
  await expect(card('Vitamin B12')).toContainText('3,125 µg');
  await expect(card('Vitamin B12')).toContainText('2,1 µg');
  await expect(card('Vitamin B12')).toContainText('4/4');
  await card('Vitamin B12').click();
  await expect(page.getByRole('heading',{name:'Vitamin B12 · 7 dana',exact:true})).toBeVisible();
  await expect(page.locator('#nutrition-macro-chart')).toHaveAttribute('aria-label',/^Vitamin B12\./);
  await expect(day).toContainText('3,125 µg / 2,5 µg');
  await expect(day).toContainText('125 %');
  await expect(day).toContainText('Hrana 1,25 µg');
  await expect(day).toContainText('Dodaci 1,875 µg');
  await expect(page.locator('#nutrition-macro-chart')).toHaveAttribute('aria-label',/Vitamin B12: 3,125 µg.*Cilj: 2,5 µg/);
  for(const width of [320,390,862,1366]){
    await page.setViewportSize({width,height:width<600?844:1080});
    await expect.poll(()=>panel.evaluate(el=>[el,...el.querySelectorAll('button,.day,.meter,.sources')]
      .filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+1).map(n=>n.className))).toEqual([]);
    if(width===390||width===862){
      await card('Dodani šećeri').evaluate(n=>n.scrollIntoView({block:'start'}));
      await page.screenshot({path:info.outputPath('goals-'+width+'.png')});
      await day.evaluate(n=>n.scrollIntoView({block:'start'}));
      await page.screenshot({path:info.outputPath('goal-day-'+width+'.png')});
    }
  }
  await panel.locator('button.row').first().click();
  await expect(day).toContainText('Praćenje nije bilo uključeno');
  await panel.getByRole('button',{name:'Danas',exact:true}).click();
  await card('Dodani šećeri').click();
  await expect(panel.locator('.insight')).toContainText('iznad granice za 4 od 4 dana');
  await expect(day).toContainText('0 g / 10 g');
  await card('Željezo').click();
  await expect(day).toContainText('Nema usporedivog podatka');
  await card('Magnezij').click();
  await expect(day).toContainText('≥ 150 mg');
  await expect(panel.locator('.insight')).not.toContainText('ispod cilja');
  expect(queries).toBe(1);
  await page.getByRole('button',{name:'1 mjesec',exact:true}).click();
  await expect(panel.locator('.metric')).toHaveCount(6);
  await expect(card('Ugljikohidrati')).toHaveAttribute('aria-pressed','true');
  expect(errors).toEqual([]);
});
