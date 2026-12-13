import {test, expect} from '@playwright/test';
import fs from 'node:fs';
import {mockDashboardApi} from './fixtures';
import {mockCamera} from './cameraFixture';

test.use({serviceWorkers:'block'});

for(const width of [320,360,390,1440]){
  test('meal actions, gallery navigation and scoped upload at '+width,async({page,request,browserName},info)=>{
    const day='2034-05-'+String([320,360,390,1440].indexOf(width)+10);
    const endpoint='/api/nutrition/meal-photos/'+day+'/lunch';
    await page.setViewportSize({width,height:width===320?480:820});
    await page.emulateMedia({reducedMotion:'reduce'});
    await mockDashboardApi(page);
    const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto('/#nutrition-overview');
    await page.locator('#date').fill(day);
    const menu=page.getByRole('button',{name:'Radnje obroka · Ručak'});
    const button=(name:string)=>page.getByRole('button',{name,exact:true});
    const photo=page.getByRole('dialog',{name:'Fotografije · Ručak'});
    const thumbs=page.locator('section[aria-labelledby="diary-meal-lunch"] .meal-thumbnail');
    const diary=async()=>(await (await request.get('/api/nutrition/diary?date='+day)).json()).data;
    const before=await diary();
    for(const id of before.mealPhotoGallery.lunch??[])await request.delete(endpoint+'/'+id,{headers:{'Idempotency-Key':crypto.randomUUID()}});
    await button('Ručak').click();
    await menu.click();await expect(button('Pregledaj fotografije')).toBeDisabled();
    await expect(button('Sažetak obroka')).toBeDisabled();await expect(button('Obriši unose obroka')).toBeDisabled();
    const box=await button('Obriši unose obroka').boundingBox();expect(box!.x+box!.width).toBeLessThanOrEqual(width);expect(box!.y+box!.height).toBeLessThanOrEqual(width===320?480:820);
    await page.keyboard.press('Escape');
    for(const name of ['Skeniraj barkod','Unesi preko AI-ja']){
      await menu.click();await button(name).click();await expect(page.getByRole('dialog',{name,exact:true})).toBeVisible();
      await button('Zatvori').click();
    }
    const jpeg=Buffer.from(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=240;c.height=180;return c.toDataURL('image/jpeg').split(',')[1]}),'base64');
    const file={name:'sample.jpg',mimeType:'image/jpeg',buffer:jpeg};
    await menu.click();await button('Dodaj fotografiju obroka').click();
    // Simulate response loss AFTER commit. The retry must not append a second row.
    await page.route('**'+endpoint,async route=>{await route.fetch();await route.fulfill({status:503,json:{error:'Pokušaj ponovno.'}})},{times:1});
    await photo.getByLabel('Datoteka iz galerije',{exact:true}).setInputFiles(file);
    await expect(photo.getByRole('alert')).toBeVisible();await expect(thumbs).toHaveCount(0);
    await button('Pokušaj ponovno').click();await expect(photo).toBeHidden();await expect(thumbs).toHaveCount(1);
    await expect(page.locator('dialog[aria-labelledby="meal-photo-title"]')).toHaveCount(0);
    const timings:{menu:number;gallery:number}[]=[];
    for(let i=0;i<20;i++){
      const start=performance.now();await menu.dispatchEvent('click');await expect(button('Pregledaj fotografije')).toBeVisible();const opened=performance.now();
      await button('Pregledaj fotografije').dispatchEvent('click');await photo.getByRole('img').evaluate((img:HTMLImageElement)=>img.decode());
      timings.push({menu:opened-start,gallery:performance.now()-opened});await photo.press('Escape');
      // The native close event removes the dialog asynchronously. Wait before the next open.
      await expect(page.locator('dialog[aria-labelledby="meal-photo-title"]')).toHaveCount(0);
    }
    fs.writeFileSync('tmp/menu-metrics-'+browserName+'-'+width+'.json',JSON.stringify(timings));
    await info.attach('interaction-times',{body:JSON.stringify(timings),contentType:'application/json'});
    expect((await diary()).nutrients).toEqual(before.nutrients);
    const image=(await diary()).mealPhotoGallery.lunch[0];
    const thumb=await request.get('/api/nutrition/meal-photos/'+image+'?thumb=true');
    const full=await request.get('/api/nutrition/meal-photos/'+image);
    expect((await thumb.body()).length).toBeLessThan((await full.body()).length);
    await menu.click();await button('Dodaj fotografiju obroka').click();
    let release!:()=>void;
    const gate=new Promise<void>(r=>release=r);
    await page.route('**'+endpoint,async route=>{await gate;await route.continue()},{times:1});
    const started=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith(endpoint));
    await photo.getByLabel('Datoteka iz galerije',{exact:true}).setInputFiles(file);await started;
    await photo.getByRole('button',{name:'Zatvori'}).click();
    await page.locator('#date').fill('2034-05-25');await page.locator('#date').dispatchEvent('change');
    await expect(page.getByRole('button',{name:/Otvori kalendar · 25/})).toBeVisible();release();
    await expect(thumbs).toHaveCount(0);await page.locator('#date').fill(day);await page.locator('#date').dispatchEvent('change');await expect(thumbs).toHaveCount(2);
    for(const id of (await diary()).mealPhotoGallery.lunch)await request.delete(endpoint+'/'+id,{headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(errors).toEqual([]);
  });
}

