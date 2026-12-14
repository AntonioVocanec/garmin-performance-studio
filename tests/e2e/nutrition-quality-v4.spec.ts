import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block'});
for(const width of [320,390,1280]){
  test('review a second USDA record, usage priority and provenance at '+width,async({page})=>{
    await mockDashboardApi(page);
    const nutrients={kcal:'364',protein:'10',carbs:'76',fat:'1',fiber:null};
    const methods={carbDefinition:'total_including_fiber',energyMethod:'usda_1008'};
    const base={name:'Zobeno brašno',sourceId:'1234',source:'USDA FoodData Central · /100 g',
      id:'test',state:'label',unit:'g',version:1,allergens:[],dietaryTags:[],minimumQuantity:'0',
      micronutrients:{Kalcij:{value:'0',unit:'mg'}},nutrients,
      nutritionData:{...methods,basis:'100g',originalValues:[{nutrientId:'1051',unit:'g',value:'10'}],
        fieldOrigins:{'micro:Kalcij':'scan',protein:'manual'},
        usda:{...methods,dataType:'Foundation',description:'Oat flour',nutrients}}};
    const brand={...base,id:'brand',sourceId:'4321',name:'A proizvod',
      nutritionData:{...base.nutritionData,usda:{...base.nutritionData.usda,dataType:'Branded'}}};
    let accepted=false,lookups=0,writes=0,usage=0;
    const source={water:'10',carbs:'76',fat:'1',protein:'10'};
    const offer={checkedAt:'2026-12-14T10:00:00Z',fdcId:2345,description:'Oat flour',source,target:{...source,water:'11'},
      items:[{name:'Vlakna',value:'2.7',unit:'g'}]};
    await page.route('**/api/nutrition/foods',r=>r.fulfill({json:{ok:true,data:[brand,accepted?{...base,
      version:2,nutritionData:{...base.nutritionData,acceptedReference:offer},fiberReference:{per100g:'2.7',fdcId:2345}}:base]}}));
    await page.route('**/api/nutrition/catalog-quality/usage',r=>{
      usage++;return r.fulfill({json:{ok:true,data:{first:'2026-11-15',last:'2026-12-14',counts:{test:12,brand:2}}}});
    });
    await page.route('**/api/nutrition/foods/*/reference',r=>{
      if(r.request().method()==='GET'){
        lookups++;
        return r.fulfill({json:{ok:true,data:{offer,version:1,token:'a'.repeat(64)}}});
      }
      writes++;
      expect(r.request().headers()['idempotency-key']).toBeTruthy();
      const body=r.request().postDataJSON();
      expect(body.version).toBe(accepted?2:1);
      expect(body.remove).toBe(accepted);
      if(!accepted)expect(body.token).toBe('a'.repeat(64));
      accepted=!accepted;
      return r.fulfill({json:{ok:true,data:{version:accepted?2:3}}});
    });
    await page.setViewportSize({width,height:890});
    await page.goto('/#nutrition-catalog');
    const rows=page.locator('.catalog-row');
    await expect(rows.first()).toContainText('A proizvod');
    expect(usage).toBe(0);
    await page.locator('.quality > summary').click();
    await page.getByRole('button',{name:'Prvo najčešće korištene'}).click();
    await expect(rows.first()).toContainText('12 unosa');
    await rows.last().locator('.identity').click();
    await expect(rows.last().locator('.alternative')).toHaveCount(0);
    const row=rows.first();
    await row.locator('.identity').click();
    await row.getByText('Podrijetlo vrijednosti').click();
    await expect(row.locator('.origins')).toContainText('Ručni unos');
    await expect(row.locator('.origins')).toContainText('Potvrđena fotografija');
    await row.getByText('Usporedba s drugim USDA zapisom').click();
    expect(lookups).toBe(0);
    await row.getByText('Pronađi usporedivi zapis').click();
    await expect(row.locator('.alternative')).toContainText('2,7 g');
    expect(lookups).toBe(1);
    expect(writes).toBe(0);
    expect(await page.locator('#app-content').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await row.locator('.alternative').screenshot({path:test.info().outputPath('proposal.png')});
    await row.getByRole('button',{name:'Prihvati dopunu'}).click();
    await expect(row.getByText('Prihvaćena usporedna dopuna')).toBeVisible();
    await row.getByRole('button',{name:'Ukloni usporednu dopunu'}).click();
    await expect(row.getByText('Usporedba s drugim USDA zapisom')).toBeVisible();
    expect(writes).toBe(2);
  });
}
