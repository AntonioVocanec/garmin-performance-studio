import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({viewport:{width:390,height:844},serviceWorkers:'block'});

test('scans an unknown barcode label, reviews editable nutrition and logs the drink',async({page,request})=>{
  const withoutConsent=await request.post('/api/nutrition/ai/nutrition-label',{
    headers:{'Content-Type':'image/jpeg','Idempotency-Key':crypto.randomUUID()},data:Buffer.from([0xff,0xd8]),
  });
  expect(withoutConsent.status()).toBe(422);
  expect((await withoutConsent.json()).error).toContain('potvrdi slanje');
  const digits='29'+String(Math.floor(Math.random()*1e10)).padStart(10,'0');
  const checksum=(10-[...digits].reduce((sum,digit,index)=>sum+Number(digit)*(index%2?3:1),0)%10)%10;
  const code=digits+checksum;
  const name='Skenirana deklaracija '+crypto.randomUUID();
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  await page.route(`**/api/nutrition/barcodes/${code}`,route=>route.request().method()==='GET'
    ?route.fulfill({json:{ok:true,data:{food:null,product:null}}}):route.continue());
  let scans=0;
  await page.route('**/api/nutrition/ai/nutrition-label',route=>{
    scans++;
    expect(route.request().headers()['x-photo-consent']).toBe('1');
    expect(route.request().postDataBuffer()?.subarray(0,2)).toEqual(Buffer.from([0xff,0xd8]));
    return route.fulfill({json:{ok:true,data:{basis:'100ml',carbDefinition:'eu_available',
      nutrients:{kcal:42,carbs:10,sugars:9,fat:0,protein:null},
      micronutrients:{Sol:{value:0.2,unit:'g'},'Vitamin B6':{value:0.3,unit:'mg'}},note:null,
    }}});
  });
  await page.goto('/#nutrition-overview');
  const dateInput=page.locator('#date');
  await expect(dateInput).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  const day=await dateInput.inputValue();
  await page.getByRole('button',{name:'Dodaj unos · Ručak'}).click();
  const dialog=page.getByRole('dialog',{name:'Dodaj obrok'});
  await dialog.getByRole('button',{name:'Skeniraj barkod'}).click();
  const meal=page.getByRole('dialog');
  await meal.getByLabel('Znamenke barkoda').fill(code);
  await meal.getByRole('button',{name:'Pronađi proizvod'}).click();
  await meal.getByRole('button',{name:'Skeniraj nutritivnu deklaraciju'}).click();
  const scan=meal.getByRole('region',{name:'Skeniraj nutritivnu deklaraciju'});
  await expect(scan.getByLabel('Fotografiraj deklaraciju')).toHaveAttribute('capture','environment');
  const sample=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=180;
    canvas.height=120;
    const context=canvas.getContext('2d')!;
    context.fillStyle='white';context.fillRect(0,0,180,120);
    context.fillStyle='black';context.font='14px sans-serif';
    context.fillText('100 ml   42 kcal',10,24);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await scan.getByLabel('Odaberi fotografiju deklaracije').setInputFiles({
    name:'tablica.png',mimeType:'image/png',buffer:Buffer.from(sample,'base64'),
  });
  const read=scan.getByRole('button',{name:'Očitaj deklaraciju'});
  await expect(read).toBeDisabled();
  await scan.getByRole('checkbox',{name:/Potvrđujem slanje/}).check();
  await read.click();
  const nameInput=meal.getByRole('textbox',{name:'Naziv',exact:true});
  await expect(nameInput).toBeFocused();
  await expect(nameInput).toHaveValue('');
  await expect(meal.getByLabel('Osnovica na ambalaži')).toHaveValue('100ml');
  await expect(meal.getByLabel('Inventarna jedinica')).toHaveValue('ml');
  await expect(meal.getByLabel('Masti · g na 100 ml',{exact:true})).toHaveValue('0');
  await expect(meal.getByLabel('Proteini · g na 100 ml')).toHaveValue('');
  await expect(meal.getByLabel('Energija · kcal na 100 ml')).toHaveValue('42');
  const before=await request.get('/api/nutrition/diary?date='+day);
  expect((await before.json()).data.entries.some((entry:{name:string})=>entry.name===name)).toBe(false);
  await nameInput.fill(name);
  await meal.getByLabel('Energija · kcal na 100 ml').fill('40');
  await meal.getByRole('button',{name:'Spremi i odaberi'}).click();
  await meal.getByLabel('Količina · ml').fill('250');
  await meal.getByRole('button',{name:'Potvrdi unos'}).click();
  await meal.getByRole('button',{name:'Spremi unatoč manjku'}).click();
  await expect(meal).toBeHidden();
  const result=await request.get('/api/nutrition/diary?date='+day);
  expect((await result.json()).data.entries).toContainEqual(expect.objectContaining({
    name,meal:'lunch',unit:'ml',quantity:'250',
    nutrients:expect.objectContaining({kcal:'100',fat:'0',protein:null}),
    micronutrients:expect.arrayContaining([expect.objectContaining({value:'0.75',unit:'mg'})]),
  }));
  expect(scans).toBe(1);
});
