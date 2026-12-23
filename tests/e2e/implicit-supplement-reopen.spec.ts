import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test('removing a meal from a completed diary restores automatic but not manually confirmed supplement dose',async({page,request})=>{
 await mockDashboardApi(page);
 await page.goto('/#nutrition-overview');
 await expect(page.getByRole('heading',{name:'Dnevnik prehrane',exact:true})).toBeVisible();
 const day=await page.locator('#date').inputValue(),base='/api/nutrition/';
 const req=async(method:string,path:string,data?:unknown)=>{
  const response=await request.fetch(base+path,{method,headers:{'Idempotency-Key':crypto.randomUUID()},data});
  expect(response.ok(),await response.text()).toBe(true);return (await response.json()).data;
 };
 const earlier=new Date(Date.parse(day+'T12:00:00Z')-86400000).toISOString().slice(0,10); const b=(await req('POST','supplements/catalogue',{declaration:{name:'R56 capsule',unit:'capsule',servingSize:1,basis:'serving',ingredients:[{name:'Copper',amount:2,unit:'mg'}]},tracking:true,quantity:10})).bottle;
 for(const [meal,status] of [['breakfast',''],['lunch','taken'],['dinner','skipped']]){
  const slot=(await req('POST','supplements/schedules',{start:earlier,weekdays:[0,1,2,3,4,5,6],bottleId:b.id,meal,quantity:1})).slotId;
  if(status)await req('POST','supplements/schedules/'+slot+'/dose',{day,status,expectedMeal:meal,expectedBottleId:b.id,expectedDeclarationId:b.declarationId,expectedQuantity:1});
 }
 const f=await req('POST','foods',{name:'R56 porridge',source:'synthetic',nutrients:{kcal:100}});
 await req('POST','diary/entries',{date:day,meal:'dinner',kind:'food',sourceId:f.id,quantity:10,consumeInventory:false});
 const token=(await req('GET','diary?date='+day)).supplementCompletion.token;
 await req('PUT','diary/days/'+day,{complete:true,supplementPlan:token});
 await page.reload();
 await expect(page.getByRole('switch',{name:'Dnevnik je potpun'})).toHaveAttribute('aria-checked','true');
 const other=await page.context().newPage();
 await mockDashboardApi(other);await other.goto('/#nutrition-overview');
 await other.locator('#date').fill(earlier);await other.locator('#date').press('Tab');
 await expect(other.locator('.nutrition-toolbar time')).toHaveAttribute('datetime',earlier);
 const summary=other.locator('summary').filter({hasText:'Dodaci prehrani'}).first();
 if(!await summary.evaluate(el=>el.parentElement!.hasAttribute('open')))await summary.press('Enter');
 await expect(other.getByText(/^Na zalihi 8 kaps/).first()).toBeVisible();
 const entry=page.getByRole('button',{name:/Detalji unosa.*R56 porridge/});
 await expect(entry).toHaveCount(1); await entry.click();
 const action=page.locator('dialog[open] button.nutrition-delete-entry');
 await expect(action).toBeVisible(); await expect(action).toHaveText(/Obri.i unos/); await action.press('Enter');
 await expect(action).toHaveText(/Obri.i$/); await action.press('Enter');
 await expect(entry).toHaveCount(0);
 await expect(page.getByRole('switch',{name:'Dnevnik je otvoren'})).toHaveAttribute('aria-checked','false');
 await expect(page.locator('#supplement-completion-note')).toContainText(/Uzeto.{1,4}\(1\)/);
 const diary=await req('GET','diary?date='+day), bottles=await req('GET','supplements/catalogue');
 const statuses=Object.fromEntries(diary.supplements.map((e:any)=>[e.meal,e.status]));
 expect(statuses).toEqual({breakfast:'planned',lunch:'taken',dinner:'skipped'});
 expect(bottles.find((x:any)=>x.id===b.id).stock).toBe('9');
 await expect(other.getByText(/^Na zalihi 9 kaps/).first()).toBeVisible({timeout:4200});
 await other.close();
});
