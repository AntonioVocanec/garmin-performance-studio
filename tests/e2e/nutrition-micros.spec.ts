import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('daily minerals use recorded food and the taken fraction of a serving only', async ({page,request},info)=>{
  const date='2022-05-25';
  const create=async(path:string,data:object)=>{
    const r=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(r.ok(),await r.text()).toBe(true);
    return (await r.json()).data;
  };
  const food=await create('/foods',{name:'Zob QA',source:'QA',nutrients:{kcal:100},
    micronutrients:{Zinc:{value:4,unit:'mg'},Copper:{value:0,unit:'mg'}}});
  await create('/diary/entries',{date,meal:'lunch',kind:'food',sourceId:food.id,quantity:50,consumeInventory:false});
  const recipe=await create('/recipes',{name:'Plan QA',ingredients:[{foodId:food.id,quantity:100}],portions:1,steps:['Test']});
  await create('/plan/entries',{date,meal:'dinner',recipeVersionId:recipe.versionId,portions:1});
  const {bottle}=await create('/supplements/catalogue',{declaration:{name:'Cink QA',brand:'QA',unit:'capsule',
    servingSize:2,basis:'serving',ingredients:[{name:'Zinc (as zinc gluconate)',amount:30,unit:'mg'},
      {name:'Copper (as copper bisglycinate)',amount:4,unit:'mg'}]},tracking:true,quantity:8});
  await create('/supplements/doses',{day:date,bottleId:bottle.id,expectedDeclarationId:bottle.declarationId,meal:'lunch',quantity:1});
  await mockDashboardApi(page);
  await page.goto('/#nutrition-overview');
  await page.locator('#date').fill(date);
  await page.locator('#date').dispatchEvent('change');
  await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
  const panel=page.getByRole('article',{name:'Vitamini i minerali'});
  const zinc=panel.locator('summary').filter({hasText:'Cink'});
  await expect(zinc).toContainText('17 mg');
  await expect(zinc.locator('..')).toContainText(/Hrana\s*2 mg\s*Dodaci\s*15 mg/);
  await expect(panel.locator('details').filter({hasText:'Bakar'})).toContainText(/Hrana\s*0 mg\s*Dodaci\s*2 mg/);
  await zinc.click();
  const sources=panel.getByRole('group',{name:'Izvori · Cink'});
  await expect(sources).toContainText('Zob QA');
  await expect(sources).toContainText('Cink QA');
  await expect(sources).not.toContainText('Plan QA');
  for(const width of [320,390,862]){
    await page.setViewportSize({width,height:844});
    await zinc.evaluate(n=>n.scrollIntoView({block:'start'}));
    await expect.poll(()=>panel.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({path:info.outputPath('micros-'+width+'.png')});
  }
});

test('daily zinc explains USDA gaps without inflating the logged intake', async ({page},info)=>{
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/diary?*',route=>route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'),complete:false,targets:{},nutrients:{},
    micronutrients:[{key:'cink:mg',name:'Cink',group:'minerals',value:'17',unit:'mg',partial:true,
      sources:{food:'2',supplements:'15',products:[],supplementUnknown:false}}],
    entries:[{id:'one',meal:'lunch',name:'Zob s mlijekom',quantity:'1',unit:'portion',nutrients:{},
      microGaps:[{name:'Punomasno mlijeko',fdcId:'2102008',missing:['cink:mg'],referenceId:171265,
        estimates:{'cink:mg':'0.296'}},{name:'Drugi sastojak',missing:['cink:mg']}]}]
  }}}));
  await page.goto('/#nutrition-overview');
  await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
  const row=page.locator('.reading summary').filter({hasText:'Cink'});
  await row.click();
  const group=page.getByRole('group',{name:'Izvori · Cink'});
  const more=group.getByRole('button',{name:'Što nedostaje u zbroju?'});
  await more.press('Enter');
  await expect(group.getByText('Ručak · Zob s mlijekom')).toBeVisible();
  await expect(group.getByText('Bez procjene')).toBeVisible();
  await expect(group.getByRole('link',{name:/Punomasno/})).toHaveAttribute('href',/2102008\/nutrients/);
  await expect(group.getByRole('link',{name:/0,296 mg/})).toHaveAttribute('href',/171265\/nutrients/);
  await expect(row).toContainText('≥ 17 mg');
  for(const width of [320,390,862]){
    await page.setViewportSize({width,height:844});
    await row.evaluate(el=>el.scrollIntoView({block:'start'}));
    await expect.poll(()=>group.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({path:info.outputPath('gap-'+width+'.png')});
  }
  await more.click();
  await expect(group.getByText('Bez procjene')).toBeHidden();
});
