import {expect, type BrowserContext} from '@playwright/test';
import {isolatedTest as test} from './isolated-api';
import {mockDashboardApi,dashboardPayload} from './fixtures';
const path='/api/analytics/vo2-profile';
const day='2026-12-20',older='2026-12-19';
const oldKey='performance-studio.vo2.current-reference.v1';
async function session(origin:string, ctx:BrowserContext, opts:{garmin?:boolean;v?:number;legacy?:boolean;empty?:boolean}={}){
 const url=origin+path;
 const p=await ctx.newPage();p.setDefaultTimeout(7500);
 await ctx.routeWebSocket('**/*',ws=>ws.close());
 await ctx.route('**/*',r=>{
   const u=new URL(r.request().url()), method=r.request().method();
   return u.origin===origin&&(!u.pathname.startsWith('/api/')&&method==='GET'||u.pathname===path&&['GET','PUT'].includes(method))?r.continue():r.abort();
 });
 await p.route('**/api/**',r=>r.fulfill({status:503,json:{ok:false}}));
 await mockDashboardApi(p);
 await p.route(url,r=>['GET','PUT'].includes(r.request().method())?r.continue():r.abort());
 if(opts.legacy)await p.addInitScript(({key})=>localStorage.setItem(key,JSON.stringify({sex:'female',band:70})),{key:oldKey});
 await p.clock.setFixedTime(new Date(day+'T11:00:00Z'));
 await p.route('**/api/dashboard?**',r=>{
   const anchor=new URL(r.request().url()).searchParams.get('date')??day;
   const d=dashboardPayload(anchor);
   if(opts.garmin)Object.assign(d.normalized,{vo2RatingProfile:{sex:'male',bands:[{from:anchor,to:anchor,band:30}]}});
   const v=opts.v??60.7;
   Object.assign(d.normalized.garminTraining.vo2Max,{history:opts.empty?[]:[{date:'2026-12-18',value:v-1},{date:older,value:v},{date:day,value:v}],date:anchor,watchValue:opts.empty?null:Math.round(v)});
   return r.fulfill({json:d});
 });
 await p.goto(origin+'/#vo2-max');
 return {p,panel:p.locator('#vo2-max-root .vo-ratings'),
  line:p.locator('#vo2-max-root line[data-join]').first(),fill:p.locator('#vo2-max-root polygon[data-vo-area]').first(),
  profile:p.locator('#vo2-max-root .device-reference')};
}
test('distinct devices: explicit save, only derived band, profile sync, conflicting edits, fresh Garmin priority, current-date only, remove',async({browser,baseURL})=>{
 const url=baseURL!+path;
 const dctx=await browser.newContext({viewport:{width:1366,height:900},serviceWorkers:'block'});
 const pctx=await browser.newContext({viewport:{width:390,height:900},hasTouch:true,serviceWorkers:'block'});
 const gctx=await browser.newContext({viewport:{width:390,height:900},serviceWorkers:'block'});
 try{
  const d=await session(baseURL!,dctx,{legacy:true}), m=await session(baseURL!,pctx);
  const a=d.profile.getByRole('spinbutton'), s=d.profile.getByRole('combobox'), button=d.profile.locator('button[type=submit]');
  await expect(button).toBeVisible();
  await expect(d.profile).toContainText('Stara lokalna postavka nije prenesena');
  await expect(d.panel.locator('[data-actual-class]')).toHaveCount(0);
  await expect(m.line).toHaveAttribute('stroke','#9bb7c8');
  await s.selectOption('male');
  for(const inval of ['19','80','39.5','']){await a.fill(inval);await expect(button).toBeDisabled();}
  await a.fill('34');
  await d.panel.getByRole('slider').press('Home');
  await expect(d.panel.locator('.sample-grade')).toHaveText('Slabo');
  const first=d.p.waitForResponse(r=>r.url()===url&&r.request().method()==='PUT');
  await button.click();
  const saved=await first;
  expect(saved.status()).toBe(200);
  expect((await saved.json()).reference).toEqual({sex:'male',band:30});
  await expect(a).toHaveCount(0);
  await expect(d.profile.getByRole('button',{name:'Uredi profil'})).toBeVisible();
  await expect(d.panel.locator('[data-actual-class]')).toHaveAttribute('data-actual-class','superior');
  await expect(d.line).toHaveAttribute('stroke','#c4a0ff');
  await expect(d.fill).toHaveAttribute('fill','#c4a0ff');
  await expect(d.panel.locator('.sample-grade')).toHaveText('Slabo');
  expect(JSON.parse((await d.p.evaluate(key=>localStorage.getItem(key),oldKey))!)).toEqual({sex:'female',band:70});
  // The other device still holds its empty revision. It cannot replace the recent edit.
  await m.profile.getByRole('combobox').selectOption('female');
  await m.profile.getByRole('spinbutton').fill('71');
  const stale=m.p.waitForResponse(r=>r.url()===url&&r.request().method()==='PUT');
  await m.profile.locator('button[type=submit]').click();
  expect((await stale).status()).toBe(409);
  await expect(m.profile.getByRole('status')).toContainText('drugom uređaju');
  await expect(m.panel.locator('[data-actual-class]')).toHaveAttribute('data-actual-class','superior');
  await m.p.reload({waitUntil:'domcontentloaded'});
  await expect(m.profile.locator('.shared-current')).toContainText('30–39');
  await expect(m.panel.locator('[data-actual-class]')).toHaveAttribute('data-actual-class','superior');
  // Same stored user reference must not apply at a historical anchor.
  await m.p.locator('#ps-prev').click();await expect(m.p.locator('#date')).toHaveValue(older);
  await expect(m.line).toHaveAttribute('stroke','#9bb7c8');
  await expect(m.panel.locator('[data-actual-class]')).toHaveCount(0);
  await m.p.locator('#ps-next').click();await expect(m.p.locator('#date')).toHaveValue(day);
  await expect(m.line).toHaveAttribute('stroke','#c4a0ff');
  await m.profile.getByRole('button',{name:'Uredi profil'}).click();
  await m.profile.getByRole('combobox').selectOption('female');
  await m.profile.getByRole('spinbutton').fill('71');
  await m.profile.locator('button[type=submit]').click();
  await expect(m.profile.locator('.shared-current')).toContainText('70–79');
  // The official male reference class at 48 is good; the female local table at
  // 70 would be superior, so this discriminates the source.
  const g=await session(baseURL!,gctx,{garmin:true,v:48});
  await expect(g.panel.locator('[data-actual-class]')).toHaveAttribute('data-actual-class','good');
  await expect(g.line).toHaveAttribute('stroke','#7ddc9e');
  await expect(g.profile.locator('.shared-current')).toContainText('70–79');
  await m.profile.getByRole('button',{name:'Uredi profil'}).click();
  await m.profile.locator('.device-remove').click();
  await expect(m.panel.locator('[data-actual-class]')).toHaveCount(0);
  await d.p.reload({waitUntil:'domcontentloaded'});
  await expect(d.line).toHaveAttribute('stroke','#9bb7c8');
  const empty=await d.p.request.get(url);
  expect((await empty.json()).reference).toBeNull();
  expect(empty.headers()['cache-control']).toBe('private, no-store');
 }finally {await gctx.close();await pctx.close();await dctx.close();}
});

