import type {Page} from '@playwright/test';
import {test,expect} from './smoke-review-static-guard';
import {mockDashboardApi,openRecipeIngredientPicker} from './fixtures';
const mk=(id:string,name:string,preferredQuantityUnit?:'g'|'piece',gramsPerUnit:string|null='50')=>({id,name,unit:'piece',gramsPerUnit,state:'label',source:'Synthetic declaration',sourceId:null,
 version:1,minimumQuantity:'0',allergens:[],allergensKnown:false,dietaryTags:[],nutrients:{kcal:'150',protein:'12',fat:'0',carbs:'1',fiber:null},nutritionData:{basis:'100g',preferredQuantityUnit}});
async function setup(page:Page,baseURL:string,preferred:'g'|'piece'='g'){
 const origin=new URL(baseURL).origin;
 await page.context().route('**/*',r=>new URL(r.request().url()).origin===origin && !new URL(r.request().url()).pathname.startsWith('/api/') && r.request().method()==='GET'?r.fallback():r.abort());
 await page.route('**/api/**',r=>r.fulfill({json:{ok:true,data:[]}}));
 await mockDashboardApi(page);
 const egg=mk('egg','Jaje test',preferred);
 const unknown=mk('unknown','Jaje bez mase',undefined,null);
 let recipes:any[]=[],entries:any[]=[];
 const diaryPosts:any[]=[],recipePosts:any[]=[],foodPatches:any[]=[];
 await page.route('**/api/nutrition/profile',r=>r.fulfill({json:{ok:true,data:{version:1}}}));
 await page.route('**/api/nutrition/diary?**',r=>r.fulfill({json:{ok:true,data:{date:new URL(r.request().url()).searchParams.get('date'),complete:false,entries,nutrients:{kcal:'150',protein:'12',carbs:'1',fat:'0',fiber:null},targets:{calories:2000}}}}));
 await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{date:new URL(r.request().url()).searchParams.get('date'),status:'unavailable'}}}));
 await page.route('**/api/nutrition/foods',r=>r.fulfill({json:{ok:true,data:[egg,unknown]}}));
 await page.route('**/api/nutrition/foods/egg',r=>{
   const body=r.request().postDataJSON(); foodPatches.push(body);
   Object.assign(egg,body,{version:egg.version+1});return r.fulfill({json:{ok:true,data:egg}});
 });
 await page.route('**/api/nutrition/recipes',r=>r.fulfill({json:{ok:true,data:recipes}}));
 await page.route('**/api/nutrition/diary/entries',r=>{
   const b=r.request().postDataJSON(); diaryPosts.push(b);
   entries=[{id:'one',name:egg.name,meal:b.meal,unit:'piece',quantity:b.quantity,quantityEditable:true,
     nutrients:{...egg.nutrients,kcal:String(+b.quantity*75),quantityInputUnit:b.quantityInputUnit,sourceKind:'food',provenance:{gramsPerUnit:egg.gramsPerUnit}}}];
   return r.fulfill({json:{ok:true,data:{entryId:'one',shortages:[],date:b.date}}});
 });
 await page.route('**/api/nutrition/recipes/review-and-save',r=>{
   const b=r.request().postDataJSON();recipePosts.push(b);
   const v={...b,id:'r',version:1,versionId:'v1',perPortion:{kcal:'112.5'},nutrients:{kcal:'112.5'},
     cookingIngredients:[{name:egg.name,unit:'g',quantity:'75'}]};
   recipes=[v];return r.fulfill({json:{ok:true,data:v}});
 });
 return {egg,diaryPosts,recipePosts,foodPatches};
}
async function pickDiary(page:Page,name='Jaje test'){
 const add=page.getByRole('button',{name:/Dodaj unos/}).first();
 await add.press('Enter');
 const dialog=page.getByRole('dialog',{name:'Dodaj obrok'});
 const search=dialog.getByRole('searchbox').first();
 await search.fill(name);
 await dialog.getByRole('list',{name:/Prona.ene namirnice/}).getByRole('button',{name:new RegExp(name)}).click();
 return dialog;
}
for(const width of [390,1366])test('one saved food preference, diary and recipe quantity plus exact retained units at '+width,async({page,baseURL})=>{
 const f=await setup(page,baseURL!);
 await page.setViewportSize({width,height:844});
 // A fresh device reads the server preference; an old local value must not win.
 await page.addInitScript(()=>localStorage.setItem('studio.nutrition.label-basis.v1.egg','piece'));
 await page.goto('/#nutrition-overview');
 const d=await pickDiary(page);
 await expect(d.getByLabel(/Jedinica koli/)).toHaveValue('g');
 await d.locator('input[inputmode=decimal]:visible').first().fill('75');
 await expect(d.getByText(/112,5 kcal/)).toBeVisible();
 await d.getByLabel(/Jedinica koli/).selectOption('piece');
 await expect(d.locator('input[inputmode=decimal]:visible').first()).toHaveValue('1.5');
 await d.getByLabel(/Jedinica koli/).selectOption('g');
 await expect(d.locator('input[inputmode=decimal]:visible').first()).toHaveValue('75');
 await d.getByRole('button',{name:'Potvrdi unos'}).click();
 await expect(d).toBeHidden();
 expect(f.diaryPosts).toHaveLength(1);
 expect(f.diaryPosts[0]).toMatchObject({sourceId:'egg',quantity:'1.5',quantityInputUnit:'g'});
 const entry=page.getByRole('button',{name:/Detalji unosa.*Jaje test/});
 await expect(entry).toContainText('75 g');
 await entry.click();
 await expect(page.getByRole('dialog',{name:'Detalji unosa'}).locator('input[inputmode=decimal]:visible').first()).toHaveValue('75');
 await page.keyboard.press('Escape');
 await page.goto('/#nutrition-recipes');
 await page.getByText('Novi recept',{exact:true}).click();
 await page.getByLabel('Naziv',{exact:true}).fill('Izvagani recept');
 const picker=await openRecipeIngredientPicker(page);
 await picker.getByRole('searchbox').fill('Jaje test');
 await picker.getByRole('list',{name:/Prona.eni sastojci/}).getByRole('button',{name:/Jaje test/}).click();
 await expect(picker.getByLabel(/Jedinica koli/)).toHaveValue('g');
 await picker.getByLabel(/Koli.ina novog sastojka.* g/).fill('75');
 await expect(picker.getByText(/113 kcal/)).toBeVisible();
 await picker.getByRole('button',{name:'Dodaj sastojak',exact:true}).click();
 await expect(page.locator('.nutrition-ingredient').getByLabel(/Koli.ina.* g/)).toHaveValue('75');
 await page.getByRole('button',{name:'Spremi recept',exact:true}).click();
 await expect.poll(()=>f.recipePosts.length).toBe(1);
 expect(f.recipePosts[0].ingredients).toMatchObject([{foodId:'egg',quantity:'1.5',quantityInputUnit:'g'}]);
});
test('switch in the catalog, read new default after reload, and refuse unknown mass on both surfaces',async({page,baseURL})=>{
 const f=await setup(page,baseURL!,'piece');
 await page.goto('/#nutrition-catalog');
 await page.getByRole('searchbox',{name:/Pretra.i katalog/}).fill('Jaje test');
 const row=page.locator('.catalog-row').filter({hasText:'Jaje test'});
 await row.getByRole('button',{name:/Detalji namirnice/}).click();
 const edit=row.getByRole('button',{name:'Uredi deklaraciju'});
 await edit.click();
 const editor=page.getByRole('dialog',{name:'Uredi deklaraciju'});
 await expect(editor.getByLabel('Prikaz i unos deklaracije')).toHaveValue('piece');
 await editor.getByLabel('Prikaz i unos deklaracije').selectOption('100g');
 await editor.getByRole('button',{name:'Spremi novu verziju'}).click();
 await expect(editor).toBeHidden();
 expect(f.foodPatches[0]).toMatchObject({unit:'piece',gramsPerUnit:'50',nutritionData:{preferredQuantityUnit:'g'}});
 await page.goto('/#nutrition-overview');
 const d=await pickDiary(page,'Jaje bez mase');
 await expect(d.getByLabel(/Jedinica koli/)).toHaveCount(0);
 await expect(d.getByRole('textbox',{name:/Koli.ina.*kom/})).toBeVisible();
 await expect(d.getByText(/Za unos u gramima prvo potvrdi/)).toBeVisible();
 await page.goto('/#nutrition-recipes');
 await page.getByText('Novi recept',{exact:true}).click();
 const picker=await openRecipeIngredientPicker(page);
 await picker.getByRole('searchbox').fill('Jaje bez mase');
 await picker.getByRole('list',{name:/Prona.eni sastojci/}).getByRole('button',{name:/Jaje bez mase/}).click();
 await expect(picker.getByLabel(/Jedinica koli/)).toHaveCount(0);
 await expect(picker.getByLabel(/Koli.ina novog sastojka.*kom/)).toBeVisible();
 expect(f.diaryPosts).toHaveLength(0);expect(f.recipePosts).toHaveLength(0);
});

