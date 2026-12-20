import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
for(const width of [390,1366])test('edit weighed egg declaration, save canonical values, reopen '+width, async({page,context,baseURL})=>{
 const origin=new URL(baseURL!).origin;
 await context.route('**/*',r=>new URL(r.request().url()).origin===origin && !new URL(r.request().url()).pathname.startsWith('/api/') && r.request().method()==='GET'?r.continue():r.abort());
 await page.route('**/api/**',r=>r.fulfill({json:{ok:true,data:[]}}));
 await mockDashboardApi(page);
 const nutrients={kcal:'150',fat:'0',carbs:'1',protein:'12',fiber:null,sugars:null,addedSugars:null,saturatedFat:null};
 let food:any={id:'synthetic-egg',name:'Jaje test',state:'label',source:'USDA FoodData Central – /100 g',sourceId:'1234',unit:'piece',gramsPerUnit:'50',version:2,minimumQuantity:'2',
 nutrients,allergens:[],dietaryTags:[],allergensKnown:false, nutritionData:{basis:'100g',carbDefinition:'unknown',energyMethod:'unknown',usda:{description:'Egg test',dataType:'Foundation',nutrients,energyMethod:'unknown',carbDefinition:'unknown'}},micronutrients:{Kalcij:{unit:'mg',value:'55.123'}}};
 const writes:any[]=[];
 await page.route('**/api/nutrition/foods',r=>r.fulfill({json:{ok:true,data:[food]}}));
 await page.route('**/api/nutrition/foods/synthetic-egg',r=>{
  const b=r.request().postDataJSON();writes.push(b);food={...food,...b,version:food.version+1};
  return r.fulfill({json:{ok:true,data:food}});
 });
 await page.setViewportSize({width,height:844});await page.goto('/#nutrition-catalog');
 const row=page.locator('.catalog-row').filter({hasText:'Jaje test'});
 const edit=row.getByRole('button',{name:'Uredi deklaraciju'});
 async function open(){if(!await edit.isVisible())await row.getByRole('button',{name:/Detalji namirnice/}).click();await edit.click()}
 await open();
 const d=page.getByRole('dialog',{name:'Uredi deklaraciju'}), selector=d.getByLabel('Prikaz i unos deklaracije');
 await selector.selectOption('piece');
 const kcal=d.locator('[data-key=kcal] input');
 await expect(kcal).toHaveValue('75');
 await expect(d.locator('[data-key=fiber] input')).toHaveValue('');
 await expect(d.locator('[data-key=fat] input')).toHaveValue('0');
 await d.locator('summary').filter({hasText:'Mikronutrijenti'}).click();
 const micro=d.getByLabel('Vrijednost po komadu: Kalcij');
 await expect(micro).toHaveValue('27.5615');
 await kcal.fill('78,75');await micro.fill('30,25');
 await selector.selectOption('100g');await expect(kcal).toHaveValue('157.5');
 await selector.selectOption('piece');
 await d.getByRole('button',{name:'Spremi novu verziju'}).click();await expect(d).toBeHidden();
 expect(writes).toHaveLength(1);
 expect(writes[0]).toMatchObject({unit:'piece',gramsPerUnit:'50',minimumQuantity:'2',sourceId:'1234',expectedVersion:2,nutrients:{kcal:'157.5',fiber:null,fat:'0'},micronutrients:{Kalcij:{unit:'mg',value:'60.5'}}});
 await open();await expect(selector).toHaveValue('piece');await expect(kcal).toHaveValue('78.75');
 await selector.selectOption('100g');await expect(kcal).toHaveValue('157.5');
 await page.keyboard.press('Escape');await open();await expect(selector).toHaveValue('piece');
});
