import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import {mockCamera} from './cameraFixture';

test.use({hasTouch:true,userAgent:'Mozilla/5.0 (Linux; Android 14) Mobile',viewport:{width:390,height:844}});
test('Cancelling the in-app camera leaves each photo flow open',async({page})=>{
 await mockDashboardApi(page);
 await mockCamera(page);
 await page.goto('/#nutrition-overview');
 await page.locator('.quick-nav a[href="#nutrition-inventory"]').click();
 await page.locator('.nutrition-subnav [href="#nutrition-catalog"]').click();
 await page.locator('[href="#nutrition-catalog-supplements"]').click();
 await page.getByRole('button',{name:'Dodaj fotografije deklaracije'}).click();
 const supplement=page.getByRole('dialog',{name:'Novi dodatak prehrani'});
 await supplement.getByLabel('Naziv proizvoda').fill('Nacrt dodatka');
 async function cameraBack(button:ReturnType<typeof page.getByRole>){
  const before=page.url();
  await button.click();
  const camera=page.getByRole('dialog',{name:'Kamera',exact:true});
  await expect(camera).toBeVisible();
  await camera.getByRole('button',{name:'Odustani'}).click();
  await expect(camera).toBeHidden();
  expect(page.url()).toBe(before);
 }
 await cameraBack(supplement.getByRole('button',{name:'Fotografiraj',exact:true}).first());
 await expect(supplement.getByLabel('Naziv proizvoda')).toHaveValue('Nacrt dodatka');
 await cameraBack(supplement.getByRole('button',{name:'Fotografiraj',exact:true}).last());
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
 await mockCamera(page);
 await page.goto('/#nutrition-catalog-supplements');
 async function shoot(button:ReturnType<typeof page.getByRole>){
  const before=page.url();
  await button.click();
  const camera=page.getByRole('dialog',{name:'Kamera',exact:true});
  await camera.getByRole('button',{name:'Snimi fotografiju'}).click();
  await expect(camera.getByRole('img',{name:'Pregled snimke'})).toBeVisible();
  await camera.getByRole('button',{name:'Koristi fotografiju'}).click();
  expect(page.url()).toBe(before);
 }
 await page.getByRole('button',{name:'Dodaj fotografije deklaracije'}).click();
 const supplement=page.getByRole('dialog',{name:'Novi dodatak prehrani'});
 await shoot(supplement.getByRole('button',{name:'Fotografiraj',exact:true}).first());
 await expect(supplement.getByRole('img',{name:'Prednja strana odabranog proizvoda'})).toBeVisible();
 await shoot(supplement.getByRole('button',{name:'Fotografiraj',exact:true}).last());
 await expect(supplement.getByRole('img',{name:'Odabrana deklaracija'})).toBeVisible();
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
