import {test, expect, chromium, type Page} from '@playwright/test';
import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {mockDashboardApi} from './fixtures';

// A suspended renderer need not receive a timer or final pagehide. Read only the
// existing same-tab checkpoint, at the end of the genuine user event. No API save.
async function observe(page:Page,type:'input'|'click',selector:string){
 await page.evaluate(({type,selector})=>{
   const w=window as unknown as {__qaCheckpoint?:unknown};delete w.__qaCheckpoint;
   // Save the original event while its button is still in the dialog.
   // Native close removes its contents before the event reaches window again.
   let accepted:Event|undefined;
   const match=(e:Event)=>{if(e.isTrusted&&e.target instanceof Element&&e.target.closest(selector)){
      accepted=e;window.removeEventListener(type,match,true);
   }};window.addEventListener(type,match,true);
   const listen=(e:Event)=>{
     if(e!==accepted)return;
     window.removeEventListener(type,listen);
     const s=JSON.parse(sessionStorage.getItem('gps-tab-resume-v1')??'null');
     w.__qaCheckpoint={same:!!s&&s.entry===history.state?.gpsEntry&&s.url===location.href,
       open:!!s?.parts?.profile, recipe:s?.parts?.['recipe-new']?.name??null,
       expanded:s?.parts?.nutrition?.recipeOpen??null,
       input:e.target instanceof HTMLInputElement?e.target.value:null,
       dialog:document.querySelector<HTMLDialogElement>('dialog.nutrition-profile')?.open??false};
   };window.addEventListener(type,listen);
 },{type,selector});
}
async function receipt(p:Page){return p.evaluate(()=>(window as unknown as {__qaCheckpoint?:unknown}).__qaCheckpoint);}
test('profile open and explicit close are durable at end of the same trusted action without profile writes',async({page})=>{
 const writes:string[]=[];page.on('request',r=>{if(r.method()!=='GET'&&new URL(r.url()).pathname.includes('/api/nutrition'))writes.push(r.method());});
 await mockDashboardApi(page);await page.goto('/?commit=profile#nutrition-overview');
 const open=page.getByRole('button',{name:'Profil i ciljevi prehrane'});await expect(open).toBeEnabled();
 await observe(page,'click','button');await open.click();const d=page.getByRole('dialog',{name:'Profil i ciljevi prehrane'});await expect(d).toBeVisible();
 expect(await receipt(page)).toMatchObject({same:true,dialog:true,open:true});
 await observe(page,'click','dialog.nutrition-profile button');await d.getByRole('button',{name:'Zatvori',exact:true}).click();
 await expect(d).toBeHidden();expect(await receipt(page)).toMatchObject({same:true,dialog:false,open:false});await page.reload();await expect(open).toBeVisible();await expect(d).toBeHidden();expect(writes).toEqual([]);
});
test('new recipe title and intentional clear belong to this history entry before the renderer may suspend',async({page,context})=>{
 const writes:string[]=[];page.on('request',r=>{if(r.method()!=='GET'&&new URL(r.url()).pathname.includes('/api/nutrition'))writes.push(r.method());});
 await mockDashboardApi(page);await page.goto('/?commit=recipe#nutrition-recipes');await page.getByText('Novi recept',{exact:true}).click();
 const name=page.getByLabel('Naziv',{exact:true});await observe(page,'input','.new-recipe .recipe-name-field input');await name.fill('Jedino u ovom nacrtu');
 expect(await receipt(page)).toMatchObject({same:true,input:'Jedino u ovom nacrtu',recipe:'Jedino u ovom nacrtu',expanded:true});await page.reload();await expect(name).toHaveValue('Jedino u ovom nacrtu');
 const other=await context.newPage();await mockDashboardApi(other);await other.goto('/?commit=other#nutrition-recipes');await other.getByText('Novi recept',{exact:true}).click();await expect(other.getByLabel('Naziv',{exact:true})).toHaveValue('');await other.close();
 await observe(page,'input','.new-recipe .recipe-name-field input');await name.fill('');expect(await receipt(page)).toMatchObject({same:true,recipe:'',expanded:true});await page.reload();await expect(name).toHaveValue('');expect(writes).toEqual([]);
});
for(const kind of ['new-recipe','profile'] as const)test('real Chromium tab discard after committed '+kind+' intent retains exactly that same-tab draft',async({browserName,baseURL},info)=>{
 test.skip(browserName!=='chromium','Native tab discard control belongs to Chromium.');
 const ext=info.outputPath('extension');await mkdir(ext,{recursive:true});await writeFile(path.join(ext,'manifest.json'),JSON.stringify({manifest_version:3,name:'QA isolated page discard',version:'1.0',permissions:['tabs'],background:{service_worker:'worker.js'}}));await writeFile(path.join(ext,'worker.js'),'chrome.runtime.onInstalled.addListener(()=>{});');
 const c=await chromium.launchPersistentContext(info.outputPath('profile'),{channel:'chromium',headless:true,viewport:{width:393,height:873},args:['--disable-extensions-except='+ext,'--load-extension='+ext,'--disable-background-networking']});
 try{
  const w=c.serviceWorkers().find(x=>x.url().startsWith('chrome-extension://'))??await c.waitForEvent('serviceworker',x=>x.url().startsWith('chrome-extension://'));
  let p=c.pages()[0];await mockDashboardApi(p);const url=baseURL+'/?native-commit='+kind+(kind==='profile'?'#nutrition-overview':'#nutrition-recipes');
  const writes:string[]=[];c.on('request',r=>{if(r.method()!=='GET'&&new URL(r.url()).pathname.includes('/api/nutrition'))writes.push(r.method());});
  await p.goto(url);if(kind==='profile'){await p.getByRole('button',{name:'Profil i ciljevi prehrane'}).click();await expect(p.getByRole('dialog',{name:'Profil i ciljevi prehrane'})).toBeVisible();}
  else{await p.getByText('Novi recept',{exact:true}).click();await p.getByLabel('Naziv',{exact:true}).fill('Brzi nacrt');}
  const discarded=await w.evaluate(async url=>{const t=(globalThis as any).chrome.tabs;const original=(await t.query({})).find((v:any)=>v.url===url);const other=await t.create({active:true,url:'about:blank'});const d=await t.discard(original.id);await t.update(d.id,{active:true});await t.remove(other.id);return d.discarded;},url);expect(discarded).toBe(true);
  await expect.poll(()=>c.pages().some(v=>v.url()===url)).toBe(true);p=c.pages().find(v=>v.url()===url)!;await expect.poll(()=>p.evaluate(()=>Boolean((document as Document&{wasDiscarded?:boolean}).wasDiscarded)).catch(()=>false)).toBe(true);
  if(kind==='profile')await expect(p.getByRole('dialog',{name:'Profil i ciljevi prehrane'})).toBeVisible();else await expect(p.getByLabel('Naziv',{exact:true})).toHaveValue('Brzi nacrt');expect(writes).toEqual([]);
 }finally{await c.close();}
});
