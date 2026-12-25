import {isolatedTest} from './isolated-api';
import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({viewport:{width:390,height:844},serviceWorkers:'block'});

isolatedTest('dictates a meal, reviews USDA declarations and submits only the checked food',async({page})=>{
  const transcript='Pojeo sam jednu veliku bananu i popio jedan Monster.';
  await page.addInitScript(text=>{
    class SpeechMock {
      onresult:((event:unknown)=>void)|undefined;
      onend:(()=>void)|undefined;
      start(){this.onresult?.({resultIndex:0,results:[{0:{transcript:text},isFinal:true}]})}
      stop(){this.onend?.()}
      abort(){}
    }
    Object.defineProperty(window,'SpeechRecognition',{value:SpeechMock});
  },transcript);
  await mockDashboardApi(page);
  let analysisCalls=0,saveCalls=0;
  await page.route('**/api/nutrition/ai/meal',route=>{
    analysisCalls++;
    expect(route.request().postDataJSON()).toEqual({text:transcript});
    return route.fulfill({json:{ok:true,data:{items:[
      {name:'Banana',searchName:'Bananas, raw',grams:136,note:null},
      {name:'Monster',searchName:'Monster Energy',grams:500,note:'Provjeri varijantu.'},
    ]}}});
  });
  await page.route('**/api/nutrition/food-search?**',route=>{
    const banana=new URL(route.request().url()).searchParams.get('q')==='Bananas, raw';
    return route.fulfill({json:{ok:true,data:banana?[{sourceId:'101',name:'Bananas, raw'}]:[
      {sourceId:'202',name:'Energy drink, original',brand:'Monster',kcalPer100g:'42',macroCount:4,micronutrientCount:22,hasFiber:true},
      {sourceId:'203',name:'Energy drink, zero',brand:'Monster',kcalPer100g:'0'},
    ]}});
  });
  await page.route('**/api/nutrition/food-imports/*/preview',route=>{
    const sourceId=new URL(route.request().url()).pathname.split('/').at(-2);
    return route.fulfill({json:{ok:true,data:{sourceId,nutrients:{kcal:sourceId==='101'?'89':'42',carbs:'23'},
       micronutrients:{Potassium:{value:'358',unit:'mg'}}}}});
  });
  await page.goto('/#nutrition-overview');
  const dateInput=page.locator('#date');
  await expect(dateInput).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  const date=await dateInput.inputValue();
  await page.route('**/api/nutrition/diary/ai-meal-entries',route=>{
    saveCalls++;
    expect(route.request().postDataJSON()).toEqual({date,meal:'lunch',entries:[{sourceId:101,quantity:'150'}]});
    return route.fulfill({json:{ok:true,data:{entries:[]}}});
  });
  await page.getByRole('button',{name:'Radnje obroka · Ručak'}).click();
  await page.getByRole('button',{name:'Unesi preko AI-ja'}).click();
  const dialog=page.getByRole('dialog',{name:'Unesi preko AI-ja'});
  await dialog.getByRole('button',{name:'Uključi mikrofon'}).click();
  await expect(dialog.getByRole('button',{name:'Obradi opis'})).toBeDisabled();
  await dialog.getByRole('button',{name:'Završi diktiranje'}).click();
  await expect(dialog.getByRole('textbox',{name:'Što si pojeo ili popio?'})).toHaveValue(transcript);
  expect(analysisCalls).toBe(0);
  await dialog.getByRole('button',{name:'Obradi opis'}).click();
  const banana=dialog.getByRole('group',{name:'Banana',exact:true});
  const monster=dialog.getByRole('group',{name:'Monster',exact:true});
  await expect(banana).toContainText('121 kcal');
  await expect(monster.getByRole('checkbox')).toBeDisabled();
  await expect(dialog.getByRole('button',{name:'Prihvati'})).toBeDisabled();
  await expect(monster.getByRole('region',{name:'Rezultati pretrage'})).toBeVisible();
  await expect(monster).toContainText('42 kcal / 100 g');
  await expect(monster).toContainText('0 kcal / 100 g');
  await expect(monster.getByRole('combobox')).toHaveCount(0);
  await monster.getByRole('button',{name:'Pregledaj Energy drink, original'}).click();
  await expect(monster).toContainText('210 kcal');
  await banana.getByLabel('Količina · g').fill('150');
  await expect(banana).toContainText('134 kcal');
  await banana.getByRole('checkbox',{name:'Uključi Banana'}).check();
  await dialog.getByRole('button',{name:'Prihvati (1)',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  expect(saveCalls).toBe(1);
});

test('supports typed input when the browser has no speech recognition',async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(window,'SpeechRecognition',{value:undefined});
    Object.defineProperty(window,'webkitSpeechRecognition',{value:undefined});
  });
  await mockDashboardApi(page);
  await page.goto('/#nutrition-overview');
  await page.getByRole('button',{name:'Radnje obroka · Ručak'}).click();
  await page.getByRole('button',{name:'Unesi preko AI-ja'}).click();
  const dialog=page.getByRole('dialog',{name:'Unesi preko AI-ja'});
  await expect(dialog.getByRole('button',{name:'Uključi mikrofon'})).toHaveCount(0);
  await dialog.getByRole('textbox').fill('Jedna velika banana');
  await expect(dialog.getByRole('button',{name:'Obradi opis'})).toBeEnabled();
  await dialog.getByRole('button',{name:'Natrag na obrok'}).click();
  await expect(page.getByRole('searchbox',{name:'Pretraži namirnice'})).toBeFocused();
});

