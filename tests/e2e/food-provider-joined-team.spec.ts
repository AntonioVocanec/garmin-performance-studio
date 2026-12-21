import {test,expect} from '@playwright/test';import {spawn} from 'node:child_process';import {createInterface} from 'node:readline';
import {mockDashboardApi,openRecipeIngredientPicker} from './fixtures';
for(const path of ['diary','recipe'])test('real candidate browser and API: '+path,async({page,baseURL})=>{
 const origin=new URL(baseURL!).origin;const worker=spawn('py',['-3.14','-I','-B','team/browser_api.py'],{stdio:['pipe','pipe','inherit'],windowsHide:true,env:{...process.env,PYTHONIOENCODING:'UTF-8'}});
 let i=0;const pending=new Map<number,(reply:any)=>void>();const got:any[]=[];
 const lines=createInterface({input:worker.stdout});lines.on('line',s=>{const r=JSON.parse(s);pending.get(r.id)?.(r);pending.delete(r.id)});
 try{
 await page.context().route('**/*',r=>new URL(r.request().url()).origin===origin&&!new URL(r.request().url()).pathname.startsWith('/api/')&&r.request().method()==='GET'?r.continue():r.abort());
 await page.route('**/api/**',r=>r.fulfill({json:{ok:true,data:[]}}));await mockDashboardApi(page);
 await page.route('**/api/nutrition/profile',r=>r.fulfill({json:{ok:true,data:{version:1}}}));
 await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{date:'2026-12-20',status:'unavailable'}}}));
 await page.route('**/api/nutrition/diary?**',r=>r.fulfill({json:{ok:true,data:{date:'2026-12-20',complete:false,entries:[],nutrients:{kcal:'0',protein:'0',fat:'0',carbs:'0',fiber:'0'},targets:{calories:2000}}}}));
 await page.route(url=>/^\/api\/nutrition\/(food-search|food-imports\/matvaretabellen\/[\d.]+\/preview|foods|inventory|diary\/entries|recipes\/review-and-save)$/.test(url.pathname),async r=>{
  const id=++i,u=new URL(r.request().url()),body=r.request().postDataJSON();const result=new Promise<any>(resolve=>pending.set(id,resolve));
  worker.stdin.write(JSON.stringify({id,method:r.request().method(),path:u.pathname+u.search,key:r.request().headers()['idempotency-key'],body})+'\n');
  const reply=await result;got.push({p:u.pathname,method:r.request().method(),...reply});await r.fulfill({status:reply.status,json:reply.json});
 });
 await page.setViewportSize({width:390,height:844});await page.goto(path==='diary'?'/#nutrition-overview':'/#nutrition-recipes');
 let p;
 if(path==='diary'){await page.getByRole('button',{name:/Dodaj unos/}).first().click();p=page.getByRole('dialog',{name:'Dodaj obrok'})}
 else {await page.getByText('Novi recept',{exact:true}).click();await page.getByLabel('Naziv',{exact:true}).fill('Integrirani test');p=await openRecipeIngredientPicker(page)}
 await p.getByRole('searchbox').first().fill('jaje');await p.getByRole('button',{name:'Pregledaj Egg, raw',exact:true}).click();
 const edit=page.getByRole('dialog',{name:path==='diary'?'Pregled deklaracije':'Nova namirnica za recept'});
 await expect(edit.getByLabel(/Energija.*100 g/).first()).toHaveValue('149');
 await edit.getByRole('button',{name:'Spremi i odaberi',exact:true}).click();await expect(edit).toBeHidden();
 const food=got.find(x=>x.p.endsWith('/foods')&&x.method==='POST');
 expect(food.status).toBe(200);expect(food.json.data.nutritionData.matvaretabellen).toMatchObject({foodId:'02.001',release:'2026'});
 expect(food.json.data.nutritionData.usda??null).toBeNull();
 if(path==='diary'){
   await p.locator('input[inputmode=decimal]:visible').first().fill('75');
   await expect(p.getByRole('textbox',{name:/Koli.ina.*g/})).toHaveValue('75');
   const check=p.locator('input[type=checkbox]:checked');if(await check.count()===1)await check.first().uncheck();
   await p.getByRole('button',{name:'Potvrdi unos'}).click();await expect.poll(()=>got.find(x=>x.p.endsWith('/diary/entries'))?.status).toBe(200);
 }else{
   await p.getByRole('textbox',{name:/novog sastojka.* g/}).fill('75');await p.getByRole('button',{name:'Dodaj sastojak',exact:true}).click();
   await page.getByRole('button',{name:'Spremi recept',exact:true}).click();
   await expect.poll(()=>got.find(x=>x.p.endsWith('/recipes/review-and-save'))?.status).toBe(200);
   const saved=got.find(x=>x.p.endsWith('/recipes/review-and-save')).json.data;expect(saved.perPortion.kcal).toBe('111.75');
 }
 }finally{worker.stdin.end();lines.close()}
});

