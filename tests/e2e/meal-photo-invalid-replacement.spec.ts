import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

async function open(page:Page){
 await mockDashboardApi(page);
 await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
 await page.goto('/#nutrition-overview');
 const action=page.locator('button[aria-controls="actions-lunch"]');
 await expect(action).toBeVisible(); await expect(page.locator('.nutrition[aria-busy=false]')).toBeVisible();await action.press('Enter');
 await page.getByRole('button',{name:'Unesi preko AI-ja',exact:true}).press('Enter');
 const d=page.locator('dialog[open]').last();
 await d.getByRole('button',{name:/Prilo.i fotografiju/}).press('Enter');
 return d;
}
async function img(page:Page,color:string){
 const src=await page.evaluate(color=>{const c=document.createElement('canvas');c.width=64;c.height=64;const ctx=c.getContext('2d')!;ctx.fillStyle=color;ctx.fillRect(0,0,64,64);return c.toDataURL('image/png').split(',')[1]},color);
 return {name:color+'.png',mimeType:'image/png',buffer:Buffer.from(src,'base64')};
}
for(const type of ['unreadable','too-large'])test('a '+type+' replacement never submits the previous confirmed meal image',async({page})=>{
 const d=await open(page),calls:{image:string,text:string}[]=[];
 await page.route('**/api/nutrition/ai/meal',r=>{calls.push(r.request().postDataJSON());return r.fulfill({json:{ok:true,data:{items:[],question:'Pregled dovršen'}}})});
 const file=d.getByLabel('Odaberi fotografiju',{exact:true});await file.setInputFiles(await img(page,'red'));
 const consent=d.getByRole('checkbox',{name:/Potvr.ujem slanje/});await expect(consent).toBeVisible();
 const desc=d.getByRole('textbox',{name:/Opis obroka/});await desc.fill('sintetički ručak');
 await consent.check(); await expect(d.getByRole('button',{name:'Analiziraj fotografiju'})).toBeEnabled();
 // Native file picker cancellation has no replacement; the selected photo and its consent must stay.
 await file.dispatchEvent('cancel');await expect(consent).toBeChecked();
 const old=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('nutrition.meal-photo-draft')??'{}')?.image);
 expect(old).toBeTruthy();
 const bad=type==='unreadable'?Buffer.from('not image'):Buffer.alloc(20*1024*1024+1);
 await file.setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:bad});
 await expect(d.getByText(type==='unreadable'?/Sliku nije mogu.e u.itati/:/Odaberi sliku manju/)).toBeVisible();
 const retry=d.getByRole('button',{name:/Analiziraj fotografiju|Ponovno dohvati/});
 if(await retry.count()&&await retry.isEnabled()) {await retry.press('Enter');await expect.poll(()=>calls.length).toBe(1);}
 expect(calls.map(c=>c.image===old?.split(',')[1]?'previous image':'other image')).toEqual([]);
 await expect(desc).toHaveValue('sintetički ručak');
 // No superseded selection can revive after a normal page reload.
 await page.reload();await expect(desc).toBeVisible();await expect(desc).toHaveValue('sintetički ručak');
 await expect(consent).toHaveCount(0);await expect(d.locator('img')).toHaveCount(0);
 await file.setInputFiles(await img(page,'blue'));await expect(consent).toBeVisible();await expect(consent).not.toBeChecked();
 const next=d.getByRole('button',{name:'Analiziraj fotografiju'});await expect(next).toBeDisabled();
 await consent.check();await next.press('Enter');await expect.poll(()=>calls.length).toBe(1);
 expect(calls[0].image).not.toBe(old.split(',')[1]);expect(calls[0].text).toBe('sintetički ručak');
});



test('valid replacement clears consent during processing and sends only the newly confirmed attachment',async({page})=>{
 const d=await open(page),calls:{image:string,text:string}[]=[];
 await page.route('**/api/nutrition/ai/meal',r=>{calls.push(r.request().postDataJSON());return r.fulfill({json:{ok:true,data:{items:[],question:'Pregled dovršen'}}})});
 const file=d.getByLabel('Odaberi fotografiju',{exact:true}), cons=d.getByRole('checkbox',{name:/Potvr.ujem slanje/});
 await file.setInputFiles(await img(page,'red'));await expect(cons).toBeVisible();await cons.check();
 await expect.poll(()=>page.evaluate(()=>!!JSON.parse(sessionStorage.getItem('nutrition.meal-photo-draft')??'{}')?.image)).toBe(true);
 const first=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('nutrition.meal-photo-draft')??'{}').image.split(',')[1]);
 await file.dispatchEvent('cancel');await expect(cons).toBeChecked();
 const nextFile=await img(page,'green');await page.evaluate(()=>{
  const original=globalThis.createImageBitmap.bind(globalThis);
  const win=window as unknown as {unblockMealDecode:()=>void,mealDecodeStarted?:boolean};
  const held=new Promise<void>(resolve=>{win.unblockMealDecode=resolve});
  globalThis.createImageBitmap=(async(...args:Parameters<typeof createImageBitmap>)=>{
   win.mealDecodeStarted=true;await held;return original(...args);
  }) as typeof createImageBitmap;
 });
 await file.setInputFiles(nextFile);await expect.poll(()=>page.evaluate(()=>(window as any).mealDecodeStarted)).toBe(true);
 const oldApproved=await cons.count()?await cons.isChecked():false;
 try{expect(oldApproved).toBe(false);expect(calls).toHaveLength(0);}finally{await page.evaluate(()=>(window as any).unblockMealDecode())}
 await expect(cons).toBeVisible();await expect(cons).not.toBeChecked();
 const go=d.getByRole('button',{name:'Analiziraj fotografiju'});await expect(go).toBeDisabled();await cons.check();await go.press('Enter');
 await expect.poll(()=>calls.length).toBe(1);expect(calls[0].image).not.toBe(first);
});
