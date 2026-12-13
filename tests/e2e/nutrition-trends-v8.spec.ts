import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import {shift} from '../../frontend/src/lib/analyticsApi';
import {dailyEnergy} from '../../frontend/src/lib/nutritionTrends';
import {summarize,type DiaryDay} from '../../frontend/src/lib/trendComparison';
import {portion,readMeal,preview,quantity,replay} from '../../frontend/src/lib/mealSwap';
import type {Recipe} from '../../frontend/src/lib/nutritionApi';

const today='2026-03-31';
const portionValues={kcal:'250',protein:'25',carbs:'25',fat:'5',fiber:'0'};
const recipe=(name:string,id:string)=>({id,name,category:'lunch',portions:'4',perPortion:portionValues,
  nutritionPerPortion:{partial:{fiber:false}}} as unknown as Recipe);
function day(date:string):DiaryDay {
  const nutrients={kcal:'500',protein:'20',fat:'14',carbs:'60',fiber:'0',sugars:null,saturatedFat:null};
  return {date,nutrients,complete:date<today,targets:{calories:'900',protein:'75',fiber:'30'},
    items:[{meal:'lunch',name:'Ručak iz dnevnika',nutrients,euCarbs:'60',estimated:false,missingFiber:[]}]};
}
test('V8 counts explicit zero, keeps absent values separate, scales once and replays closed diaries only',()=>{
  const days=[day(shift(today,-1)),day(today)];
  const points=dailyEnergy(days,[],null);
  const fiber=()=>summarize(days,points,'fiber',today,false);
  expect(fiber()).toMatchObject({partial:false,avg:0,projectedAverage:null});
  const read=()=>readMeal(days[1],'lunch',points[1]);
  const r=portion(recipe('Test','1'));
  expect(read()?.nutrients.fiber?.value).toBe(0);
  expect([0,1,2,3].map(i=>quantity(read(),r,i))).toEqual([2,1,2,3]);
  expect(preview(read(),r,2)?.protein).toMatchObject({after:50,delta:30});
  expect(replay(days,points,today,'lunch',r,2)).toMatchObject({closed:1,fit:1});
  days[1].nutrients.fiber=null;
  days[1].items![0].missingFiber.push({name:'Sastojak',reason:'Nema podatka'});
  expect(read()?.nutrients.fiber).toBeNull();
  expect(fiber().projectedAverage).toBeNull();
  days[1].items![0].missingFiber[0].reference={fdcId:172420,grams:'100',per100g:'10.7',fiber:'10.7'};
  expect(read()?.nutrients.fiber).toMatchObject({value:10.7,estimated:true});
  expect(fiber().projectedAverage).toBeCloseTo(5.35);
  expect(preview(read(),r,1)?.fiber).toMatchObject({after:0,delta:-10.7});
  expect(days[1].nutrients.fiber).toBeNull();
});
test('V8 uses the Kitchen catalog on demand, compares periods and never writes a simulation',async({page},info)=>{
  await mockDashboardApi(page);
  await page.clock.setFixedTime(new Date(today+'T12:00:00Z'));
  const errors:string[]=[],writes:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{if(req.url().includes('/api/nutrition/')&&req.method()!=='GET')writes.push(req.method())});
  let catalog=['Čušpajz od leće s vrlo dugačkim nazivom','Sarma','Pire','Tjestenina'].map((name,i)=>recipe(name,String(i)));
  let reads=0,previous=0;
  await page.route('**/api/nutrition/recipes',route=>{reads++;return route.fulfill({json:{ok:true,data:catalog}})});
  await page.route('**/api/nutrition/analytics?**',route=>{
    const end=new URL(route.request().url()).searchParams.get('end')!;
    if(end<today)previous++;
    return route.fulfill({json:{ok:true,data:Array.from({length:7},(_,i)=>day(shift(end,i-6)))}});
  });
  await page.route('**/api/nutrition/trends/*?**',route=>{
    const end=new URL(route.request().url()).searchParams.get('end')!;
    return route.fulfill({json:{ok:true,data:{status:'available',history:route.request().url().includes('weight')?[]:
      Array.from({length:7},(_,i)=>({date:shift(end,i-6),totalCalories:800}))}}});
  });
  await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{date:today,
    status:'available',provisional:true,totalCalories:250,history:Array.from({length:6},(_,i)=>({date:shift(today,i-6),totalCalories:800}))}}}));
  await page.goto('/#nutrition-trends');
  const panel=page.locator('article.composition'),swap=page.locator('#zamjena');
  await expect(swap).toHaveCount(1);
  expect(previous).toBe(0);
  expect(reads).toBe(0);
  await panel.getByRole('button',{name:/Usporedi razdoblja/}).click();
  await expect(panel.locator('.matrix')).toContainText('Bilanca');
  expect(previous).toBe(1);
  await panel.getByRole('button',{name:/^Vlakna/}).click();
  await expect(panel.locator('.day .meter').last()).toContainText('0 g');
  await expect(panel.locator('.day .meter').last()).not.toContainText('poznati dio');
  await swap.scrollIntoViewIfNeeded();
  await expect(swap.locator('.dish')).toHaveCount(3);
  await swap.getByRole('button',{name:'Sljedeći recepti'}).click();
  await expect(swap.locator('.dish')).toHaveCount(1);
  await swap.getByRole('searchbox').fill('cuspajz');
  await expect(swap.locator('.dish')).toHaveCount(1);
  await expect(swap.locator('.outcome h3')).toContainText('30 g više');
  await swap.getByText('1 porcija',{exact:true}).click();
  await expect(swap.locator('.outcome h3')).toContainText('5 g više');
  await swap.getByText('2 porcije',{exact:true}).click();
  await expect(swap.locator('.amount')).toContainText('2 porc.');
  await swap.getByText('Cilj proteina',{exact:true}).click();
  await expect(swap.locator('.outcome h3')).toContainText('150 kcal');
  await swap.getByText('Sve promjene u danu').click();
  await expect(swap.locator('.other .row').last().locator('b')).toHaveText('0');
  await swap.getByRole('button',{name:'Prethodni dan simulacije'}).click();
  await expect(panel.locator('.row[aria-pressed=true] time')).toHaveAttribute('datetime',shift(today,-1));
  for(const width of [320,360,390,430,768,862,1366,1920]){
    await page.setViewportSize({width,height:width<600?844:1024});
    await swap.evaluate(el=>el.scrollIntoView({block:'start'}));
    await expect.poll(()=>page.locator('#app-content,article.composition,#zamjena,#zamjena button,#zamjena .row').evaluateAll(nodes=>
      nodes.filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+1).map(n=>n.className))).toEqual([]);
    if([320,390,1366].includes(width))await page.screenshot({path:info.outputPath('swap-'+width+'.png')});
  }
  await swap.getByText('Otvori izvorni dan').click();
  await expect(panel.locator('.day')).toBeInViewport();
  await swap.getByText('Večera').click();
  await expect(swap.locator('.outcome')).toHaveCount(0);
  await swap.getByText('Ručak',{exact:true}).click();
  expect(reads).toBe(1);
  catalog=[];
  await swap.getByText('Osvježi recepte').click();
  await expect(swap).toContainText('U Kuhinji još nema spremljenih recepata');
  await expect(swap.locator('.dish')).toHaveCount(0);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});
