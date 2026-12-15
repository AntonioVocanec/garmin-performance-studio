import {test, expect, type APIRequestContext, type Locator, type Page} from '@playwright/test';
import {mockDashboardApi,openNewDiaryFood} from './fixtures';
const base='/api/nutrition/';
const api=async(request:APIRequestContext,path:string,data?:object)=>{
 const res=await request.fetch(base+path,{method:data?'POST':'GET',data,headers:{'Idempotency-Key':crypto.randomUUID()}});
 expect(res.ok(),await res.text()).toBe(true);return (await res.json()).data;
};
async function retry(page:Page,path:string,button:Locator){
 const keys:string[]=[],ids:string[]=[];
 await page.route('**'+base+path,async route=>{
  if(route.request().method()!=='POST')return route.continue();
  keys.push(route.request().headers()['idempotency-key']);
  const actual=await route.fetch();ids.push((await actual.json()).data.id);
  if(ids.length===1)return route.fulfill({status:503,json:{ok:false,error:'Audit lost response'}});
  return route.fulfill({response:actual});
 });
 for(let i=0;i<2;i++){
  const pending=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith(path),{timeout:8000});
  await button.click({timeout:6000});await pending;
  if(!i)await expect(button).toBeEnabled();
 }
 expect(ids[0]).toBeTruthy();expect(ids[1]).toEqual(ids[0]);
 expect(keys[0]).toBeTruthy();expect(keys[1]).toEqual(keys[0]);
}
test('manual food retry after lost acknowledgement',async({page,request})=>{
 await mockDashboardApi(page);await page.goto('/#nutrition-overview');
 const name='AuditFood';
 const editor=await openNewDiaryFood(page);
 await page.getByRole('textbox',{name:'Naziv',exact:true}).fill(name);
 await page.getByRole('textbox',{name:'Izvor podataka',exact:true}).fill('Synthetic label');
 await page.getByRole('textbox',{name:'Energija · kcal na 100 g',exact:true}).fill('100');
 await retry(page,'foods',editor.getByRole('button',{name:'Spremi i odaberi',exact:true}));
 const items=(await api(request,'foods')).filter((x:{name:string})=>x.name===name);
 expect(items.length).toBe(1);
});
async function recipe(request:APIRequestContext,name:string){
 const food=await api(request,'foods',{name:name+' ingredient',source:'QA',nutrients:{kcal:100}});
 return api(request,'recipes',{name,portions:1,minutes:1,ingredients:[{foodId:food.id,quantity:100}],steps:['Mix']});
}
test('duplicate recipe retry after lost acknowledgement',async({page,request})=>{
 const r=await recipe(request,'AuditRecipe');
 await mockDashboardApi(page);await page.goto('/#nutrition-recipes');
 const card=page.locator('.nutrition article').filter({has:page.getByRole('heading',{name:r.name,exact:true})});
 await retry(page,'recipes/'+r.id+'/duplicate',card.getByRole('button',{name:'Dupliciraj'}));
 const items=(await api(request,'recipes')).filter((x:{name:string})=>x.name===r.name+' · kopija');
 expect(items.length).toBe(1);
});
test('editing prepared meal with no portions retains its shortage flag',async({request})=>{
 const r=await recipe(request,'AuditPrepared'),date='2025-08-21';
 const plan=await api(request,'plan/entries',{date,meal:'lunch',recipeVersionId:r.versionId,portions:1,status:'prepared'});
 await api(request,'plan/entries/'+plan.id+'/consume',{expectedVersion:1,allowShortage:true});
 const entry=async()=>(await api(request,'diary?date='+date)).entries.find((e:{nutrients:{planId?:string}})=>e.nutrients.planId===plan.id);
 const first=await entry();
 await api(request,'diary/entries/'+first.id+'/quantity',{quantity:2,allowShortage:true});
 const after=await entry();
 expect(first.nutrients.stockShortages[0]?.quantity).toBe('1');
 expect(after.nutrients.consumeInventory).toBe(false);
 expect(after.nutrients.stockShortages[0]?.quantity).toBe('2');
});
