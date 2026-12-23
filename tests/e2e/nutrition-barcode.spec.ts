import { expect, test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';

function barcodeDecoderPath(){
  const files=readdirSync('dist/assets').filter(f=>f.endsWith('.js'));
  const candidates=files.filter(f=>readFileSync(join('dist/assets',f),'utf-8').includes('as BrowserMultiFormatOneDReader'));
  expect(candidates,'locate the actual built lazy barcode decoder').toHaveLength(1);
  return '/assets/'+candidates[0];
}


test('reviews a barcode declaration, logs 250 ml and reuses the local product', async ({ page, request }) => {
  const code = '0036000291452';
  const name = 'Testni napitak ' + crypto.randomUUID();
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**', route => route.fulfill({ json:{ok:true,data:{status:'unavailable'}} }));
  let lookups = 0;
  await page.route(`**/api/nutrition/barcodes/${code}`, async route => {
    if (route.request().method() !== 'GET' || lookups++) return route.continue();
    return route.fulfill({ json:{ok:true,data:{food:null,product:{
      code, name, brand:'Testna marka', nutrients:{kcal:'44',fiber:'0'},
      originalValues:[{nutrientId:'energy-kcal_100g',value:'44',unit:'kcal'}],
    }}} });
  });
  await page.setViewportSize({ width:390, height:844 });
  await page.goto('/#nutrition-overview');
  const dateInput = page.locator('#date');
  await expect(dateInput).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  const day = await dateInput.inputValue();
  const open = page.getByRole('button', {name:'Radnje obroka · Doručak'});
  const dialog = page.getByRole('dialog');
  async function findProduct() {
    await open.click();
    await page.getByRole('button', {name:'Skeniraj barkod'}).click();
    await dialog.getByLabel('Znamenke barkoda').fill(code);
    await dialog.getByRole('button', {name:'Pronađi proizvod'}).click();
  }
  await findProduct();
  await expect(dialog.getByText('Testna marka', {exact:false})).toBeVisible();
  await dialog.getByRole('button', {name:'Pregledaj deklaraciju'}).click();
  await expect(dialog.getByLabel('Osnovica na ambalaži')).toHaveValue('');
  await dialog.getByLabel('Osnovica na ambalaži').selectOption('100ml');
  await expect(dialog.getByLabel('Energija · kcal na 100 ml')).toHaveValue('44');
  await expect(dialog.getByLabel('Vlakna · g na 100 ml')).toHaveValue('0');
  await expect(dialog.getByLabel('Proteini · g na 100 ml')).toHaveValue('');
  await dialog.getByRole('button', {name:'Spremi i odaberi'}).click();
  await dialog.getByLabel('Količina · ml').fill('250');
  await dialog.getByRole('button', {name:'Potvrdi unos'}).click();
  await dialog.getByRole('button', {name:'Spremi unatoč manjku'}).click();
  await expect(dialog).toBeHidden();
  const result = await request.get('/api/nutrition/diary?date='+day);
  const entries = (await result.json()).data.entries;
  expect(entries).toContainEqual(expect.objectContaining({
    name, unit:'ml', quantity:'250',
    nutrients:expect.objectContaining({kcal:'110', fiber:'0', protein:null}),
  }));
  // Resolve the local product before the last used amount arrives.
  let release!:()=>void;
  let held=new Promise<void>(resolve=>release=resolve);
  const recent='**/api/nutrition/diary/recent-foods?**';
  await page.route(recent,async route=>{
    const response=await route.fetch();
    await held;
    await route.fulfill({response});
  });
  const amount=dialog.getByLabel('Količina · ml');
  await findProduct();
  await expect(dialog.getByRole('heading', {name:'Dodaj obrok'})).toBeVisible();
  await expect(amount).toHaveValue('');
  release();
  await expect(amount).toHaveValue('250');
  await dialog.getByRole('button',{name:'Zatvori',exact:true}).click();

  held=new Promise<void>(resolve=>release=resolve);
  await findProduct();
  await amount.fill('180');
  const received=page.waitForResponse(recent);
  release();
  await (await received).finished();
  await expect(amount).toHaveValue('180');
});

test('falls back to manual input when the camera and product source are unavailable', async ({page}) => {
  const decoder=barcodeDecoderPath();let decoderRequests=0;
  page.on('request',r=>{if(new URL(r.url()).pathname===decoder)decoderRequests++});
  await page.addInitScript(()=>{
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value:()=>Promise.reject(new DOMException('Permission denied','NotAllowedError')),
    });
  });
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**', route=>route.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  await page.route('**/api/nutrition/barcodes/3017620422003', route=>route.fulfill({
    status:503,json:{ok:false,error:'Open Food Facts trenutačno nije dostupan.'},
  }));
  await page.goto('/#nutrition-overview');
  await page.getByRole('button',{name:'Radnje obroka · Ručak'}).click();
  const dialog=page.getByRole('dialog');
  await page.getByRole('button',{name:'Skeniraj barkod'}).click();
  await dialog.getByRole('button',{name:'Pokreni kameru'}).click();
  await expect(dialog.getByRole('status')).toContainText('Kameru nije moguće pokrenuti');
  expect(decoderRequests,'camera refused: no decode library request').toBe(0);
  await dialog.getByLabel('Znamenke barkoda').fill('3017620422003');
  await dialog.getByRole('button',{name:'Pronađi proizvod'}).click();
  await expect(dialog.getByRole('alert')).toContainText('Open Food Facts');
  await dialog.getByRole('button',{name:'Unesi deklaraciju ručno'}).click();
  await expect(dialog.getByLabel('Osnovica na ambalaži')).toBeVisible();
});

