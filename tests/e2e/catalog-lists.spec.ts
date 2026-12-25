import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block', viewport:{width:390,height:844}});

for (const kind of ['foods','supplements'] as const) {
  test('large '+kind+' catalogue preserves all rows, filtered search and keyboard actions',async({page})=>{
    const food=kind==='foods', total=food?750:400;
    const target=food?'Grčki jogurt':'Željezo';
    const items=Array.from({length:total},(_,i)=>{
      const name=i===total-1?target:'Stavka '+i, id=String(i);
      return food
        ? {id,name,unit:'g',minimumQuantity:i===123?'100':'0',state:'label',nutrients:{kcal:'105'}}
        : {id,stock:'0',declaration:{name,unit:'capsule',brand:'QA',basis:'serving',servingSize:'1',
            ingredients:[{name,amount:'1',unit:'mg'}]}};
    });
    let requests=0;
    await mockDashboardApi(page);
    await page.route('**/api/nutrition/**',route=>{
      const path=new URL(route.request().url()).pathname;
      if(path.endsWith(food?'/foods':'/supplements/catalogue')){
        requests++;
        return route.fulfill({json:{ok:true,data:items}});
      }
      return route.fulfill({json:{ok:true,data:[]}});
    });
    await page.goto('/#nutrition-catalog'+(food?'':'-supplements'));
    const rows=page.locator(food?'.catalog-row':'.bottles > li');
    await expect(rows).toHaveCount(total);
    await expect(page.locator('#nutrition-log-form option')).toHaveCount(0);
    const identity=food?'.identity':'.supplement-identity';
    const trigger=food?'.catalog-actions-trigger':'.supplement-actions-trigger';
    await expect(rows.locator(trigger)).toHaveCount(total);
    if(food)await expect(rows.nth(123).locator('.low')).toContainText('Ispod minimuma od 100 g');
    const last=rows.last().locator(identity);
    const middle=rows.nth(Math.floor(total/2));
    await expect(middle.locator(identity)).toHaveCount(1);
    // A direct focus jump must retain the original button and offer its menu on Tab.
    const jumping=rows.nth(Math.floor(total/3));
    await jumping.locator(identity).focus();
    await expect(jumping.locator(trigger)).toBeAttached();
    await expect(jumping.locator(identity)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(jumping.locator(trigger)).toBeFocused();
    // An ordinary scroll must mount the full card even without keyboard input.
    await middle.scrollIntoViewIfNeeded();
    await expect(middle.locator(trigger+' svg')).toBeInViewport();
    await expect(middle.locator(food?'.reading':'.balance')).toContainText(food?'Bez zalihe':'0 kaps.');
    await middle.locator(identity).click();
    await expect(middle.locator(food?'.info':'.supplement-info')).toBeVisible();
    await middle.locator(identity).click();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    await last.focus();
    await last.press('Shift+F10');
    const menu=page.getByRole('dialog',{name:food?'Radnje namirnice':'Radnje dodatka'});
    await expect(menu).toContainText(target);
    await page.keyboard.press('Escape');
    await expect(last).toBeFocused();
    const search=page.getByRole('searchbox',{name:food?'Pretraži katalog':'Pretraži dodatke prehrani'});
    // Filtering the held row out must not open actions for a stale selection.
    await rows.first().locator(food?'.identity':'.supplement-identity').dispatchEvent('pointerdown',
      {isPrimary:true,pointerType:'touch',pointerId:6,button:0,clientX:80,clientY:120});
    await search.fill(food?'grcki':'zeljezo');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(target);
    await page.waitForTimeout(620);
    await expect(menu).toHaveCount(0);
    await page.getByRole('button',{name:'Očisti pretragu'}).click();
    await expect(search).toBeFocused();
    await expect(rows).toHaveCount(total);
    await expect(last).toContainText(target);
    await middle.scrollIntoViewIfNeeded();
    await expect(middle.locator(trigger+' svg')).toBeInViewport();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    expect(requests).toBe(1);
  });
}

test('the full meal catalogue is mounted only while editing and returns focus after closing',async({page})=>{
  const foods=Array.from({length:750},(_,i)=>({id:String(i),name:'Sastojak '+i,unit:'g',nutrients:{kcal:'105'}}));
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/**',route=>{
    const url=new URL(route.request().url()),date=url.searchParams.get('date');
    const data=url.pathname.endsWith('/diary')
      ? {date,complete:false,entries:[],nutrients:{},targets:{}}
      : url.pathname.endsWith('/energy') ? {date,status:'unavailable',workoutStatus:'unavailable'}
      : url.pathname.endsWith('/profile') ? {version:1}
      : url.pathname.endsWith('/foods') ? foods : [];
    return route.fulfill({json:{ok:true,data}});
  });
  await page.goto('/#nutrition-overview');
  const opener=page.getByRole('button',{name:'Dodaj unos · Doručak'});
  const meal=page.getByRole('dialog',{name:'Dodaj obrok'});
  const options=meal.getByRole('combobox',{name:'Odaberi',exact:true}).locator('option');
  for(let i=0;i<2;i++){
    await opener.press('Enter');
    await expect(meal.getByRole('tab',{name:'Nedavne namirnice'})).toBeFocused();
    await expect(options).toHaveCount(foods.length+1);
    await expect(options.last()).toHaveText('Sastojak 749');
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();
    await expect(page.locator('#nutrition-log-form option')).toHaveCount(0);
  }
});
