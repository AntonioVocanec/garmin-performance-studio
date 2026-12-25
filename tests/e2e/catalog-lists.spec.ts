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
        ? {id,name,unit:'g',minimumQuantity:'0',state:'label',nutrients:{kcal:'105'}}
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
    const last=rows.last().locator(food?'.identity':'.supplement-identity');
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
    expect(requests).toBe(1);
  });
}
