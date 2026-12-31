import { expect, test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

test.use({serviceWorkers:'block'});

test('kitchen and stock deep links fetch only the resources each page needs',async({page})=>{
  await mockDashboardApi(page);
  const resources:Record<string,string[]>={
    inventory:['foods','inventory'],
    consumption:['inventory/consumption'],
    shopping:['inventory/consumption'],
    catalog:['foods','inventory'],
    'catalog-supplements':['supplements/catalogue'],
    'inventory-history':['inventory/history'],
    recipes:['foods','recipes','inventory','profile'],
    'ai-recipes':['profile','ai/conversations'],
    prep:['foods','recipes','profile','prep/schedule'],
    portions:['inventory','profile'],
  };
  const calls:string[]=[];
  let allowed:string[]=[];
  await page.route('**/api/nutrition/**',route=>{
    const path=new URL(route.request().url()).pathname.slice('/api/nutrition/'.length);
    calls.push(path);
    if(path==='inventory/consumption'){
      const end=new URL(route.request().url()).searchParams.get('end');
      return route.fulfill({json:{ok:true,data:{start:end,end,items:[]}}});
    }
    if(!allowed.includes(path))return route.fulfill({status:503,json:{detail:'Nedostupan izvor'}});
    if(path==='ai/conversations')return route.fulfill({json:{ok:true,data:{threads:[],tastes:{items:[],revision:0}}}});
    return route.fulfill({json:{ok:true,data:path==='profile'?{version:1}:[]}});
  });
  for(const [section,expected] of Object.entries(resources)){
    calls.length=0;
    allowed=expected;
    await page.goto('/?entry='+section+'#nutrition-'+section);
    if(section==='ai-recipes')await expect(page.getByRole('button',{name:'Moje preferencije'})).toBeEnabled();
    await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
    if(section==='shopping')await expect(page.getByRole('region',{name:'Potrošnja u 30 dana'})).toBeVisible();
    if(section==='catalog-supplements')await expect(page.getByText('Nema spremljenih dodataka.')).toBeVisible();
    await expect(page.locator('.nutrition [role=alert]:visible')).toHaveCount(0);
    expect([...calls].sort(),section).toEqual([...expected].sort());
  }
});

test('back navigation loads each list once and a local manual refresh bypasses the shared profile',async({page})=>{
  await mockDashboardApi(page);
  const calls:string[]=[];
  await page.route('**/api/nutrition/**',route=>{
    const path=new URL(route.request().url()).pathname.slice('/api/nutrition/'.length);
    calls.push(path);
    return route.fulfill({json:{ok:true,data:path==='profile'?{version:1}:[]}});
  });
  const ready=async(title:string)=>{
    await expect(page.getByRole('heading',{name:title,level:2,exact:true})).toBeVisible();
    await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
  };
  await page.goto('/#nutrition-catalog');
  await ready('Zalihe namirnica');
  await page.locator('.nutrition-subnav [href="#nutrition-inventory-history"]').click();
  await ready('Povijest zaliha');
  await page.goBack();
  await ready('Zalihe namirnica');
  expect(calls.sort()).toEqual(['foods','foods','inventory','inventory','inventory/history']);
  await page.locator('.quick-nav [href="#nutrition-recipes"]').click();
  await ready('Moji recepti');
  await expect(page.getByRole('button',{name:'Osvježi prehranu'})).toHaveCount(0);
  await page.locator('.nutrition-subnav [href="#nutrition-ai-recipes"]').click();
  await ready('AI recepti');
  expect(calls.filter(path=>path==='profile')).toHaveLength(1);
  await expect(page.getByRole('button',{name:'Osvježi prehranu',exact:true})).toHaveCount(0);
  await page.route('**/api/source-refresh',route=>route.fulfill({json:{ok:true,enabled:false}}));
  await page.locator('#refresh').click();
  await expect.poll(()=>calls.filter(path=>path==='profile')).toHaveLength(2);
  await ready('AI recepti');
});

test('stock thresholds use exact thousandths today and portions use the selected date',async({page})=>{
  await mockDashboardApi(page);
  const today='2026-10-30',earlier='2026-10-28';
  await page.clock.setFixedTime(new Date(today+'T12:00:00Z'));
  const food={name:'Zob',id:'oats',minimumQuantity:'0.8',unit:'g'};
  const lot={name:food.name,food_id:food.id,quantity:'2',location:'pantry',unit:'g'};
  const portion={id:'portion',name:'Kaša',batch_id:'batch',quantity:'2',location:'fridge',receivedOn:today};
  await page.route('**/api/nutrition/**',route=>{
    const url=new URL(route.request().url());
    const asOf=url.searchParams.get('asOf');
    const path=url.pathname.slice('/api/nutrition/'.length);
    const data:Record<string,unknown>={
      foods:[food,{...food,name:'Riža',id:'rice',minimumQuantity:'0.001'}],
      inventory:[
        {...lot,id:'a',availableQuantity:'0.1'},{...lot,id:'b',availableQuantity:'0.7'},
        {...portion,availableQuantity:asOf===earlier?'0':'1.5'},
      ],
      'supplements/catalogue':[],profile:{version:1},
    };
    return route.fulfill({json:{ok:true,data:data[path]}});
  });
  await page.goto('/#nutrition-portions');
  const card=page.locator('.nutrition article').filter({hasText:'Kaša'});
  await expect(card).toContainText('1,5 raspoloživih porcija');
  await expect(card).toContainText('Fizički na stanju sada 2');
  await expect(card.getByRole('link',{name:'Zabilježi konzumaciju'})).toBeVisible();
  await page.locator('#date').fill(earlier);
  await page.locator('#date').dispatchEvent('change');
  await expect(card).toContainText('0 raspoloživih porcija');
  await expect(card).toContainText('Fizički na stanju sada 2');
  await expect(card.getByRole('link')).toHaveCount(0);
  await page.locator('.quick-nav [href="#nutrition-catalog"]').click();
  await expect(page.locator('.catalog-row .balance')).toHaveText('Na zalihi 4 g');
  await page.getByRole('button',{name:/Ispod minimuma/}).click();
  const warnings=page.locator('.catalog-row .identity strong');
  await expect(warnings).toHaveText(['Riža']);
});
