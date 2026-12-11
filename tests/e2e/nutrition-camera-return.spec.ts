import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({hasTouch:true,userAgent:'Mozilla/5.0 (Linux; Android 14) Mobile',viewport:{width:390,height:844}});
test('Android Back from the camera leaves each photo flow open',async({page})=>{
 await mockDashboardApi(page);
 await page.goto('/#nutrition-overview');
 await page.locator('.quick-nav a[href="#nutrition-inventory"]').click();
 await page.getByRole('button',{name:'Dodaj fotografije deklaracije'}).click();
 const supplement=page.getByRole('dialog',{name:'Novi dodatak prehrani'});
 await supplement.getByLabel('Naziv proizvoda').fill('Nacrt dodatka');
 async function cameraBack(button:ReturnType<typeof page.getByRole>,cancel=false){
  const before=page.url();
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),button.click()]);
  expect(page.url()).toBe(before);
  const marker=await page.evaluate(()=>history.state?.gpsCamera);
  expect(marker).toBeTruthy();
  if(cancel)await picker.element().dispatchEvent('cancel');
  else await page.goBack();
  await expect.poll(()=>page.evaluate(()=>history.state?.gpsCamera)).toBeUndefined();
  expect(page.url()).toBe(before);
 }
 await cameraBack(supplement.getByRole('button',{name:'Fotografiraj',exact:true}).first());
 await expect(supplement.getByLabel('Naziv proizvoda')).toHaveValue('Nacrt dodatka');
 await cameraBack(supplement.getByRole('button',{name:'Fotografiraj',exact:true}).last(),true);
 await supplement.getByRole('button',{name:'Zatvori',exact:true}).click();
 await page.locator('.quick-nav a[href="#nutrition-overview"]').click();
 const menu=page.getByRole('button',{name:'Radnje obroka · Ručak'});
 await menu.click();
 await page.getByRole('button',{name:'Unesi preko AI-ja',exact:true}).click();
 const ai=page.getByRole('dialog',{name:'Unesi preko AI-ja'});
 await ai.getByRole('textbox',{name:'Što si pojeo ili popio?'}).fill('Nacrt obroka');
 await ai.getByRole('button',{name:'Priloži fotografiju'}).click();
 await cameraBack(ai.getByRole('button',{name:'Fotografiraj',exact:true}));
 await expect(ai.getByRole('textbox',{name:'Što si pojeo ili popio?'})).toHaveValue('Nacrt obroka');
 await ai.getByRole('button',{name:'Zatvori',exact:true}).click();
 await menu.click();
 await page.getByRole('button',{name:'Dodaj fotografiju obroka'}).click();
 const gallery=page.getByRole('dialog',{name:'Fotografije · Ručak'});
 await cameraBack(gallery.getByRole('button',{name:'Fotografiraj',exact:true}));
 await expect(gallery).toBeVisible();
});

test('confirmed camera files reach the supplement, AI draft and meal gallery',async({page})=>{
 await mockDashboardApi(page);
 await page.goto('/#nutrition-inventory');
 const image=Buffer.from(await page.evaluate(()=>{
  const canvas=document.createElement('canvas');canvas.width=80;canvas.height=80;
  return canvas.toDataURL('image/jpeg').split(',')[1];
 }),'base64');
 async function shoot(button:ReturnType<typeof page.getByRole>){
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),button.click()]);
  await picker.setFiles({name:'camera.jpg',mimeType:'image/jpeg',buffer:image});
 }
 await page.getByRole('button',{name:'Dodaj fotografije deklaracije'}).click();
 const supplement=page.getByRole('dialog',{name:'Novi dodatak prehrani'});
 await shoot(supplement.getByRole('button',{name:'Fotografiraj',exact:true}).first());
 await expect(supplement.getByRole('img',{name:'Prednja strana odabranog proizvoda'})).toBeVisible();
 await shoot(supplement.getByRole('button',{name:'Fotografiraj',exact:true}).last());
 await expect(supplement.getByRole('img',{name:'Odabrana deklaracija'})).toBeVisible();
 expect(await page.evaluate(()=>history.state?.gpsCamera)).toBeTruthy();
 await supplement.getByRole('button',{name:'Zatvori',exact:true}).click();
 await page.locator('.quick-nav a[href="#nutrition-overview"]').click();
 const menu=page.getByRole('button',{name:'Radnje obroka · Ručak'});
 await menu.click();
 await page.getByRole('button',{name:'Unesi preko AI-ja',exact:true}).click();
 const ai=page.getByRole('dialog',{name:'Unesi preko AI-ja'});
 await ai.getByRole('button',{name:'Priloži fotografiju'}).click();
 await shoot(ai.getByRole('button',{name:'Fotografiraj',exact:true}));
 await expect(ai.getByRole('img',{name:'Fotografija obroka za pregled prije slanja'})).toBeVisible();
 await ai.getByRole('button',{name:'Zatvori',exact:true}).click();
 await menu.click();
 await page.getByRole('button',{name:'Dodaj fotografiju obroka'}).click();
 await shoot(page.getByRole('dialog',{name:'Fotografije · Ručak'}).getByRole('button',{name:'Fotografiraj',exact:true}));
 await expect(page.getByRole('dialog',{name:'Fotografije · Ručak'})).toBeHidden();
 await expect(page.locator('section[aria-labelledby="diary-meal-lunch"] .meal-thumbnail')).toHaveCount(1);
});
