import {expect,type Page} from '@playwright/test';
import {isolatedTest as test} from './isolated-api';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',viewport:{width:390,height:844}});
test('competing catalog editors plus first-save source displayed in real Chromium',async({context})=>{
 const a=await context.newPage(),b=await context.newPage();
 await mockDashboardApi(a);await mockDashboardApi(b);
 const writes:number[]=[];
 for(const page of [a,b])page.on('response',response=>{
   if(response.request().method()==='PATCH'&&new URL(response.url()).pathname.startsWith('/api/nutrition/foods/')){
     writes.push(response.status());
   }
 });
 await a.goto('/#nutrition-overview');
 await a.getByRole('button',{name:/Dodaj unos/}).first().click();
 const meal=a.getByRole('dialog',{name:'Dodaj obrok'});
 await meal.getByRole('searchbox').first().fill('jaje');
 await meal.getByRole('button',{name:'Pregledaj Egg, raw',exact:true}).click();
 const review=a.getByRole('dialog',{name:'Pregled deklaracije'});
 const energyInput=review.getByLabel(/Energija.*100 g/).first();
 await expect(energyInput).toHaveValue('149');
 await energyInput.fill('151');
 await review.getByRole('button',{name:'Spremi i odaberi',exact:true}).click();
 await expect(review).toBeHidden();
 await a.keyboard.press('Escape');
 async function prepare(page:Page){
 await page.goto('/#nutrition-catalog');
 const row=page.locator('.catalog-row').filter({hasText:'Egg, raw'});await row.getByRole('button',{name:/Detalji namirnice/}).click();
 await row.getByText('Podrijetlo vrijednosti').click();
 await expect(row.locator('.origins .line').filter({hasText:'Energija'})).toContainText(/Ru.ni unos/);
 await expect(row.locator('.origins .line').filter({hasText:'Proteini'})).toContainText('Matvaretabellen');
 await row.getByRole('button',{name:'Uredi deklaraciju'}).click();return page.getByRole('dialog',{name:'Uredi deklaraciju'});
 }
 const ea=await prepare(a),eb=await prepare(b);
 await ea.getByLabel(/Energija.*100 g/).first().fill('160');await ea.getByRole('button',{name:'Spremi novu verziju'}).click();await expect(ea).toBeHidden();
 await eb.getByLabel(/Energija.*100 g/).first().fill('167');await eb.getByRole('button',{name:'Spremi novu verziju'}).click();
 await expect.poll(()=>writes.length).toBe(2); expect(writes).toEqual([200,409]);await expect(eb).toBeVisible();
 await b.reload();const row=b.locator('.catalog-row').filter({hasText:'Egg, raw'});await row.getByRole('button',{name:/Detalji namirnice/}).click();await row.getByText('Podrijetlo vrijednosti').click();const energy=row.locator('.origins .line').filter({hasText:'Energija'});await expect(energy).toContainText('160');await expect(energy).toContainText(/Ru.ni unos/);
});
