import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {resolve,sep} from 'node:path';
test('competing catalog editors plus first-save source displayed in real Chromium',async({browser,baseURL})=>{
 const w=spawn('py',['-3.14','-I','-B','review/round2_browser_worker.py'],{windowsHide:true,stdio:['pipe','pipe','inherit'],env:{...process.env,PYTHONIOENCODING:'UTF-8'}});
 const lines=createInterface({input:w.stdout}),pending=new Map<number,(r:any)=>void>();let i=0;
 lines.on('line',line=>{const r=JSON.parse(line);pending.get(r.i)?.(r);pending.delete(r.i)});
 const ctx=await browser.newContext({serviceWorkers:'block',baseURL,viewport:{width:390,height:844}});
 const origin=new URL(baseURL!).origin,dist=resolve('dist')+sep;const writes:any[]=[];
 try{
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:true,data:[]}});const path=resolve(dist,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));if(!path.startsWith(dist)||r.request().method()!=='GET')return r.abort();return r.fulfill({path})});
 const a=await ctx.newPage(),b=await ctx.newPage();
 async function prepare(page:any){
 await mockDashboardApi(page);
 await page.route(/\/api\/nutrition\/foods(?:[/?]|$)/,async (r:any)=>{const u=new URL(r.request().url());const id=++i;const result=new Promise<any>(f=>pending.set(id,f));w.stdin.write(JSON.stringify({i:id,p:u.pathname+u.search,m:r.request().method(),body:r.request().postDataJSON()})+'\n');const reply=await result;if(r.request().method()==='PATCH')writes.push(reply);await r.fulfill({status:reply.status,json:reply.json})});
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
 await expect.poll(()=>writes.length).toBe(2); expect(writes.map(r=>r.status)).toEqual([200,409]);await expect(eb).toBeVisible();
 await b.reload();const row=b.locator('.catalog-row').filter({hasText:'Egg, raw'});await row.getByRole('button',{name:/Detalji namirnice/}).click();await row.getByText('Podrijetlo vrijednosti').click();const energy=row.locator('.origins .line').filter({hasText:'Energija'});await expect(energy).toContainText('160');await expect(energy).toContainText(/Ru.ni unos/);
 }finally{w.stdin.end();lines.close();await ctx.close()}
});

