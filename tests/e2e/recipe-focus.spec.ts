import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test('new recipe hides the library and discard requires a confirmation',async({page,request})=>{
 const name='Synthetic saved recipe '+crypto.randomUUID().slice(0,8);
 const post=async(path:string,data:object)=>{const res=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});expect(res.ok(),await res.text()).toBe(true);return (await res.json()).data};
 const food=await post('/foods',{name:'Synthetic oats '+name,source:'Synthetic',nutrients:{kcal:'365'}});
 await post('/recipes',{name,portions:1,ingredients:[{foodId:food.id,quantity:100}],steps:['Mix']});
 await mockDashboardApi(page);await page.setViewportSize({width:390,height:844});await page.goto('/#nutrition-recipes');
 const list=page.locator('.recipe-library .nutrition-grid');const card=list.getByRole('heading',{name,exact:true});await expect(card).toBeVisible();
 const trigger=page.locator('.new-recipe > summary');await trigger.click();await expect(list).toHaveCount(0);await expect(page.getByText('Spremljeni recepti',{exact:true})).toHaveCount(0);await expect(page.getByRole('searchbox',{name:'Pretraži recepte'})).toHaveCount(0);
 const field=page.locator('.new-recipe').getByLabel('Naziv',{exact:true});await field.fill('Unsaved new recipe');
 await expect(trigger).toContainText('Natrag na recepte');await trigger.click();
 const confirm=page.getByRole('dialog',{name:'Odustati od izrade recepta?'});await expect(confirm).toBeVisible();await expect(confirm.getByRole('button',{name:'Zatvori',exact:true})).toHaveCount(0);await expect(confirm.getByText('Nespremljeni recept bit će izgubljen.')).toBeVisible();
 await confirm.getByRole('button',{name:'Nastavi',exact:true}).click();await expect(confirm).toBeHidden();await expect(field).toHaveValue('Unsaved new recipe');await expect(list).toHaveCount(0);
 await trigger.click();await confirm.getByRole('button',{name:'Odustani',exact:true}).click();await expect(confirm).toHaveCount(0);await expect(card).toBeVisible();await expect(trigger).toBeFocused();
 await trigger.click();await expect(field).toHaveValue('');await expect(list).toHaveCount(0);
});
