import {expect,test} from '@playwright/test';
import {mockCamera} from './cameraFixture';
import {mockDashboardApi} from './fixtures';

test.use({viewport:{width:390,height:844},serviceWorkers:'block'});

test('scans an unknown barcode label, reviews editable nutrition and logs the drink',async({page,request})=>{
  const withoutConsent=await request.post('/api/nutrition/ai/nutrition-label',{
    headers:{'Content-Type':'image/jpeg','Idempotency-Key':crypto.randomUUID()},data:Buffer.from([0xff,0xd8]),
  });
  expect(withoutConsent.status()).toBe(422);
  expect((await withoutConsent.json()).error).toContain('potvrdi slanje');
  const digits='29'+String(Math.floor(Math.random()*1e10)).padStart(10,'0');
  const checksum=(10-[...digits].reduce((sum,digit,index)=>sum+Number(digit)*(index%2?3:1),0)%10)%10;
  const code=digits+checksum;
  const name='Skenirana deklaracija '+crypto.randomUUID();
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  await page.route(`**/api/nutrition/barcodes/${code}`,route=>route.request().method()==='GET'
    ?route.fulfill({json:{ok:true,data:{food:null,product:null}}}):route.continue());
  let scans=0;
  await page.route('**/api/nutrition/ai/nutrition-label',route=>{
    scans++;
    expect(route.request().headers()['x-photo-consent']).toBe('1');
    expect(route.request().postDataBuffer()?.subarray(0,2)).toEqual(Buffer.from([0xff,0xd8]));
    return route.fulfill({json:{ok:true,data:{basis:'100ml',carbDefinition:'eu_available',
      productName:'Monster Energy Ultra',labelIcon:'monster',
      nutrients:{kcal:42,carbs:10,sugars:9,fat:0,protein:null,addedSugars:null},
      warnings:{addedSugars:'Dodani šećeri nemaju zasebno potvrđen iznos u gramima.'},
      micronutrients:{Sol:{value:0.2,unit:'g'},'Vitamin B6':{value:0.3,unit:'mg'}},note:null,
    }}});
  });
  await page.goto('/#nutrition-overview');
  const dateInput=page.locator('#date');
  await expect(dateInput).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  const day=await dateInput.inputValue();
  await page.getByRole('button',{name:'Radnje obroka · Ručak'}).click();
  await page.getByRole('button',{name:'Skeniraj barkod'}).click();
  const meal=page.getByRole('dialog');
  await meal.getByLabel('Znamenke barkoda').fill(code);
  await meal.getByRole('button',{name:'Pronađi proizvod'}).click();
  await meal.getByRole('button',{name:'Skeniraj nutritivnu deklaraciju'}).click();
  const scan=meal.getByRole('region',{name:'Skeniraj nutritivnu deklaraciju'});
  await expect(scan.getByRole('button',{name:'Odaberi iz galerije'})).toBeVisible();
  await expect(scan.getByRole('button',{name:'Fotografiraj'})).toHaveCount(0);
  const sample=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=180;
    canvas.height=120;
    const context=canvas.getContext('2d')!;
    context.fillStyle='white';context.fillRect(0,0,180,120);
    context.fillStyle='black';context.font='14px sans-serif';
    context.fillText('100 ml   42 kcal',10,24);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await scan.getByLabel('Odaberi fotografiju deklaracije',{exact:true}).setInputFiles({
    name:'tablica.png',mimeType:'image/png',buffer:Buffer.from(sample,'base64'),
  });
  const read=scan.getByRole('button',{name:'Očitaj deklaraciju'});
  await expect(read).toBeDisabled();
  await scan.getByRole('checkbox',{name:/Potvrđujem slanje/}).check();
  await read.click();
  const nameInput=meal.getByRole('textbox',{name:'Naziv',exact:true});
  await expect(nameInput).toBeFocused();
  await expect(nameInput).toHaveValue('Monster Energy Ultra');
  await expect(meal.locator('.scan-icon img')).toHaveAttribute('src',/monster-/);
  await expect(meal.getByLabel('Osnovica na ambalaži')).toHaveValue('100ml');
  await expect(meal.getByLabel('Inventarna jedinica')).toHaveValue('ml');
  await expect(meal.getByLabel('Masti · g na 100 ml',{exact:true})).toHaveValue('0');
  await expect(meal.getByLabel('Proteini · g na 100 ml')).toHaveValue('');
  await expect(meal.getByLabel('Energija · kcal na 100 ml')).toHaveValue('42');
  const review=meal.getByRole('region',{name:'Pregled očitanja'});
  await expect(review).toContainText('Broj očitanih vrijednosti · 6');
  await expect(review).toContainText('zasebno potvrđen iznos');
  const added=meal.getByLabel('Dodani šećeri · g na 100 ml');
  await expect(added).toHaveValue('');
  await expect(meal.getByLabel('Ukupni šećeri · g na 100 ml')).toHaveValue('9');
  await added.fill('9,5');
  await expect(meal.getByRole('button',{name:'Spremi i odaberi'})).toBeDisabled();
  await expect(meal.getByRole('alert')).toContainText('Ukupni šećeri');
  await expect(added).toHaveAttribute('aria-invalid','true');
  await added.fill('');
  const before=await request.get('/api/nutrition/diary?date='+day);
  expect((await before.json()).data.entries.some((entry:{name:string})=>entry.name===name)).toBe(false);
  await nameInput.fill(name);
  await meal.getByLabel('Energija · kcal na 100 ml').fill('40');
  await meal.getByRole('button',{name:'Spremi i odaberi'}).click();
  await meal.getByLabel('Količina · ml').fill('250');
  await meal.getByRole('button',{name:'Potvrdi unos'}).click();
  await meal.getByRole('button',{name:'Spremi unatoč manjku'}).click();
  await expect(meal).toBeHidden();
  const result=await request.get('/api/nutrition/diary?date='+day);
  expect((await result.json()).data.entries).toContainEqual(expect.objectContaining({
    name,meal:'lunch',unit:'ml',quantity:'250',
    nutrients:expect.objectContaining({kcal:'100',fat:'0',protein:null,sugars:'22.5',addedSugars:null}),
    micronutrients:expect.arrayContaining([expect.objectContaining({value:'0.75',unit:'mg'})]),
  }));
  expect(scans).toBe(1);
  // A personal display name without a brand still keeps the scanned illustration.
  await expect(page.getByRole('button',{name:'Detalji unosa · '+name,exact:true}).locator('img')).toHaveAttribute('src',/monster-/);
  await page.goto('/#nutrition-catalog');
  await page.getByRole('searchbox',{name:'Pretraži katalog'}).fill(name);
  const trigger=page.getByRole('button',{name:'Odaberi ikonu · '+name,exact:true});
  await expect(trigger.locator('img')).toHaveAttribute('src',/monster-/);
  await trigger.click();
  const picker=page.getByRole('dialog',{name:'Ikona namirnice'});
  await picker.getByLabel('Pronađi ikonu').fill('voda');
  await picker.getByRole('button',{name:'Voda',exact:true}).click();
  await expect(trigger.locator('img')).toHaveAttribute('src',/water-/);
  await trigger.click();
  await picker.getByRole('button',{name:'Vrati automatski odabir'}).click();
  await expect(trigger.locator('img')).toHaveAttribute('src',/monster-/);
});


