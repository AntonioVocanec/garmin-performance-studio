import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('photo estimates never silently select a different percentage claim or range', async ({page, request})=>{
  const label='R3 jogurt ' + crypto.randomUUID();
  const names=[label+' A 1%',label+' B 1-5%',label+' C 1,5%'];
  for(const name of names){
    const food=await request.post('/api/nutrition/foods',{data:{name,unit:'g',source:'Sintetička deklaracija',nutrients:{kcal:58}}});
    expect(food.ok()).toBe(true);
  }
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/ai/meal',route=>route.fulfill({json:{ok:true,data:{
    items:[{name:label+' A <1%',grams:20,kcal:12},{name:label+' B 1,5%',grams:20,kcal:12},{name:label+' C 1.5%',grams:20,kcal:12}],question:null,
  }}}));
  await page.goto('/#nutrition-overview');
  await page.getByRole('button',{name:/Radnje obroka.*Ručak/}).click();
  await page.getByRole('button',{name:'Unesi preko AI-ja',exact:true}).click();
  const photo=page.getByRole('dialog',{name:'Unesi preko AI-ja'});
  await photo.getByRole('button',{name:'Priloži fotografiju'}).click();
  const b64=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=64;return c.toDataURL('image/png').split(',')[1]});
  await photo.getByLabel('Odaberi fotografiju',{exact:true}).setInputFiles({name:'sinteticki-obrok.png',mimeType:'image/png',buffer:Buffer.from(b64,'base64')});
  await photo.getByRole('checkbox',{name:/Potvrđujem slanje/}).check();
  await photo.getByRole('button',{name:'Analiziraj fotografiju'}).click();
  await expect(photo.getByRole('group',{name:names[2],exact:true})).toBeVisible();
  for(const suggestion of [label+' A <1%',label+' B 1,5%']){
    await expect(photo.getByRole('group',{name:suggestion,exact:true}).getByRole('searchbox',{name:'Pronađi namirnicu'})).toBeVisible();
  }
  await expect(photo.getByRole('button',{name:'Spremi obrok'})).toBeDisabled();
});
