import {test,expect,type Page} from '@playwright/test';
import {mockDashboardApi,openRecipeIngredientPicker} from './fixtures';
import {readFileSync} from 'node:fs';
const egg=JSON.parse(readFileSync('tests/fixtures/matvaretabellen-2026-egg.json','utf8'));
const fallback={sourceId:'02.001',name:'Egg, raw',provider:'matvaretabellen',release:'2026',kcalPer100g:149};
const healthy={sourceId:'100',name:'Healthy banana',provider:'usda',dataType:'Foundation'};
async function setup(page:Page,baseURL:string){
 const origin=new URL(baseURL).origin;
 await page.context().route('**/*',r=>new URL(r.request().url()).origin===origin && !new URL(r.request().url()).pathname.startsWith('/api/') && r.request().method()==='GET'?r.continue():r.abort());
 await page.route('**/api/**',r=>r.fulfill({json:{ok:true,data:[]}}));
 await mockDashboardApi(page);
 let foods:any[]=[];
 const posts:any[]=[],queries:string[]=[],previews:string[]=[];
 await page.route('**/api/nutrition/profile',r=>r.fulfill({json:{ok:true,data:{version:1}}}));
 await page.route('**/api/nutrition/diary?**',r=>r.fulfill({json:{ok:true,data:{date:new URL(r.request().url()).searchParams.get('date'),complete:false,entries:[],nutrients:{kcal:'0',protein:'0',carbs:'0',fat:'0',fiber:'0'},targets:{calories:2000}}}}));
 await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{date:new URL(r.request().url()).searchParams.get('date'),status:'unavailable'}}}));
 await page.route('**/api/nutrition/foods',r=>{
   if(r.request().method()==='POST'){
     const b=r.request().postDataJSON();posts.push(b);
     const food={...b,id:'one-egg',version:1};foods=[food];
     return r.fulfill({json:{ok:true,data:food}});
   }
   return r.fulfill({json:{ok:true,data:foods}});
 });
 await page.route('**/api/nutrition/food-search?*',r=>{
   const url=new URL(r.request().url());queries.push(url.searchParams.get('q')!);
   expect(url.searchParams.get('provider')).toBe('auto');
   return r.fulfill({json:{ok:true,data:[fallback]}});
 });
 await page.route('**/api/nutrition/food-imports/matvaretabellen/02.001/preview',r=>{
   previews.push('matvaretabellen');
   return r.fulfill({json:{ok:true,data:egg}});
 });
 await page.route('**/api/nutrition/food-imports/02.001/preview',r=>{
   previews.push('wrong-usda');
   return r.fulfill({status:404,json:{ok:false}});
 });
 return {posts,queries,previews};
}
async function openDiary(page:Page){
 await page.goto('/#nutrition-overview');
 await page.getByRole('button',{name:/Dodaj unos/}).first().press('Enter');
 return page.getByRole('dialog',{name:'Dodaj obrok'});
}