test('decodes one EAN from a simulated camera and links an unknown product', async ({page,request}) => {
  const code='0300000000124';
  const name='Testni katalog '+crypto.randomUUID();
  const creation=await request.post('/api/nutrition/foods',{data:{name,source:'Testna deklaracija'}});
  expect(creation.ok()).toBe(true);
  const food=(await creation.json()).data;
  await page.addInitScript(barcode=>{
    const left=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
    const bits='101'+barcode.slice(1,7).split('').map(digit=>left[Number(digit)]).join('')
      +'01010'+barcode.slice(7).split('').map(digit=>left[Number(digit)].replace(/[01]/g,bit=>bit==='1'?'0':'1')).join('')+'101';
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
      const canvas=document.createElement('canvas');
      canvas.width=600;
      canvas.height=200;
      const context=canvas.getContext('2d')!;
      const draw=()=>{
        context.fillStyle='white';
        context.fillRect(0,0,600,200);
        context.fillStyle='black';
        for(let i=0;i<bits.length;i++)if(bits[i]==='1')context.fillRect(60+i*5,20,5,160);
      };
      const stream=canvas.captureStream(10);
      const track=stream.getVideoTracks()[0];
      Reflect.set(window,'testBarcodeTrack',track);
      const timer=setInterval(()=>{
        if(track.readyState==='ended')clearInterval(timer);
        else draw();
      },100);
      draw();
      return stream;
    }});
  },code);
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**', route=>route.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  let searches=0;
  await page.route(new RegExp('/api/nutrition/barcodes/(?:'+code+'|'+code.slice(1)+')$'),route=>{
    if(route.request().method()!=='GET')return route.continue();
    searches++;
    return route.fulfill({json:{ok:true,data:{food:null,product:null}}});
  });
  await page.goto('/#nutrition-overview');
  await page.getByRole('button',{name:'Radnje obroka · Ručak'}).click();
  const dialog=page.getByRole('dialog');
  await page.getByRole('button',{name:'Skeniraj barkod'}).click();
  await dialog.getByRole('button',{name:'Pokreni kameru'}).click();
  await expect(dialog.getByRole('status')).toContainText('Proizvod nije pronađen');
  await expect(dialog.getByLabel('Znamenke barkoda')).toHaveValue(new RegExp('^0?'+code.slice(1)+'$'));
  expect(await page.evaluate(()=>Reflect.get(window,'testBarcodeTrack').readyState)).toBe('ended');
  await dialog.getByLabel('Poveži s mojom namirnicom').fill(name);
  await dialog.getByRole('button',{name:new RegExp('Poveži '+name)}).click();
  await expect(dialog.getByRole('heading',{name:'Dodaj obrok'})).toBeVisible();
  const lookup=await request.get('/api/nutrition/barcodes/'+code);
  expect((await lookup.json()).data.food.id).toBe(food.id);
  expect(searches).toBe(1);
});

