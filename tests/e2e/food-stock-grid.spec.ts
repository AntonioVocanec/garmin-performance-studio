import {expect, test, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block'});

async function openStock(page: Page) {
  await mockDashboardApi(page);
  const names = ['Zob', 'Riža', 'Grah', 'Bademi', 'Lan', 'Leća', 'Kakao', 'Orasi', 'VrloDugačakNeprekinutiNazivNamirnice'];
  const foods = names.map((name,i) => ({id:'food-'+i, name, unit:'g', minimumQuantity:'0'}));
  const lots = foods.map((food,i) => ({
    id:'lot-'+i, food_id:food.id, batch_id:null, name:food.name, version:7+i, unit:food.unit,
    quantity:'185.125', availableQuantity:i === 0 ? '0' : i === 1 ? undefined : '185.125',
    location:'pantry', receivedOn:i === 1 ? null : '2026-11-07', dateKnown:i !== 1,
  }));
  const transfers: unknown[] = [];
  await page.route('**/api/nutrition/**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice('/api/nutrition/'.length);
    if (request.method() === 'GET') {
      const data: Record<string,unknown> = {foods, inventory:lots, 'supplements/catalogue':[]};
      if (path in data) return route.fulfill({json:{ok:true, data:data[path]}});
    }
    if (request.method() === 'POST' && path === 'inventory/transfers') {
      transfers.push(request.postDataJSON());
      if (transfers.length === 1) return route.fulfill({status:422, json:{ok:false, error:'Provjeri količinu prijenosa.'}});
      Object.assign(lots[2], {quantity:'180', availableQuantity:'180', version:10});
      return route.fulfill({json:{ok:true, data:{}}});
    }
    return route.fulfill({status:404, json:{ok:false, error:'Neočekivan zahtjev'}});
  });
  await page.goto('/#nutrition-inventory');
  const list = page.locator('.food-stock .food-lots');
  const cards = list.locator(':scope > li');
  await expect(cards).toHaveCount(9);
  return {list, cards, transfers};
}

