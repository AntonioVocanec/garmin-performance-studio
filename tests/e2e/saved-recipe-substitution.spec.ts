import {expect, test, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block'});

async function openEditor(page:Page, width:number, manual=false) {
  await page.setViewportSize({width, height:844});
  await mockDashboardApi(page);
  const nutrients = {kcal:'100', protein:'5', carbs:'12', fat:'2', fiber:'3'};
  const foods = ['Krumpir', 'Mrkva', 'Brokula'].map((name,i) => ({
    id:'food-'+i, name, unit:'g', state:'raw', version:1, nutrients, minimumQuantity:'0',
    allergens:[], dietaryTags:[], source:'Testna deklaracija',
  }));
  const recipe = {
    id:'baked-veg', versionId:'veg-v7', version:7, name:'Povrće iz pećnice', portions:'2',
    minutes:20, method:'oven', category:'lunch', tags:['povrće'], nutrients, perPortion:nutrients,
    author:'Testni autor', website:'https://example.invalid/recept', aiReviewNotes:'Bilješka samo za spremanje.',
    ingredients:[{foodId:'food-0',quantity:'300',optional:false}, {foodId:'food-1',quantity:'100',optional:true}],
    steps:['Nareži krumpir.', 'Dodaj mrkvu i peci.'], stepMinutes:[4,16], nutritionComplete:true, costPerPortion:null,
  };
  const updatedSteps = [recipe.steps[0], manual ? 'Dodaj povrće i peci još 8 minuta.' : 'Dodaj brokulu i peci još 8 minuta.'];
  const option = {
    replacements:[manual
      ? {foodId:null,name:'Cvjetača',searchName:'Cauliflower',unit:'g',state:'raw',quantity:'90',match:'unmatched'}
      : {foodId:'food-2',name:'Brokula',searchName:'Broccoli',unit:'g',state:'raw',quantity:'90',match:'matched'}],
    ratio:null, note:manual?'Povrće dodaj kasnije.':'Brokulu dodaj kasnije.', applicable:true, restricted:false, stockIssues:[],
    stepUpdates:[{position:2,instruction:updatedSteps[1],durationMinutes:8}],
    review:{linkedCount:manual?1:2,kcalPerPortion:manual?'150':'195',kcalPartial:manual,pricedCount:0,cost:null},
  };
  let saved = recipe;
  const searches: unknown[] = [], writes: unknown[] = [];
  const keys: string[] = [];
  await page.route('**/api/nutrition/**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice('/api/nutrition/'.length);
    if (request.method() === 'GET') {
      const data: Record<string,unknown> = {foods, recipes:[saved], inventory:[], profile:{version:1},
        'diary/recent-foods':[], 'food-search':[]};
      if (path in data) return route.fulfill({json:{ok:true,data:data[path]}});
    } else if (request.method() === 'POST' && path === 'recipes/baked-veg/substitutions') {
      searches.push(request.postDataJSON());
      keys.push(request.headers()['idempotency-key'] ?? '');
      if (manual && searches.length === 1) return route.fulfill({status:409,json:{
        ok:false,error:'Traženje zamjene još traje.',details:{code:'substitution_running'},
      }});
      if (searches.length === 1) return route.fulfill({status:503,json:{ok:false,error:'Privremeno nedostupno.'}});
      return route.fulfill({json:{ok:true,data:{options:[option]}}});
    } else {
      const body = request.postDataJSON();
      writes.push({method:request.method(),path,body});
      if (request.method() === 'POST' && path === 'recipes/baked-veg/review-and-save') {
        saved = {...recipe, ...body, version:8, versionId:'veg-v8'};
        return route.fulfill({json:{ok:true,data:saved}});
      }
    }
    return route.fulfill({status:404,json:{ok:false,error:'Neočekivan zahtjev.'}});
  });

  await page.goto('/#nutrition-recipes');
  const edit = page.getByRole('button',{name:'Uredi',exact:true});
  await edit.click();
  const editor = page.getByRole('dialog',{name:'Uredi recept',exact:true});
  const second = editor.locator('.nutrition-ingredient').nth(1);
  const amount = second.getByLabel('Količina · g');
  const steps = editor.getByLabel('Upute za pripremu · svaki korak u novom retku');
  await expect(second).toContainText('Mrkva');
  const trigger = editor.getByRole('button',{name:'Pronađi zamjenu',exact:true});
  const dialog = page.getByRole('dialog',{name:'Zamjena sastojka',exact:true});
  return {recipe, updatedSteps, option, searches, writes, keys, edit, editor, second, amount, steps, trigger, dialog};
}