test.describe('camera permission owns the lazy barcode decoder',()=>{
  test.use({serviceWorkers:'block'});
  async function fakeCamera(page: import('@playwright/test').Page, delayed=false){
    await page.addInitScript(delayed=>{
      const w=window as any;
      w.testBarcodeCameraCalls=0;
      const stream=()=>{
        const canvas=document.createElement('canvas');
        canvas.width=16;canvas.height=16;
        canvas.getContext('2d')!.fillRect(0,0,16,16);
        const media=canvas.captureStream(10);
        w.testBarcodeTrack=media.getVideoTracks()[0];
        return media;
      };
      Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:()=>{
        w.testBarcodeCameraCalls++;
        return delayed?new Promise<MediaStream>(resolve=>{w.releaseBarcodeCamera=()=>resolve(stream());}):Promise.resolve(stream());
      }});
    },delayed);
    await mockDashboardApi(page);
    await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
    await page.goto('/#nutrition-overview');
    await page.getByRole('button',{name:/Radnje obroka.*Ru\u010dak/}).click();
    await page.getByRole('button',{name:'Skeniraj barkod'}).click();
    return page.getByRole('dialog');
  }
  for(const action of ['Zaustavi kameru','Natrag na obrok'])test('releases accepted camera before delayed import completes: '+action,async({page})=>{
    const decoder=barcodeDecoderPath();
    let seen!:()=>void,release!:()=>void;
    const requested=new Promise<void>(r=>seen=r),hold=new Promise<void>(r=>release=r);
    await page.route('**'+decoder,async route=>{seen();await hold;await route.continue()});
    const dialog=await fakeCamera(page);
    try{
      await dialog.getByRole('button',{name:'Pokreni kameru'}).click();
      await requested;
      // The request is still in flight. Permission and the synthetic track already belong to this dialog.
      expect(await page.evaluate(()=>(window as any).testBarcodeTrack?.readyState)).toBe('live');
      await dialog.getByRole('button',{name:action,exact:true}).click();
      expect(await page.evaluate(()=>(window as any).testBarcodeTrack.readyState)).toBe('ended');
      const fetched=page.waitForResponse(r=>new URL(r.url()).pathname===decoder);
      release();
      await (await fetched).finished();
      expect(await page.evaluate(()=>(window as any).testBarcodeTrack.readyState)).toBe('ended');
      if(action==='Zaustavi kameru')await expect(dialog.getByRole('button',{name:'Pokreni kameru'})).toBeEnabled();
      else await expect(dialog.getByRole('heading',{name:'Dodaj obrok'})).toBeVisible();
    }finally{release()}
  });

  test('a cancelled permission promise stops the late stream without importing the decoder',async({page})=>{
    const decoder=barcodeDecoderPath();let imports=0;
    page.on('request',req=>{if(new URL(req.url()).pathname===decoder)imports++});
    const dialog=await fakeCamera(page,true);
    await dialog.getByRole('button',{name:'Pokreni kameru'}).click();
    await expect.poll(()=>page.evaluate(()=>(window as any).testBarcodeCameraCalls)).toBe(1);
    await dialog.getByRole('button',{name:'Zaustavi kameru'}).click();
    await page.evaluate(()=>(window as any).releaseBarcodeCamera());
    await expect.poll(()=>page.evaluate(()=>(window as any).testBarcodeTrack?.readyState)).toBe('ended');
    expect(imports).toBe(0);
    await expect(dialog.getByLabel('Znamenke barkoda')).toBeEnabled();
  });

  test('a failed decoder import releases the accepted camera and leaves manual input',async({page})=>{
    const decoder=barcodeDecoderPath();let imports=0;
    await page.route('**'+decoder,route=>{imports++;return route.fulfill({status:503,body:''})});
    const dialog=await fakeCamera(page);
    await dialog.getByRole('button',{name:'Pokreni kameru'}).click();
    await expect(dialog.getByText(/Kameru nije mogu\u0107e pokrenuti/)).toBeVisible();
    expect(imports).toBe(1);
    expect(await page.evaluate(()=>(window as any).testBarcodeCameraCalls)).toBe(1);
    expect(await page.evaluate(()=>(window as any).testBarcodeTrack?.readyState)).toBe('ended');
    await expect(dialog.getByLabel('Znamenke barkoda')).toBeEnabled();
  });
});
