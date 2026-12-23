import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test('a late successful scheduled prep keeps the next edited recipe, portion and date draft',async({page,request})=>{
 const send=async(path:string,data:object)=>{const r=await request.post('/api/nutrition/'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});expect(r.ok(),await r.text()).toBe(true);return (await r.json()).data;};
 const stamp=crypto.randomUUID().slice(-9);const food=await send('foods',{name:'R54 '+stamp,source:'Synthetic',nutrients:{kcal:340}});const rec:{id:string,versionId:string}[]=[];
 for(const a of ['A','B'])rec.push(await send('recipes',{name:a+' '+stamp,portions:a==='A'?1:3,ingredients:[{foodId:food.id,quantity:'100'}],steps:['Mix']}));
 const day=(n:number)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zagreb'}).format(new Date(Date.now()+n*86400000));
 await mockDashboardApi(page);await page.goto('/#nutrition-prep',{waitUntil:'domcontentloaded'});await expect(page.locator('.nutrition[aria-busy=false]')).toBeVisible({timeout:30000});
 const sel=page.getByRole('combobox',{name:'Recept za zakazivanje'}),qty=page.getByRole('textbox',{name:'Porcije za zakazivanje'}),date=page.getByLabel('Planirani datum pripreme'),submit=page.getByRole('button',{name:'Zakaži pripremu'});
 await sel.selectOption(rec[0].versionId);await qty.fill('2');await date.fill(day(2));
 let open!:(v?:unknown)=>void,record!:()=>void;const gate=new Promise(r=>open=r),committed=new Promise<void>(r=>record=r);let writes=0;
 await page.route('**/api/nutrition/prep/schedule',async route=>{if(route.request().method()!=='POST')return route.continue();writes++;if(writes!==1)return route.continue();const response=await route.fetch();record();await gate;await route.fulfill({response});});
 await submit.click();try{await committed;await sel.selectOption(rec[1].versionId);await qty.fill('4,5');await date.fill(day(5));}finally{open();}
 const a=page.locator('.nutrition-row').filter({hasText:'A '+stamp});await expect(a).toBeVisible();await expect(submit).toBeEnabled();
 // The completed write must refresh the list, but may not erase the next draft.
 expect.soft(await sel.inputValue()).toBe(rec[1].versionId);expect.soft(await qty.inputValue()).toBe('4,5');expect(await date.inputValue()).toBe(day(5));
 const rows=async()=>(await(await request.get('/api/nutrition/prep/schedule')).json()).data.filter((x:any)=>x.name.includes(stamp));
 let list=await rows();expect(list).toHaveLength(1);expect(list[0]).toMatchObject({name:'A '+stamp,planned_date:day(2),portions:2000});
 if(await sel.inputValue()!==rec[1].versionId)return;
 await submit.click();await expect(page.locator('.nutrition-row').filter({hasText:'B '+stamp})).toBeVisible();
 list=await rows();expect(list).toHaveLength(2);expect(list.find((x:any)=>x.name==='B '+stamp)).toMatchObject({planned_date:day(5),portions:4500});expect(writes).toBe(2);await expect(sel).toHaveValue('');await expect(qty).toHaveValue('1');
});
