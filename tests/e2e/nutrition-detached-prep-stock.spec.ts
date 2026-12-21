import {test, expect} from '@playwright/test';

const gate=()=>{let go!:()=>void; const wait=new Promise<void>(r=>go=r);return {go,wait}};
const modes=['after-return','held-ack','rejected','other-tab','other-day','old-read','newer-edit','read-retry','move-during-read'] as const;
for(const width of [390,1366])for(const mode of modes)test('committed prep reconciles only the current recipe ingredient stock: '+width+' '+mode,async({page,request})=>{
 test.setTimeout(30000);await page.setViewportSize({width,height:820});
 const uid=crypto.randomUUID(),foodName='Synthetic stock '+uid,recipeName='Synthetic prep '+uid,base='/?detached-prep='+uid;
 const get=async(path:string)=>{const r=await request.get('/api/nutrition'+path);expect(r.ok(),await r.text()).toBe(true);return(await r.json()).data;};
 const post=async(path:string,body:object)=>{const r=await request.post('/api/nutrition'+path,{data:body,headers:{'Idempotency-Key':crypto.randomUUID()}});expect(r.ok(),await r.text()).toBe(true);return(await r.json()).data;};
 const food=await post('/foods',{name:foodName,source:'Synthetic declaration',nutrients:{kcal:100}});
 const receive=(n:number)=>post('/inventory/receipts',{foodId:food.id,quantity:n,location:'pantry',receivedOn:'2020-01-01'});await receive(150);
 const recipe=await post('/recipes',{name:recipeName,portions:'1',ingredients:[{foodId:food.id,quantity:'10'}],steps:['Mix.']});
 const stock=(lots:any[])=>lots.filter(x=>x.food_id===food.id).reduce((a,v)=>a+Number(v.quantity),0);
 const library=page.locator('.recipe-library'),date=page.locator('#date'),dialog=page.getByRole('dialog',{name:'Dodaj sastojak',exact:true});
 const title=page.getByLabel('Naziv',{exact:true}),search=dialog.getByRole('searchbox'),choice=dialog.getByRole('button',{name:new RegExp(foodName)});
 const openDraft=async()=>{if(!await title.isVisible())await page.getByText('Novi recept',{exact:true}).click();};
 const openDrawer=async()=>{await openDraft();if(!await dialog.isVisible())await page.getByRole('button',{name:'+ Dodaj sastojak',exact:true}).click();await search.fill(foodName);await expect(choice).toHaveCount(1);return choice;};
 await page.goto(base+'#nutrition-recipes');await expect(library).toBeVisible();await page.goto(base+'#nutrition-prep');
 const day=await date.inputValue();await page.getByRole('combobox',{name:'Recept',exact:true}).selectOption(recipe.versionId);await page.getByLabel('Porcije',{exact:true}).fill('1');await page.getByRole('button',{name:'Provjeri pripremu',exact:true}).click();
 const commit=page.getByRole('button',{name:/Potvrdi kuhanje/});await expect(commit).toBeEnabled();
 const submitted=gate(),send=gate(),onReturn=gate(),deliverOld=gate(),readingAgain=gate(),deliverNew=gate();let writes=0,afterAck=false,returned=false,targeted=0,firstStock=-1;
 await page.route('**/api/nutrition/prep/batches',async route=>{
  if(route.request().method()!=='POST'){await route.continue();return;}
  writes++;if(mode!=='held-ack'){submitted.go();await send.wait;}const res=await route.fetch();
  if(mode==='held-ack'){submitted.go();await send.wait;}
  afterAck=true;await route.fulfill({response:res}).catch(()=>{});
 });
 await page.route(u=>u.pathname==='/api/nutrition/inventory',async route=>{
  if(!returned){await route.continue();return;}
  if(!afterAck){const res=await route.fetch();if(firstStock===-1){firstStock=stock((await res.json()).data);onReturn.go();if(mode==='old-read')await deliverOld.wait;}await route.fulfill({response:res}).catch(()=>{});return;}
  targeted++;
  if(mode==='read-retry'&&targeted===1){await route.fulfill({status:503,json:{ok:false,error:'Synthetic unavailable inventory read'}});return;}
  if(mode==='move-during-read'&&targeted===1){const res=await route.fetch();readingAgain.go();await deliverNew.wait;await route.fulfill({response:res}).catch(()=>{});return;}
  await route.continue();
 });
 try{
  await commit.click();await submitted.wait;returned=true;await page.goBack({waitUntil:'commit'});await expect(library).toBeVisible();await onReturn.wait;expect(firstStock).toBe(mode==='held-ack'?140:150);
  if(mode==='other-tab')await page.locator('#dashboard-tab-lab').click();
  if(mode==='other-day'){const prev=new Date(day+'T11:00:00Z');prev.setUTCDate(prev.getUTCDate()-1);const ds=prev.toISOString().slice(0,10);await date.fill(ds);await date.blur();await expect(page.locator('.nutrition-toolbar time')).toHaveAttribute('datetime',ds);}
  if(mode==='newer-edit'){await openDraft();await title.fill('Unrelated new draft');await openDrawer();}
  if(mode==='rejected')await receive(1); // invalidate native preview, no accepted preparation
  const ack=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/nutrition/prep/batches');send.go();const accepted=await ack;await accepted.finished();
  if(mode==='rejected'){expect([409,422]).toContain(accepted.status());}else expect(accepted.ok()).toBe(true);
  if(mode==='move-during-read'){await readingAgain.wait;await page.locator('#dashboard-tab-lab').click();await receive(5);
   await page.goBack({waitUntil:'commit'});await expect(library).toBeVisible();await expect(await openDrawer()).toContainText('145 g');deliverNew.go();await page.waitForTimeout(100);await expect(choice).toContainText('145 g');
  }else if(!['other-tab','other-day','rejected'].includes(mode)){
   if(mode==='read-retry'){const retry=page.getByRole('button',{name:/Ponovno u.ita.j? zalihe|Ponovno u.itaj zalihe/});await expect(retry).toBeVisible();await openDrawer();await expect(choice).not.toContainText('150 g');await expect(choice).not.toContainText(/(?:Raspolo.ivo) 0 g/);await page.keyboard.press('Escape');await retry.click();}
   if(mode==='newer-edit'){await expect(search).toHaveValue(foodName);await expect(choice).toContainText('140 g');await page.keyboard.press('Escape');await expect(title).toHaveValue('Unrelated new draft');}
   else{await expect(await openDrawer()).toContainText('140 g');}
   if(mode==='old-read'){deliverOld.go();await page.waitForTimeout(100);await expect(choice).toContainText('140 g');}
   expect(targeted).toBe(mode==='read-retry'?2:1);
  }else{await page.waitForTimeout(200);expect(targeted).toBe(0);
   if(mode==='other-tab')await expect(page.locator('#dashboard-tab-lab')).toHaveAttribute('aria-selected','true');
   if(mode==='other-day')expect(await date.inputValue()).not.toBe(day);
  }
  expect(writes).toBe(1);expect(stock(await get('/inventory'))).toBe(mode==='rejected'?151:mode==='move-during-read'?145:140);
  expect((await get('/prep/batches')).filter((v:any)=>JSON.parse(v.snapshot_json).name===recipeName)).toHaveLength(mode==='rejected'?0:1);
  expect((await get('/recipes')).filter((v:any)=>v.name===recipeName)).toHaveLength(1);
 }finally{send.go();deliverOld.go();deliverNew.go();}
});