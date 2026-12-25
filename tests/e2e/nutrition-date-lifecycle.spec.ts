import {isolatedTest} from './isolated-api';
import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
for(const width of [390,1440])test('date lifecycle '+width,async({page,request})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await mockDashboardApi(page);await page.setViewportSize({width,height:820});
 let fail=true;
 await page.route('**/api/nutrition/profile',r=>fail?r.fulfill({status:503,json:{ok:false,error:'Privremeno nedostupno'}}):r.continue());
 await page.route('**/api/nutrition/energy?**',async r=>{
   const date=new URL(r.request().url()).searchParams.get('date');
   await new Promise(resolve=>setTimeout(resolve,200));
   await r.fulfill({json:{ok:true,data:{date,status:'available',workoutStatus:'available',workouts:[{name:'Trening '+date,activeCalories:0}]}}});
 });
 await page.goto('/#nutrition-overview');await expect(page.getByRole('button',{name:'Pokušaj ponovno'})).toBeVisible();
 fail=false;await page.getByRole('button',{name:'Pokušaj ponovno'}).click();
 const input=page.locator('#date');
 await expect(input).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
 const today=await input.inputValue();
 const selectDay=async(day:string)=>{
   await input.fill(day);
   await input.dispatchEvent('change');
 };
 const name='QA '+crypto.randomUUID();
 const post=async(path:string,data:object)=>(await (await request.post('/api/nutrition'+path,{headers:{'Idempotency-Key':crypto.randomUUID()},data})).json()).data;
 const food=await post('/foods',{name,source:'Test',nutrients:{kcal:100}});
 await post('/inventory/receipts',{foodId:food.id,quantity:100,location:'pantry',receivedOn:'2025-01-01'});
 for(const date of ['2025-02-02',today,'2030-01-03']){
   await selectDay('2025-02-01');await selectDay(date);
   await expect(page.getByRole('button',{name:'Dodaj unos · Ručak'})).toBeVisible();
   if(date<=today)await expect(page.getByRole('region',{name:'Kalorije po aktivnosti'})).toContainText('Trening '+date);
   else await expect(page.getByRole('region',{name:'Kalorije po aktivnosti'})).toHaveCount(0);
   await page.getByRole('button',{name:'Dodaj unos · Ručak'}).click();
   const add=page.getByRole('dialog',{name:'Dodaj obrok'});
   await add.getByRole('searchbox',{name:'Pretraži namirnice'}).fill(name);
   await add.getByRole('list',{name:'Pronađene namirnice'}).getByRole('button',{name:new RegExp(name)}).click();
   await add.getByLabel(/Količina ·/).fill('10');
   await add.getByRole('button',{name:'Potvrdi unos'}).click();
   await expect(add).toBeHidden();
   const item=page.getByRole('button',{name:'Detalji unosa · '+name});await item.click();
   const editor=page.getByRole('dialog',{name:'Detalji unosa'});
   await editor.getByRole('textbox',{name:'Količina · g'}).fill('20');
   await editor.getByRole('button',{name:'Spremi količinu'}).click();
   await expect(editor).toBeHidden();await expect(input).toHaveValue(date);
   await page.reload();
   await expect(page.getByRole('group',{name:'Datum dnevnika'}).locator('time')).toHaveAttribute('datetime',today);
   await expect(input).toHaveValue(today);
   if(date!==today)await selectDay(date);
   await expect(input).toHaveValue(date);await item.click();
   await expect(editor.getByRole('textbox',{name:'Količina · g'})).toHaveValue('20');
   await editor.getByRole('button',{name:/Obriši/}).click();
   await page.getByRole('dialog',{name:'Obriši unos'}).getByRole('button',{name:'Obriši',exact:true}).click();
   await expect(item).toHaveCount(0);
 }
 expect(errors).toEqual([]);
});

isolatedTest('rotated and unsupported diary images, failed replacement and Escape',async({page,request})=>{
  await mockDashboardApi(page);
  await page.goto('/#nutrition-overview');
  await page.getByRole('button',{name:'Radnje obroka · Večera'}).click();
  await page.getByRole('button',{name:'Dodaj fotografiju obroka'}).click();
  const dialog=page.getByRole('dialog',{name:'Fotografije · Večera'});
  const file=dialog.getByLabel('Datoteka iz galerije',{exact:true});
  await file.setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.from('invalid')});
  await expect(dialog.getByRole('alert')).toContainText('Slika se ne može pročitati');
  const encoded=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=80;canvas.height=40;
    return canvas.toDataURL('image/jpeg').split(',')[1];
  });
  const image=Buffer.from(encoded,'base64');
  // JPEG APP1 with a little-endian TIFF orientation tag, orientation 6.
  const exif=Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000','hex');
  const rotated=Buffer.concat([image.subarray(0,2),exif,image.subarray(2)]);
  const upload={name:'portrait.jpg',mimeType:'image/jpeg',buffer:rotated};
  await file.setInputFiles(upload);
  await expect(dialog).toBeHidden();
  await page.getByRole('button',{name:'Pogledaj fotografiju 1 · Večera'}).click();
  const preview=dialog.getByRole('img');
  await expect(preview).toBeVisible();
  expect(await preview.evaluate(async(img:HTMLImageElement)=>{await img.decode();return [img.naturalWidth,img.naturalHeight]})).toEqual([40,80]);
  const saved=await preview.getAttribute('src');
  await page.route('**/meal-photos/*/dinner?replace=*',route=>route.fulfill({status:503,json:{ok:false,error:'Spremanje nije dostupno.'}}));
  await dialog.getByRole('button',{name:'Zamijeni fotografiju'}).click();await file.setInputFiles(upload);
  await expect(dialog.getByRole('alert')).toContainText('Spremanje nije dostupno');
  expect((await request.get(saved!)).ok()).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('dialog',{name:'Dodaj obrok'})).toBeHidden();
  expect((await request.delete('/api/nutrition/meal-photos/'+await page.locator('#date').inputValue()+'/dinner')).ok()).toBe(true);
});
