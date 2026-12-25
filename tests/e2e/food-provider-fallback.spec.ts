import {test,expect,type Page} from '@playwright/test';
import {mockDashboardApi,openRecipeIngredientPicker} from './fixtures';
import {readFileSync} from 'node:fs';
const egg=JSON.parse(readFileSync('tests/fixtures/matvaretabellen-2026-egg.json','utf8'));
const fallback={sourceId:'02.001',name:'Egg, raw',provider:'matvaretabellen',release:'2026'};
const healthy={sourceId:'100',name:'Healthy banana',provider:'usda',release:'syn-local',dataType:'Foundation'};
async function setup(page:Page,baseURL:string){
 const origin=new URL(baseURL).origin;
 await page.context().route('**/*',r=>new URL(r.request().url()).origin===origin && !new URL(r.request().url()).pathname.startsWith('/api/') && r.request().method()==='GET'?r.continue():r.abort());
 await page.route('**/api/**',r=>r.fulfill({json:{ok:true,data:[]}}));
 await mockDashboardApi(page);
 let foods:any[]=[];
 const posts:any[]=[],queries:string[]=[],previews:string[]=[];
 await page.route('**/api/nutrition/profile',r=>r.fulfill({json:{ok:true,data:{version:1}}}));
 await page.route('**/api/nutrition/diary?**',r=>r.fulfill({json:{ok:true,data:{date:new URL(r.request().url()).searchParams.get('date'),complete:false,entries:[],nutrients:{kcal:'0',protein:'0',carbs:'0',fat:'0',fiber:'0'},targets:{calories:2000}}}}));
 await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{date:new URL(r.request().url()).searchParams.get('date'),status:'unavailable'}}}));
 await page.route('**/api/nutrition/foods',r=>{
   if(r.request().method()==='POST'){
     const b=r.request().postDataJSON();posts.push(b);
     const food={...b,id:'one-egg',version:1};foods=[food];
     return r.fulfill({json:{ok:true,data:food}});
   }
   return r.fulfill({json:{ok:true,data:foods}});
 });
 await page.route('**/api/nutrition/food-search?*',r=>{
   const url=new URL(r.request().url());queries.push(url.searchParams.get('q')!);
   expect(url.searchParams.get('provider')).toBe('auto');
   return r.fulfill({json:{ok:true,data:[fallback]}});
 });
 await page.route('**/api/nutrition/food-imports/matvaretabellen/02.001/preview',r=>{
   previews.push('matvaretabellen');
   return r.fulfill({json:{ok:true,data:egg}});
 });
 await page.route('**/api/nutrition/food-imports/02.001/preview',r=>{
   previews.push('wrong-usda');
   return r.fulfill({status:404,json:{ok:false}});
 });
 return {posts,queries,previews};
}
async function openDiary(page:Page){
 await page.goto('/#nutrition-overview');
 await page.getByRole('button',{name:/Dodaj unos/}).first().press('Enter');
 return page.getByRole('dialog',{name:'Dodaj obrok'});
}
for(const width of [390,1366])test('fallback in Moj dan preserves weighed-piece preference '+width,async({page,baseURL})=>{
 const f=await setup(page,baseURL!);
 await page.setViewportSize({width,height:844});
 const d=await openDiary(page);
 await d.getByRole('searchbox').first().fill('jaje');
 const list=d.getByRole('region',{name:'Rezultati pretrage'});
 await expect(list.getByText('Izvor podataka',{exact:true})).toBeVisible();
 await expect(list.getByText('Matvaretabellen 2026',{exact:true})).toBeHidden();
 await list.getByText('Izvor podataka',{exact:true}).click();
 await expect(list.getByText('Matvaretabellen 2026',{exact:true})).toBeVisible();
 await expect(list.getByText(/nije dostupna/i)).toHaveCount(0);
 await list.getByRole('button',{name:'Pregledaj Egg, raw'}).click();
 const edit=page.getByRole('dialog',{name:'Pregled deklaracije'});
 await expect(edit.getByLabel('Naziv',{exact:true})).toHaveValue('Egg, raw');
 await expect(edit.getByText(/100 g jestivog dijela/).first()).toBeVisible();
 await expect(edit.getByLabel(/Energija.*100 g/).first()).toHaveValue('149');
 await edit.getByLabel('Inventarna jedinica').selectOption('piece');
 const grams=edit.getByLabel('Grama po komadu');
 await expect(grams).toHaveValue('');
 await expect(grams).toHaveAttribute('required','');
 await grams.fill('50');
 await edit.getByRole('button',{name:'Spremi i odaberi',exact:true}).click();
 await expect(d.getByLabel(/Jedinica koli/)).toHaveValue('piece');
 await d.getByLabel(/Jedinica koli/).selectOption('g');
 await d.locator('input[inputmode=decimal]:visible').first().fill('75');
 await expect(d.getByText(/111,8 kcal/)).toBeVisible();
 expect(f.previews).toEqual(['matvaretabellen']);
 expect(f.queries).toContain('jaje');
 expect(f.posts).toHaveLength(1);
 expect(f.posts[0]).toMatchObject({sourceId:'02.001',unit:'piece',gramsPerUnit:'50',nutrients:{kcal:'149',fiber:'0.0'},nutritionData:{preferredQuantityUnit:'piece',matvaretabellen:{release:'2026',foodId:'02.001'}}});
 expect(f.posts[0].nutritionData.usda).toBeUndefined();
});
for(const width of [390,1366])test('fallback in recipe preserves imported identity and grams '+width,async({page,baseURL})=>{
 const f=await setup(page,baseURL!);
 await page.setViewportSize({width,height:844});
 await page.goto('/#nutrition-recipes');
 await page.getByText('Novi recept',{exact:true}).click();
 await page.getByLabel('Naziv',{exact:true}).fill('Testni recept');
 const picker=await openRecipeIngredientPicker(page);
 await picker.getByRole('searchbox').fill('jaje');
 await picker.getByRole('button',{name:'Pregledaj Egg, raw'}).click();
 const d=page.getByRole('dialog',{name:'Nova namirnica za recept'});
 await expect(d.getByText(/Norwegian Food Safety Authority/)).toBeVisible();
 await d.getByRole('button',{name:'Spremi i odaberi',exact:true}).click();
 await expect(d).toBeHidden();
 await picker.getByRole('textbox',{name:/novog sastojka.* g/}).fill('100');
 await expect(picker.getByText(/149 kcal/)).toBeVisible();
 await picker.getByRole('button',{name:'Dodaj sastojak',exact:true}).click();
 await expect(picker).toBeHidden();
 await expect(page.locator('.nutrition-ingredient')).toContainText('Egg, raw');
 expect(f.previews).toEqual(['matvaretabellen']);
 expect(f.posts).toHaveLength(1);
 expect(f.posts[0]).toMatchObject({unit:'g',gramsPerUnit:null,nutritionData:{matvaretabellen:{foodId:'02.001'}}});
});
test('late fallback does not override newer search; both unavailable is truthful',async({page,baseURL})=>{
 await setup(page,baseURL!);
 let release!:()=>void;
 const wait=new Promise<void>(resolve=>{release=resolve});
 let old=false;
 await page.route('**/api/nutrition/food-search?*',async r=>{
   const q=new URL(r.request().url()).searchParams.get('q');
   if(q==='jaje'){old=true;await wait;return r.fulfill({json:{ok:true,data:[fallback]}}).catch(()=>{})}
   if(q==='banana')return r.fulfill({json:{ok:true,data:[healthy]}});
   return r.fulfill({status:503,json:{ok:false,error:'Synthetic unavailable'}});
 });
 const d=await openDiary(page);
 const input=d.getByRole('searchbox').first();
 try{
   await input.fill('jaje');await expect.poll(()=>old).toBe(true);
   await input.fill('banana');
   await expect(d.getByRole('button',{name:'Pregledaj Healthy banana'})).toBeVisible();
   release();
   await expect(d.getByRole('button',{name:'Pregledaj Egg, raw'})).toHaveCount(0);
   await expect(d.getByRole('button',{name:'Pregledaj Healthy banana'})).toBeVisible();
   await input.fill('nedostupno');
   await expect(d.getByText(/Pretraga namirnica trenutno nije dostupna/)).toBeVisible();
   await expect(d.getByText(/USDA je nedostupan/)).toHaveCount(0);
 }finally{release()}
});
for (const flow of ['diary','recipe']) test('expired catalogue preview cannot be imported in '+flow,async({page,baseURL})=>{
 const f=await setup(page,baseURL!);
 await page.route('**/api/nutrition/food-imports/matvaretabellen/02.001/preview',r=>r.fulfill({json:{ok:true,data:{...egg,release:'2027'}}}));
 let search;
 if(flow==='diary'){
   search=await openDiary(page);
 } else {
   await page.goto('/#nutrition-recipes');
   await page.getByText('Novi recept',{exact:true}).click();
   await page.getByLabel('Naziv',{exact:true}).fill('Testni recept');
   search=await openRecipeIngredientPicker(page);
 }
 await search.getByRole('searchbox').first().fill('jaje');
 await search.getByRole('button',{name:'Pregledaj Egg, raw'}).click();
 await expect(search.getByText(/Zapis se u meduvremenu promijenio/)).toBeVisible();
 await expect(search.getByRole('button',{name:'Pregledaj Egg, raw'})).toHaveCount(0);
 await expect(page.getByRole('dialog',{name:flow==='diary'?'Pregled deklaracije':'Nova namirnica za recept'})).toHaveCount(0);
 expect(f.posts).toHaveLength(0);
});



