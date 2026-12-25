import {expect,test,type Page,type APIRequestContext} from '@playwright/test';
import {selectedStudioDay, mockDashboardApi} from './fixtures';

async function openMeal(page:Page,request:APIRequestContext,unit:'piece'|'ml',grams:number|null,otherMass:number|null) {
  const name='Proba'+crypto.randomUUID().slice(0,8);
  async function food(label:string,gramsPerUnit:number|null) {
    const response=await request.post('/api/nutrition/foods',{data:{name:name+' '+label,unit,gramsPerUnit,
      nutritionData:{basis:'100g'},source:'Sintetička deklaracija',nutrients:{kcal:100}}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  }
  const a=await food('A',unit==='piece'?50:2),b=await food('B',otherMass),unknown=await food('C',null),secondUnknown=await food('D',null);
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/ai/meal',r=>r.fulfill({json:{ok:true,data:{items:[{name,searchName:name,grams,note:null}]}}}));
  const writes:{entries:unknown[]}[]=[],lookups:string[]=[];
  await page.route('**/api/nutrition/food-search?**',r=>{lookups.push(r.request().url());return r.fulfill({json:{ok:true,data:[]}})});
  page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/diary/ai-meal-entries'))writes.push(r.postDataJSON())});
  await page.goto('/#nutrition-overview');
  const day=await selectedStudioDay(page);
  await page.getByRole('button',{name:/Radnje obroka.*Ručak/}).click();
  await page.getByRole('button',{name:'Unesi preko AI-ja'}).click();
  const dialog=page.getByRole('dialog',{name:'Unesi preko AI-ja'});
  await dialog.getByRole('textbox').fill(name+' probni opis');
  const submit=dialog.getByRole('button',{name:'Obradi opis'});await expect(submit).toBeEnabled();await submit.press('Enter');
  const row=dialog.getByRole('group',{name,exact:true});
  const choose=(f:{name:string})=>row.getByRole('button',{name:new RegExp(f.name+' ')}).click();
  return {a,b,unknown,secondUnknown,day,name,dialog,choose,amount:row.locator('input[inputmode=decimal]'),
    include:row.getByRole('checkbox'),accept:dialog.getByRole('button',{name:/^Prihvati/}),writes,lookups};
}

for(const unit of ['piece','ml'] as const) {
  test('correct amount follows the newly chosen '+unit+' declaration all the way into the diary',async({page,request})=>{
    const f=await openMeal(page,request,unit,100,unit==='piece'?25:0.8);
    await f.choose(f.a);await expect(f.amount).toHaveValue(unit==='piece'?'2':'50');await f.include.check();
    await f.choose(f.b);const expected=unit==='piece'?'4':'125';
    expect.soft(await f.amount.inputValue()).toBe(expected);await expect(f.include).not.toBeChecked();
    await f.amount.fill('3');await f.choose(f.b);await expect(f.amount).toHaveValue('3');
    await f.choose(f.unknown);expect.soft(await f.amount.inputValue()).toBe('');
    await f.include.check();expect.soft(await f.accept.isDisabled()).toBe(true);
    await f.choose(f.a);await f.choose(f.b);await f.include.check();await f.accept.press('Enter');
    await expect(f.dialog).toHaveCount(0);expect(f.lookups).toHaveLength(0);expect(f.writes).toHaveLength(1);
    expect.soft(f.writes[0].entries).toEqual([{kind:'food',foodId:f.b.id,expectedVersion:f.b.version,unit,quantity:expected}]);
    const diary=(await (await request.get('/api/nutrition/diary?date='+f.day)).json()).data;
    const entries=diary.entries.filter((e:{name:string})=>e.name.startsWith(f.name));
    expect(entries).toHaveLength(1);expect.soft(entries[0]).toMatchObject({name:f.b.name,quantity:expected,nutrients:{kcal:'100',sourceId:f.b.id}});
  });
}
test('without an estimate, preserve a reviewed amount for the same basis but never copy another unknown piece size',async({page,request})=>{
  const f=await openMeal(page,request,'piece',null,50);
  await f.choose(f.a);expect(await f.amount.inputValue()).toBe('');
  await f.amount.fill('3');await f.choose(f.a);expect(await f.amount.inputValue()).toBe('3');
  await f.choose(f.b);expect(await f.amount.inputValue()).toBe('3');
  await f.choose(f.unknown);expect(await f.amount.inputValue()).toBe('');
  await f.amount.fill('1');await f.choose(f.unknown);expect(await f.amount.inputValue()).toBe('1');
  await f.choose(f.secondUnknown);expect(await f.amount.inputValue()).toBe('');
  expect(f.writes).toHaveLength(0);expect(f.lookups).toHaveLength(0);
});
