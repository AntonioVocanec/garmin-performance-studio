import {isolatedTest} from './isolated-api';
import {test,expect} from '@playwright/test';
import {selectedStudioDay, mockDashboardApi} from './fixtures';
import {context,portionChoice,project,ranked,patterns,covered,values} from '../../frontend/src/lib/nutritionIntelligence';
import type {Diary,Recipe,Lot} from '../../frontend/src/lib/nutritionApi';

const date='2026-03-31';
const nutrients={kcal:'500',protein:'20',carbs:'70',fat:'14',fiber:'0'};
const item={id:'a',name:'Pojedinačni unos',meal:'lunch',unit:'g',quantity:'180',nutrients};
const day={date,targets:{calories:'875',protein:'50',carbs:'122.5',fat:'24.5',fiber:'20'},entries:[item,{...item,id:'b',plan:{id:'b'}}],nutrients,complete:false} as unknown as Diary;
const portion={kcal:'250',protein:'20',carbs:'35',fat:'7',fiber:null};
const recipe={id:'r',versionId:'v',name:'Varivo od leće, cikle i gljiva s vrlo dugim nazivom',category:'lunch',portions:'2',minutes:30,
  ingredients:[{foodId:'f',quantity:'200'}],cookingIngredients:[{quantity:'200',unit:'g',name:'Leća',optional:false}],
  perPortion:portion,nutritionPerPortion:{micronutrients:[],nutrients:portion,partial:{fiber:true},fiberInfo:{knownSum:'4',partial:true}}} as unknown as Recipe;
