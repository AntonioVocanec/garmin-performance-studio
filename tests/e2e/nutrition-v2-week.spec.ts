import {expect,test} from '@playwright/test';
import {mockDashboardApi,openNutritionSection,openRecipeIngredientPicker,setRecipePortions} from './fixtures';

test('seven days reconcile barcode, photo, quick recipes, prepared portions and shopping',async ({page,request},run)=>{
  test.setTimeout(90000);
  const days=Array.from({length:7},(_,index)=>`2025-01-${13+index}`);
  const label='Tjedan '+crypto.randomUUID().slice(0,8);
  const beverage=label+' napitak', oatsName=label+' zob', dish=label+' ručak', recipeName=label+' kaša';
  const barcode='5901234123457';
  async function read(path:string){
    const response=await request.get('/api/nutrition/'+path);
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  }
  async function post(path:string,data:object){
    const response=await request.post('/api/nutrition/'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  }
  const oats=await post('foods',{name:oatsName,source:'Test',nutrients:{kcal:400,protein:10},micronutrients:{'Magnesium, Mg':{value:40,unit:'mg'}}});
  await post('inventory/receipts',{foodId:oats.id,quantity:400,receivedOn:days[0],location:'pantry'});
  const remaining=async(id:string)=>(await read('inventory')).filter((lot:{food_id:string})=>lot.food_id===id)
    .reduce((sum:number,lot:{quantity:string})=>sum+Number(lot.quantity),0);
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  let barcodeLookups=0, photoCalls=0;
  await page.route(`**/api/nutrition/barcodes/${barcode}`,route=>{
    if(route.request().method()!=='GET'||barcodeLookups++)return route.continue();
    return route.fulfill({json:{ok:true,data:{food:null,product:{name:beverage,code:barcode,brand:'Testna marka',
      nutrients:{kcal:'44',protein:'2',fiber:'0'},originalValues:[]}}}});
  });
  await page.route('**/api/nutrition/ai/meal',route=>{
    photoCalls++;
    const {image,photoConsent}=route.request().postDataJSON();
    expect(photoConsent).toBe(true);
    expect(Buffer.from(image,'base64').subarray(0,2)).toEqual(Buffer.from([255,216]));
    return route.fulfill({json:{ok:true,data:{items:[
      {name:oatsName,grams:50,kcal:190},{name:dish,grams:150,kcal:210},
      {name:'Pogrešno prepoznata jabuka',grams:null,kcal:null},
    ],question:'Je li dodano ulje?'}}});
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#nutrition-overview');
  async function day(index:number){
    await page.locator('#date').fill(days[index]);
    await page.locator('#date').dispatchEvent('change');
    await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
  }
  const dialog=page.getByRole('dialog',{name:'Dodaj obrok'});
  const submit=()=>dialog.getByRole('button',{name:'Potvrdi unos',exact:true}).click();
  async function closeDay(){
    const complete=page.getByRole('switch',{name:'Dnevnik je potpun'});
    await complete.click();
    await expect(complete).toBeChecked();
    await page.getByRole('dialog',{name:'Dnevnik je potpun'}).getByRole('button',{name:'Gotovo'}).click();
  }
  async function lookupBarcode(){
    await page.getByRole('button',{name:'Radnje obroka · Doručak'}).click();
    await page.getByRole('button',{name:'Skeniraj barkod'}).click();
    const scanner=page.getByRole('dialog',{name:'Skeniraj barkod'});
    await scanner.getByLabel('Znamenke barkoda').fill(barcode);
    await scanner.getByRole('button',{name:'Pronađi proizvod'}).click();
  }
  async function width(max:number){
    await page.setViewportSize({width:max,height:844});
    const overflow=await page.evaluate(()=>{
      const modal=document.querySelector<HTMLDialogElement>('dialog[open]');
      return Math.max(document.documentElement.scrollWidth-document.documentElement.clientWidth,
        modal?modal.scrollWidth-modal.clientWidth:0);
    });
    expect(overflow,`horizontal overflow at ${max}px`).toBeLessThanOrEqual(1);
  }
  await day(0);
  await lookupBarcode();
  await page.getByRole('button',{name:'Pregledaj deklaraciju'}).click();
  await page.getByLabel('Osnovica na ambalaži').selectOption('100ml');
  await expect(page.getByLabel('Energija · kcal na 100 ml')).toHaveValue('44');
  await page.getByRole('button',{name:'Spremi i odaberi'}).click();
  await expect(dialog.getByLabel('Količina · ml')).toHaveValue('');
  const drink=(await read('foods')).find((item:{name:string})=>item.name===beverage);
  expect(await remaining(drink.id)).toBe(0);
  await post('inventory/receipts',{foodId:drink.id,quantity:1000,receivedOn:days[0],location:'fridge'});
  await dialog.getByLabel('Količina · ml').fill('250');
  await submit();
  await expect(dialog).toBeHidden();
  await closeDay();
  await day(1);
  await page.getByRole('button',{name:'Dodaj unos · Doručak'}).click();
  await dialog.getByRole('list',{name:'Nedavne namirnice'}).getByRole('button',{name:new RegExp(beverage)}).click();
  await expect(dialog.getByLabel('Količina · ml')).toHaveValue('250');
  await submit();
  await expect(dialog).toBeHidden();
  await closeDay();
  await day(2);
  await lookupBarcode();
  await expect(dialog.getByLabel('Količina · ml')).toHaveValue('250');
  await dialog.getByLabel('Količina · ml').fill('75');
  await submit();
  await expect(dialog).toBeHidden();
  await closeDay();
  await day(3);
  await page.getByRole('button',{name:'Radnje obroka · Ručak'}).click();
  await page.getByRole('button',{name:'Unesi preko AI-ja'}).click();
  const photo=page.getByRole('dialog',{name:'Unesi preko AI-ja'});
  await photo.getByRole('button',{name:'Priloži fotografiju'}).click();
  await expect(photo).toBeVisible();
  await expect(photo.getByRole('button',{name:'Odaberi iz galerije'})).toBeVisible();
  const png=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=128;
    canvas.height=96;
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await photo.getByLabel('Odaberi fotografiju',{exact:true}).setInputFiles({
    name:'test.png',mimeType:'image/png',buffer:Buffer.from(png,'base64'),
  });
  await expect(photo.getByRole('button',{name:'Analiziraj fotografiju'})).toBeDisabled();
  await photo.getByRole('checkbox',{name:/Potvrđujem slanje/}).check();
  await photo.getByRole('button',{name:'Analiziraj fotografiju'}).click();
  const known=photo.getByRole('group',{name:oatsName,exact:true});
  await expect(known.getByText('Prema deklaraciji · 200 kcal')).toBeVisible();
  await known.getByText('Vitamini i minerali',{exact:true}).click();
  await expect(known.getByText('Magnezij · 20 mg',{exact:true})).toBeVisible();
  await known.getByRole('checkbox',{name:'Skini s raspoložive zalihe'}).check();
  await photo.getByRole('group',{name:dish,exact:true}).getByRole('button',{name:'Zabilježi kao procjenu'}).click();
  const estimate=photo.getByRole('group',{name:dish,exact:true});
  await estimate.getByLabel('Količina · g',{exact:true}).fill('75');
  const kcal=estimate.getByLabel('Procjena energije za ovu količinu · kcal');
  await expect(kcal).toHaveValue('105');
  await estimate.getByLabel('Količina · g',{exact:true}).fill('150');
  await expect(kcal).toHaveValue('210');
  await photo.getByRole('group',{name:'Pogrešno prepoznata jabuka'}).getByRole('button',{name:/Ukloni stavku/}).click();
  for(const viewport of [320,390,836,1440])await width(viewport);
  await width(390);
  await photo.screenshot({path:run.outputPath('fotografija-nacrt-390.png')});
  await photo.getByRole('button',{name:'Spremi obrok'}).click();
  await expect(photo).toBeHidden();
  await closeDay();
  await day(4);
  await openNutritionSection(page,'recipes');
  await page.getByText('Novi recept',{exact:true}).click();
  await page.getByLabel('Naziv',{exact:true}).fill(recipeName);
  await setRecipePortions(page,'2');
  for(const [name,amount,unit] of [[oatsName,'100','g'],[beverage,'200','ml']]){
    await openRecipeIngredientPicker(page);
    await page.getByRole('searchbox',{name:'Pronađi sastojak'}).fill(name);
    await page.getByRole('list',{name:'Pronađeni sastojci'}).getByRole('button').click();
    await page.getByLabel('Količina novog sastojka · '+unit).fill(amount);
    await page.getByRole('button',{name:'Dodaj sastojak',exact:true}).click();
  }
  await expect(page.getByText('488 kcal ukupno · 244 kcal po porciji')).toBeVisible();
  await page.getByRole('button',{name:'Spremi i evidentiraj porciju'}).click();
  await dialog.getByLabel('Količina · porcija').fill('0,5');
  await submit();
  await expect(dialog).toBeHidden();
  await closeDay();
  await day(5);
  const recipe=(await read('recipes')).find((item:{name:string})=>item.name===recipeName);
  const cooking={recipeVersionId:recipe.versionId,asOf:days[5],portions:2,location:'fridge'};
  const forecast=await post('prep/preview',cooking);
  expect(forecast.feasible).toBe(true);
  const batch=await post('prep/batches',{...cooking,previewToken:forecast.previewToken});
  expect(await remaining(oats.id)).toBe(225);
  expect(await remaining(drink.id)).toBe(175);
  await openNutritionSection(page,'portions');
  await page.locator('article').filter({has:page.getByRole('heading',{name:recipeName,exact:true})})
    .getByRole('link',{name:'Zabilježi konzumaciju'}).click();
  await expect(dialog.getByRole('combobox',{name:'Odaberi',exact:true})).toHaveValue(batch.lotId);
  await dialog.getByLabel('Količina · porcija').fill('0,5');
  await submit();
  await expect(dialog).toBeHidden();
  expect(await remaining(oats.id)).toBe(225);
  expect(await remaining(drink.id)).toBe(175);
  await closeDay();
  await day(6);
  await lookupBarcode();
  await expect(dialog.getByLabel('Količina · ml')).toHaveValue('75');
  await dialog.getByLabel('Količina · ml').fill('200');
  await submit();
  await expect(dialog.getByRole('alert')).toContainText('nedostaje 25 ml');
  expect(await remaining(drink.id)).toBe(175);
  await dialog.getByRole('button',{name:'Spremi unatoč manjku'}).click();
  await expect(dialog).toBeHidden();
  expect(await remaining(drink.id)).toBe(0);
  await closeDay();
  await day(3);
  const lunch=page.getByRole('region',{name:'Ručak',exact:true});
  await lunch.getByRole('button',{name:'Detalji unosa · '+dish}).click();
  const edit=page.getByRole('dialog',{name:'Detalji unosa'});
  await edit.getByLabel('Količina · g').fill('75');
  await edit.getByRole('button',{name:'Spremi količinu'}).click();
  await expect(edit).toBeHidden();
  await expect(page.getByRole('switch',{name:'Dnevnik je potpun'})).not.toBeChecked();
  await closeDay();
  const totals=[110,110,33,305,122,122,88];
  for(const [index,selected] of days.entries()){
    const logged=await read('diary?date='+selected);
    expect(logged.nutrients.kcal,selected).toBe(String(totals[index]));
    expect(logged.complete,selected).toBe(true);
    expect(logged.entries).toHaveLength(index===3?2:1);
  }
  await day(6);
  await page.screenshot({path:run.outputPath('dnevnik-dan-7-390.png')});
  await openNutritionSection(page,'consumption');
  const report=page.getByRole('region',{name:'Potrošnja u 30 dana'});
  const oatRow=report.getByRole('listitem').filter({hasText:oatsName});
  const drinkRow=report.getByRole('listitem').filter({hasText:beverage});
  await expect(oatRow).toContainText('175 g');
  await expect(drinkRow).toContainText('1.000 ml');
  await drinkRow.getByRole('checkbox').check();
  await report.getByRole('button',{name:'Izradi popis za kupovinu'}).click();
  await expect(page.getByRole('button',{name:'Popisi za kupovinu'})).toHaveAttribute('aria-expanded','true');
  await expect(page).toHaveURL(/#nutrition-consumption$/);
  const shoppingItem=page.locator('.nutrition details.nutrition-notice').filter({hasText:beverage});
  const summary=shoppingItem.locator(':scope > summary');
  await expect(summary).toContainText('1.000 ml');
  await summary.click();
  const quantity=shoppingItem.getByLabel('Potrebna količina');
  const packageSize=shoppingItem.getByLabel('Veličina pakiranja');
  await expect(quantity).toHaveValue('1000');
  await quantity.fill('1000,125');
  await packageSize.fill('0,5');
  await shoppingItem.getByRole('button',{name:'Spremi stavku'}).click();
  await expect(summary).toContainText('1.000,125 ml');
  await expect(shoppingItem.getByText('Pakiranja: 2.001',{exact:true})).toBeAttached();
  const lists=await read('shopping/lists');
  const savedItem=lists.flatMap((list:{items:{name:string}[]})=>list.items).find((item:{name:string})=>item.name===beverage);
  expect(savedItem).toMatchObject({quantity:'1000.125',packageSize:'0.5'});
  const shoppingLabel=await summary.innerText();
  for(const viewport of [320,390,836,1440])await width(viewport);
  expect(barcodeLookups).toBe(3);
  expect(photoCalls).toBe(1);
  expect(errors).toEqual([]);
  console.log(JSON.stringify({dayKcal:totals,remainingOats:225,remainingDrink:0,barcodeLookups,photoCalls,
    shoppingLabel}));
});
