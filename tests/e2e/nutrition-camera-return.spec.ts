import {isolatedTest} from './isolated-api';
import {expect,test} from '@playwright/test';
import {mockDashboardApi,openSupplementPicker} from './fixtures';
import {mockCamera} from './cameraFixture';

test.use({hasTouch:true,userAgent:'Mozilla/5.0 (Linux; Android 14) Mobile',viewport:{width:390,height:844}});
test('Cancelling the in-app camera leaves each photo flow open',async({page})=>{
 await mockDashboardApi(page);
 await mockCamera(page);
 await page.goto('/#nutrition-overview');
 const picker=await openSupplementPicker(page);
 await picker.getByRole('button',{name:'Dodaj fotografije deklaracije'}).click();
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
 await expect(picker).toBeVisible();
 await picker.getByRole('button',{name:'Zatvori',exact:true}).click();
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

isolatedTest('confirmed camera files reach the supplement, AI draft and meal gallery',async({page})=>{
 await mockDashboardApi(page);
 await mockCamera(page);
 await page.goto('/#nutrition-overview');
 async function shoot(button:ReturnType<typeof page.getByRole>){
  const before=page.url();
  await button.click();
  const camera=page.getByRole('dialog',{name:'Kamera',exact:true});
  await camera.getByRole('button',{name:'Snimi fotografiju'}).click();
  await expect(camera.getByRole('img',{name:'Pregled snimke'})).toBeVisible();
  await camera.getByRole('button',{name:'Koristi fotografiju'}).click();
  expect(page.url()).toBe(before);
 }
 const picker=await openSupplementPicker(page);
 await picker.getByRole('button',{name:'Dodaj fotografije deklaracije'}).click();
 const supplement=page.getByRole('dialog',{name:'Novi dodatak prehrani'});
 await shoot(supplement.getByRole('button',{name:'Fotografiraj',exact:true}).first());
 await expect(supplement.getByRole('img',{name:'Prednja strana odabranog proizvoda'})).toBeVisible();
 await shoot(supplement.getByRole('button',{name:'Fotografiraj',exact:true}).last());
 await expect(supplement.getByRole('img',{name:'Odabrana deklaracija'})).toBeVisible();
 await supplement.getByRole('button',{name:'Zatvori',exact:true}).click();
 await expect(picker).toBeVisible();
 await picker.getByRole('button',{name:'Zatvori',exact:true}).click();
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

test('an unavailable camera leaves gallery and manual supplement entry usable in the same meal',async({page})=>{
 await mockDashboardApi(page);
 await page.addInitScript(()=>Object.defineProperty(navigator,'mediaDevices',{value:undefined}));
 await page.goto('/#nutrition-overview');
 const picker=await openSupplementPicker(page,'Ručak');
 await picker.getByRole('button',{name:'Dodaj fotografije deklaracije'}).click();
 const editor=page.getByRole('dialog',{name:'Novi dodatak prehrani'});
 await editor.getByLabel('Naziv proizvoda').fill('Nacrt iz galerije');
 await editor.getByRole('button',{name:'Fotografiraj',exact:true}).first().click();
 await expect(editor.getByRole('alert')).toContainText('galerije');
 const data=await page.evaluate(()=>{
  const canvas=document.createElement('canvas');
  return canvas.toDataURL('image/jpeg').split(',')[1];
 });
 await editor.getByLabel('Prednja strana',{exact:true}).setInputFiles({
  name:'qa.jpg',mimeType:'image/jpeg',buffer:Buffer.from(data,'base64'),
 });
 await expect(editor.getByAltText('Prednja strana odabranog proizvoda')).toBeVisible();
 await expect(editor.getByLabel('Naziv proizvoda')).toHaveValue('Nacrt iz galerije');
 await editor.getByRole('button',{name:'Zatvori',exact:true}).click();
 await expect(picker).toBeVisible();
 await expect(page).toHaveURL(/#nutrition-overview$/);
});


test('AI photograph shows its frozen frame before delayed JPEG encoding completes',async({page})=>{
 await mockDashboardApi(page);
 await mockCamera(page);
 await page.addInitScript(()=>{
  const original=HTMLCanvasElement.prototype.toBlob;
  const held:Array<()=>void>=[];
  Object.defineProperty(window,'releaseCameraJpeg',{value:()=>held.splice(0).forEach(fn=>fn())});
  Object.defineProperty(window,'cameraJpegPending',{value:()=>held.length});
  HTMLCanvasElement.prototype.toBlob=function(callback,type,quality){
   if(this.hasAttribute('data-camera-snapshot')){
    original.call(this,blob=>held.push(()=>callback(blob)),type,quality);
   }else original.call(this,callback,type,quality);
  };
 });
 await page.goto('/#nutrition-overview');
 const menu=page.getByRole('button',{name:'Radnje obroka · Ručak'});
 await menu.click();
 await page.getByRole('button',{name:'Unesi preko AI-ja',exact:true}).click();
 const ai=page.getByRole('dialog',{name:'Unesi preko AI-ja'});
 await ai.getByRole('button',{name:'Priloži fotografiju'}).click();
 await ai.getByRole('button',{name:'Fotografiraj',exact:true}).click();
 const camera=page.getByRole('dialog',{name:'Kamera',exact:true});
 await camera.getByRole('button',{name:'Snimi fotografiju'}).click();
 await expect(camera.locator('canvas[data-camera-snapshot]')).toBeVisible({timeout:800});
 await expect(camera.getByRole('button',{name:'Koristi fotografiju'})).toBeDisabled();
 await expect(camera.getByRole('status')).toContainText('Pripremam fotografiju');
 await expect(camera.locator('video')).toBeHidden();
 await expect.poll(()=>page.evaluate(()=> (window as any).cameraJpegPending())).toBe(1);
 await page.evaluate(()=> (window as any).releaseCameraJpeg());
 await expect(camera.getByRole('button',{name:'Koristi fotografiju'})).toBeEnabled();
 await camera.getByRole('button',{name:'Koristi fotografiju'}).click();
 await expect(ai.getByRole('img',{name:'Fotografija obroka za pregled prije slanja'})).toBeVisible();
});