test('offers a similar saved food before USDA and logs its own declaration',async({page,request})=>{
  const name='Smrznuto šumsko voće '+crypto.randomUUID();
  const response=await request.post('/api/nutrition/foods',{data:{name,source:'Moja deklaracija',
    nutrients:{kcal:48,fiber:5},micronutrients:{'Vitamin C':{value:28,unit:'mg'}}}});
  expect(response.ok()).toBe(true);
  const food=(await response.json()).data;
  await mockDashboardApi(page);
  let release!:()=>void;
  const catalogue=new Promise<void>(resolve=>{release=resolve});
  await page.route('**/api/nutrition/foods',async route=>{
    await catalogue;
    await route.continue();
  });
  let usdaCalls=0;
  await page.route('**/api/nutrition/food-search?**',route=>{
    usdaCalls++;
    return route.fulfill({json:{ok:true,data:[]}});
  });
  await page.route('**/api/nutrition/ai/meal',route=>route.fulfill({json:{ok:true,data:{items:[
    {name:'Šumsko voće',searchName:'Mixed berries',grams:150,note:null},
  ]}}}));
  await page.goto('/#nutrition-overview');
  const dateInput=page.locator('#date');
  await expect(dateInput).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  const day=await dateInput.inputValue();
  await page.getByRole('button',{name:'Radnje obroka · Ručak'}).click();
  await page.getByRole('button',{name:'Unesi preko AI-ja'}).click();
  const dialog=page.getByRole('dialog',{name:'Unesi preko AI-ja'});
  await dialog.getByRole('textbox').fill('150 grama šumskog voća');
  const submit=dialog.getByRole('button',{name:'Obradi opis'});
  try{await expect(submit).toBeDisabled()}finally{release()}
  await submit.click();
  const local=dialog.getByRole('list',{name:'Spremljene namirnice'});
  await local.getByRole('button',{name:new RegExp(name)}).click();
  await expect(dialog.getByText('72 kcal',{exact:true}).first()).toBeVisible();
  await dialog.getByRole('checkbox',{name:'Uključi Šumsko voće'}).check();
  await dialog.getByRole('button',{name:'Prihvati (1)',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  expect(usdaCalls).toBe(0);
  const diary=await request.get('/api/nutrition/diary?date='+day);
  expect((await diary.json()).data.entries).toContainEqual(expect.objectContaining({
    name,quantity:'150',
    nutrients:expect.objectContaining({sourceId:food.id,kcal:'72',fiber:'7.5'}),
    micronutrients:expect.arrayContaining([expect.objectContaining({name:'Vitamin C',value:'42'})]),
  }));
});

test('unavailable catalogue keeps USDA lookup manual',async({page})=>{
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/foods',route=>route.fulfill({status:503,json:{ok:false,error:'Nedostupno'}}));
  let searches=0;
  await page.route('**/api/nutrition/food-search?**',route=>{
    searches++;
    return route.fulfill({json:{ok:true,data:[]}});
  });
  await page.route('**/api/nutrition/ai/meal',route=>route.fulfill({json:{ok:true,data:{items:[
    {name:'Jabuka',searchName:'Apple',grams:100,note:null},
  ]}}}));
  await page.goto('/#nutrition-overview');
  await page.getByRole('button',{name:'Radnje obroka · Ručak'}).click();
  await page.getByRole('button',{name:'Unesi preko AI-ja'}).click();
  const dialog=page.getByRole('dialog',{name:'Unesi preko AI-ja'});
  await dialog.getByRole('textbox').fill('100 g jabuke');
  await dialog.getByRole('button',{name:'Obradi opis'}).click();
  const search=dialog.getByRole('button',{name:'Pretraži USDA'});
  await expect(search).toBeEnabled();
  expect(searches).toBe(0);
  await search.click();
  await expect(dialog.getByText(/Nema podudaranja/)).toBeVisible();
  expect(searches).toBe(1);
  const retry=dialog.getByRole('button',{name:'Ponovno učitaj namirnice'});
  await page.route('**/api/nutrition/foods',route=>route.fulfill({json:{ok:true,data:[]}}));
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(dialog.getByRole('searchbox')).toHaveValue('Apple');
  expect(searches).toBe(1);
});
