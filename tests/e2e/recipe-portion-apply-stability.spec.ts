import {test,expect} from '@playwright/test';
import {mockDashboardApi,openRecipeIngredientPicker,setRecipePortions} from './fixtures';
for(const width of [390,1366])test('recipe Apply stays under a stationary held pointer when a real nutrition preview finishes '+width,async({page,request},info)=>{
 await page.setViewportSize({width,height:844});await mockDashboardApi(page);
 const name='QA receive preview '+crypto.randomUUID(),id=crypto.randomUUID();
 const saved=await request.post('/api/nutrition/foods',{headers:{'Idempotency-Key':id},data:{name,source:'QA',nutrients:{kcal:120,protein:10},micronutrients:{'Vitamin C':{value:'12',unit:'mg'}}}});expect(saved.ok()).toBe(true);
 await page.goto('/#nutrition-recipes');await page.getByText('Novi recept',{exact:true}).click();
 await setRecipePortions(page,'12');const ing=await openRecipeIngredientPicker(page);await ing.getByRole('searchbox').first().fill(name);await ing.getByRole('button',{name:new RegExp(name)}).click();await ing.locator('input[inputmode=decimal]').fill('100');await ing.getByRole('button',{name:'Dodaj sastojak',exact:true}).click();await expect(ing).toBeHidden();
 const trigger=page.getByRole('button',{name:/^Broj porcija/}),dlg=page.getByRole('dialog',{name:'Broj porcija',exact:true}),apply=dlg.getByRole('button',{name:'Primijeni broj porcija'});await trigger.click();await expect(dlg).toBeVisible();
 let arrive!:(x:number)=>void,release!:()=>void;const got=new Promise<number>(resolve=>{arrive=resolve}),ready=new Promise<void>(resolve=>{release=resolve});
 await page.route('**/api/nutrition/recipes/nutrition-preview',async route=>{
  if(route.request().postDataJSON().portions!=='6')return route.continue();
  const actual=await route.fetch();arrive(actual.status());await ready;await route.fulfill({response:actual});
 });
 const input=dlg.getByLabel('Broj porcija',{exact:true});await input.fill('6');expect(await got).toBe(200);
 const read=(point?:{x:number,y:number})=>apply.evaluate((btn,p)=>{const a=btn.getBoundingClientRect(),x=p?.x??a.x+a.width/2,y=p?.y??a.y+a.height/2;return {x,y,inside:btn.contains(document.elementFromPoint(x,y)),top:a.top,h:innerHeight}},point);
 const area=await dlg.boundingBox();expect(area).not.toBeNull();await page.mouse.move(area!.x+area!.width/2,Math.min(800,area!.y+area!.height/2));
 let first=await read();for(let i=0;i<14&&!first.inside;i++){await page.mouse.wheel(0,first.y>first.h/2?240:-240);await page.waitForTimeout(100);first=await read()}
 expect(first.inside).toBe(true);await page.mouse.move(first.x,first.y);await page.mouse.down();const down=await read(first);
 release();await expect(dlg.getByRole('region',{name:'Vrijednosti po porciji'}).getByText('20 kcal',{exact:true})).toBeVisible();
 const rendered=await read(first);await page.mouse.up();await info.attach('stationary pointer and real response',{body:JSON.stringify({down,rendered}),contentType:'application/json'});
 expect(rendered.inside).toBe(true);await expect(dlg).toBeHidden();await expect(trigger).toHaveAttribute('aria-label',/6$/);await expect(trigger).toBeFocused();
});
