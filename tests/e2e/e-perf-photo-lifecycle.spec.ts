import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test('E04 disposes every synthetic photo preview on replacement and unmount while retaining no stale AI response',async({page})=>{
  await page.addInitScript(()=>{
    const live=new Set<string>(); const oldMake=URL.createObjectURL.bind(URL),oldDrop=URL.revokeObjectURL.bind(URL);
    const counter={made:0,dropped:0,live};Object.assign(window,{__photoTest:counter});
    URL.createObjectURL=(obj:any)=>{const u=oldMake(obj);if(obj instanceof Blob && obj.type.startsWith('image/')){live.add(u);counter.made++;}return u};
    URL.revokeObjectURL=(u:string)=>{if(live.delete(u))counter.dropped++;return oldDrop(u)};
  });
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  await page.goto('/#nutrition-overview');
  await expect(page.locator('.nutrition[aria-busy=false]')).toBeVisible();
  await page.locator('button[aria-controls="actions-lunch"]').press('Enter');
  await page.getByRole('button',{name:'Unesi preko AI-ja',exact:true}).press('Enter');
  const dialog=page.locator('dialog[open]').last();await dialog.getByRole('button',{name:/Prilo.i fotografiju/}).press('Enter');
  const file=dialog.getByLabel('Odaberi fotografiju',{exact:true});
  for(const color of ['red','blue','green','white','purple','orange']){
    const b64=await page.evaluate(color=>{const c=document.createElement('canvas');c.width=3072;c.height=2048;const ctx=c.getContext('2d')!;ctx.fillStyle=color;ctx.fillRect(0,0,c.width,c.height);return c.toDataURL('image/jpeg').split(',')[1]},color);
    await file.setInputFiles({name:color+'.jpg',mimeType:'image/jpeg',buffer:Buffer.from(b64,'base64')});
    await expect(dialog.getByRole('checkbox',{name:/Potvr.ujem slanje/})).toBeVisible();
    await expect(dialog.getByRole('button',{name:'Odaberi iz galerije'})).toBeEnabled();
    await expect.poll(()=>page.evaluate(()=>(window as any).__photoTest.live.size)).toBe(1);
  }
  await dialog.getByRole('button',{name:/Natrag na ru.ni unos/}).press('Enter');
  await expect(page.getByRole('dialog',{name:'Dodaj obrok'})).toBeVisible();
  const c=await page.evaluate(()=>{const e=(window as any).__photoTest;return {made:e.made,dropped:e.dropped,live:e.live.size}});
  expect(c.made).toBeGreaterThanOrEqual(6);expect(c.dropped).toBe(c.made);expect(c.live).toBe(0);
});
test('E04 delayed FileReader result cannot overwrite a replacement or restore a preview after unmount',async({page})=>{
  await page.addInitScript(()=>{
    const native=FileReader.prototype.readAsDataURL;
    (window as any).__pendingReads=[];
    FileReader.prototype.readAsDataURL=function(blob:Blob){
      const w=window as any;if(w.__holdNextPhoto){w.__holdNextPhoto=false;w.__pendingReads.push(()=>new Promise<void>(resolve=>{this.addEventListener("loadend",()=>resolve(),{once:true});native.call(this,blob)}));}
      else native.call(this,blob);
    }
  });
  await mockDashboardApi(page);await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  await page.goto('/#nutrition-overview');await expect(page.locator('.nutrition[aria-busy=false]')).toBeVisible();
  await page.locator('button[aria-controls="actions-lunch"]').press('Enter');
  await page.getByRole('button',{name:'Unesi preko AI-ja',exact:true}).press('Enter');
  const dialog=page.locator('dialog[open]').last();await dialog.getByRole('button',{name:/Prilo.i fotografiju/}).press('Enter');
  const file=dialog.getByLabel('Odaberi fotografiju',{exact:true});
  async function set(color:string){
    const b64=await page.evaluate(color=>{const c=document.createElement('canvas');c.width=640;c.height=480;const g=c.getContext('2d')!;g.fillStyle=color;g.fillRect(0,0,c.width,c.height);return c.toDataURL('image/jpeg').split(',')[1]},color);
    await file.setInputFiles({name:color+'.jpg',mimeType:'image/jpeg',buffer:Buffer.from(b64,'base64')});
  }
  async function hold(c:string){await page.evaluate(()=>{(window as any).__holdNextPhoto=true});await set(c);await expect.poll(()=>page.evaluate(()=>(window as any).__pendingReads.length)).toBe(1);}
  async function finish(){await page.evaluate(()=>(window as any).__pendingReads.shift()());}
  await hold('red');await expect(dialog.getByRole('button',{name:'Odaberi iz galerije'})).toBeDisabled();
  await dialog.getByRole('button',{name:/Natrag na ru.ni unos/}).press('Enter');
  await page.getByRole('dialog',{name:'Dodaj obrok'}).getByRole('button',{name:'Zatvori',exact:true}).press('Enter');
  await page.locator('button[aria-controls="actions-lunch"]').press('Enter');
  await page.getByRole('button',{name:'Unesi preko AI-ja',exact:true}).press('Enter');
  await dialog.getByRole('button',{name:/Prilo.i fotografiju/}).press('Enter');
  await set('blue');
  const read=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('nutrition.meal-photo-draft')||'{}').image||'');
  await expect.poll(read).not.toBe('');const expected=await read();await finish();
  await expect.poll(read).toBe(expected);await expect(dialog.getByRole('checkbox',{name:/Potvr.ujem slanje/})).not.toBeChecked();
  await hold('purple');await dialog.getByRole('button',{name:/Natrag na ru.ni unos/}).press('Enter');await finish();
  await expect(page.getByRole('dialog',{name:'Dodaj obrok'})).toBeVisible();await expect.poll(read).toBe('');
});