test('food stock keeps pairs in two equal columns and distinguishes zero from missing availability', async ({page}) => {
  const {list, cards} = await openStock(page);
  const oats = cards.filter({hasText:'Zob'});
  const rice = cards.filter({hasText:'Riža'});
  await expect(oats.getByText('Zob', {exact:true})).toBeVisible();
  await expect(oats).toContainText(/185,125\s*g/);
  await expect(oats).toContainText('Smočnica');
  await expect(oats).toContainText(/7\.\s*(11\.|stu\w*\.?)\s*2026/);
  await expect(oats).toContainText(/Raspoloživo\s*0\s*g/);
  await expect(rice).toContainText(/Raspoloživo\s*—/);
  await expect(rice).toContainText(/nepoznat|nije poznat/i);
  await expect(list.getByRole('button',{name:/Detalji i radnje/})).toHaveCount(9);
  for (const width of [320, 390, 768, 1366, 1920]) {
    await page.setViewportSize({width, height:844});
    await expect.poll(() => list.evaluate(el => {
      const boxes = Array.from(el.children, item => item.getBoundingClientRect());
      return boxes.every((box,i) => {
        const column = boxes[i % 2];
        return box.width > 0 && Math.abs(box.width - boxes[0].width) < 1 &&
          Math.abs(box.left - column.left) < 1 &&
          (i % 2 ? Math.abs(box.top - boxes[i-1].top) < 1 && box.left >= boxes[i-1].right
                 : i === 0 || box.top >= boxes[i-2].bottom);
      }) && boxes[6].top >= el.getBoundingClientRect().bottom - 1 &&
        el.scrollHeight > el.clientHeight && [el, ...el.children, document.getElementById('app-content')!, document.documentElement]
        .every(node => node.scrollWidth <= node.clientWidth + 1);
    }), {message:'Food stock layout at '+width+'px'}).toBe(true);
  }
  await page.setViewportSize({width:320,height:844});
  await page.evaluate(()=>document.documentElement.style.fontSize='125%');
  await expect.poll(()=>page.locator('#app-content').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  await expect(page.locator('#refresh')).toBeVisible();
  expect(await cards.last().getByRole('button').evaluate(el=>el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
});

test('keyboard opens the right lot, Escape restores focus and an invalid transfer remains editable', async ({page}) => {
  await page.setViewportSize({width:320, height:700});
  const {cards, transfers} = await openStock(page);
  const beans = cards.filter({hasText:'Grah'});
  const trigger = beans.getByRole('button',{name:/Detalji i radnje/});
  await expect(trigger).toHaveAttribute('aria-haspopup','dialog');
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveAccessibleName(/\S/);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  expect(transfers).toHaveLength(0);
  await trigger.click();
  const kind = dialog.locator('[name=kind]');
  const quantity = dialog.locator('[name=quantity]');
  const location = dialog.locator('[name=location]');
  const reason = dialog.locator('[name=reason]');
  await expect(kind).toHaveAccessibleName(/Operacija/);
  await kind.selectOption('transfers');
  await expect(quantity).toHaveAccessibleName(/Količina/);
  await expect(location).toHaveAccessibleName(/Lokacija/);
  await expect(reason).toHaveAccessibleName(/Razlog/);
  await quantity.fill('6,125');
  await location.selectOption('fridge');
  await reason.fill('Premještaj u hladnjak');
  const confirm = dialog.getByRole('button',{name:'Potvrdi promjenu'});
  await confirm.click();
  await expect(dialog.getByRole('alert')).toContainText('Provjeri količinu prijenosa.');
  await expect(kind).toHaveValue('transfers');
  await expect(quantity).toHaveValue('6,125');
  await expect(location).toHaveValue('fridge');
  await expect(reason).toHaveValue('Premještaj u hladnjak');
  await quantity.fill('5,125');
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(beans).toContainText(/180\s*g/);
  const common = {lotId:'lot-2', expectedVersion:9, location:'fridge', reason:'Premještaj u hladnjak'};
  expect(transfers).toEqual([{...common, quantity:'6.125'}, {...common, quantity:'5.125'}]);
});

test('waste and correcting a second lot to zero affect only the chosen receipt', async ({page,request})=>{
  const post=async(path:string,data:object)=>{
    const response=await request.post('/api/nutrition/'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok()).toBeTruthy();
    return (await response.json()).data;
  };
  const name='Proso · odvojeni primici';
  const food=await post('foods',{name,source:'Testna deklaracija',nutrients:{kcal:'333'}});
  for (const [location,quantity] of [['fridge','100'],['pantry','40.5']]) {
    await post('inventory/receipts',{foodId:food.id,quantity,location,receivedOn:'2025-01-02'});
  }
  await page.setViewportSize({width:390,height:844});
  await mockDashboardApi(page);
  await page.goto('/#nutrition-inventory');
  const cards=page.locator('.food-lots > li').filter({hasText:name});
  const pantry=cards.filter({hasText:'Smočnica'});
  const fridge=cards.filter({hasText:'Hladnjak'});
  const dialog=page.getByRole('dialog',{name:'Detalji zalihe'});
  const change=async(kind:string,amount:string)=>{
    await pantry.getByRole('button',{name:'Detalji i radnje'}).click();
    await expect(dialog).toContainText('Smočnica');
    await dialog.locator('[name=kind]').selectOption(kind);
    await expect(dialog.locator('[name=location]')).toHaveCount(0);
    await dialog.locator('[name=quantity]').fill(amount);
    await dialog.locator('[name=reason]').fill('Provjera stanja');
    await dialog.getByRole('button',{name:'Potvrdi promjenu'}).click();
    await expect(dialog).toBeHidden();
  };
  await expect(cards).toHaveCount(2);
  await change('waste','0,375');
  await expect(pantry).toContainText('40,125 g');
  await change('adjustments','0');
  await expect(pantry).toHaveCount(0);
  await expect(fridge).toContainText('100 g');
  await expect(page.locator('#food-stock-title')).toBeFocused();
});

test('removing the final lot focuses the food heading and shows the empty state',async({page})=>{
  await mockDashboardApi(page);
  let lot=true;
  await page.route('**/api/nutrition/**', route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith('/inventory/adjustments')){
      expect(route.request().postDataJSON()).toMatchObject({quantity:'0',lotId:'last',expectedVersion:4});
      lot=false;
      return route.fulfill({json:{ok:true,data:{ok:true}}});
    }
    const data=path.endsWith('/inventory')&&lot
      ? [{id:'last',name:'Jaja',unit:'piece',quantity:'2',availableQuantity:'2',location:'fridge',receivedOn:'2026-01-02',version:4}]
      : [];
    return route.fulfill({json:{ok:true,data}});
  });
  await page.goto('/#nutrition-inventory');
  await expect(page.locator('.food-lots')).toContainText('2 kom');
  await page.locator('.food-lots button').press('Enter');
  const dialog=page.getByRole('dialog',{name:'Detalji zalihe'});
  await dialog.locator('[name=kind]').selectOption('adjustments');
  await dialog.locator('[name=quantity]').fill('2,5');
  await dialog.locator('[name=reason]').fill('Dopuna');
  await dialog.getByRole('button',{name:'Potvrdi promjenu'}).click();
  await expect(dialog.getByRole('alert')).toContainText('Dopuni');
  await dialog.locator('[name=quantity]').fill('0');
  await dialog.locator('[name=reason]').fill('Prazno pakiranje');
  await dialog.getByRole('button',{name:'Potvrdi promjenu'}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Nema namirnica na stanju.',{exact:false})).toBeVisible();
  await expect(page.locator('#food-stock-title')).toBeFocused();
});

test('stock and consumption share local food illustrations and the shopping selection at narrow widths', async ({page},info) => {
  await mockDashboardApi(page);
  const names = ['BUTTER','Berries','Češnjak','NamirnicaDugogNazivaBezRazmaka','Peanut butter','Maslac od kikirikija'];
  const expected = ['butter','blueberries','garlic','package','jar','jar'];
  const foods = names.map((name,i)=>({name,id:'f'+i,unit:'g',minimumQuantity:'0'}));
  const lots = foods.map((food,i)=>({...food,food_id:food.id,id:'lot'+i,version:1,location:'fridge',
    quantity:'230.833',availableQuantity:'230.833',receivedOn:'2026-11-07',dateKnown:true}));
  const external: string[]=[];
  await page.route('**/api/nutrition/**', route=>{
    const url=new URL(route.request().url());
    const path=url.pathname.slice('/api/nutrition/'.length);
    const data:Record<string,unknown>={foods,inventory:lots,'supplements/catalogue':[],
      'inventory/consumption':{start:'2026-11-13',end:url.searchParams.get('end'),
        items:foods.slice(0,4).map((food,i)=>({name:food.name,foodId:food.id,unit:food.unit,
          lastUsed:'2026-11-29',quantity:['19.167','150','27','2200.125'][i]}))}};
    if (!(path in data) || route.request().method()!=='GET') external.push(path);
    return route.fulfill({json:{ok:true,data:data[path]}});
  });
  await page.goto('/#nutrition-inventory');
  const list=page.getByRole('list',{name:'Namirnice na stanju'});
  const report=page.getByRole('region',{name:'Potrošnja u 30 dana'});
  for(const scope of [list,report]){
    if(scope===report){
      await page.locator('.quick-nav [href="#nutrition-consumption"]').click();
      await report.getByText('Berries',{exact:true}).click();
      await expect(report.getByRole('checkbox',{name:'Berries'})).toBeChecked();
      await expect(report.getByRole('button',{name:'Izradi popis za kupovinu'})).toBeEnabled();
      await expect(page.getByRole('button',{name:'Osvježi prehranu'})).toHaveCount(0);
    }
    await expect(scope).toBeVisible();
    await expect(page.locator('main.shell > footer.footer')).toHaveCount(0);
    const icons=scope.locator('img');
    const count=scope===list?6:4;
    await expect(icons).toHaveCount(count);
    for(let i=0;i<count;i++){
      const icon=icons.nth(i);
      await icon.scrollIntoViewIfNeeded();
      await expect.poll(()=>icon.evaluate((img:HTMLImageElement)=>
        img.naturalWidth>0 && new URL(img.src).origin===location.origin && img.alt==='')).toBe(true);
      await expect(icon).toHaveAttribute('src',new RegExp('/'+expected[i]+'-'));
    }
    for (const width of [320,390,862,1366]){
      await page.setViewportSize({width,height:width===862?1261:890});
      expect(await scope.evaluate(el=>[el, ...el.querySelectorAll('li'),document.getElementById('app-content')!]
        .every(node=>node.scrollWidth<=node.clientWidth+1))).toBe(true);
      await scope.screenshot({path:info.outputPath((scope===list?'stock-':'report-')+width+'.png')});
    }
  }
  expect(external).toEqual([]);
});

test('diary identifies USDA food names, and a local catalogue correction persists without editing the diary',async({page,request},info)=>{
  await mockDashboardApi(page);
  await page.setViewportSize({width:390,height:844});
  const date='2013-04-04';
  const foods=[
    ['Milk, reduced fat, fluid, 2% milkfat, with added vitamin A and vitamin D','milk'],
    ['Banana, raw','banana'], ['Yogurt, Greek, low fat milk, plain','yogurt'], ['WHOLE MILK','milk'],
    ['Grčki jogurt','yogurt'],['SUGAR','sugar'],['Testna posebnost','package'],
  ];
  for (const [name] of foods) {
    const food=await request.post('/api/nutrition/foods',{data:{name,source:'Test',nutrients:{kcal:100}}});
    expect(food.ok()).toBe(true);
    const entry=await request.post('/api/nutrition/diary/entries',{headers:{'Idempotency-Key':crypto.randomUUID()},
      data:{date,meal:'lunch',kind:'food',sourceId:(await food.json()).data.id,quantity:'100',consumeInventory:false}});
    expect(entry.ok()).toBe(true);
  }
  const writes:string[]=[];
  page.on('request',req=>{if(req.url().includes('/api/nutrition/')&&req.method()!=='GET')writes.push(req.method())});
  const openDay=async()=>{
    await page.goto('/#nutrition-overview');
    await page.locator('#date').fill(date);
    await page.locator('#date').dispatchEvent('change');
  };
  const entryIcon=(name:string)=>page.getByRole('button',{name:'Detalji unosa · '+name,exact:true}).locator('img');
  await openDay();
  for (const [name,icon] of foods) {
    await expect(entryIcon(name)).toHaveAttribute('src',new RegExp('/'+icon+'-'));
  }
  const meal=entryIcon('Banana, raw').locator('xpath=ancestor::ul[1]');
  await meal.screenshot({path:info.outputPath('day-390.png')});
  await page.goto('/#nutrition-catalog');
  await page.getByRole('searchbox',{name:'Pretraži katalog'}).fill('testna posebnost');
  const opener=page.getByRole('button',{name:'Odaberi ikonu · Testna posebnost'});
  await opener.click();
  const picker=page.getByRole('dialog',{name:'Ikona namirnice'});
  await expect(picker.locator('img')).toHaveCount(84);
  const icons=await picker.locator('img').evaluateAll(nodes=>nodes.map(img=>img.getAttribute('src')));
  expect(new Set(icons).size).toBe(84);
  expect(icons.every(url=>url?.includes('.svg'))).toBe(true);
  await picker.getByLabel('Pronađi ikonu').fill('cesnjak');
  await picker.getByRole('button',{name:'Češnjak'}).click();
  await expect(opener).toBeFocused();
  await expect(opener.locator('img')).toHaveAttribute('src',/garlic-/);
  await page.reload();
  await openDay();
  await expect(entryIcon('Testna posebnost')).toHaveAttribute('src',/garlic-/);
  expect(writes).toEqual([]);
});