async function checkCompactLayout(profile:import('@playwright/test').Locator, outcome:{controls:boolean;stacked?:boolean;wide?:boolean}){
 await expect(profile).toBeVisible();
 const sizes=await profile.evaluate(el=>{
  const scope=el.closest('.vo-ratings')!, wrapper=el.closest('#vo2-max-panel')!;
  const form=el.querySelector('form'),fields=[...el.querySelectorAll('select,input[type="number"]')],submit=el.querySelector('button[type="submit"]');
  const controls=[...el.querySelectorAll('input,select,button,p,[role="status"],h3')];
  const r=(x:Element)=>x.getBoundingClientRect();
  const inside=(inner:Element,outer:Element)=>r(inner).left>=r(outer).left-1&&r(inner).right<=r(outer).right+1&&r(inner).top>=r(outer).top-1&&r(inner).bottom<=r(outer).bottom+1;
  return {inside:inside(el,scope)&&inside(scope,wrapper)&&controls.every(c=>inside(c,el)),
    noScroll:[el,scope,wrapper,...controls].every(c=>c.clientWidth+1>=c.scrollWidth)&&
       (!form||form.clientWidth+1>=form.scrollWidth),
    noNestedScroll:[el,scope,wrapper,...(form?[form]:[])].every(c=>!['auto','scroll'].includes(getComputedStyle(c).overflowY)),
    tappable:!!form&&[...fields,submit!].every(e=>r(e).height>=44),
    aligned:fields.length===2&&Math.abs(r(fields[0]).bottom-r(fields[1]).bottom)<2&&r(fields[0]).right<r(fields[1]).left,
    stacked:fields.length===2&&r(fields[0]).bottom<r(fields[1]).top&&Math.abs(r(fields[0]).left-r(fields[1]).left)<2,
    below:!!form&&!!submit&&fields.every(e=>r(e).bottom<r(submit).top)&&Math.abs(r(submit).width-r(form).width)<2,
    wide:!!form&&!!submit&&fields.every(e=>Math.abs(r(e).bottom-r(submit).bottom)<2)&&r(fields[1]).right<r(submit).left,
    comesBeforeSimulation:r(el).bottom<r(scope.querySelector('.sample')!).top
  };
 });
 expect(sizes).toMatchObject({inside:true,noScroll:true,noNestedScroll:true,comesBeforeSimulation:true});
 if(outcome.controls){
  expect(sizes.tappable).toBe(true);
  if(outcome.stacked)expect(sizes.stacked).toBe(true);else expect(sizes.aligned).toBe(true);
  if(outcome.wide)expect(sizes.wide).toBe(true);else expect(sizes.below).toBe(true);
 }
}
for(const width of [320,360,390,412,760,1024,1366]){
 test(`shared profile stays within the card at ${width}px, before simulator`,async({browser,baseURL})=>{
  const context=await browser.newContext({viewport:{width,height:900},hasTouch:width<500,isMobile:width<500,deviceScaleFactor:1,serviceWorkers:'block'});
  try{
   const {p,profile}=await session(baseURL!,context);
   await expect(profile.getByRole('combobox')).toBeVisible();
   await expect(profile.getByRole('button',{name:'Spremi za sve uređaje'})).toBeDisabled();
   await checkCompactLayout(profile,{controls:true,wide:width===760});
   if(width===320||width===390||width===1366){await profile.screenshot({path:test.info().outputPath('qa-compact-profile-'+width+'.png')});}
   if(width===320||width===390){
    await p.addStyleTag({content:'html {font-size: 200% !important}'}); 
    await checkCompactLayout(profile,{controls:true,stacked:true});
   }
  }finally{await context.close();}
 });
}
test('loading/retry, saved and conflict states still fit at 320px with large text',async({browser,baseURL})=>{
 const url=baseURL!+path;
 const context=await browser.newContext({viewport:{width:320,height:900},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 try{
  const {p,profile}=await session(baseURL!,context);
  const loaded={schemaVersion:1,revision:'a'.repeat(32),reference:{sex:'male',band:30}};
  let state:'loading'|'error'|'loaded'='loading', release:()=>void=()=>{};
  const gate=new Promise<void>(resolve=>{release=resolve;});
  try{
   await p.route(url,async r=>{
    if(r.request().method()==='PUT')return r.fulfill({status:409,json:{reason:'revision',current:{...loaded,revision:'b'.repeat(32)}}});
    if(state==='loading')await gate;
    return state==='error'?r.fulfill({status:503,json:{ok:false}}):r.fulfill({json:loaded});
   });
   await p.reload({waitUntil:'domcontentloaded'});
   await p.addStyleTag({content:'html {font-size: 200% !important}'});
   await expect(profile.getByRole('status')).toContainText('Učitavam profil');
   await checkCompactLayout(profile,{controls:false});
   state='error';release();
   await expect(profile.getByRole('button',{name:'Ponovno učitaj profil'})).toBeVisible();
   await checkCompactLayout(profile,{controls:false});
   state='loaded';
   await profile.getByRole('button',{name:'Ponovno učitaj profil'}).click();
   await expect(profile.locator('.shared-current')).toContainText('30–39');
   await checkCompactLayout(profile,{controls:false});
   await profile.getByRole('button',{name:'Uredi profil'}).click();
   await checkCompactLayout(profile,{controls:true,stacked:true});
   await profile.getByRole('spinbutton').fill('32');
   await profile.getByRole('button',{name:'Spremi za sve uređaje'}).click();
   await expect(profile.getByRole('status')).toContainText('drugom uređaju');
   await checkCompactLayout(profile,{controls:true,stacked:true});
  }finally{release();}
 }finally{await context.close();}
});

test('saved summary replaces editor, second device sees summary first, cancel and remove preserve explicit behavior',async({browser,baseURL})=>{
 const url=baseURL!+path;
 const dctx=await browser.newContext({viewport:{width:1366,height:900},serviceWorkers:'block'});
 const pctx=await browser.newContext({viewport:{width:390,height:900},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 try{
  const {p,profile,line}=await session(baseURL!,dctx);
  const age=profile.getByRole('spinbutton'), table=profile.getByRole('combobox'), edit=profile.getByRole('button',{name:'Uredi profil'});
  const removal=profile.getByRole('button',{name:'Ukloni zajednički profil'});
  await expect(age).toBeVisible();
  await expect(removal).toHaveCount(0);
  await table.selectOption('male'); await age.fill('34');
  await profile.getByRole('button',{name:'Spremi za sve uređaje'}).click();
  await expect(edit).toBeFocused();
  await expect(age).toHaveCount(0); await expect(removal).toHaveCount(0);
  await expect(profile.locator('.shared-current')).toContainText('30–39');
  await expect(profile.locator('.profile-grade')).toHaveText('Superiorno');
  await expect(profile).not.toContainText(/\b34\b/);
  await expect(line).toHaveAttribute('stroke','#c4a0ff');
  const d=await session(baseURL!,pctx);
  await expect(d.profile.getByRole('button',{name:'Uredi profil'})).toBeVisible();
  await expect(d.profile.getByRole('spinbutton')).toHaveCount(0);
  await expect(d.profile.locator('.shared-current')).toContainText('30–39');
  await checkCompactLayout(d.profile,{controls:false});
  const rect=await d.profile.boundingBox();
  expect(rect!.height).toBeLessThan(95);
  const geometry=await p.locator('#vo2-max-root .vo-layout').evaluate(e=>{
    const a=e.querySelector('article')!.getBoundingClientRect(),b=e.querySelector('aside')!.getBoundingClientRect();
    const casing=e.getBoundingClientRect();
    return a.width/casing.width>.55&&b.width>=319&&b.width<=345&&b.left>a.right&&Math.abs(a.top-b.top)<1;
  });
  expect(geometry).toBe(true);
  await edit.click(); await expect(table).toBeFocused(); await expect(age).toHaveValue('');
  await expect(removal).toBeVisible();
  await table.selectOption('female'); await age.fill('49');
  let cancelWrites=0; p.on('request',req=>{if(req.url()===url&&req.method()==='PUT')cancelWrites++;});
  await profile.getByRole('button',{name:'Odustani'}).click();
  await expect(edit).toBeFocused(); await expect(age).toHaveCount(0);
  expect(cancelWrites).toBe(0);
  await edit.click(); await expect(table).toHaveValue('male'); await expect(age).toHaveValue('');
  await removal.click();
  await expect(table).toBeFocused(); await expect(age).toBeVisible();
  await expect(removal).toHaveCount(0); await expect(edit).toHaveCount(0);
  await p.reload({waitUntil:'domcontentloaded'});
  await expect(age).toBeVisible();
  await expect(line).toHaveAttribute('stroke','#9bb7c8');
  await d.p.reload({waitUntil:'domcontentloaded'});
  await expect(d.profile.getByRole('spinbutton')).toBeVisible();
 }finally{await pctx.close();await dctx.close();}
});


for(const width of [320,390,768,1024,1280,1366,1440,1920,2560]){
 test('one VO2 card, responsive columns, and separate explanation at '+width+'px',async({browser,baseURL})=>{
  const ctx=await browser.newContext({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'});
  try{
   const {p,profile}=await session(baseURL!,ctx);
   await expect(profile.getByRole('combobox')).toBeVisible();
   const layout=p.getByRole('region',{name:'Procjena i Garminovi razredi'});
   const geometry=()=>layout.evaluate(e=>{
    const a=e.querySelector('article')!, b=e.querySelector('aside')!, cr=e.querySelector('.vo-plot')!,
     th=e.querySelector('.rating-thresholds')!,sample=e.querySelector('.sample')!;
    const r=(x:Element)=>x.getBoundingClientRect();
    const A=r(a),B=r(b),C=r(e),G=r(cr),T=r(th),S=r(sample); const sh=A.width/(A.width+B.width);
    const bordered=(el:Element)=>['borderTopWidth','borderRightWidth','borderBottomWidth','borderLeftWidth'].every(k=>parseFloat(getComputedStyle(el)[k])>0);
    const decor=getComputedStyle(b);
    const accordion=e.parentElement!.querySelector('details')!;
    return {measure:[A.width,B.width,C.height,G.width,G.height].map(Math.round),
     oneShell:bordered(e)&&!bordered(a)&&!bordered(b)&&decor.backgroundColor==='rgba(0, 0, 0, 0)',
     containsAll:e.contains(a)&&e.contains(b)&&e.contains(cr), noStats:!e.querySelector('.vo-stats,.vo-context'),
     mobile:A.width/C.width>.88&&Math.abs((A.left-C.left)-(C.right-A.right))<1&&B.top>A.bottom&&B.top-A.bottom<=17&&Math.abs(B.left-A.left)<1,
     desktop:sh>.55&&B.width>=319&&B.width<=345&&B.left>A.right&&Math.abs(B.top-A.top)<1&&Math.abs(r(a.querySelector('.vo-legend')!).top-r(b.querySelector('header strong')!).top)<3,
     readablePlot:G.width/A.width>.64&&(A.width<400||G.width>330),directSibling:a.nextElementSibling===b,
     referenceSide:S.left>T.right&&Math.abs(S.top-T.top)<1,referenceStack:Math.abs(S.left-T.left)<1&&S.top>T.bottom,
     separate:!e.contains(accordion)&&r(accordion).top>C.bottom&&accordion.textContent?.includes('Kako Garmin procjenjuje VO₂ Max?'),
     overflow:[a,b,e].map(x=>[x.scrollWidth,x.clientWidth,getComputedStyle(x).overflowY]),fits:[a,b,e].every(x=>x.scrollWidth<=x.clientWidth+1&&
       !['auto','scroll','hidden','clip'].includes(getComputedStyle(x).overflowY))};
   });
   await expect.poll(async()=> (await geometry()).fits).toBe(true);
   const val=await geometry();
   console.log(width+': '+JSON.stringify({sizes:val.measure,overflow:val.overflow}));
   expect(val).toMatchObject({oneShell:true,containsAll:true,separate:true,fits:true,noStats:true,directSibling:true,readablePlot:true,mobile:width<1024,desktop:width>=1024});
   if(width>=1024){expect(val.measure[2]).toBeLessThan(850);expect(val.measure[4]).toBeGreaterThanOrEqual(210);}
   await expect(layout.getByText('Osobna statistika',{exact:true})).toHaveCount(0);
   await expect(layout.getByText(/dana s procjenom/)).toHaveCount(0);
   expect(val.referenceStack).toBe(true);
   expect(val.referenceSide).toBe(false);
   await expect(layout.locator('article').getByRole('slider',{name:'Odaberi dan na grafu'})).toBeVisible();
   await expect(layout.locator('aside').getByRole('slider',{name:'Isprobaj VO₂ Max'})).toBeVisible();
   if(width===1366||width===390)await layout.screenshot({path:test.info().outputPath('qa-integrated-card-'+width+'.png')});
   if(width===1366||width===320){
    const detail=p.locator('#vo2-max-root details').filter({hasText:'Kako Garmin procjenjuje VO₂ Max?'});
    await detail.locator('summary').click();
    await expect(detail).toHaveAttribute('open','');
    await expect(layout.getByRole('slider',{name:'Odaberi dan na grafu'})).toBeVisible();
   }
   if(width===1366){
    await layout.getByRole('button',{name:'Svi dani'}).click();
    await expect(layout.getByRole('region',{name:'Dnevni zapisi'})).toBeVisible();
    await layout.getByRole('button',{name:'Prikaži graf'}).click();
    expect((await geometry()).desktop).toBe(true);
   }
  }finally{await ctx.close();}
 });
}
test('without VO2 observations the same card offers reference and setup, with help separate',async({browser,baseURL})=>{
 const c=await browser.newContext({viewport:{width:390,height:900},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 try{
  const {p,profile}=await session(baseURL!,c,{empty:true});
  const layout=p.getByRole('region',{name:'Procjena i Garminovi razredi'});
  await expect(layout.getByLabel('Procjena',{exact:true})).toContainText('Nema dostupnih podataka');
  await expect(layout.getByRole('slider',{name:'Odaberi dan na grafu'})).toHaveCount(0);
  await expect(layout.getByRole('slider',{name:'Isprobaj VO₂ Max'})).toBeVisible();
  await expect(profile.getByRole('combobox')).toBeVisible();
  await expect(layout.locator('details')).toHaveCount(0);
  await expect(p.locator('#vo2-max-root details').filter({hasText:'Kako Garmin procjenjuje VO₂ Max?'})).toBeVisible();
 }finally{await c.close();}
});


for(const width of [320,390,2560]){
 test('saved profile and simulator stay compact at '+width+'px',async({browser,baseURL})=>{
 const url=baseURL!+path;
  const c=await browser.newContext({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'});
  try{
   const {p,profile,panel,line,fill}=await session(baseURL!,c);
   await expect(profile.getByRole('combobox')).toBeVisible();
   const sample=panel.locator('.sample');
   await expect(sample.getByRole('slider')).toBeVisible();
   const check=async(saved:boolean,large=false)=>{
    const g=await panel.evaluate(e=>{
     const block=e.querySelector('.device-reference')!, savedText=block.querySelector('.profile-heading>div')!, edit=block.querySelector('.profile-edit');
     const sample=e.querySelector('.sample')!, slider=sample.querySelector('input')!, footer=sample.querySelector('.sample-footer')!;
     const r=(x:Element)=>x.getBoundingClientRect();
     const fit=(a:Element,b:Element)=>r(a).left>=r(b).left-1&&r(a).right<=r(b).right+1&&r(a).top>=r(b).top-1&&r(a).bottom<=r(b).bottom+1;
     const onRow=edit&&r(edit).left>=r(savedText).right-1, below=edit&&r(edit).top>=r(savedText).bottom-1;
     return {widths:[r(block).width,r(savedText).width,edit?r(edit).width:0,r(sample).width,r(slider).width,r(sample).height].map(Math.round),
       noHScroll:[block,sample,footer,e].every(x=>x.scrollWidth<=x.clientWidth+1), fits:fit(block,e)&&fit(sample,e)&&fit(slider,sample)&&
        [...footer.children].every(c=>fit(c,sample))&&(!edit||fit(edit,block)&&fit(savedText,block)),
       gap:edit?(onRow?r(edit).left-r(savedText).right:r(edit).top-r(savedText).bottom):null, adjacent:!edit||onRow||below};
    });
    console.log(width+'px saved='+saved+' large='+large+': '+JSON.stringify(g));
    expect(g).toMatchObject({noHScroll:true,fits:true,adjacent:true});
    if(!large){
     expect(g.widths[3]).toBeLessThanOrEqual(273);
     expect(g.widths[4]).toBeLessThanOrEqual(255);
     expect(g.widths[5]).toBeLessThan(width===320?165:145);
    }
    if(saved){
     expect(g.gap).toBeLessThanOrEqual(11);
     if(!large&&width===2560)expect(g.widths[0]).toBeLessThan(360);
    }
   };
   await check(false);
   await p.route(url,r=>r.fulfill({json:{schemaVersion:1,revision:'a'.repeat(32),reference:{sex:'male',band:30}}}));
   await p.reload({waitUntil:'domcontentloaded'});
   const edit=profile.getByRole('button',{name:'Uredi profil'}), age=profile.getByRole('spinbutton');
   await expect(edit).toBeVisible();await expect(age).toHaveCount(0);await check(true);
   const displayedStroke=await line.getAttribute('stroke'), displayedFill=await fill.getAttribute('fill');
   await sample.getByRole('slider').press('Home');await expect(sample.locator('.sample-grade')).toHaveText('Slabo');
   await expect(line).toHaveAttribute('stroke',displayedStroke!);await expect(fill).toHaveAttribute('fill',displayedFill!);
   await sample.getByRole('button',{name:'Vrati na moj VO₂ Max'}).click();
   await expect(sample.locator('.sample-grade')).toHaveText('Superiorno');
   await edit.click();await expect(age).toBeVisible();
   await profile.getByRole('button',{name:'Odustani'}).click();await expect(edit).toBeFocused();
   if(width===320){await p.addStyleTag({content:'html {font-size: 200% !important}'});await check(true,true);}
   if(width===390||width===2560){
    await profile.screenshot({path:test.info().outputPath('qa-inline-profile-'+width+'.png')});
    await sample.screenshot({path:test.info().outputPath('qa-inline-simulator-'+width+'.png')});
   }
  }finally{await c.close();}
 });
}

for(const width of [320,390,1366,2560]){
 test('example directly below the thresholds and left-aligned at '+width+'px',async({browser,baseURL})=>{
 const url=baseURL!+path;
  const c=await browser.newContext({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'});
  try{
   const {p,profile,panel,line,fill}=await session(baseURL!,c);
   await expect(profile.getByRole('combobox')).toBeVisible();
   const sample=panel.locator('.sample');
   await expect(sample.getByRole('slider')).toBeVisible();
   const geo=async()=>panel.evaluate(e=>{
     const list=e.querySelector('.rating-thresholds')!, last=list.querySelector('li:last-child')!, parental=list.parentElement!, sample=e.querySelector('.sample')!;
     const r=(x:Element)=>x.getBoundingClientRect();
     const m={xShift:Math.round(r(sample).left-r(list).left), gap:Math.round(r(sample).top-r(last).bottom),
       tableUnused:Math.round(r(parental).right-r(list).right),widths:[r(list).width,r(sample).width,r(sample.querySelector('input')!).width].map(Math.round),
       noHScroll:[list,parental,sample,e].every(x=>x.scrollWidth<=x.clientWidth+1), oneColumn:getComputedStyle(parental).gridTemplateColumns.split(' ').length===1};
     return m;
   });
   const validate=async(saved:boolean,large=false)=>{
    const g=await geo();
    console.log(width+'px saved='+saved+' large='+large+': '+JSON.stringify(g));
    expect(g).toMatchObject({xShift:0,tableUnused:0,noHScroll:true,oneColumn:true});
    expect(g.gap).toBeGreaterThanOrEqual(6);expect(g.gap).toBeLessThanOrEqual(10);
    if(!large)expect(g.widths[1]).toBeLessThanOrEqual(273);
   };
   await validate(false);
   await p.route(url,r=>r.fulfill({json:{schemaVersion:1,revision:'a'.repeat(32),reference:{sex:'male',band:30}}}));
   await p.reload({waitUntil:'domcontentloaded'});
   const edit=profile.getByRole('button',{name:'Uredi profil'}), age=profile.getByRole('spinbutton');
   await expect(edit).toBeVisible();await expect(age).toHaveCount(0);await validate(true);
   const displayedStroke=await line.getAttribute('stroke'), displayedFill=await fill.getAttribute('fill');
   await sample.getByRole('slider').press('Home');await expect(sample.locator('.sample-grade')).toHaveText('Slabo');
   await expect(line).toHaveAttribute('stroke',displayedStroke!);await expect(fill).toHaveAttribute('fill',displayedFill!);
   await sample.getByRole('button',{name:'Vrati na moj VO₂ Max'}).click();await expect(sample.locator('.sample-grade')).toHaveText('Superiorno');
   if(width===320){await p.addStyleTag({content:'html {font-size: 200% !important}'});await validate(true,true);}
   if(width===390||width===2560)await panel.locator('.reference-tools').screenshot({path:test.info().outputPath('qa-reference-stack-'+width+'.png')});
  }finally{await c.close();}
 });
}

for(const width of [320,390,1366,2560]){
 test('trusted profile summary text footprint at '+width+'px',async({browser,baseURL})=>{
 const url=baseURL!+path;
  const c=await browser.newContext({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'});
  try{
   const {p,profile,panel,line,fill}=await session(baseURL!,c);
   await p.route(url,r=>r.fulfill({json:{schemaVersion:1,revision:'a'.repeat(32),reference:{sex:'male',band:30}}}));
   await p.reload({waitUntil:'domcontentloaded'});
   const info=panel.locator('.content > p').first();
   await expect(info).toContainText('Tvoj zapis:');
   if(process.env.QA_PHRASE_BASELINE==='1')await expect(info).toContainText('Osobno potvrđena referenca');
   else await expect(info).not.toContainText('Osobno potvrđena referenca');
   await expect(profile.getByRole('button',{name:'Uredi profil'})).toBeVisible();
   await expect(panel.locator('[data-actual-class]')).toHaveAttribute('data-actual-class','superior');
   await expect(line).toHaveAttribute('stroke','#c4a0ff');await expect(fill).toHaveAttribute('fill','#c4a0ff');
   const sizes=await info.evaluate(e=>{
    const rect=(x:Element)=>x.getBoundingClientRect();
    const card=e.closest('.vo-layout')!, chart=card.querySelector('.vo-plot')!, r=document.createRange(); r.selectNodeContents(e);
    const lines=new Set([...r.getClientRects()].filter(a=>a.width>0).map(a=>Math.round(a.top)));
    return {textHeight:Math.round(rect(e).height),lines:lines.size,cardHeight:Math.round(rect(card).height),chartWidth:Math.round(rect(chart).width),chartHeight:Math.round(rect(chart).height)};
   });
   console.log(width+': '+JSON.stringify(sizes));
  }finally{await c.close();}
 });
}