for (const flow of ['diary','recipe']) test('healthy USDA keeps original detail on '+flow,async({page,baseURL})=>{
 const f=await setup(page,baseURL!);
 const nutrient={kcal:'97',protein:'1',fat:'0.3',carbs:'23',fiber:'2',sugars:null,addedSugars:null,saturatedFat:null};
 const draft={sourceId:'100',provider:healthy.provider,release:healthy.release,source:'USDA FoodData Central – /100 g',nutrients:nutrient,micronutrients:{},
   nutritionData:{usda:{catalogVersion:healthy.release,description:'Healthy banana',dataType:'Foundation',nutrients:nutrient,carbDefinition:'total_including_fiber',energyMethod:'usda_1008'},
   carbDefinition:'total_including_fiber',energyMethod:'usda_1008',originalValues:[]}};
 await page.route('**/api/nutrition/food-search?*',r=>r.fulfill({json:{ok:true,data:[healthy]}}));
 await page.route('**/api/nutrition/food-imports/local-usda/100/preview?release=syn-local',r=>r.fulfill({json:{ok:true,data:draft}}));
 let picker;
 if(flow==='diary') picker=await openDiary(page); else {
   await page.goto('/#nutrition-recipes');
   await page.getByText('Novi recept',{exact:true}).click();
   await page.getByLabel('Naziv',{exact:true}).fill('Testni recept');
   picker=await openRecipeIngredientPicker(page);
 }
 await picker.getByRole('searchbox').first().fill('banana');
 await picker.getByRole('button',{name:'Pregledaj Healthy banana'}).click();
 const edit=page.getByRole('dialog',{name:flow==='diary'?'Pregled deklaracije':'Nova namirnica za recept'});
 await expect(edit.getByLabel('Naziv',{exact:true})).toHaveValue('Healthy banana');
 await expect(edit.getByLabel(/Energija.*100 g/).first()).toHaveValue('97');
 await edit.getByRole('button',{name:'Spremi i odaberi',exact:true}).click();
 await expect(edit).toBeHidden();
 expect(f.posts).toHaveLength(1);
 expect(f.posts[0].nutritionData.usda.description).toBe('Healthy banana');
 expect(f.posts[0].nutritionData.matvaretabellen).toBeUndefined();
 expect(f.previews).toHaveLength(0);
});