const lots=[{food_id:'f',unit:'g',availableQuantity:'150'},{food_id:'f',unit:'ml',availableQuantity:'800'}] as Lot[];
test('NI: scales exactly once, omits plans, handles missing and zero, and declines an unhelpful portion',()=>{
 const c=context(day,'','all');
 expect(c.before.kcal.value).toBe(500);
 expect(portionChoice(c,recipe).best).toBe(1.5);
 expect(project(c,recipe,1.5).kcal.value).toBe(875);
 expect(project(c,recipe,1.5).fiber).toMatchObject({value:6,partial:true});
 expect(project(context(day,'a','all'),recipe,1).kcal.value).toBe(250);
 expect(portionChoice(context(day,'','fiber'),recipe).best).toBeNull();
 expect(portionChoice(context({...day,targets:{calories:'400'}},'','all'),recipe).best).toBeNull();
 expect(portionChoice(context({...day,targets:{}},'','all'),recipe).best).toBeNull();
 expect(portionChoice(context({...day,entries:[],targets:{calories:'5000'}},'','all'),recipe).best).toBe(3);
 expect(portionChoice(context({...day,entries:[],targets:{calories:'60'}},'','all'),recipe).best).toBe(.25);
 expect(covered(recipe,1.5,lots).ready).toBe(1);
 expect(covered(recipe,2,lots).ready).toBe(0);
 expect(values({...item,fiberInfo:{partial:true,knownSum:null,withReferences:'0',estimated:false,covered:0,total:1}}).fiber).toEqual({partial:false,estimated:true,value:0});
 expect(values({...item,macroInfo:{carbs:{value:'65',reported:true}}}).carbs).toMatchObject({value:65,estimated:true});
 expect(ranked(c,[recipe],lots,true)[0].q).toBe(1.5);
});
test('NI: unknown activity stays separate, omission is reversible and partial days are excluded',()=>{
 const past={...day,complete:true,items:[{...item,recipeId:'r'}],training:true};
 const rows=[past,{...past,training:null,date:'2026-03-29'},{...past,complete:false},{...past,training:false,macroInfo:{protein:{value:'10',partial:true}}}];
 const stats=patterns(rows,'protein',past.date);
 expect(stats.active.count).toBe(0);expect(stats.rest.count).toBe(0);
 expect(stats.unknown.count).toBe(1);expect(stats.mean).toBe(-30);
 expect(stats.recipeIds).toEqual(['r']);
 expect(patterns(rows,'protein').retained).toHaveLength(2);
});
test('NI: date-bounded history is local and read only',async({request})=>{
 const url='/api/nutrition/analytics?summary=true&trendDetails=true&intelligence=true&start=2025-01-01&end=';
 const res=await request.get(url+'2025-03-31');
 expect(res.ok(),await res.text()).toBe(true);
 const days=(await res.json()).data;expect(days).toHaveLength(90);
 expect(days[0]).toHaveProperty('training');
 expect((await request.get(url+'2025-04-01')).status()).toBe(422);
});
test('NI: current recipe, substitution, stock, priorities and quantity reach the confirmation form without writing',async({page},info)=>{
 await mockDashboardApi(page);
 await page.clock.setFixedTime(new Date(date+'T12:00:00Z'));
 const errors:string[]=[],writes:string[]=[];let reads=0;
 page.on('pageerror',e=>errors.push(e.stack||e.message));
 page.on('request',req=>{if(req.url().includes('/api/nutrition/')&&req.method()!=='GET')writes.push(req.method())});
 const route=(path:string,data:unknown)=>page.route('**/api/nutrition/'+path,req=>req.fulfill({json:{ok:true,data}}));
 await route('diary?**',day);await route('inventory?**',lots);
 await route('energy?**',{date,status:'unavailable'});
 await route('trends/*?**',{status:'available',history:[]});
 await page.route('**/api/nutrition/recipes',req=>{reads++;return req.fulfill({json:{ok:true,data:[recipe,{...recipe,minutes:3,name:'Brzi',id:'s',versionId:'b'}]}})});
 await page.route('**/api/nutrition/analytics?**',req=>{
  const history=req.request().url().includes('intelligence=true');
  return req.fulfill({json:{ok:true,data:history?[{...day,date:'2026-03-29',complete:true,training:true,items:[{...item,recipeId:'r'}]},{...day,date:'2026-03-30',complete:true,training:true,items:[{...item,recipeId:'r'}]}]:[]}});
 });
 await page.goto('/#nutrition-overview');
 await page.getByRole('link',{name:/Pronađi obrok prema/}).click();
 const panel=page.locator('#nutrition-intelligence');
 await panel.locator('[data-plan=tools]').click();
 await expect(panel.locator('.pick')).toHaveCount(2);
 const qty=panel.locator('#qty');
 await expect(qty).toHaveValue('1,5');
 await expect(panel.locator('#result .delta b').first()).toHaveText('875');
 await expect(panel.locator('#result .delta b').last()).toContainText('≥ 6');
 await panel.locator('[data-mode=entry]').click();
 await panel.locator('[data-kind=recipe]').click();
 await expect(panel.getByRole('link',{name:'Otvori dnevnik'})).toBeVisible();
 await expect(panel.getByRole('link',{name:/Pregledaj unos/})).toHaveCount(0);
 await panel.locator('[data-mode=add]').click();
 for(const p of ['protein','kcal','fat','carbs','fiber','time','stock','all']){
  await panel.locator('#priority').selectOption(p);
  if(p==='time')await expect(panel.locator('#list .pick').first()).toContainText('Brzi');
 }
 await panel.locator('#parts summary').click();
 await expect(panel.locator('#parts')).toContainText('Na zalihi 150 g');
 for(const period of [28,90,7])await panel.locator('[data-span="'+period+'"]').click();
 await panel.getByText('Detalji i osjetljivost').click();
 await panel.locator('[data-field=omit]').selectOption('2026-03-30');
 await expect(panel.locator('#history')).toContainText('Sa svim danima');
 await panel.locator('[data-field=omit]').selectOption('');
 for(const width of [320,360,390,430,768,1366,1920]){
  await page.setViewportSize({width,height:844});
  await expect.poll(()=>panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  if([390,1366].includes(width)){
    await panel.evaluate(el=>el.scrollIntoView({block:'start'}));
    await page.screenshot({path:info.outputPath('ni-'+width+'.png')});
    await panel.locator('#projection').evaluate(el=>el.scrollIntoView({block:'start'}));
    await page.screenshot({path:info.outputPath('sim-'+width+'.png')});
  }
 }
 expect(reads).toBe(1);
 await panel.getByRole('button',{name:'Povećaj porciju'}).click();
 await expect(qty).toHaveValue('1,75');
 await panel.getByRole('link',{name:/Pregledaj unos/}).click();
 await expect(page.getByRole('dialog').getByLabel('Količina · porcija')).toHaveValue('1.75');
 await page.keyboard.press('Escape');
 expect(errors).toEqual([]);expect(writes).toEqual([]);
});

test('NI: stale responses, missing stock, changed recipe version and closed section',async({page})=>{
 await mockDashboardApi(page);
 await page.clock.setFixedTime(new Date(date+'T12:00:00Z'));
 const errors:string[]=[];
 page.on('pageerror',e=>errors.push(e.stack||e.message));
 let reads=0,version='1';
 await page.route('**/api/nutrition/recipes',r=>r.fulfill({json:{ok:true,data:[{...recipe,tags:[],steps:[],versionId:version}]}}));
 await page.route('**/api/nutrition/inventory?**',r=>r.fulfill({status:503,json:{detail:'QA'}}));
 await page.route('**/api/nutrition/diary?**',r=>{
  const selected=new URL(r.request().url()).searchParams.get('date');
  return r.fulfill({json:{ok:true,data:{...day,date:selected,entries:selected===date?[item]:[]}}});
 });
 await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{date,status:'unavailable'}}}));
 await page.route('**/api/nutrition/trends/*?**',r=>r.fulfill({json:{ok:true,data:{status:'available',history:[]}}}));
 let finish!:()=>void;
 const wait=new Promise<void>(resolve=>{finish=resolve});
 await page.route('**/api/nutrition/analytics?**',async r=>{
  const params=new URL(r.request().url()).searchParams;
  if(!params.has('intelligence'))return r.fulfill({json:{ok:true,data:[]}});
  const first=++reads===1;
  if(first)await wait;
  await r.fulfill({json:{ok:true,data:first?[{...day,complete:true,items:[]}]:[]}}).catch(()=>{});
 });
 await page.goto('/#nutrition-trends');
 const panel=page.locator('#nutrition-intelligence');
 await expect(panel).toBeVisible();
 expect(reads).toBe(0);
 await panel.locator('summary').first().click();
 await expect.poll(()=>reads).toBe(1);
 await page.getByRole('button',{name:'Prethodni datum',exact:true}).click();
 await panel.locator('[data-plan=tools]').click();
 await expect(panel.locator('#summary')).toContainText('0 unosa');
 await expect(panel.getByText(/Zalihe nisu dostupne/)).toBeVisible();
 finish();
 await expect(panel.locator('#sim-date option')).toHaveCount(1);
 await panel.locator('#qty').fill('2');
 version='2';
 await panel.getByRole('button',{name:'Osvježi izbor'}).click();
 await panel.locator('[data-plan=tools]').click();
 await expect(panel.locator('#qty')).not.toHaveValue('2');
 await expect(panel.locator('#sim-date option')).toHaveCount(1);
 await expect(panel.locator('.pick')).toContainText(recipe.name);
 await panel.locator('#findRecipe').click();
 await expect(page.getByRole('searchbox',{name:'Pretraži recepte'})).toHaveValue(recipe.name);
 await expect(page.locator('.recipe-card-name').first()).toContainText(recipe.name);
 expect(errors).toEqual([]);
});
for(const gesture of ['click','Enter']) isolatedTest('NI: QA serving travels from stored recipe to one confirmed diary entry with exact inventory change · '+gesture,async({page,request})=>{
 const suffix=crypto.randomUUID();
 const post=async(path:string,data:object)=>{
  const res=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
  expect(res.ok(),await res.text()).toBe(true);
  return (await res.json()).data;
 };
 const get=async(path:string)=>(await (await request.get('/api/nutrition'+path)).json()).data;
 const food=await post('/foods',{name:'NI QA '+suffix,source:'Test',nutrients});
 const stored=await post('/recipes',{name:'NI jelovnik '+suffix,category:'lunch',portions:'2',minutes:10,
    ingredients:[{foodId:food.id,quantity:'100'}],steps:['Pripremi.']});
 await mockDashboardApi(page);
 await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
 await page.route('**/api/nutrition/trends/*?**',r=>r.fulfill({json:{ok:true,data:{status:'available',history:[]}}}));
 await page.goto('/#nutrition-trends');
 const selected=await selectedStudioDay(page);
 await post('/inventory/receipts',{foodId:food.id,quantity:'500',location:'pantry',receivedOn:selected});
 const before=(await get('/diary?date='+selected)).entries.length;
 const inventory=async()=>Number((await get('/inventory')).find((l:Lot)=>l.food_id===food.id).availableQuantity);
 await page.getByRole('button',{name:'Planer obroka',exact:true}).click();
 const panel=page.locator('#nutrition-intelligence');
 await panel.locator('[data-plan=tools]').click();
 await panel.locator('#all').click();
 await panel.locator('#search').fill(stored.name);
 await panel.locator('#list .pick').first().click();
 await panel.locator('#qty').fill('1');
 await panel.getByRole('button',{name:'Povećaj porciju'}).click();
 await expect(panel.locator('#parts summary').filter({hasText:'potvrđeno 1/1'})).toBeVisible();
 const link=panel.getByRole('link',{name:/Pregledaj unos/});
 if(gesture==='Enter'){
  await link.focus();
  await expect(link).toBeFocused();
  await page.keyboard.press('Enter');
 }else await link.click();
 await expect(page.getByRole('dialog').getByLabel('Količina · porcija')).toHaveValue('1.25');
 expect(await inventory()).toBe(500);
 expect((await get('/diary?date='+selected)).entries).toHaveLength(before);
 await page.getByRole('dialog').getByRole('button',{name:'Potvrdi unos'}).click();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 const updated=await get('/diary?date='+selected);
 expect(updated.entries).toHaveLength(before+1);
 const logged=updated.entries.find((r:{name:string})=>r.name===stored.name);
 expect(Number(logged.nutrients.kcal)).toBe(312.5);
 expect(Number(logged.macroInfo.protein.value)).toBe(12.5);
 expect(Number(logged.fiberInfo.knownSum)).toBe(0);
 expect(await inventory()).toBe(437.5);
});
