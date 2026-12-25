import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test('NIH supplement preview, stock menu, long press, archive and AI fallback',async({page,request})=>{
 const name='Synthetic NIH '+crypto.randomUUID().slice(0,8);
 const product={id:'270330',name,brand:'Synthetic',barcode:'702669932585',market:'On Market',updated:'2026-01-01',serving:'5 Gram(s)',form:'Powder',contents:'500 g',release:'2026-01-16'};
 const draft={name,brand:'Synthetic',unit:'g',servingSize:'5',basis:'serving',ingredients:[{name:'Creatine Monohydrate',amount:'5',unit:'g'}],dsldRef:{labelId:product.id,release:product.release},kcal:null,fat:null};
 await mockDashboardApi(page);
 await page.route('**/api/nutrition/supplements/dsld/search?**',r=>r.fulfill({json:{ok:true,data:[product]}}));
 await page.route('**/api/nutrition/supplements/dsld/270330',r=>r.fulfill({json:{ok:true,data:{product,draft,facts:[{serving:'5 Gram(s)',name:'Creatine Monohydrate',amount:'5',unit:'Gram(s)',dv:''}],warnings:[]}}}));
 await page.setViewportSize({width:390,height:844});
 await page.goto('/#nutrition-catalog-supplements');
 const add=page.getByRole('button',{name:'Pretraži bazu',exact:true});await add.click();
 const search=page.getByRole('dialog',{name:'Dodaj suplement'});
 await search.getByRole('searchbox',{name:'Pretraži NIH bazu suplemenata'}).fill('702669932585');
 await search.getByRole('button',{name:new RegExp('Pregledaj '+name)}).click();
 await expect(search).toContainText('Creatine Monohydrate');await search.getByRole('button',{name:'Pregledaj i dodaj'}).click();
 const editor=page.getByRole('dialog',{name:'Novi dodatak prehrani'});await expect(editor.getByLabel('Naziv proizvoda')).toHaveValue(name);
 await expect(editor.getByLabel('Veličina porcije')).toHaveValue('5');
 await expect(editor.getByRole('button',{name:'Spremi proizvod'})).toBeDisabled();
 await editor.getByLabel('Količina na zalihi',{exact:false}).fill('0');
 await editor.getByLabel('Pregledao/la sam očitanje i deklaraciju.').check();
 await editor.getByRole('button',{name:'Spremi proizvod'}).click();await expect(editor).toBeHidden();
 const card=page.locator('.bottles > li').filter({hasText:name});const trigger=card.getByRole('button',{name:'Radnje dodatka: '+name});const identity=card.getByRole('button',{name:'Detalji dodatka: '+name});
 await expect(trigger).toBeVisible(); const b=await trigger.boundingBox();expect(b?.width).toBeGreaterThanOrEqual(44);expect(b?.height).toBeGreaterThanOrEqual(44);
 await trigger.click();const menu=page.getByRole('dialog',{name:'Radnje dodatka'});for(const action of ['Dopuni','Uredi','Obriši'])await expect(menu.getByRole('button',{name:action,exact:true})).toBeVisible();
 await menu.getByRole('button',{name:'Zatvori'}).click();await expect(menu).toBeHidden();await expect(trigger).toBeFocused();
 await identity.dispatchEvent('pointerdown',{pointerId:8,pointerType:'touch',isPrimary:true,button:0,clientX:80,clientY:100});await identity.dispatchEvent('pointermove',{pointerId:8,pointerType:'touch',isPrimary:true,clientX:80,clientY:145});await page.waitForTimeout(620);await expect(menu).toHaveCount(0);
 const box=(await identity.boundingBox())!;await page.mouse.move(box.x+10,box.y+10);await page.mouse.down();await expect(menu).toBeVisible();await page.mouse.up();
 await menu.getByRole('button',{name:'Obriši'}).click();const confirm=page.getByRole('dialog',{name:'Obriši dodatak'});await confirm.getByRole('button',{name:'Odustani'}).click();await menu.getByRole('button',{name:'Zatvori'}).click();await expect(card).toBeVisible();
 await identity.press('Shift+F10');await menu.getByRole('button',{name:'Obriši'}).click();await confirm.getByRole('button',{name:'Potvrdi brisanje'}).click();await expect(card).toHaveCount(0);
 const saved=(await (await request.get('/api/nutrition/supplements/catalogue')).json()).data;expect(saved.some((x:{declaration:{name:string}})=>x.declaration.name===name)).toBe(false);
 await add.click();await search.getByRole('button',{name:'Unos preko AI-ja'}).click();await expect(editor.getByRole('button',{name:'Provjeri deklaraciju AI-jem'})).toBeVisible();await expect(editor.getByRole('checkbox',{name:/Pošalji obje fotografije/})).toBeDisabled();
});