for (const width of [390, 1366]) {
  test('saved recipe substitutions stay editable until explicit save at '+width+'px', async ({page}) => {
    const {recipe,updatedSteps,option,searches,writes,keys,edit,editor,second,amount,steps,trigger,dialog} = await openEditor(page,width);
    await amount.fill('0');
    await expect(trigger).toBeDisabled();
    await expect(editor).toContainText('provjeri broj porcija i količine');
    await amount.fill('125,5');
    await trigger.press('Enter');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('combobox')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    expect(searches).toHaveLength(0);

    const notes = 'Zadrži hrskavu teksturu.';
    const generate = dialog.getByRole('button',{name:'Generiraj zamjenu'});
    const select = dialog.getByRole('combobox',{name:'Sastojak',exact:true});
    const instruction = dialog.getByLabel('Dodatna uputa AI-ju');
    const apply = dialog.getByRole('button',{name:'Primijeni zamjenu'});
    for (const attempt of [1,2]) {
      await trigger.click();
      await expect(generate).toBeDisabled();
      await select.selectOption({index:2});
      await expect(dialog).toContainText('125,5 g u cijelom receptu');
      await instruction.fill(notes);
      await generate.click();
      if (attempt === 1) {
        await expect(dialog.getByRole('alert')).toContainText('Privremeno nedostupno.');
        await expect(instruction).toHaveValue(notes);
        await expect(select.locator('option:checked')).toContainText('Mrkva');
        await generate.click();
      }
      await expect(dialog).toContainText(option.note);
      expect(writes).toHaveLength(0);
      await dialog.getByText('Promjene u pripremi').click();
      await expect(dialog.getByText('Korak 2 · '+updatedSteps[1])).toBeVisible();
      expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
      await apply.click();
      await expect(dialog).toBeHidden();
      await expect(second).toContainText('Brokula');
      await expect(amount).toHaveValue('90');
      await expect(steps).toHaveValue(updatedSteps.join('\n'));
      if (attempt === 1) {
        await editor.getByRole('button',{name:'Poništi zamjenu'}).click();
        await expect(second).toContainText('Mrkva');
        await expect(amount).toHaveValue('125,5');
        await expect(steps).toHaveValue(recipe.steps.join('\n'));
      }
    }

    // Whitelist the proposal fields. Author, URL, review notes and nutrition stay out of this request.
    const proposal = {
      confirmation:true, ingredientIndex:1, expectedVersion:7, notes,
      recipe:{name:recipe.name, portions:'2', method:'oven', tags:recipe.tags, steps:recipe.steps, ingredients:[
        {foodId:'food-0',name:'Krumpir',searchName:'Krumpir',quantity:'300',unit:'g',state:'raw'},
        {foodId:'food-1',name:'Mrkva',searchName:'Mrkva',quantity:'125.5',unit:'g',state:'raw'},
      ]},
    };
    expect(searches).toEqual([proposal,proposal,proposal]);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).toBeTruthy();
    expect(keys[2]).not.toBe(keys[1]);
    expect(writes).toHaveLength(0);
    await editor.getByRole('button',{name:'Spremi novu verziju',exact:true}).click();
    await expect(editor).toBeHidden();
    await expect(edit).toBeFocused();
    expect(writes).toMatchObject([{method:'POST',path:'recipes/baked-veg/review-and-save',body:{
      expectedVersion:7, substitutionPositions:[2], steps:updatedSteps, stepMinutes:[4,8], author:recipe.author, website:recipe.website, aiReviewNotes:recipe.aiReviewNotes,
      ingredients:[{foodId:'food-0',quantity:'300'},{foodId:'food-2',quantity:'90',optional:true,nameEn:'Broccoli',nameHr:'Brokula'}],
    }}]);
    await edit.click();
    await expect(second).toContainText('Brokula');
    await expect(steps).toHaveValue(updatedSteps.join('\n'));
  });
}

test('a saved recipe needs a linked declaration and keeps the selected food name after a manual substitution', async ({page}) => {
  const {searches,writes,keys,edit,editor,second,trigger,dialog} = await openEditor(page,390,true);
  await trigger.click();
  await dialog.getByRole('combobox',{name:'Sastojak',exact:true}).selectOption({index:2});
  const generate = dialog.getByRole('button',{name:'Generiraj zamjenu'});
  await generate.click();
  await expect(dialog.getByRole('alert')).toContainText('Traženje zamjene još traje.');
  await generate.click();
  await expect(dialog).toContainText('Cvjetača');
  expect(keys[0]).toBeTruthy();
  expect(keys).toEqual([keys[0],keys[0]]);
  expect(searches[0]).not.toHaveProperty('substitutionPositions');
  expect(searches[1]).toEqual(searches[0]);
  await dialog.getByRole('button',{name:'Primijeni zamjenu'}).click();
  await expect(second).toContainText('Potrebna deklaracija');
  const save = editor.getByRole('button',{name:'Spremi novu verziju',exact:true});
  await save.click();
  await expect(editor.getByRole('alert')).toContainText('Poveži deklaracije');
  expect(writes).toHaveLength(0);
  await second.getByRole('button',{name:'Odaberi deklaraciju'}).click();
  const picker = page.getByRole('dialog',{name:'Deklaracija sastojka'});
  await picker.getByRole('searchbox').fill('Brokula');
  await picker.getByRole('list',{name:'Pronađeni sastojci'}).getByRole('button',{name:/Brokula/}).click();
  await picker.getByRole('button',{name:'Potvrdi deklaraciju'}).click();
  await expect(second).toContainText('Brokula');
  await expect(second).not.toContainText(/Cvjetača|Cauliflower/);
  expect(writes).toHaveLength(0);
  await save.click();
  await expect(editor).toBeHidden();
  expect(writes).toMatchObject([{method:'POST',path:'recipes/baked-veg/review-and-save',body:{
    expectedVersion:7, substitutionPositions:[2],
    ingredients:[{foodId:'food-0',quantity:'300'},{foodId:'food-2',quantity:'90',optional:true}],
  }}]);
  expect(JSON.stringify(writes)).not.toMatch(/Cvjetača|Cauliflower/);
  await edit.click();
  await expect(second).toContainText('Brokula');
});
