import { expect, test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

for (const width of [320, 1440]) {
  test(`recipe details preserve versioned metadata at ${width} px`, async ({ page, request }, info) => {
    const name = `Test detalja recepta ${width} ${crypto.randomUUID().slice(0, 6)}`;
    const foodResponse = await request.post('/api/nutrition/foods', {
      data: {
        name, source:'Testna deklaracija',
        nutrients:{kcal:'50',carbs:'8',fat:'1.2',saturatedFat:'0.3',fiber:'2',sugars:'1',protein:'2.3'},
        micronutrients:{'Vitamin C':{value:'12',unit:'mg'},'Vitamin A, RAE':{value:'40',unit:'ug'},
          'Magnesium, Mg':{value:'30',unit:'mg'},'Sodium, Na':{value:'80',unit:'mg'}},
        nutritionData:{originalValues:[{nutrientId:'1293',unit:'g',value:'0.4'},
          {nutrientId:'1257',unit:'g',value:'0'}]},
      },
    });
    expect(foodResponse.ok()).toBeTruthy();
    const food = (await foodResponse.json()).data;
    if(width===1440){
      const receipt=await request.post('/api/nutrition/inventory/receipts',{
        headers:{'Idempotency-Key':crypto.randomUUID()},
        data:{foodId:food.id,quantity:100,cost:'4.50',location:'fridge'},
      });
      expect(receipt.ok()).toBeTruthy();
    }
    const recipeData = { name, portions: '5', ingredients: [{ foodId: food.id, quantity: '250', nameEn:'Carrot, raw',nameHr:'Sirova mrkva' }], steps:['Dodaj 250 g mrkve.','Promiješaj i posluži.'], stepIngredients:[[1],[]] };
    const created = await request.post('/api/nutrition/recipes', { data: {...recipeData,iconId:width===320?'legacy-unlisted':null} });
    expect(created.ok()).toBeTruthy();
    const oldRecipe = (await created.json()).data;

    await page.setViewportSize({ width, height: 850 });
    await mockDashboardApi(page);
    await page.goto('/#nutrition-recipes');
    await page.getByLabel('Pretraži recepte').fill(name);
    const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) });
    const summary=card.locator('.recipe-card-summary');
    await expect(summary).toHaveText(width===1440?'Po porciji · 25 kcal · 2,25 EUR':'Po porciji · 25 kcal');
    await expect(summary).not.toContainText('proteina');
    await expect(card.getByText('Nutritivni podaci dostupni',{exact:true})).toHaveCount(0);
    await card.getByText('Sastojci, izvori cijena i priprema',{exact:true}).click();
    const nutrition=card.getByRole('region',{name:'Vrijednosti po porciji'});
    for(const text of ['Proteini','Ukupne masti','Vlakna','Zasićene masti','Ukupni šećeri','Natrij','40 mg','25']){
      await expect(nutrition.getByText(text,{exact:true})).toBeVisible();
    }
    await expect(nutrition.getByText('Vitamin C',{exact:true})).toHaveCount(0);
    const calories=nutrition.getByText('25',{exact:true});
    const macros=nutrition.getByText('Ukupne masti',{exact:true});
    const energyBox=(await calories.boundingBox())!;
    const macroBox=(await macros.boundingBox())!;
    expect(energyBox.x+energyBox.width<=macroBox.x || energyBox.y+energyBox.height<=macroBox.y).toBe(true);
    await expect(nutrition).not.toContainText('Prema deklaracijama');
    expect(await calories.evaluate(el=>parseFloat(getComputedStyle(el).fontSize)))
      .toBeGreaterThan(await macros.evaluate(el=>parseFloat(getComputedStyle(el).fontSize)));
    const nutrientTrigger=nutrition.getByRole('button',{name:'Pogledaj sve nutrijente'});
    await nutrition.screenshot({path:info.outputPath('vrijednosti-po-porciji.png')});
    await nutrientTrigger.click();
    const nutrients=page.getByRole('dialog',{name:'Nutritivne vrijednosti po porciji'});
    await expect(nutrients.getByRole('heading',{name:'Nutritivne vrijednosti po porciji'})).toBeFocused();
    expect((await nutrients.boundingBox())!.width).toBeLessThan(width);
    const detailed=nutrients.locator('.detail-nutrients');
    await expect(detailed.locator('dt')).toHaveText([
      'Energija','Ukupne masti','Zasićene masti','Višestruko nezasićene masti','Trans masti',
      'Natrij','Ugljikohidrati','Vlakna','Ukupni šećeri','Proteini',
    ]);
    await expect(detailed.locator('.nutrient-row').filter({hasText:'Trans masti'}).locator('dd')).toHaveText('0 g');
    await expect(detailed.locator('.nutrient-row').filter({hasText:'Višestruko nezasićene masti'}).locator('dd')).toHaveText('0 g');
    const vitamins=nutrients.getByRole('region',{name:'Vitamini'});
    await expect(vitamins.locator('dt')).toHaveText(['Vitamin A (RAE)','Vitamin C']);
    await expect(vitamins.getByText('6 mg',{exact:true})).toBeVisible();
    expect((await vitamins.getByText('Vitamin A (RAE)').boundingBox())!.y)
      .toBeLessThan((await vitamins.getByText('Vitamin C').boundingBox())!.y);
    const minerals=nutrients.getByRole('region',{name:'Minerali'});
    await expect(minerals.getByText('Magnezij',{exact:true})).toBeVisible();
    await expect(minerals.getByText('15 mg',{exact:true})).toBeVisible();
    await nutrients.screenshot({path:info.outputPath('svi-nutrijenti.png')});
    await page.keyboard.press('Escape');
    await expect(nutrients).toBeHidden();
    await expect(nutrientTrigger).toBeFocused();
    await nutrientTrigger.click();
    await nutrients.getByRole('button',{name:'Zatvori',exact:true}).click();
    await expect(nutrients).toBeHidden();
    const start=card.getByRole('button',{name:'Pokreni kuhanje'});
    await start.click();
    const guide=page.getByRole('dialog',{name:'Vodič za kuhanje · '+name});
    await expect(guide.getByText('Dodaj 250 g mrkve.')).toBeVisible();
    await expect(guide.getByText('Carrot, raw (Sirova mrkva) · 250 g')).toBeVisible();
    expect((await guide.boundingBox())!.width).toBeLessThan(width);
    await guide.getByRole('button',{name:'Dovrši korak i nastavi'}).click();
    await expect(guide.getByText('Promiješaj i posluži.')).toBeVisible();
    await guide.getByRole('button',{name:'Prethodni'}).click();
    await expect(guide.getByText('Korak 1 od 2')).toBeFocused();
    await guide.getByRole('button',{name:'Dovrši korak i nastavi'}).click();
    await guide.getByRole('button',{name:'Završi pripremu'}).click();
    await expect(guide.getByText('Priprema je gotova')).toBeVisible();
    await guide.getByRole('button',{name:'Gotovo'}).click();
    await expect(start).toBeFocused();
    const edit=card.getByRole('button',{name:'Uredi',exact:true});
    await edit.scrollIntoViewIfNeeded();
    const beforeEdit=await page.evaluate(()=>document.getElementById('app-content')!.scrollTop);
    await edit.click();

    const editor=page.getByRole('dialog',{name:'Uredi recept'});
    await expect(editor).toBeVisible();
    await expect(editor.getByRole('heading',{name:'Uredi recept'})).toBeFocused();
    expect((await editor.boundingBox())!.width).toBeLessThan(width);
    expect(await page.evaluate(()=>document.getElementById('app-content')!.scrollTop)).toBe(beforeEdit);
    const details=editor.getByRole('region',{name:'Detalji recepta'});
    const author = details.getByLabel('Autor');
    const website = details.getByLabel('Poveznica na recept');
    await expect(author).toHaveValue('');
    await expect(website).toHaveValue('');
    await expect(details.getByRole('button', { name: 'Broj porcija · 5', exact: true })).toBeVisible();
    const title = details.getByLabel('Naziv', { exact: true });
    const minutes = details.getByLabel('Vrijeme pripreme · min');
    const prepMethod = details.getByLabel('Način pripreme');
    const tags = details.getByLabel('Prehrambena oznaka');
    const meal = details.getByLabel('Obrok', { exact: true });
    await expect(minutes).toHaveValue('');
    await expect(prepMethod).toHaveValue('other');
    await expect(tags).toHaveValue('');
    await expect(meal).toHaveValue('lunch');
    await minutes.fill('25');
    await prepMethod.selectOption('oven');
    await tags.fill('vegetarijansko');
    await meal.selectOption({label:'Desert'});
    expect((await minutes.boundingBox())!.y).toBeGreaterThan((await title.boundingBox())!.y);
    expect((await author.boundingBox())!.y).toBeGreaterThan((await meal.boundingBox())!.y);
    await author.fill('Testna kuhinja');
    await website.fill('https://example.com/recept');
    const authorBox = (await author.boundingBox())!;
    const websiteBox = (await website.boundingBox())!;
    if (width === 320) {
      expect(websiteBox.y).toBeGreaterThan(authorBox.y);
      expect(websiteBox.x + websiteBox.width).toBeLessThanOrEqual(width);
    } else {
      expect(websiteBox.y).toBe(authorBox.y);
      expect(websiteBox.x).toBeGreaterThan(authorBox.x);
    }

    const iconTrigger = details.getByRole('button', { name: /Odaberi ikonu recepta/ });
    await expect(iconTrigger.locator('img')).toHaveAttribute('src',/bowl-/);
    await iconTrigger.click();
    const picker = page.getByRole('dialog', { name: 'Ikona recepta' });
    const search = picker.getByRole('searchbox', { name: 'Pretraži ikone' });
    const catalog=picker.locator('.recipe-icon-options button');
    await expect(catalog).toHaveCount(44);
    const urls=await catalog.locator('img').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('src')));
    expect(new Set(urls).size).toBe(urls.length);
    await catalog.locator('img').evaluateAll(async nodes=>{
      await Promise.all(nodes.map(async el=>{const img=el as HTMLImageElement;img.loading='eager';await img.decode()}));
    });
    const oldIds=['apple','banana','strawberry','blueberries','carrot','broccoli','avocado','salad','bowl','bread','rice','pasta','egg','fish','chicken','milk','peanuts','jar','cake','chocolate'];
    for(const id of oldIds)expect(urls.some(src=>src?.includes('/'+id+'-'))).toBe(true);
    if(width===320){
      await picker.getByRole('button',{name:'Vrati zadanu ikonu'}).click();
      await expect(iconTrigger).toContainText('Odaberi ikonu');
      await iconTrigger.click();
    }
    for(const term of ['sendvič','sendvic']){
      await search.fill(term);await expect(catalog).toHaveText(['Sendvič']);
    }
    await search.fill('nema-ikone-123');
    await expect(picker.getByText('Nema ikona za tu pretragu.')).toBeVisible();
    await search.fill('kikiriki maslac');
    await search.press('Enter');
    await expect(picker.getByRole('button', { name: 'Staklenka' })).toBeVisible();
    await expect(picker.getByRole('button', { name: 'Jabuka' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await expect(iconTrigger).toBeFocused();
    await iconTrigger.click();
    await search.fill('Jabuka');
    await picker.getByRole('button', { name: 'Jabuka' }).click();
    await expect(iconTrigger).toContainText('Jabuka');
    await expect.poll(() => iconTrigger.locator('img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await details.screenshot({ path: info.outputPath('detalji-recepta.png') });
    const addIngredient=editor.getByRole('button',{name:'+ Dodaj sastojak',exact:true});
    await addIngredient.click();
    const ingredientPicker=page.getByRole('dialog',{name:'Dodaj sastojak',exact:true});
    await ingredientPicker.getByRole('button',{name:'Skeniraj barkod'}).click();
    const scanner=page.getByRole('dialog',{name:'Skeniraj sastojak'});
    await expect(scanner).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(scanner).toBeHidden();
    await ingredientPicker.getByRole('button',{name:'Zatvori',exact:true}).click();
    await expect(editor).toBeVisible();

    await editor.getByLabel('Upute za pripremu · svaki korak u novom retku').fill('');
    const notes=editor.getByRole('textbox',{name:/Naputak za AI/});
    const note='Mrkva se dodaje tek pred kraj pripreme.';
    await notes.fill(note);
    const versionSaved = page.waitForResponse(response => response.request().method() === 'POST'
      && response.url().endsWith('/recipes/' + oldRecipe.id + '/review-and-save'));
    await editor.getByRole('button', { name: 'Spremi novu verziju', exact: true }).click();
    const savedResponse = await versionSaved;
    expect(savedResponse.ok()).toBeTruthy();
    const saved = (await savedResponse.json()).data;
    await expect(editor).toBeHidden();
    await expect(edit).toBeFocused();
    expect(saved).toMatchObject({ minutes: 25, method: 'oven', tags: ['vegetarijansko'], category: 'dessert',
      version:2,steps:['Pripremi i sjedini sastojke.'],stepIngredients:[[1]],aiReviewNotes:note });
    expect(savedResponse.request().postDataJSON().aiReviewNotes).toBe(note);
    await card.getByRole('button', { name: 'Uredi', exact: true }).click();
    await expect(minutes).toHaveValue('25');
    await expect(prepMethod).toHaveValue('oven');
    await expect(tags).toHaveValue('vegetarijansko');
    await expect(meal).toHaveValue('dessert');
    await expect(notes).toHaveValue(note);
    await editor.getByRole('button',{name:'Zatvori',exact:true}).click();
    await expect(card).toContainText('Testna kuhinja');
    await expect(card.getByRole('link', { name: 'Izvor recepta' })).toHaveAttribute('href', 'https://example.com/recept');
    await expect(card.locator('h3 img')).toHaveAttribute('src', /apple-/);

    const historical = await request.get('/api/nutrition/recipes/versions/' + oldRecipe.versionId);
    expect((await historical.json()).data).toMatchObject({ author: null, website: null, iconId: width===320?'legacy-unlisted':null, steps:recipeData.steps });
    const duplicate = await request.post('/api/nutrition/recipes/' + oldRecipe.id + '/duplicate');
    expect((await duplicate.json()).data).toMatchObject({ author: 'Testna kuhinja', website: 'https://example.com/recept', iconId: 'apple',category:'dessert' });
    await card.getByRole('link',{name:'Evidentiraj porciju'}).click();
    const diary=page.getByRole('dialog',{name:'Dodaj obrok'});
    await expect(diary.getByRole('combobox',{name:'Obrok',exact:true})).toHaveValue('snack');
    await expect(diary.getByRole('option',{name:'Desert',exact:true})).toHaveCount(0);
    await diary.getByRole('button',{name:'Zatvori',exact:true}).click();
    const legacyEdit = await request.patch('/api/nutrition/recipes/' + oldRecipe.id, {
      data: { ...recipeData, expectedVersion: saved.version },
    });
    expect((await legacyEdit.json()).data).toMatchObject({ author: 'Testna kuhinja', website: 'https://example.com/recept', iconId: 'apple',aiReviewNotes:note });

    const unsafe = await request.post('/api/nutrition/recipes', { data: { ...recipeData, website: 'javascript:alert(1)' } });
    expect(unsafe.status()).toBe(422);
  });
}

test('saved recipes show compact partial grams with coverage in details only',async({page},info)=>{
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/recipes',route=>route.fulfill({json:{ok:true,data:[{
    id:'example',versionId:'v1',name:'Testni kruh',portions:'2',ingredients:[],steps:[],tags:[],perPortion:{kcal:'258'},
    nutritionPerPortion:{nutrients:{kcal:'258',carbs:'36',sugars:'19',fiber:'2',protein:'5',fat:'11',saturatedFat:'1'},
      partial:{fiber:true,sugars:true},carbComparison:'unknown',micronutrients:[],fiberInfo:{partial:true,covered:6,total:7}}
  }]}}));
  await page.goto('/#nutrition-recipes');
  const library=page.getByRole('region',{name:'Moji recepti'});
  await expect(library.getByRole('heading',{name:'Spremljeni recepti'})).toBeVisible();
  await library.getByText('Sastojci, izvori cijena i priprema',{exact:true}).click();
  const panel=library.getByRole('region',{name:'Vrijednosti po porciji'});
  await expect(panel).not.toContainText(/sastojaka|Prema deklaracijama/);
  for(const [label,grams] of [['Vlakna','2'],['Ukupni šećeri','19']]){
    await expect(panel.locator('.nutrient-row').filter({hasText:label}).locator('dd')).toHaveText('≥ '+grams+' g');
  }
  for(const width of [320,390,862,1366]){
    await page.setViewportSize({width,height:900});
    expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await panel.screenshot({path:info.outputPath('recipe-'+width+'.png')});
  }
  await panel.getByRole('button',{name:'Pogledaj sve nutrijente'}).click();
  const dialog=page.getByRole('dialog',{name:'Nutritivne vrijednosti po porciji'});
  await expect(dialog).toContainText('Najmanje 2 g');
  await expect(dialog).toContainText('6/7 sastojaka');
  await expect(dialog).toContainText('Najmanje 19 g');
});