test('real local NIH index exposes Nutricost exact barcode and dated serving',async({page})=>{
 await mockDashboardApi(page);await page.goto('/#nutrition-catalog-supplements');
 let foodLookup=0;await page.route('**/api/nutrition/barcodes/**',r=>{foodLookup++;return r.fulfill({status:500})});
 await page.getByRole('button',{name:'Skeniraj barkod',exact:true}).click();
 const scanner=page.getByRole('dialog',{name:'Skeniraj barkod dodatka'});await scanner.getByLabel('Znamenke barkoda').fill('702669932585');await scanner.getByRole('button',{name:'Pronađi proizvod'}).click();
 const search=page.getByRole('dialog',{name:'Dodaj suplement'});await expect(search.getByRole('searchbox',{name:'Pretraži NIH bazu suplemenata'})).toHaveValue('702669932585');expect(foodLookup).toBe(0);
 await search.getByRole('button',{name:/Pregledaj Creatine Monohydrate 5 g Unflavored · Nutricost · 270330/}).click();
 await expect(search).toContainText('5 Gram(s)');await expect(search).toContainText('Creatine Monohydrate');await expect(search).toContainText('2022-06-16');
 await search.getByRole('button',{name:'Pregledaj i dodaj'}).click();const editor=page.getByRole('dialog',{name:'Novi dodatak prehrani'});await expect(editor.getByLabel('Veličina porcije')).toHaveValue('5');await expect(editor.getByLabel('Naziv sastojka')).toHaveValue('Creatine Monohydrate');await expect(editor.getByRole('button',{name:'Spremi proizvod'})).toBeDisabled();await page.keyboard.press('Escape');await expect(editor).toBeHidden();
});


test('supplement scan with no NIH match allows photo or manual entry without food lookup',async({page})=>{
 await mockDashboardApi(page);await page.route('**/api/nutrition/supplements/dsld/search?**',r=>r.fulfill({json:{ok:true,data:[]}}));await page.goto('/#nutrition-catalog-supplements');
 await page.getByRole('button',{name:'Skeniraj barkod',exact:true}).click();const scanner=page.getByRole('dialog',{name:'Skeniraj barkod dodatka'});await scanner.getByLabel('Znamenke barkoda').fill('123');await scanner.getByRole('button',{name:'Pronađi proizvod'}).click();await expect(scanner.getByRole('alert')).toBeVisible();
 await scanner.getByLabel('Znamenke barkoda').fill('000000000000');await scanner.getByRole('button',{name:'Pronađi proizvod'}).click();const search=page.getByRole('dialog',{name:'Dodaj suplement'});await expect(search.getByText('Nema rezultata. Koristi AI ili ručni unos.')).toBeVisible();await search.getByRole('button',{name:'Unesi ručno'}).click();const editor=page.getByRole('dialog',{name:'Novi dodatak prehrani'});await expect(editor).toBeVisible();await page.keyboard.press('Escape');await expect(editor).toBeHidden();
 await page.getByRole('button',{name:'Skeniraj deklaraciju',exact:true}).click();await expect(editor.getByRole('button',{name:'Provjeri deklaraciju AI-jem'})).toBeVisible();await expect(editor.getByRole('checkbox',{name:/Pošalji obje fotografije/})).toBeDisabled();
});