test('photo to catalog preserves prior entries and unread fields, rejects another basis and stores a reviewable image',async({page,request})=>{
  await mockDashboardApi(page);
  const name='Provjera zobi '+crypto.randomUUID();
  const response=await request.post('/api/nutrition/foods',{data:{name,source:'Deklaracija',
    nutrients:{carbs:64,protein:15,fiber:8,fat:4},micronutrients:{Kalcij:{unit:'mg',value:90}},
    nutritionData:{basis:'100g',carbDefinition:'total_including_fiber'}}});
  const old=(await response.json()).data;
  const fetchFood=async()=>((await (await request.get('/api/nutrition/foods')).json()).data as typeof old[]).find(f=>f.id===old.id);
  let basis='100ml',requests=0;
  await page.route('**/api/nutrition/ai/nutrition-label',route=>{
    requests++;
    return route.fulfill({json:{ok:true,data:{basis,carbDefinition:'eu_available',
      serving:{quantity:50,unit:basis==='100ml'?'ml':'g'},column:{carbs:28,fiber:0},
      addedSugarsLine:'Dodani šećeri 0 g',nutrients:{carbs:56,protein:null,fiber:0,addedSugars:0},micronutrients:{'Vitamin B12':{value:2.5,unit:'ug'}},note:null}}});
  });
  await page.goto('/#nutrition-catalog');
  await page.getByRole('searchbox',{name:'Pretraži katalog'}).fill(name);
  const card=page.locator('.catalog-row').filter({hasText:name});
  await card.locator('.identity').click();
  await card.getByRole('button',{name:'Uredi deklaraciju'}).click();
  const dialog=page.getByRole('dialog',{name:'Uredi deklaraciju'});
  const start=dialog.getByRole('button',{name:'Skeniraj nutritivnu deklaraciju'});
  const photo=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
  const scan=async()=>{
    await start.click();
    await dialog.locator('input[type=file]').setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from(photo,'base64')});
    await dialog.getByLabel(/Potvrđujem slanje/).check();
    await dialog.getByRole('button',{name:'Očitaj deklaraciju'}).click();
  };
  await scan();
  await expect(dialog.getByRole('alert')).toContainText('postojeća namirnica');
  await dialog.getByText('Nastavi ručno').click();
  basis='100g';
  await scan();
  await expect(dialog.getByRole('region',{name:'Pregled očitanja'})).toContainText('64');
  const changes=dialog.getByRole('region',{name:'Pregled očitanja'});
  await expect(changes.getByText('Druga definicija UH',{exact:true})).toBeVisible();
  await expect(changes.getByText('Promjena',{exact:true})).toHaveCount(1);
  await expect(changes.getByText('Novo',{exact:true})).toHaveCount(2);
  const carbs=dialog.getByLabel('Ugljikohidrati · g na 100 g',{exact:true});
  await expect(carbs).toHaveValue('56');
  await dialog.getByText('Poništi očitanje').click();
  await expect(carbs).toHaveValue('64');
  await scan();
  await expect(carbs).toHaveValue('56');
  await expect(dialog.getByRole('region',{name:'Pregled očitanja'})).toContainText(/28\s*→\s*56/);
  await expect(dialog.getByRole('region',{name:'Pregled očitanja'})).toContainText('Dodani šećeri 0 g');
  await expect(dialog.getByRole('region',{name:'Pregled očitanja'})).toContainText('Iz prethodnog unosa · Proteini');
  for(const width of [320,390,862]){
    await page.setViewportSize({width,height:844});
    expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    if(width===390)await dialog.screenshot({path:test.info().outputPath('review.png')});
  }
  expect((await fetchFood()).version).toBe(old.version);
  const save=dialog.getByRole('button',{name:'Spremi novu verziju'});
  await expect(save).toBeDisabled();
  await carbs.fill('57');
  await dialog.getByLabel(/Provjerio sam proizvod/).check();
  await save.click();
  await expect(dialog).toBeHidden();
  const food=await fetchFood();
  expect(food.version).toBe(old.version+1);
  expect(food.source).toContain('zadržana ranija polja');
  expect(food.nutrients).toMatchObject({carbs:'57',protein:'15',fiber:'0',fat:'4',addedSugars:'0'});
  expect(food.comparableNutrients.carbs).toBe('57');
  expect(food.micronutrients).toMatchObject({Kalcij:{value:'90'},'Vitamin B12':{value:'2.5',unit:'ug'}});
  expect(food.nutritionData.labelPhotoVersion).toBe(food.nutritionVersionId);
  expect(food.labelPhoto).toBeUndefined();
  await page.reload();
  await page.getByRole('searchbox',{name:'Pretraži katalog'}).fill(name);
  await card.locator('.identity').click();
  await card.getByText('Fotografija deklaracije',{exact:true}).click();
  const img=card.getByAltText('Nutritivna deklaracija',{exact:true});
  await expect.poll(()=>img.evaluate((el:HTMLImageElement)=>el.naturalWidth)).toBeGreaterThan(0);
  await card.getByRole('slider').fill('2');
  await expect(img).toHaveAttribute('style',/200%/);
  expect(requests).toBe(3);
});

