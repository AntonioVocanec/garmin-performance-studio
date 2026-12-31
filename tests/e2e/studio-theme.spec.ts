import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});

test('Oznaka produkcijskog izdanja ostaje iza svih pogleda u obje teme',async({page})=>{
  await mockDashboardApi(page);
  // Oznaka izdanja je već u HTML-u kad Studio slaže panele.
  await page.route(url=>url.pathname==='/',async route=>{
    const response=await route.fetch();
    const html=await response.text();
    const footer='<footer id="gps-production-version" class="note" style="margin-top:12px;color:var(--ps-muted,#b0c6d0);font-size:.75rem;overflow-wrap:anywhere">Učitano izdanje: <code>GPS-20261231-studio-p2-01</code></footer>';
    await route.fulfill({response,body:html.includes('id="gps-production-version"')?html:html.replace('</main>',footer+'</main>')});
  });
  await page.goto('/#overview-today');
  await expect(page.locator('#dashboard-view-overview')).toBeVisible();
  const marker=page.locator('main.shell > #gps-production-version');
  const theme=page.locator('#studio-theme');
  for (const [view,width] of [['overview',390],['performance',1440]] as const) {
    await page.setViewportSize({width,height:900});
    await page.locator('#dashboard-tab-'+view).click();
    const panel=page.locator('#dashboard-view-'+view);
    await expect(panel).toBeVisible();
    await expect(marker).toBeVisible();
    expect(await marker.locator('code').evaluate(el=>getComputedStyle(el).fontFamily)).toContain('DM Sans');
    await expect(page.locator('main.shell > #gps-production-version ~ .dashboard-view')).toHaveCount(0);
    const gap=await panel.evaluate(el=>document.querySelector('#gps-production-version')!.getBoundingClientRect().top-el.getBoundingClientRect().bottom);
    expect(gap).toBeGreaterThanOrEqual(-1);
    await theme.click();
  }
});

