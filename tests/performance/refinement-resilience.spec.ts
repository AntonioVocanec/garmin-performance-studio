import {test,expect} from '@playwright/test';
import {mockDashboardApi} from '../e2e/fixtures';
import fs from 'node:fs';

const version=process.env.BENCH_VERSION||'candidate';
for(let lane=0;lane<5;lane++){
 test('Garmin fault matrix '+lane,async({page})=>{
  test.setTimeout(240_000);
  await page.setViewportSize({width:lane%2?390:1440,height:900});
  await mockDashboardApi(page);
  let mode='500';
  await page.route('**/api/nutrition/energy?**',async r=>{
    const d=new URL(r.request().url()).searchParams.get('date');
    if(mode==='timeout')return;
    if(mode==='offline')return r.abort('internetdisconnected');
    if(mode==='503')return r.fulfill({status:503,json:{ok:false,error:'Unavailable'}});
    await new Promise(resolve=>setTimeout(resolve,Number(mode)));
    await r.fulfill({json:{ok:true,data:{date:d,status:'available',totalCalories:2100,workoutStatus:'available',workouts:[{name:'Probe '+d,activeCalories:0}]}}});
  });
  await page.goto('/#nutrition-overview');
  const input=page.locator('#date'),add=page.getByRole('button',{name:'Dodaj unos · Ručak'});
  await expect(add).toBeVisible();
  for(let n=0;n<4;n++){
    for(const [index,condition] of ['500','1000','3000','5000','10000','timeout','503','offline'].entries()){
      mode=condition;
      const day='2025-'+String(n+1).padStart(2,'0')+'-'+String(index+1).padStart(2,'0');
      const start=performance.now();
      await input.fill(day);
      await page.waitForFunction(()=>document.querySelector('.nutrition')?.getAttribute('aria-busy')==='false' && !!document.querySelector('[aria-label="Dodaj unos · Ručak"]')?.getClientRects().length);
      const ms=performance.now()-start;
      // The diary becomes usable independently of the 12 s daily energy request.
      // Keep that latency separate from the final, date-specific workout result.
      const region=page.getByRole('region',{name:'Kalorije po aktivnosti'});
      const available=!['timeout','503','offline'].includes(mode);
      if(available)await expect(region).toContainText('Probe '+day,{timeout:15000});
      else {
        await expect(region).toContainText(/Dohvat treninga nije uspio|Treninzi nisu dostupni/,{timeout:15000});
        await expect(region).not.toContainText('Probe ');
      }
      fs.appendFileSync('tmp/fault-'+version+'.jsonl',JSON.stringify({lane,n,condition,ms,available})+'\n');
    }
  }
 });
}
