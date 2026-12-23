import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test('ponovljena neuspjela provjera zalihe ne tvrdi da je stari izracun raspoloziv',async({page,request})=>{
 test.setTimeout(110000);const u=crypto.randomUUID().slice(0,8),name='Kontrola porcija '+u;
 const post=async(path:string,data:unknown)=>{const r=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});expect(r.ok(),await r.text()).toBe(true);return (await r.json()).data;};
 const f=await post('/foods',{name:'Provjerno brasno '+u,source:'Sinteticki unos',nutrients:{kcal:100}});
 await post('/recipes',{name,portions:3,ingredients:[{foodId:f.id,quantity:150}]});
 await mockDashboardApi(page);await page.goto('/#nutrition-recipes',{waitUntil:'domcontentloaded'});await expect(page.locator('.nutrition[aria-busy=false]')).toBeVisible({timeout:30000});
 const card=page.getByRole('article').filter({has:page.getByRole('heading',{name,exact:true})}),btn=card.getByRole('button',{name:'Prilagodi porcije'});
 await expect(btn).toBeVisible({timeout:30000});const day=await page.locator('#date').inputValue();
 const receipt=await post('/inventory/receipts',{foodId:f.id,quantity:100,location:'pantry',receivedOn:day});
 await btn.press('Enter');const panel=card.getByRole('region',{name:'Pregled porcija'}),check=panel.getByRole('checkbox',{name:'Provjeri moje zalihe'});
 await expect(panel.getByRole('heading',{name:'3 porcija'})).toBeVisible({timeout:20000});const qty=panel.getByRole('textbox');await qty.fill('2');await panel.getByRole('button',{name:/Izra.unaj koli.ine/}).press('Enter');await expect(panel.getByRole('heading',{name:'2 porcija'})).toBeVisible({timeout:20000});
 await check.focus();await check.press('Space');await expect(check).toBeChecked();const enough=panel.getByText(/dovoljno obaveznih sastojaka/);
 await expect(enough).toBeVisible({timeout:25000});await check.focus();await check.press('Space');await expect(check).not.toBeChecked();await expect(enough).toBeHidden();
 await post('/operations/'+receipt.operationId+'/reverse',{});
 let count=0;await page.route('**/api/nutrition/recipes/*/scale-preview',async route=>{
  count++;await route.fulfill({status:503,json:{detail:'Provjera zalihe nedostupna'}})
 },{times:1});
 await check.focus();await check.press('Space');await expect(check).toBeChecked();await expect(panel.getByRole('alert')).toBeVisible({timeout:18000});expect(count).toBe(1);await expect(qty).toHaveValue('2');await expect(check).toBeChecked();await expect(panel.getByRole('list',{name:/Sastojci za .eljeni broj porcija/})).toContainText('100 g');
 await expect(enough).toBeHidden({timeout:1800});
 await expect(panel.getByRole('heading',{name:'Prema stanju zaliha'})).toBeHidden();
 await panel.getByRole('button',{name:/Izra.unaj koli.ine/}).click();await expect(panel.getByRole('alert')).toBeHidden();
 await expect(panel.getByRole('list',{name:'Sastojci koji nedostaju'})).toContainText('100 g');
 await expect(enough).toBeHidden();await check.focus();await check.press('Space');await expect(check).not.toBeChecked();await expect(panel.getByRole('list',{name:/Sastojci za .eljeni broj porcija/})).toBeVisible();
});