for(const width of [360,1366]){
 test('Svijetla i tamna tema ostaju odabrane nakon prelaska i obnove na '+width,async({page})=>{
  await page.setViewportSize({width,height:900});
  await mockDashboardApi(page,{expandedOverview:true});
  const errors:string[]=[];
  page.on('pageerror',err=>errors.push(err.name));
  await page.route(url=>/^https?:$/.test(url.protocol)&&url.hostname!=='127.0.0.1',r=>r.abort());
  await page.goto('/#overview-today');
  const toggle=page.getByRole('button',{name:'Svijetla tema',exact:true});
  const root=page.locator('html'),frame=page.locator('.app-frame');
  const theme=async(light:boolean)=>{
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-pressed',String(light));
    await expect(root).toHaveAttribute('data-studio-theme',light?'light':'dark');
    await expect(root).toHaveCSS('color-scheme',light?'light':'dark');
    await expect(page.locator('meta[name=theme-color]')).toHaveAttribute('content',light?'#f1f0ec':'#171716');
    await expect(page.locator('body')).toHaveCSS('background-color',light?'rgb(241, 240, 236)':'rgb(23, 23, 22)');
    await expect(frame).toHaveCSS('filter','none');
    await expect(frame).toHaveCSS('color-scheme',light?'light':'dark');
    await expect(toggle).toHaveCSS('border-radius','50%');
    await page.evaluate(()=>document.fonts.ready);
    expect(await page.evaluate(()=>[...document.fonts].filter(f=>f.family.includes('DM Sans')&&f.status==='loaded').length)).toBeGreaterThan(0);
    await expect(frame).toHaveCSS('background-color',light?'rgb(241, 240, 236)':'rgb(23, 23, 22)');
    const active=page.locator('.navigation-dock .dashboard-tab[aria-selected=true]');
    await expect(active).toHaveCSS('color',light?'rgb(34, 34, 31)':'rgb(247, 246, 241)');
    await expect(active).toHaveCSS('box-shadow',/inset.*-2px|-2px.*inset/);
    expect(await page.locator('#app-content').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  };
  await theme(false);
  const overview=frame.locator('.v1-card').first();
  await expect(overview).toHaveCSS('background-color','rgb(34, 34, 32)');
  await toggle.press('Enter');
  await theme(true);
  await expect(overview).toHaveCSS('background-color','rgb(255, 254, 250)');
  await expect(toggle).toBeFocused();
  await page.locator('#dashboard-tab-performance').click();
  await expect(page.locator('#dashboard-view-performance')).toBeVisible();
  await theme(true);
  const date=page.locator('#date'),summary=page.locator('#ps-summary');
  await expect(date).toHaveCSS('background-color','rgb(246, 245, 241)');
  await expect(summary).toHaveCSS('background-color','rgb(255, 254, 250)');
  await page.reload();
  await theme(true);
  await toggle.click();
  await theme(false);
  await expect(date).toHaveCSS('background-color','rgb(44, 44, 41)');
  await expect(summary).toHaveCSS('background-color','rgb(34, 34, 32)');
  await page.reload();
  await theme(false);
  expect(errors).toEqual([]);
 });
}

test('Usporedba zadržava svih pet različitih linija nakon promjene teme',async({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-10T12:00Z'));
  await mockDashboardApi(page);
  const runs=Array.from({length:5},(_,i)=>({
    id:String(721+i),name:'Jutarnje trčanje '+(i+1),type:'running',date:'2026-12-0'+(9-i),
    distanceMeters:5000,durationSeconds:1500,paceSecondsPerKm:300,avgHeartRate:120+10*i,
    trace:[0,1,2,3,4].map(t=>({elapsedSeconds:t*375,heartRate:118+10*i+t}))
  }));
  await page.route('**/api/analytics/activities?**',r=>r.fulfill({json:{ok:true,items:runs,total:runs.length,suggestions:[]}}));
  await page.route('**/api/analytics/running-comparison',r=>r.fulfill({json:{ok:true,runs,warnings:[],routeStatus:'Ruta nije provjerena'}}));
  await page.goto('/#running-comparison');
  const panel=page.locator('#running-comparison');
  for(const run of runs)await panel.locator('#compare-run-'+run.id).check();
  await panel.getByRole('button',{name:'Usporedi trčanja',exact:true}).click();
  const canvas=panel.locator('#running-comparison-chart canvas').first();
  await expect(canvas).toBeVisible();
  // Count solid pixels from the rendered lines. A legend sample alone is too short.
  const lines=()=>canvas.evaluate((node:HTMLCanvasElement)=>{
    const data=node.getContext('2d')!.getImageData(0,0,node.width,Math.floor(node.height*.73)).data;
    const css=getComputedStyle(document.documentElement);
    const colors=['blue','violet','rose','bluegrey','yellow'].map(t=>parseInt(css.getPropertyValue('--ui-'+t).trim().slice(1),16));
    const counts=new Map(colors.map(value=>[value,0]));
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]<230)continue;
      const key=(data[i]<<16)|(data[i+1]<<8)|data[i+2];
      if(counts.has(key))counts.set(key,counts.get(key)!+1);
    }
    return [...counts.values()].filter(n=>n>45).length;
  });
  const theme=page.getByRole('button',{name:'Svijetla tema',exact:true});
  for(const light of [false,true,false]){
    if((await theme.getAttribute('aria-pressed'))!==String(light))await theme.click();
    await expect(theme).toHaveAttribute('aria-pressed',String(light));
    await expect.poll(lines).toBe(5);
    await expect(panel.locator('input[id^=compare-run-]:checked')).toHaveCount(5);
  }
});

test('Odabrani alat i fokus ostaju iznad donje trake nakon promjene visine', async({page})=>{
  await mockDashboardApi(page);
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/#pulse-ox-acclimation');
  for(const [id,height] of [['pulse-ox-acclimation',900],['training-trends',720],['health-status',768],['ecg-exams',645]] as const){
    await page.setViewportSize({width:1440,height});
    await page.evaluate(id=>location.hash=id,id);
    const link=page.locator('#ps-rail [data-ps-dest="'+id+'"][aria-current]');
    await expect(link).toBeVisible();
    const fits=()=>link.evaluate(el=>{
      const rect=el.getBoundingClientRect(),dock=document.querySelector('.navigation-dock')!.getBoundingClientRect();
      return rect.top>=3&&rect.bottom<=dock.top-3;
    });
    await expect.poll(fits).toBe(true);
    await link.focus();
    await expect(link).toBeFocused();
    await expect.poll(fits).toBe(true);
  }
});
