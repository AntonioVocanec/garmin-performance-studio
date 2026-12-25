import {isolatedTest} from './isolated-api';
import {expect, test, type Page} from '@playwright/test';
import {selectedStudioDay, mockDashboardApi,openSupplementPicker} from './fixtures';

async function confirmSupplementDay(page:Page,shortage=false) {
 const toggle=page.getByRole('switch',{name:'Dnevnik je otvoren',exact:true});
 await expect(page.locator('#supplement-completion-note')).toContainText('„Uzeto” (1)');
 await toggle.click();
 const summary=page.getByRole('dialog',{name:'Dnevnik je potpun'});
 await expect(summary).toContainText('označeno kao „Uzeto” · 1');
 if(shortage)await expect(summary).toContainText('Nedovoljna zaliha');
 await summary.getByRole('button',{name:'Gotovo'}).click();
 await expect(page.getByRole('switch',{name:'Dnevnik je potpun',exact:true})).toBeChecked();
}

isolatedTest('stock, calendar, diary, micronutrient source and undo round-trip', async ({page})=>{
 await page.setViewportSize({width:390,height:844});
 await mockDashboardApi(page);
 await page.goto('/#nutrition-overview');
 const picker=await openSupplementPicker(page);
 await picker.getByRole('button',{name:'Unesi ručno'}).click();
 const edit=page.getByRole('dialog',{name:'Novi dodatak prehrani'});
 await edit.getByLabel('Naziv proizvoda').fill('QA Multivitamin');
 await edit.getByLabel('Brend').fill('QA');
 await edit.getByLabel('Veličina porcije').fill('2');
 await edit.getByLabel('Naziv sastojka').fill('Magnezij');
 await edit.getByRole('textbox',{name:'Količina',exact:true}).fill('100');
 await edit.getByRole('button',{name:'Dodaj sastojak'}).click();
 await edit.getByLabel('Naziv sastojka').nth(1).fill('Vitamin B12');
 await edit.getByRole('textbox',{name:'Količina',exact:true}).nth(1).fill('5');
 await edit.getByRole('combobox',{name:'Jedinica',exact:true}).nth(1).selectOption('ug');
 await edit.getByLabel('Prati zalihu').check();
 await edit.getByLabel('Količina na zalihi').fill('60');
 await edit.getByRole('button',{name:'Spremi proizvod'}).click();
 await expect(picker.getByRole('button',{name:/QA Multivitamin/})).toHaveAttribute('aria-pressed','true');
 await expect(picker.getByLabel('Količina za unos')).toHaveValue('2');
 await expect(picker.getByText('Na zalihi 60 kaps.',{exact:true})).toBeVisible();
 await picker.getByRole('button',{name:'Zatvori',exact:true}).click();
 await expect(page.locator('.supplement-tiles').filter({hasText:'QA Multivitamin'})).toHaveCount(0);
 await page.locator('.quick-nav a[href="#nutrition-catalog"]').click();
 await page.locator('[href="#nutrition-catalog-supplements"]').click();
 const stock=page.getByRole('region',{name:'Katalog dodataka'});
 await expect(stock.getByText('60 kaps.',{exact:true})).toBeVisible();
 await page.locator('.quick-nav a[href="#nutrition-overview"]').click();
 // Leave today open for the independent schedule and shortage scenario.
 const previous=new Date((await page.locator('#date').inputValue())+'T12:00:00Z');
 previous.setUTCDate(previous.getUTCDate()-1);
 const day=previous.toISOString().slice(0,10);
 await page.locator('#date').fill(day);
 await page.locator('#date').press('Tab');
 await expect(page.locator('.nutrition-toolbar time')).toHaveAttribute('datetime',day);
 const breakfast=page.getByRole('region',{name:'Doručak',exact:true});
 const lunch=page.getByRole('region',{name:'Ručak',exact:true});
 const additions=breakfast.locator('summary').filter({hasText:'Dodaci prehrani'});
 await expect(breakfast.getByRole('button',{name:'Dodaj unos · Doručak'})).toBeVisible();
 await expect(breakfast.getByRole('button',{name:'Rasporedi dodatak'})).toBeHidden();
 await additions.click();
 await breakfast.getByRole('button',{name:'Rasporedi dodatak'}).click();
 const plan=page.getByRole('dialog',{name:'Raspored dodatka'});
 await plan.getByRole('button',{name:/QA Multivitamin/}).click();
 await plan.getByRole('button',{name:'Spremi',exact:true}).click();
 const slot=breakfast.getByRole('listitem').filter({hasText:'QA Multivitamin'});
 await expect(slot).toContainText('Planirano');
 const explanationCalls:string[]=[];
 await page.route('**/api/nutrition/supplements/ai/explanation',route=>{
  explanationCalls.push(route.request().postDataJSON().name);
  return route.fulfill({status:503,json:{ok:false,error:'Privremeno nedostupno.'}});
 });
 await slot.getByRole('button',{name:'Čemu služi'}).click();
 const info=page.getByRole('dialog',{name:'Čemu služi'});
 await expect(info.getByRole('link',{name:'NIH Office of Dietary Supplements'})).toBeVisible();
 await expect(info.getByRole('link',{name:/EUR-Lex/})).toBeVisible();
 expect(explanationCalls).toEqual([]);
 await info.getByRole('listitem').filter({hasText:'Magnezij'}).getByRole('button',{name:'Objasni detaljnije'}).click();
 await expect(info.getByText('Prošireno objašnjenje trenutačno nije dostupno.')).toBeVisible();
 await expect(info.getByRole('link',{name:'NIH Office of Dietary Supplements'})).toBeVisible();
 expect(explanationCalls).toEqual(['Magnezij']);
 await info.getByRole('button',{name:'Zatvori',exact:true}).press('Escape');
 await expect(slot.getByRole('button',{name:'Čemu služi'})).toBeFocused();
 await expect(slot).toContainText('Planirano');
 await expect(slot).toContainText('Na zalihi 60 kaps.');
 await expect(slot.getByRole('button',{name:'Uzeto',exact:true})).toHaveCount(0);
 await slot.getByRole('button',{name:'Preskoči'}).click();
 await expect(slot).toContainText('Preskočeno');
 await expect(slot).toContainText('Na zalihi 60 kaps.');
 await expect(slot.getByRole('button',{name:'Označi kao uzeto'})).toHaveCount(0);
 await slot.getByRole('button',{name:'Vrati u plan'}).click();
 await expect(slot).toContainText('Planirano');
 await expect(slot).toContainText('Na zalihi 60 kaps.');
 await confirmSupplementDay(page);
 await expect(slot).toContainText('Uzeto');
 await expect(slot).toContainText('Na zalihi 58 kaps.');

 await lunch.locator('summary').filter({hasText:'Dodaci prehrani'}).click();
 await lunch.getByRole('button',{name:'Dodaj suplement'}).click();
 const once=page.getByRole('dialog',{name:'Dodaj suplement'});
 await once.getByRole('button',{name:/QA Multivitamin/}).click();
 await once.getByLabel('Količina za unos').fill('1');
 await once.getByRole('button',{name:'Evidentiraj dozu',exact:true}).click();
 const added=lunch.getByRole('listitem').filter({hasText:'QA Multivitamin'});
 await expect(added).toContainText('Uzeto');
 await expect(added).toContainText('Na zalihi 57 kaps.');
 await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
 const micro=page.locator('.reading').filter({hasText:'Magnezij'});
 await expect(micro).toContainText('150 mg');
 await expect(micro).toContainText('Dodaci 150 mg');
 await micro.locator('summary').click();
 await expect(micro.locator('.contribution').filter({hasText:'QA Multivitamin'})).toHaveCount(2);
 await added.getByRole('button',{name:/QA Multivitamin/}).click();
 await page.getByRole('dialog',{name:'Uredi uzetu dozu'}).getByRole('button',{name:'Poništi unos'}).click();
 await expect(added).toHaveCount(0);
 await expect(micro).toContainText('Dodaci 100 mg');
 await page.locator('.quick-nav a[href="#nutrition-catalog"]').click();
 await page.locator('[href="#nutrition-catalog-supplements"]').click();
 await expect(stock.getByText('58 kaps.',{exact:true})).toBeVisible();
 await stock.getByRole('listitem').filter({hasText:'QA Multivitamin'}).getByRole('button',{name:/Detalji dodatka/}).click();
 await stock.getByRole('button',{name:'Ispravi stanje'}).click();
 const adjust=page.getByRole('dialog',{name:'Ispravi stanje'});
 await adjust.getByLabel('Koliko stvarno imaš?').fill('0');
 await adjust.getByRole('button',{name:'Spremi stanje'}).click();
 await expect(stock.getByText('0 kaps.',{exact:true})).toBeVisible();
 expect(await page.locator('#app-content').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
});

isolatedTest('photo review stores both photos and lets the user correct the single draft', async ({page})=>{
 await page.setViewportSize({width:1366,height:900});
 await mockDashboardApi(page);
 let releaseReview:()=>void=()=>{};
 const reviewPending=new Promise<void>(resolve=>{releaseReview=resolve});
 await page.route('**/api/nutrition/supplements/ai/label',async route=>{
  const request=route.request().postDataJSON();
  expect(request.photoConsent).toBe(true);
  expect(request.front).not.toBe(request.label);
  await reviewPending;
  await route.fulfill({json:{ok:true,data:{verified:true,initial:{},corrections:[
   {field:'ingredients.0.unit',original:'mg',corrected:'ug'}
  ],draft:{name:'QA foto mineral',brand:'QA foto brend',unit:'capsule',servingSize:'2',basis:'serving',
   ingredients:[{name:'Vitamin B12',amount:'2.5',unit:'ug'}],
   needsReview:['Magnezij · količina nečitka']}}}});
 });
 await page.goto('/#nutrition-overview');
 const picker=await openSupplementPicker(page);
 await picker.getByRole('button',{name:'Dodaj fotografije deklaracije'}).click();
 const editor=page.getByRole('dialog',{name:'Novi dodatak prehrani'});
 const jpeg=async (color:string,caption:string)=>Buffer.from(await page.evaluate(({color,caption})=>{
  const c=document.createElement('canvas');c.width=640;c.height=480;const ctx=c.getContext('2d')!;
  ctx.fillStyle=color;ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#101010';ctx.font='36px serif';ctx.fillText(caption,30,70);
  if(color!=='#ffffff')ctx.clearRect(0,0,100,100);
  return c.toDataURL(color==='#ffffff'?'image/jpeg':'image/png').split(',')[1];
 },{color,caption}),'base64');
 const front=await jpeg('#84bf99','QA foto brend');
 const declaration=await jpeg('#ffffff','Vitamin B12 2,5 µg / 2 kapsule');
 await editor.getByLabel('Prednja strana',{exact:true}).setInputFiles({name:'front.png',mimeType:'image/png',buffer:front});
 // The real picker is disabled during image conversion. Wait for the first preview
 // before setting the second hidden input, which can bypass the disabled button.
 await expect(editor.getByAltText('Prednja strana odabranog proizvoda')).toBeVisible();
 await editor.getByLabel('Deklaracija',{exact:true}).setInputFiles({name:'label.jpg',mimeType:'image/jpeg',buffer:declaration});
 await expect(editor.getByAltText('Odabrana deklaracija')).toBeVisible();
 await editor.getByLabel('Pošalji obje fotografije').check();
 await editor.getByRole('button',{name:'Provjeri deklaraciju AI-jem'}).click();
 await expect(editor.getByRole('progressbar',{name:'AI provjerava deklaraciju…'})).toBeVisible();
 releaseReview();
 await expect(editor.getByRole('progressbar')).toHaveCount(0);
 await expect(editor.getByLabel('Naziv sastojka')).toHaveCount(1);
 await expect(editor.getByRole('combobox',{name:'Jedinica',exact:true}).locator('option:checked')).toHaveText('µg (mcg)');
 await expect(editor.getByText('Jedinica · očitano mg → ispravljeno ug')).toBeVisible();
 await expect(editor.getByText(/Magnezij · količina nečitka/)).toBeVisible();
 await editor.getByRole('textbox',{name:'Količina',exact:true}).first().fill('3');
 await editor.getByLabel('Pregledao/la sam očitanje').check();
 await editor.getByRole('button',{name:'Spremi proizvod'}).click();
 await expect(picker.getByRole('button',{name:/QA foto mineral/})).toHaveAttribute('aria-pressed','true');
 await picker.getByRole('button',{name:'Zatvori',exact:true}).click();
 await page.locator('.quick-nav a[href="#nutrition-catalog"]').click();
 await page.locator('[href="#nutrition-catalog-supplements"]').click();
 const stock=page.getByRole('region',{name:'Katalog dodataka'});
 const product=stock.getByRole('listitem').filter({hasText:'QA foto mineral'});
 await expect(product).toHaveCount(1);
 await expect(product.locator('img')).toBeVisible();
 await product.getByRole('button',{name:'Fotografije · QA foto mineral'}).click();
 const viewer=page.getByRole('dialog',{name:'QA foto mineral'});
 await expect(viewer.locator('img')).toHaveAttribute('src',/photo\/front/);
 await viewer.getByLabel('Prikaži izvornu fotografiju').check();
 const png=await page.request.get((await viewer.locator('img').getAttribute('src'))!);
 expect(png.headers()['content-type']).toBe('image/png');
 await viewer.getByRole('button',{name:'Deklaracija'}).click();
 await expect(viewer.locator('img')).toHaveAttribute('src',/photo\/label/);
 const url=await viewer.locator('img').getAttribute('src');
 expect(await (await page.request.get(url!)).body()).toEqual(declaration);
 await viewer.getByRole('slider').focus();
 await viewer.getByRole('slider').press('End');
 await expect.poll(()=>viewer.getByRole('region',{name:'Pomicanje fotografije'}).evaluate(el=>el.scrollWidth-el.clientWidth)).toBeGreaterThan(0);
 await viewer.getByRole('button',{name:'Prednja strana'}).click();
 await expect(viewer.getByRole('slider')).toHaveValue('100');
 await expect(viewer.locator('img')).toHaveAttribute('src',/photo\/front/);
 await viewer.getByRole('slider').press('Escape');
 await expect(product.getByRole('button',{name:'Fotografije · QA foto mineral'})).toBeFocused();
});


isolatedTest('scoped bottle selection, unit change and a shortage use the displayed meal and date', async ({page})=>{
 await mockDashboardApi(page);
 await page.setViewportSize({width:390,height:844});
 const write=async (path:string,data:object)=>{
  const reply=await page.request.post('/api/nutrition/supplements'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
  expect(reply.ok()).toBe(true);
  return (await reply.json()).data;
 };
 const first=(await write('/catalogue',{declaration:{name:'QA prva bočica',brand:'QA',unit:'capsule',
  servingSize:1,basis:'unit',ingredients:[{name:'Magnezij',amount:'100',unit:'mg'}]},tracking:true,quantity:5})).bottle;
 const second=(await write('/catalogue',{declaration:{name:'QA novi brend',brand:'Druga marka',unit:'capsule',
  servingSize:2,basis:'serving',ingredients:[{name:'Magnezij',amount:'150',unit:'mg'}]},tracking:true,quantity:2})).bottle;
 const powder=(await write('/catalogue',{declaration:{name:'QA prah',brand:'QA',unit:'g',
  servingSize:5,basis:'serving',ingredients:[{name:'Kreatin',amount:'5',unit:'g'}]},tracking:true,quantity:0})).bottle;
 await page.goto('/#nutrition-overview');
 const date=await selectedStudioDay(page);
 const tomorrow=new Date(date+'T12:00:00Z');tomorrow.setUTCDate(tomorrow.getUTCDate()+1);
 const next=tomorrow.toISOString().slice(0,10);
 const slot=(await write('/schedules',{start:date,weekdays:[0,1,2,3,4,5,6],bottleId:first.id,meal:'breakfast',quantity:1})).slotId;
 await page.reload();
 const breakfast=page.getByRole('region',{name:'Doručak',exact:true});
 const lunch=page.getByRole('region',{name:'Ručak',exact:true});
 await breakfast.locator('summary').filter({hasText:'Dodaci prehrani'}).click();
 const scheduled=(name:string)=>breakfast.locator('.supplement-tiles > li').filter({hasText:name});
 await scheduled('QA prva bočica').getByText('Raspored i proizvod',{exact:true}).click();
 await breakfast.getByRole('button',{name:'Promijeni bočicu'}).click();
 const picker=page.getByRole('dialog',{name:'Promijeni proizvod ili bočicu'});
 await picker.getByRole('button',{name:/QA novi brend/}).click();
 await expect(picker.getByLabel('Količina za unos')).toHaveValue('1');
 await expect(picker.getByText(/Porcija na deklaraciji · 2/)).toBeVisible();
 await picker.getByRole('button',{name:'Spremi',exact:true}).click();
 await expect(breakfast.getByText(/QA novi brend/)).toBeVisible();
 let following=await page.request.get('/api/nutrition/supplements/day/'+next);
 expect((await following.json()).data.find((item:{slotId:string})=>item.slotId===slot).bottle.id).toBe(first.id);

 const breakfastActions=scheduled('QA novi brend').getByText('Raspored i proizvod',{exact:true});
 if(await breakfastActions.locator('..').getAttribute('open')===null) await breakfastActions.click();
 await breakfast.getByRole('button',{name:'Promijeni bočicu'}).click();
 await picker.getByRole('button',{name:/QA prah/}).click();
 await expect(picker.getByLabel('Količina za unos')).toHaveValue('');
 await picker.getByLabel('Količina za unos').fill('3');
 await picker.getByLabel('Od danas nadalje').check();
 await picker.getByRole('button',{name:'Spremi',exact:true}).click();
 await expect(breakfast.getByText(/QA prah/)).toBeVisible();
 const action=scheduled('QA prah').getByText('Raspored i proizvod',{exact:true});
 if(await action.locator('..').getAttribute('open')===null)await action.click();
 await breakfast.getByRole('button',{name:'Premjesti u drugi obrok'}).click();
 const move=page.getByRole('dialog',{name:'Premjesti u drugi obrok'});
 await move.getByRole('combobox',{name:'Obrok',exact:true}).selectOption('lunch');
 await move.getByRole('button',{name:'Spremi',exact:true}).click();
 await expect(breakfast.getByText(/QA prah/)).toHaveCount(0);
 await lunch.locator('summary').filter({hasText:'Dodaci prehrani'}).click();
 await expect(lunch.getByText(/QA prah/)).toBeVisible();
 const powderTile=lunch.locator('.supplement-tiles > li').filter({hasText:'QA prah'});
 await expect(powderTile.getByRole('button',{name:'Uzeto',exact:true})).toHaveCount(0);
 await confirmSupplementDay(page,true);
 await expect(powderTile).toContainText('Uzeto · 3 g');
 await expect(powderTile).toContainText('Na zalihi 0 g');

 // A one-off dose still offers immediate stock correction for a different bottle.
 await lunch.getByRole('button',{name:'Dodaj suplement'}).click();
 const once=page.getByRole('dialog',{name:'Dodaj suplement'});
 await once.getByRole('button',{name:/QA prva bočica/}).click();
 await once.getByLabel('Količina za unos').fill('6');
 await once.getByRole('button',{name:'Evidentiraj dozu'}).click();
 const correction=page.getByRole('dialog',{name:'Ispravi stanje'});
 await expect(correction).toContainText('Doza je evidentirana');
 await correction.getByLabel('Koliko je preostalo nakon doze?').fill('4');
 await correction.getByRole('button',{name:'Ispravi stanje'}).click();
 const individual=lunch.locator('.supplement-tiles > li').filter({hasText:'QA prva bočica'});
 await expect(individual).toContainText('Uzeto · 6 kaps.');
 await expect(individual).toContainText('Na zalihi 4 kaps.');
 following=await page.request.get('/api/nutrition/supplements/day/'+next);
 const future=(await following.json()).data.find((item:{slotId:string})=>item.slotId===slot);
 expect(future.meal).toBe('breakfast');
 expect(future.bottle.id).toBe(powder.id);
 expect(future.status).toBe('planned');
 const values=await page.request.get('/api/nutrition/supplements/catalogue');
 const balances=(await values.json()).data as {id:string;stock:string}[];
 expect(balances.find(b=>b.id===first.id)?.stock).toBe('4');
 expect(balances.find(b=>b.id===second.id)?.stock).toBe('2');
 expect(balances.find(b=>b.id===powder.id)?.stock).toBe('0');
 await powderTile.getByRole('button',{name:'Čemu služi'}).click();
 await expect(page.getByRole('dialog',{name:'Čemu služi'}).getByText(/kratkih napora visokog intenziteta/)).toBeVisible();
 await page.getByRole('dialog',{name:'Čemu služi'}).getByRole('button',{name:'Zatvori',exact:true}).click();
 await powderTile.getByRole('button',{name:'Završi raspored'}).click();
 const end=page.getByRole('dialog',{name:'Završi raspored'});
 await end.getByLabel('Prvi datum bez planirane doze').fill(next);
 await end.getByRole('button',{name:'Završi raspored',exact:true}).click();
 await expect(end).toBeHidden();
 const afterEnd=await page.request.get('/api/nutrition/supplements/day/'+next);
 expect((await afterEnd.json()).data.some((item:{slotId:string})=>item.slotId===slot)).toBe(false);
 await expect(lunch.getByText(/Uzeto · 3 g/)).toBeVisible();
});


test('failed label review preserves manual entry and a background return preserves the draft', async ({page})=>{
 await mockDashboardApi(page);
 await page.route('**/api/nutrition/supplements/ai/label',route=>route.fulfill({status:503,json:{ok:false,error:'AI provjera trenutačno nije dostupna.'}}));
 await page.goto('/#nutrition-overview');
 const picker=await openSupplementPicker(page);
 await picker.getByRole('button',{name:'Dodaj fotografije deklaracije'}).click();
 const edit=page.getByRole('dialog',{name:'Novi dodatak prehrani'});
 const data=await page.evaluate(()=>{
  const canvas=document.createElement('canvas');
  canvas.width=80;canvas.height=80;
  return canvas.toDataURL('image/jpeg').split(',')[1];
 });
 const image={name:'qa.jpg',mimeType:'image/jpeg',buffer:Buffer.from(data,'base64')};
 await edit.getByLabel('Prednja strana',{exact:true}).setInputFiles(image);
 await edit.getByLabel('Deklaracija',{exact:true}).setInputFiles(image);
 await edit.getByLabel('Naziv proizvoda').fill('QA ručni nacrt');
 await edit.getByLabel('Naziv sastojka').fill('Nepoznata mješavina');
 await edit.getByLabel('Pošalji obje fotografije').check();
 await edit.getByRole('button',{name:'Provjeri deklaraciju AI-jem'}).click();
 await expect(edit.getByRole('alert')).toContainText('AI provjera');
 await page.evaluate(()=>{
   document.dispatchEvent(new Event('visibilitychange'));
   window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
 });
 await expect(edit.getByLabel('Naziv proizvoda')).toHaveValue('QA ručni nacrt');
 await expect(edit.getByLabel('Naziv sastojka')).toHaveValue('Nepoznata mješavina');
 await edit.getByRole('button',{name:'Spremi proizvod'}).click();
 await expect(picker.getByRole('button',{name:/QA ručni nacrt/})).toHaveAttribute('aria-pressed','true');
});

test('long supplement declarations stay in their own rows and show cited purpose',async({page,request})=>{
 await mockDashboardApi(page);
 const name='Cink i bakar · QA dugi naziv proizvoda za uski zaslon';
 for(const suffix of ['A','B','C']){
  const response=await request.post('/api/nutrition/supplements/catalogue',{headers:{'Idempotency-Key':crypto.randomUUID()},data:{
   declaration:{name:name+' '+suffix,brand:'QA',unit:'capsule',servingSize:1,basis:'serving',ingredients:[
    {name:'Zinc (as zinc gluconate)',amount:'15',unit:'mg'},{name:'Copper (as copper bisglycinate)',amount:'2',unit:'mg'},
   ]},tracking:false,quantity:0,
  }});
  expect(response.ok()).toBe(true);
 }
 await page.goto('/#nutrition-overview');
 const breakfast=page.getByRole('region',{name:'Doručak',exact:true});
 await breakfast.locator('summary').filter({hasText:'Dodaci prehrani'}).click();
 await breakfast.getByRole('button',{name:'Dodaj suplement'}).click();
 const chooser=page.getByRole('dialog',{name:'Dodaj suplement'});
 const products=chooser.getByRole('button',{name:new RegExp(name)});
 await expect(products).toHaveCount(3);
 for(const width of [320,390]){
  await page.setViewportSize({width,height:720});
  expect(await products.evaluateAll(nodes=>nodes.every(el=>el.scrollHeight<=el.clientHeight+1))).toBe(true);
 }
 await products.first().click();
 await chooser.getByRole('button',{name:'Evidentiraj dozu',exact:true}).click();
 await breakfast.getByRole('listitem').filter({hasText:name}).getByRole('button',{name:'Čemu služi'}).click();
 const purpose=page.getByRole('dialog',{name:'Čemu služi'});
 await expect(purpose.getByText('Bakar sudjeluje u stvaranju energije, vezivnog tkiva i krvnih žila.')).toBeVisible();
 await expect(purpose.getByRole('link',{name:'NIH Office of Dietary Supplements'})).toHaveAttribute('href',/Copper-Consumer/);
});

test('two supplementary doses fit on one row and keep the declaration available',async({page,request},info)=>{
 await mockDashboardApi(page);
 await page.goto('/#nutrition-overview');
 const day='2026-01-07';
 const post=(path:string,data:unknown)=>request.post('/api/nutrition/supplements/'+path,{
  headers:{'Idempotency-Key':crypto.randomUUID()},data,
 });
 for(const name of ['Cink + bakar','Vitamin D3 + K2']){
  const created=await post('catalogue',{declaration:{name,brand:'QA dugi naziv proizvođača',unit:'capsule',
   servingSize:1,basis:'serving',ingredients:[{name:'Copper (as copper bisglycinate)',amount:'2',unit:'mg'}]},
   tracking:true,quantity:8});
  expect(created.ok()).toBe(true);
  const {bottle}= (await created.json()).data;
  expect((await post('doses',{day,bottleId:bottle.id,expectedDeclarationId:bottle.declarationId,meal:'lunch',quantity:1})).ok()).toBe(true);
 }
 await page.reload();
 await expect(page.getByRole('heading',{name:'Dnevnik prehrane',exact:true})).toBeVisible();
 await page.locator('#date').fill(day);
 await page.locator('#date').press('Tab');
 const meal=page.getByRole('region',{name:'Ručak',exact:true});
 const group=meal.locator('summary').filter({hasText:'Dodaci prehrani'});
 const grid=meal.getByRole('list',{name:'Dodaci prehrani u obroku'});
 await expect(group).toContainText('2');
 await expect(grid).toBeHidden();
 await group.press('Enter');
 const tiles=grid.getByRole('listitem');
 await expect(tiles).toHaveCount(2);
 for(const width of [320,390,1366]){
  await page.setViewportSize({width,height:844});
  const first=(await tiles.first().boundingBox())!;
  const second=(await tiles.last().boundingBox())!;
  expect(Math.abs(first.y-second.y)).toBeLessThan(2);
  expect(first.x+first.width).toBeLessThan(second.x);
  expect(await grid.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  if(width===390&&info.project.name==='chromium')await grid.screenshot({path:info.outputPath('dodaci-390.png')});
 }
 await expect(grid.getByText('Copper (as copper bisglycinate)',{exact:true})).toHaveCount(0);
 await tiles.first().getByRole('button',{name:'Čemu služi'}).click();
 const purpose=page.getByRole('dialog',{name:'Čemu služi'});
 await expect(purpose.getByText('Količina za odabranu dozu · 2 mg')).toBeVisible();
 await expect(purpose.getByText('Porcija na deklaraciji · 1 kaps.')).toBeVisible();
 await purpose.getByRole('button',{name:'Zatvori'}).click();
 await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
 const copper=page.locator('.reading').filter({hasText:'Bakar'});
 for(const width of [320,390]){
  await page.setViewportSize({width,height:844});
  await expect(copper).toContainText('Dodaci 4 mg');
  expect(await copper.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
 }
});

test('supplement catalog keeps compact rows without clipping and links to food intake', async ({page})=>{
 await mockDashboardApi(page);
 const catalogue=Array.from({length:9},(_,i)=>({
  id:'qa-'+i,productId:'qa-'+i,declarationId:'test-'+i,hasFront:false,hasLabel:false,stock:'119',
  declaration:{name:'Mineral '+i,brand:'QA',unit:'capsule',servingSize:'1',basis:'serving',
   ingredients:[{name:i===0?'JakoDugačakNeprekinutiNazivSastojka':'Magnezij',amount:'15',unit:'mg'}]}
 }));
 await page.route('**/api/nutrition/supplements/catalogue',route=>route.fulfill({json:{ok:true,data:catalogue}}));
 await page.goto('/#nutrition-catalog-supplements');
 const list=page.getByRole('list',{name:'Spremljeni dodaci'});
 await expect(page.getByRole('button',{name:'Zaprimi namirnicu'})).toHaveCount(0);
 await expect(list.locator(':scope > li')).toHaveCount(9);
 for(const width of [320,360,390,430,768,1366,1920]){
  await page.setViewportSize({width,height:844});
  await expect.poll(()=>list.evaluate(el=>{
   const boxes=Array.from(el.children,n=>n.getBoundingClientRect());
   return el.scrollWidth-el.clientWidth<2 && el.scrollHeight<=el.clientHeight+1 &&
    boxes.every((box,i)=>box.left===boxes[0].left && (!i||box.top>=boxes[i-1].bottom));
  })).toBe(true);
  expect(await page.locator('#app-content').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
 }
 const last=list.getByRole('button',{name:/Detalji dodatka: Mineral 8/});
 await last.click();
 await expect(list.getByText('Porcija i sastojci').last()).toBeVisible();
 await expect(list.getByRole('button',{name:'Ažuriraj deklaraciju'})).toBeVisible();
 await expect(last).toBeInViewport();
 await page.locator('.nutrition-subnav [href="#nutrition-catalog"]').click();
 await expect(page.getByRole('searchbox',{name:'Pretraži katalog'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Zaprimi namirnicu'})).toHaveCount(0);
});

test('a first supplement stays in its meal and only an explicit dose consumes stock', async ({page},info)=>{
 await mockDashboardApi(page);
 await page.setViewportSize({width:390,height:844});
 const name='QA dodatak '+crypto.randomUUID().slice(0,8);
 const posts:string[]=[];
 await page.route('**/api/nutrition/supplements/**',route=>{
  const req=route.request();
  const path=new URL(req.url()).pathname;
  if(req.method()==='GET'&&path.endsWith('/catalogue'))return route.fulfill({json:{ok:true,data:[]}});
  if(req.method()==='POST')posts.push(path.split('/').at(-1)!);
  return route.continue();
 });
 await page.goto('/#nutrition-overview');
 const day=await selectedStudioDay(page);
 const picker=await openSupplementPicker(page,'Ručak');
 await expect(picker.getByText('Nema spremljenih dodataka.')).toBeVisible();
 await expect(picker.getByRole('link')).toHaveCount(0);
 await expect(picker.getByRole('button',{name:'Evidentiraj dozu'})).toHaveCount(0);
 const manual=picker.getByRole('button',{name:'Unesi ručno'});
 const edit=page.getByRole('dialog',{name:'Novi dodatak prehrani'});
 await manual.press('Enter');
 await edit.getByLabel('Naziv proizvoda').fill(name);
 await edit.getByLabel('Veličina porcije').fill('2');
 await edit.getByLabel('Naziv sastojka').fill('Cink');
 await edit.getByRole('textbox',{name:'Količina',exact:true}).fill('10');
 await edit.getByLabel('Prati zalihu').check();
 await edit.getByLabel('Količina na zalihi').fill('20');
 await edit.getByRole('button',{name:'Spremi proizvod'}).click();
 const selected=picker.getByRole('button',{name:new RegExp(name)});
 await expect(selected).toHaveAttribute('aria-pressed','true');
 await expect(selected).toContainText('Na zalihi 20 kaps.');
 const quantity=picker.getByLabel('Količina za unos');
 await expect(quantity).toHaveValue('2');
 expect(posts).toEqual(['catalogue']);
 for(const width of [320,390,862]){
  await page.setViewportSize({width,height:844});
  expect(await picker.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  if(width===390&&info.project.name==='chromium')await page.screenshot({path:info.outputPath('new-supplement.png')});
 }
 await quantity.fill('1');
 await manual.press('Enter');
 await edit.press('Escape');
 await expect(manual).toBeFocused();
 await expect(selected).toHaveAttribute('aria-pressed','true');
 await expect(quantity).toHaveValue('1');
 const submission=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/supplements/doses'));
 await picker.getByRole('button',{name:'Evidentiraj dozu'}).click();
 expect((await submission).postDataJSON()).toMatchObject({meal:'lunch',day,quantity:'1'});
 const taken=page.getByRole('region',{name:'Ručak',exact:true}).getByRole('listitem').filter({hasText:name});
 await expect(taken).toContainText('Na zalihi 19 kaps.');
 expect(posts).toEqual(['catalogue','doses']);
});

test('a restored manual supplement draft belongs to just the originating meal',async({page})=>{
 await mockDashboardApi(page);
 await page.goto('/#nutrition-overview');
 const picker=await openSupplementPicker(page,'Večera');
 await picker.getByRole('button',{name:'Unesi ručno'}).click();
 const editor=page.getByRole('dialog',{name:'Novi dodatak prehrani'});
 await editor.getByLabel('Naziv proizvoda').fill('Privremeni nacrt dodatka');
 await editor.getByLabel('Veličina porcije').fill('3');
 await page.reload();
 await expect(editor.getByLabel('Naziv proizvoda')).toHaveValue('Privremeni nacrt dodatka');
 await expect(editor.getByLabel('Veličina porcije')).toHaveValue('3');
 await editor.getByRole('button',{name:'Zatvori',exact:true}).click();
 await picker.getByRole('button',{name:'Zatvori',exact:true}).click();
 await expect(page.getByRole('region',{name:'Večera',exact:true}).getByRole('button',{name:'Dodaj suplement'})).toBeVisible();
 await openSupplementPicker(page,'Doručak');
 await picker.getByRole('button',{name:'Unesi ručno'}).click();
 await expect(editor.getByLabel('Naziv proizvoda')).toHaveValue('');
});