async function uiPicker(page:Page,flow:'diary'|'recipe'){
 if(flow==='diary')return openDiary(page);
 await page.goto('/#nutrition-recipes');
 await page.getByText('Novi recept',{exact:true}).click();
 await page.getByLabel('Naziv',{exact:true}).fill('QA recept');
 return openRecipeIngredientPicker(page);
}
test.describe('independent food search UI',()=>{
 test.use({viewport:{width:320,height:780},hasTouch:true,isMobile:true});
 for(const flow of ['diary','recipe'] as const){
  test('neutral search, keyboard to native source details; touch/manual after dual outage '+flow,async({page,baseURL})=>{
   const f=await setup(page,baseURL!);
   const p=await uiPicker(page,flow);
   const box=p.getByRole('searchbox').first();
   await expect(box).not.toHaveAttribute('placeholder',/USDA|Matvaretabellen|FDC/i);
   await box.fill('jaje');
   const region=p.getByRole('region',{name:'Rezultati pretrage'});
   await expect(region.getByRole('heading',{name:'Rezultati pretrage'})).toBeVisible();
   const button=region.getByRole('button',{name:'Pregledaj Egg, raw'});
   await expect(button).toBeVisible();
   await expect(region).toContainText('Egg, raw · Matvaretabellen');
   await expect(region).toContainText('149 kcal / 100 g');
   expect(await region.innerText()).not.toMatch(/USDA|nedostup/i);
   await box.focus(); await box.press('Tab'); await expect(button).toBeFocused();
   await button.press('Tab'); await expect(region.locator('summary')).toBeFocused();
   await region.locator('summary').press('Enter');
   await expect(region.getByRole('link',{name:'Matvaretabellen 2026'})).toBeVisible();
   await region.locator('summary').press('Space');
   await expect(region.getByRole('link',{name:'Matvaretabellen 2026'})).toBeHidden();
   await page.route('**/api/nutrition/food-search?*',r=>new URL(r.request().url()).searchParams.get('q')==='banana'
       ?r.fulfill({json:{ok:true,data:[healthy]}}):r.fulfill({status:503,json:{ok:false,error:'Synthetic both unavailable'}}));
   await box.fill('banana');
   await expect(region.getByRole('button',{name:'Pregledaj Healthy banana'})).toBeVisible();
   expect(await region.innerText()).not.toMatch(/USDA|FDC|Matvaretabellen/);
   await box.fill('kvar'); await expect(region.getByRole('status')).toContainText(/ru[c\u010d]nim unosom/);
   await expect(region.getByRole('button',{name:/Pregledaj/})).toHaveCount(0);
   await p.getByRole('button',{name:/namirnicu ru[c\u010d]no/}).tap();
   await expect(page.getByRole('dialog',{name:flow==='diary'? /namirnic|deklaracij/i:'Nova namirnica za recept'}).getByLabel('Naziv',{exact:true})).toBeVisible();
   expect(f.posts).toHaveLength(0);
  });
  test('delayed preview cannot replace manually opened form '+flow,async({page,baseURL})=>{
   const f=await setup(page,baseURL!);
   await page.addInitScript(()=>{
    const original=window.fetch;
    window.fetch=async (...args)=>{
     const url=String(args[0] instanceof Request?args[0].url:args[0]);
     try{return await original.apply(window,args)}
     finally{if(url.includes('/food-imports/matvaretabellen/'))requestAnimationFrame(()=>requestAnimationFrame(()=>Object.assign(window,{previewSettled:true})))}
    };
   });
   let release!:()=>void,started=false;
   const pending=new Promise<void>(resolve=>release=resolve);
   await page.route('**/food-imports/matvaretabellen/02.001/preview',async r=>{started=true;await pending;await r.fulfill({json:{ok:true,data:egg}}).catch(()=>{})});
   const p=await uiPicker(page,flow);
   await p.getByRole('searchbox').first().fill('jaje');
   await p.getByRole('button',{name:'Pregledaj Egg, raw'}).tap();
   try{
    await expect.poll(()=>started).toBe(true);
    await p.getByRole('button',{name:/namirnicu ru[c\u010d]no/}).tap();
    const form=page.getByRole('dialog').filter({has:page.getByLabel('Naziv',{exact:true})}).last();
    const input=form.getByLabel('Naziv',{exact:true});
    await input.fill('Rucni zapis');
    release();
    await expect.poll(()=>page.evaluate(()=>(window as Window & {previewSettled?:boolean}).previewSettled)).toBe(true);
    await expect(input).toHaveValue('Rucni zapis');
    await expect(form.getByLabel(/Energija.*100 g/).first()).not.toHaveValue('149');
    expect(f.posts).toHaveLength(0);
   }finally{release()}
  });
 }
});

test('manual diary preserves in-flight edits but an explicit second preview replaces them',async({page,baseURL})=>{
 await setup(page,baseURL!);
 const diary=await openDiary(page);
 await diary.getByRole('button',{name:/namirnicu ru[cč]no/}).press('Enter');
 const form=page.getByRole('dialog',{name:'Nova namirnica'});
 const input=form.getByLabel('Naziv za pretragu');
 await input.fill('sirovo jaje');await input.press('Enter');
 const hit=form.getByRole('button',{name:'Pregledaj Egg, raw',exact:true});await expect(hit).toBeVisible();
 let unblock!:()=>void,started=false;
 const wait=new Promise<void>(r=>unblock=r);
 await page.route('**/food-imports/matvaretabellen/02.001/preview',async r=>{
  started=true;await wait;await r.fulfill({json:{ok:true,data:egg}});
 });
 try{
   await hit.press('Enter');await expect.poll(()=>started).toBe(true);
   const energy=form.getByLabel(/Energija.*100 g/).first();await energy.fill('222');unblock();
   await expect(form.getByRole('status')).toContainText('Tvoje izmjene su zadržane');
   await expect(energy).toHaveValue('222');
   await hit.press('Enter');await expect(energy).toHaveValue('149');
 }finally{unblock()}
});

for(const flow of ['diary','recipe'] as const) test('retry without retyping the same query after both providers were offline: '+flow, async({page,baseURL})=>{
 await setup(page,baseURL!);let calls=0;
 await page.route('**/api/nutrition/food-search?*',async r=>{
  expect(new URL(r.request().url()).searchParams.get('q')).toBe('jaje');calls++;
  if(calls===1)return r.fulfill({status:503,json:{ok:false,error:'Synthetic both unavailable'}});
  return r.fulfill({json:{ok:true,data:[fallback]}});
 });
 const p=await uiPicker(page,flow);const box=p.getByRole('searchbox').first();await box.fill('jaje');
 const retry=p.getByRole('button',{name:'Ponovi pretragu'});await expect(retry).toBeVisible();
 await retry.press('Enter');await expect(box).toHaveValue('jaje');
 await expect(p.getByRole('button',{name:'Pregledaj Egg, raw',exact:true})).toBeVisible();await expect(retry).toHaveCount(0);expect(calls).toBe(2);
});
