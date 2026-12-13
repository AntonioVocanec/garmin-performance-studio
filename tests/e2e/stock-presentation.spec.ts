import {expect, test, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block'});

async function showInventory(page:Page) {
  await mockDashboardApi(page);
  const names=['Jaja','Maslac'];
  const foods=names.map((name,i)=>({name,id:'f'+i,unit:'g',minimumQuantity:'0'}));
  const inventory=foods.map((food,i)=>({name:food.name,food_id:food.id,id:'lot'+i,unit:'g',quantity:'230.833',
    availableQuantity:'230.833',location:'fridge',receivedOn:'2026-10-12',dateKnown:true,version:1}));
  const bottles=['Magnezij','Vitamin C'].map((name,i)=>({
    id:'b'+i,productId:'p'+i,declarationId:'d'+i,stock:i===0?'0':null,hasFront:i===0,hasLabel:false,
    declaration:{name,brand:'Primjer',unit:'tablet',basis:'unit',servingSize:'1',ingredients:[{name,amount:'12',unit:'mg'}]},
  }));
  await page.route('**/api/nutrition/**', route=>{
    const request=route.request();
    const key=new URL(request.url()).pathname.slice('/api/nutrition/'.length);
    if(key.endsWith('/photo/thumbnail')||key.endsWith('/photo/front')){
      return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="280"><rect width="100" height="280" fill="white"/></svg>'});
    }
    const data:Record<string,unknown>={foods,inventory,'supplements/catalogue':bottles,recipes:[],profile:{version:1}};
    return key in data && request.method()==='GET' ? route.fulfill({json:{ok:true,data:data[key]}}) : route.fulfill({status:404});
  });
  await page.goto('/#nutrition-inventory');
  await expect(page.locator('.catalog-row')).toHaveCount(2);
}

test('both inventory sections align, preserve touch targets and use the new recipe action style',async({page})=>{
  await showInventory(page);
  const sections=page.locator('.stock-panel');
  await expect(page.locator('.catalog-row .balance').first()).toHaveText(/230,833\s*g/);
  await page.locator('[href="#nutrition-catalog-supplements"]').click();
  await expect(sections.locator('.stock-count')).toHaveText('2');
  await expect(page.locator('.bottles .balance')).toHaveText(['0 tabl.','Zaliha se ne prati']);
  const buttons=sections.locator('header button');
  for(const width of [320,360,390,430,768,862,1152,1366,1920]){
    await page.setViewportSize({width,height:900});
    await expect.poll(()=>sections.evaluateAll(els=>{
      const cards=els.flatMap(el=>Array.from(el.querySelectorAll('.stock-cards > li'),c=>c.getBoundingClientRect()));
      const tools=els.flatMap(el=>Array.from(el.querySelectorAll('header button,summary,button.replenish')));
      const img=els[0].querySelector('.preview img')!.getBoundingClientRect();
      const frame=els[0].querySelector('.preview')!.getBoundingClientRect();
      return Math.abs(cards[0].width-cards[1].width)<1 && img.top>=frame.top && img.bottom<=frame.bottom &&
        tools.every(el=>el.getBoundingClientRect().height>=44 && el.scrollWidth<=el.clientWidth+1) &&
        els.every(el=>el.scrollWidth<=el.clientWidth+1) &&
        Math.abs(cards[0].y-cards[1].y)<1;
    }),{message:'inventory at '+width+'px'}).toBe(true);
  }
  const actionStyle=(el:Element)=>{
    const s=getComputedStyle(el);
    return [s.color,s.backgroundColor,s.borderRadius,s.borderColor,s.fontWeight,s.minHeight,s.padding];
  };
  await page.goto('/#nutrition-catalog');
  const expected=await page.getByRole('button',{name:'Zaprimi namirnicu'}).evaluate(actionStyle);
  await page.locator('[href="#nutrition-catalog-supplements"]').click();
  await expect(buttons).toHaveCount(2);
  expect(await buttons.first().evaluate(actionStyle)).toEqual(expected);
  expect(await buttons.nth(1).evaluate(actionStyle)).toEqual(expected);
  await page.goto('/#nutrition-recipes');
  await expect(page.locator('.new-recipe > summary')).toBeVisible();
  const recipe=page.locator('.new-recipe > summary');
  expect(await recipe.evaluate(actionStyle)).toEqual(expected);
  await page.setViewportSize({width:390,height:844});
  expect(await recipe.evaluate(actionStyle)).toEqual(expected);
});

test('inventory buttons and product previews return keyboard focus to the right card',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await showInventory(page);
  for(const [path,name,title] of [
    ['catalog-supplements','Fotografije · Magnezij','Magnezij'],['inventory','Detalji i radnje','Detalji zalihe'],
    ['catalog','Zaprimi namirnicu','Prijem namirnica'],['catalog-supplements','Unesi ručno','Novi dodatak prehrani'],
  ]){
    await page.goto('/#nutrition-'+path);
    if(path==='inventory')await page.locator('.catalog-row .identity').first().click();
    const button=page.getByRole('button',{name,exact:true}).first();
    await button.focus();
    await button.press('Enter');
    const dialog=page.getByRole('dialog',{name:title,exact:true});
    await expect(dialog).toBeVisible();
    await dialog.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
  }
});