test('E04 large valid synthetic PNG yields bounded JPEG and releases its decoded bitmap',async({page})=>{
  await page.addInitScript(()=>{
    const w=window as any;w.__closedBitmaps=0;w.__createdBitmaps=0;
    const create=globalThis.createImageBitmap.bind(globalThis);
    globalThis.createImageBitmap=(async(...a:any[])=>{const x=await (create as any)(...a);w.__createdBitmaps++;return x}) as typeof createImageBitmap;
    const close=ImageBitmap.prototype.close;ImageBitmap.prototype.close=function(){w.__closedBitmaps++;return close.call(this)};
  });
  await mockDashboardApi(page);await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  await page.goto('/#nutrition-overview');await expect(page.locator('.nutrition[aria-busy=false]')).toBeVisible();
  await page.locator('button[aria-controls="actions-lunch"]').press('Enter');
  await page.getByRole('button',{name:'Unesi preko AI-ja',exact:true}).press('Enter');
  const dialog=page.locator('dialog[open]').last();await dialog.getByRole('button',{name:/Prilo.i fotografiju/}).press('Enter');
  await expect(dialog.getByRole('button',{name:'Odaberi iz galerije'})).toBeEnabled();
  const bytes=await dialog.getByLabel('Odaberi fotografiju',{exact:true}).evaluate(async input=>{
    const c=document.createElement('canvas');c.width=2400;c.height=1600;
    const ctx=c.getContext('2d')!,pixels=ctx.createImageData(c.width,c.height);let t=12345;
    for(let i=0;i<pixels.data.length;i+=4){t=(Math.imul(1664525,t)+1013904223)>>>0;pixels.data[i]=t&255;pixels.data[i+1]=(t>>>12)&255;pixels.data[i+2]=(t>>>23)&255;pixels.data[i+3]=255;}
    ctx.putImageData(pixels,0,0);const b=await new Promise<Blob>(r=>c.toBlob(blob=>r(blob!),'image/png'));
    const transfer=new DataTransfer();transfer.items.add(new File([b],'fixture-large.png',{type:b.type}));
    (input as HTMLInputElement).files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return b.size;
  });
  expect(bytes).toBeGreaterThan(5*1024*1024);expect(bytes).toBeLessThan(20*1024*1024);
  await expect(dialog.getByRole('checkbox',{name:/Potvr.ujem slanje/})).toBeVisible();
  const img=dialog.getByRole('img',{name:'Fotografija obroka za pregled prije slanja'});
  const metrics=await img.evaluate(async el=>{const i=el as HTMLImageElement;await i.decode();const b=await (await fetch(i.src)).blob();return {w:i.naturalWidth,h:i.naturalHeight,bytes:b.size,type:b.type,created:(window as any).__createdBitmaps,closed:(window as any).__closedBitmaps}});
  expect(Math.max(metrics.w,metrics.h)).toBeLessThanOrEqual(1024);expect(metrics.bytes).toBeLessThanOrEqual(1024*1024);expect(metrics.type).toBe('image/jpeg');
  expect(metrics.created).toBeGreaterThan(0);expect(metrics.created).toBe(metrics.closed);
  console.log('E04 valid synthetic PNG bytes and bounded JPEG / bitmap close',bytes,JSON.stringify(metrics));
});
