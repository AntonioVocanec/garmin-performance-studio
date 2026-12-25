import {test,expect} from '@playwright/test';
// The POST must be held by the test until Back, including during initial worker activation.
test.use({serviceWorkers:'block'});
const gate=()=>{let go!:()=>void;const wait=new Promise<void>(r=>go=r);return {go,wait}};
type Lot={food_id:string,quantity:number|string};
for(const width of [390,1366])for(const mode of ['after-return','commit-before-return','older-read-last','retry','leave-during-read'] as const){
 test('detached recipe preparation reconciles the open physical catalog: '+width+' '+mode,async({page,request})=>{
  test.setTimeout(40000);
  await page.setViewportSize({width,height:820});
  const id=crypto.randomUUID(),title='Synthetic catalog '+id,recipeTitle='Synthetic batch '+id,base='/?synthetic-catalog='+id;
  const post=async(path:string,data:object)=>{const response=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});expect(response.ok()).toBe(true);return (await response.json()).data;};
  const get=async(path:string)=>{const response=await request.get('/api/nutrition'+path);expect(response.ok()).toBe(true);return (await response.json()).data;};
  const food=await post('/foods',{name:title,source:'Synthetic declaration',nutrients:{kcal:100}});
  await post('/inventory/receipts',{foodId:food.id,quantity:150,location:'pantry',receivedOn:'2020-01-01'});
  const recipe=await post('/recipes',{name:recipeTitle,portions:'1',ingredients:[{foodId:food.id,quantity:'10'}],steps:['Mix']});
  const quantity=(list:Lot[])=>list.filter(x=>x.food_id===food.id).reduce((a,v)=>a+Number(v.quantity),0);
  const filter=page.getByRole('searchbox',{name:'Pretra\u017ei katalog'}),rows=page.locator('.catalog-row');
  const sent=gate(),send=gate(),returnRead=gate(),releaseOld=gate(),freshHeld=gate(),releaseFresh=gate();
  let writes=0,after=false,returned=false,freshReads=0,beforeQty=-1;
  try{
   await page.route('**/api/nutrition/prep/batches',async r=>{
    if(r.request().method()!=='POST')return r.continue();writes++;
    if(mode!=='commit-before-return'){sent.go();await send.wait;}const res=await r.fetch();
    if(mode==='commit-before-return'){sent.go();await send.wait;}after=true;await r.fulfill({response:res}).catch(()=>{});
   });
   await page.route(u=>u.pathname==='/api/nutrition/inventory',async r=>{
    if(!returned)return r.continue();const isAfter=after;
    if(isAfter){freshReads++;if(mode==='retry'&&freshReads===1)return r.fulfill({status:503,json:{ok:false,error:'Synthetic transient read failure'}});}
    const res=await r.fetch();const q=quantity((await res.json()).data);
    if(isAfter){freshHeld.go();if(mode==='leave-during-read')await releaseFresh.wait;}
    else{beforeQty=q;returnRead.go();if(mode==='older-read-last')await releaseOld.wait;}
    await r.fulfill({response:res}).catch(()=>{});
   });
   await page.goto(base+'#nutrition-catalog');await expect(filter).toBeVisible();await filter.fill(title);await expect(rows).toHaveCount(1);await expect(rows).toContainText('150 g');
   await page.goto(base+'#nutrition-prep');await page.getByRole('combobox',{name:'Recept',exact:true}).selectOption(recipe.versionId);
   await page.getByLabel('Porcije',{exact:true}).fill('1');await page.getByRole('button',{name:'Provjeri pripremu',exact:true}).click();
   await page.getByRole('button',{name:/Potvrdi kuhanje/}).click();await sent.wait;returned=true;
   await page.goBack({waitUntil:'commit'});await expect(filter).toBeVisible();await returnRead.wait;
   expect(beforeQty).toBe(mode==='commit-before-return'?140:150);
   await filter.fill(title);if(mode!=='older-read-last')await expect(rows).toContainText(mode==='commit-before-return'?'140 g':'150 g');
   const ack=page.waitForResponse(q=>q.request().method()==='POST'&&new URL(q.url()).pathname==='/api/nutrition/prep/batches');send.go();expect((await ack).ok()).toBe(true);
   if(mode==='retry'){const unknown=page.getByRole('alert').filter({hasText:/Stanje zaliha nije dostupno/});await expect(unknown).toBeVisible();await expect(rows).not.toContainText('150 g');await unknown.getByRole('button').click();}
   await freshHeld.wait;
   if(mode==='leave-during-read'){await page.locator('#dashboard-tab-lab').click();await expect(page.locator('#dashboard-tab-lab')).toHaveAttribute('aria-selected','true');releaseFresh.go();await expect(filter).toHaveCount(0);await page.goBack({waitUntil:'commit'});await expect(filter).toBeVisible();await filter.fill(title);}
   if(mode==='older-read-last'){await expect(rows).toContainText('140 g');releaseOld.go();await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');}
   await expect(filter).toHaveValue(title);await expect(rows).toHaveCount(1);await expect(rows).toContainText('140 g');expect(quantity(await get('/inventory'))).toBe(140);
   expect((await get('/prep/batches')).filter((b:{snapshot_json:string})=>JSON.parse(b.snapshot_json).name===recipeTitle)).toHaveLength(1);expect(writes).toBe(1);
  }finally{send.go();releaseOld.go();releaseFresh.go();}
 });
}