test('two tabs contend for the last photo and undo a logged meal together',async({page,context,request})=>{
  const day='2025-02-20',endpoint='/api/nutrition/meal-photos/'+day+'/dinner';
  const post=async(path:string,data:object)=>(await (await request.post('/api/nutrition'+path,{headers:{'Idempotency-Key':crypto.randomUUID()},data})).json()).data;
  const food=await post('/foods',{name:'Gallery sample '+crypto.randomUUID(),source:'Test',nutrients:{kcal:100}});
  await post('/inventory/receipts',{foodId:food.id,quantity:100,location:'pantry',receivedOn:day});
  await post('/diary/entries',{date:day,meal:'dinner',kind:'food',sourceId:food.id,quantity:'20'});
  const other=await context.newPage();
  const jpg=Buffer.from(await page.evaluate(()=>document.createElement('canvas').toDataURL('image/jpeg').split(',')[1]),'base64');
  for(let i=0;i<2;i++)expect((await request.post(endpoint,{headers:{'Content-Type':'image/jpeg','Idempotency-Key':crypto.randomUUID()},data:jpg})).ok()).toBe(true);
  for(const tab of [page,other]){
    await mockDashboardApi(tab);await tab.goto('/#nutrition-overview');await tab.locator('#date').fill(day);
    await tab.getByRole('button',{name:'Radnje obroka · Večera'}).click();await tab.getByRole('button',{name:'Dodaj fotografiju obroka'}).click();
  }
  await Promise.all([page,other].map(tab=>tab.getByLabel('Datoteka iz galerije',{exact:true}).setInputFiles({name:'sample.jpg',mimeType:'image/jpeg',buffer:jpg})));
  const thumbs='section[aria-labelledby="diary-meal-dinner"] .meal-thumbnail';
  for(const tab of [page,other])await expect(tab.locator(thumbs)).toHaveCount(3);
  const errors=await Promise.all([page,other].map(tab=>tab.getByRole('alert').filter({hasText:'Obrok već ima'}).count()));
  expect(errors[0]+errors[1]).toBe(1);
  await page.keyboard.press('Escape');await other.close();
  const menu=page.getByRole('button',{name:'Radnje obroka · Večera'});await menu.click();
  await page.getByRole('button',{name:'Sažetak obroka',exact:true}).click();
  const summary=page.getByRole('dialog',{name:'Sažetak obroka · Večera'});await expect(summary).toContainText('20 kcal');await summary.press('Escape');
  await menu.click();await page.getByRole('button',{name:'Obriši unose obroka',exact:true}).click();await page.getByRole('button',{name:'Potvrdi brisanje'}).click();
  await expect(page.getByRole('button',{name:'Detalji unosa · '+food.name})).toHaveCount(0);await expect(page.locator(thumbs)).toHaveCount(3);
  const diary=(await (await request.get('/api/nutrition/diary?date='+day)).json()).data;
  expect(diary.entries.filter((e:{meal:string})=>e.meal==='dinner')).toHaveLength(0);
});

test.describe('touch meal menu',()=>{
  test.use({hasTouch:true,userAgent:'Mozilla/5.0 (Linux; Android 14) Mobile',viewport:{width:360,height:480}});
  test('preserves scroll and returns focus after dismissing the photo picker',async({page})=>{
    await mockDashboardApi(page);await mockCamera(page);await page.goto('/#nutrition-overview');
    const trigger=page.getByRole('button',{name:'Radnje obroka · Večera'});
    await trigger.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await trigger.focus();const start=await page.evaluate(()=>document.getElementById('app-content')!.scrollTop);
    await trigger.click();
    await page.mouse.click(2,2);
    await expect(trigger).toHaveAttribute('aria-expanded','false');
    await trigger.click();await page.getByRole('button',{name:'Dodaj fotografiju obroka'}).click();
    const d=page.getByRole('dialog',{name:'Fotografije · Večera'});
    await d.getByRole('button',{name:'Fotografiraj'}).click();
    const camera=page.getByRole('dialog',{name:'Kamera',exact:true});
    await camera.getByRole('button',{name:'Odustani'}).press('Escape');
    await expect(camera).toBeHidden();
    await expect(d.getByRole('alert')).toHaveCount(0);await d.press('Escape');
    await expect(d).toBeHidden();await expect(trigger).toBeFocused();
    expect(Math.abs((await page.evaluate(()=>document.getElementById('app-content')!.scrollTop))-start)).toBeLessThanOrEqual(2);
  });
});