test.describe('mobile camera in catalog',()=>{
  test.use({userAgent:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile'});
  for(const [width,height] of [[360,640],[390,844],[430,932]]){
    test('camera keeps Cancel under the pointer as video starts at '+width,async({page})=>{
      await page.setViewportSize({width,height});
      await mockDashboardApi(page);
      let release!:()=>void;
      await mockCamera(page,new Promise<void>(resolve=>release=resolve));
      await page.goto('/#nutrition-catalog');
      await page.getByRole('button',{name:'Skeniraj deklaraciju'}).click();
      const modal=page.getByRole('dialog',{name:'Nova namirnica'});
      await modal.getByRole('button',{name:'Fotografiraj',exact:true}).click();
      if(!await page.evaluate(()=>!!navigator.mediaDevices?.getUserMedia)){
        await expect(modal.getByRole('alert')).toContainText('odabrati sliku iz galerije');
        return;
      }
      const camera=page.getByRole('dialog',{name:'Kamera',exact:true});
      await expect(camera.getByRole('status')).toBeVisible();
      const cancel=camera.getByRole('button',{name:'Odustani'});
      await expect(cancel).toBeInViewport();
      const box=(await cancel.boundingBox())!;
      await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
      await page.mouse.down();
      release();
      await expect(camera.getByRole('button',{name:'Snimi fotografiju'})).toBeEnabled();
      await page.mouse.up();
      await expect(camera).toBeHidden();
      await expect(modal).toBeVisible();
    });
  }
  test('cancel camera, capture and create food without a barcode',async({page,request,browserName})=>{
    await mockDashboardApi(page);
    await mockCamera(page);
    let count=0;
    await page.route('**/api/nutrition/ai/nutrition-label',route=>{
      count++;
      return route.fulfill({json:{ok:true,data:{basis:'100ml',productName:'Monster Energy Original',labelIcon:'monster',carbDefinition:'eu_available',nutrients:{carbs:5,fiber:0},micronutrients:{},note:null}}});
    });
    await page.goto('/#nutrition-catalog');
    await page.getByRole('button',{name:'Skeniraj deklaraciju'}).click();
    const modal=page.getByRole('dialog',{name:'Nova namirnica'});
    const button=modal.getByRole('button',{name:'Fotografiraj',exact:true});
    await button.click();
    const camera=page.getByRole('dialog',{name:'Kamera'});
    if(await page.evaluate(()=>!!navigator.mediaDevices?.getUserMedia)){
      await camera.getByText('Odustani').click();
      await expect(button).toBeVisible();
    }else{
      await expect(modal.getByRole('alert')).toContainText('odabrati sliku iz galerije');
    }
    if(browserName==='chromium'){
      await button.click();
      await camera.getByText('Snimi fotografiju').click();
      await camera.getByText('Koristi fotografiju').click();
    }else{
      const data=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
      await modal.locator('input[type=file]').setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});
    }
    await modal.getByLabel(/Potvrđujem slanje/).check();
    expect(count).toBe(0);
    await modal.getByRole('button',{name:'Očitaj deklaraciju'}).click();
    const name='Monster Energy Original';
    await expect(modal.getByRole('textbox',{name:'Naziv',exact:true})).toHaveValue(name);
    await expect(modal.locator('.scan-icon img')).toHaveAttribute('src',/monster-/);
    await modal.getByRole('button',{name:'Spremi',exact:true}).click();
    await expect(modal).toBeHidden();
    const receipt=page.getByRole('dialog',{name:'Prijem namirnica'});
    await expect(receipt).toContainText(name);
    await page.keyboard.press('Escape');
    await expect(receipt).toBeHidden();
    expect(count).toBe(1);
    const foods=(await (await request.get('/api/nutrition/foods')).json()).data;
    expect(foods.filter((f:{name:string})=>f.name===name)).toEqual([expect.objectContaining({
      unit:'ml',source:'Fotografirana deklaracija proizvoda',
      nutritionData:expect.objectContaining({labelIcon:'monster',basis:'100ml'}),
      nutrients:expect.objectContaining({carbs:'5',fiber:'0'}),
    })]);
    await page.reload();
    await page.getByRole('searchbox',{name:'Pretraži katalog'}).fill(name);
    await expect(page.getByRole('button',{name:'Odaberi ikonu · '+name,exact:true}).locator('img')).toHaveAttribute('src',/monster-/);
  });
});
