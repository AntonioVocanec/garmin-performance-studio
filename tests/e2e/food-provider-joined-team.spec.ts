import {expect} from '@playwright/test';
import {isolatedTest as test} from './isolated-api';
import {mockDashboardApi,openRecipeIngredientPicker} from './fixtures';

for(const path of ['diary','recipe'])test('real candidate browser and API: '+path,async({page})=>{
 await mockDashboardApi(page);
 const capture=(suffix:string)=>page.waitForResponse(response=>
   response.request().method()==='POST'&&new URL(response.url()).pathname==='/api/nutrition/'+suffix);
 await page.setViewportSize({width:390,height:844});await page.goto(path==='diary'?'/#nutrition-overview':'/#nutrition-recipes');
 let p;
 if(path==='diary'){await page.getByRole('button',{name:/Dodaj unos/}).first().click();p=page.getByRole('dialog',{name:'Dodaj obrok'})}
 else {await page.getByText('Novi recept',{exact:true}).click();await page.getByLabel('Naziv',{exact:true}).fill('Integrirani test');p=await openRecipeIngredientPicker(page)}
 await p.getByRole('searchbox').first().fill('jaje');await p.getByRole('button',{name:'Pregledaj Egg, raw',exact:true}).click();
 const edit=page.getByRole('dialog',{name:path==='diary'?'Pregled deklaracije':'Nova namirnica za recept'});
 await expect(edit.getByLabel(/Energija.*100 g/).first()).toHaveValue('149');
 const savedFood=capture('foods');
 await edit.getByRole('button',{name:'Spremi i odaberi',exact:true}).click();await expect(edit).toBeHidden();
 const food=await savedFood;
 expect(food.status()).toBe(200);
 const nutrients=(await food.json()).data.nutritionData;
 expect(nutrients.matvaretabellen).toMatchObject({foodId:'02.001',release:'2026'});
 expect(nutrients.usda??null).toBeNull();
 if(path==='diary'){
   await p.locator('input[inputmode=decimal]:visible').first().fill('75');
   await expect(p.getByRole('textbox',{name:/Koli.ina.*g/})).toHaveValue('75');
   const shortage=capture('diary/entries');
   await p.getByRole('button',{name:'Potvrdi unos'}).click();
   expect((await shortage).status()).toBe(409);
   await expect(p.getByRole('alert')).toContainText('nedostaje 75 g');
   const savedEntry=capture('diary/entries');
   await p.getByRole('button',{name:'Spremi unatoč manjku'}).click();
   expect((await savedEntry).status()).toBe(200);
   await expect(p).toBeHidden();
 }else{
   await p.getByRole('textbox',{name:/novog sastojka.* g/}).fill('75');await p.getByRole('button',{name:'Dodaj sastojak',exact:true}).click();
   const savedRecipe=capture('recipes/review-and-save');
   await page.getByRole('button',{name:'Spremi recept',exact:true}).click();
   const response=await savedRecipe;
   expect(response.status()).toBe(200);
   expect((await response.json()).data.perPortion.kcal).toBe('111.75');
 }
});
