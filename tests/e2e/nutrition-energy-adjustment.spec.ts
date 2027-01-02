import {expect, test} from '@playwright/test';
import {isolatedTest} from './isolated-api';
import {mockDashboardApi} from './fixtures';
import {energySummary} from '../../frontend/src/lib/energyBalance';
import type {Diary, Energy} from '../../frontend/src/lib/nutritionApi';

test('prilagođeni cilj i održavanje imaju neovisne razlike na obje strane cilja',()=>{
  const date='2026-03-20';
  const energy={date,activeCalories:730,restingCalories:1100,provisional:true,status:'available'} as Energy;
  for(const [adjustment,kcal,goal,gap,baseGap] of [
    [-300,998,2517,1519,1819],[300,998,3117,2119,1819],[-300,2517,2517,0,300],
    [-300,2700,2517,-183,117],[-300,2817,2517,-300,0],[300,3000,3117,117,-183],
    [300,3117,3117,0,-300],[300,3300,3117,-183,-483],[-300,0,2517,2517,2817],
  ]){
    const nutrients={kcal:String(kcal),protein:'35',carbs:'72',fat:'31',fiber:'4'};
    const data={date,nutrients,comparableNutrients:nutrients,complete:false,entries:[],
      calorieGoalProvisional:true,goalParts:{restingCalories:2087,activeCalories:730,daysUsed:1},
      targets:{calories:String(goal),calorieGoalMode:'garmin',calorieAdjustment:String(adjustment),maintenanceCalories:'2817'}} as Diary;
    const summary=energySummary(data,energy,'target');
    expect(summary.goalBasis).toEqual({rest:2087,active:730,total:2817});
    expect(energySummary({...data,goalParts:{restingCalories:1100,activeCalories:730,daysUsed:1}},energy,'target').goalBasis).toBeNull();
    expect(energySummary({...data,goalParts:undefined},energy,'target').goalBasis).toBeNull();
    const atRest={...data,targets:{...data.targets,maintenanceCalories:'2087',calories:String(2087+adjustment)},
      goalParts:{restingCalories:2087,activeCalories:0,daysUsed:1}};
    expect(energySummary(atRest,null,'target').goalBasis).toEqual({rest:2087,active:0,total:2087});
    expect(summary.rings[1].value).toBe(goal);
    expect(summary.rings[1].slices.map(s=>s.kcal)).toEqual([Math.min(2817,goal),300]);
    expect(summary.rings[2].value).toBe(Math.abs(gap));
    expect(summary.rings[2].title).toBe(gap>0?'Do cilja':gap<0?'Iznad cilja':'Na cilju');
    expect(summary.maintenance).toEqual({value:Math.abs(baseGap),
      label:baseGap>0?'Do održavanja':baseGap<0?'Iznad održavanja':'Na održavanju'});
    expect(summary.percent).toBeCloseTo(kcal/goal*100);
    expect(energySummary(data,energy,'balance').rings[2].value).toBe(kcal-1830);
    data.nutrients.kcal=null;
    const missing=energySummary(data,energy,'target');
    expect(missing.maintenance?.value).toBeNull();
    expect(missing.rings[2].value).toBeNull();
  }
});

isolatedTest.use({serviceWorkers:'block'});
for(const width of [320,390,1280]){
  isolatedTest('prilagodba u profilu, spremanje i oba iznosa na '+width+' px',async({page,request},info)=>{
    await page.setViewportSize({width,height:900});
    await mockDashboardApi(page);
    await page.addInitScript(()=>localStorage.setItem('gps-studio-theme',sessionStorage.getItem('test-theme')??'dark'));
    const errors:string[]=[];
    page.on('pageerror',err=>errors.push(err.name));
    let active=730,reads=0,intake='998';
    await page.route('**/api/nutrition/profile/calorie-goal?**',r=>{
      reads++;
      return r.fulfill({json:{ok:true,data:{date:new URL(r.request().url()).searchParams.get('date'),
        status:'available',daysUsed:1,restingCalories:2087,activeCalories:active,targetCalories:2087+active,provisional:true}}});
    });
    await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{
      date:new URL(r.request().url()).searchParams.get('date'),status:'available',history:[],
      provisional:true,restingCalories:1100,activeCalories:active,localEstimate:2087+active}}}));
    // Only the measurements and example food are synthetic. Read the actual saved period from the test API.
    await page.route('**/api/nutrition/diary?**',async r=>{
      const response=await r.fetch(),payload=await response.json(),data=payload.data;
      if(data.targets.calorieGoalMode==='garmin'){
        const base=2087+active;
        data.targets.calories=String(base+Number(data.targets.calorieAdjustment??0));
        data.targets.maintenanceCalories=String(base);
        data.goalParts={restingCalories:2087,activeCalories:active,daysUsed:1};
        data.calorieGoalProvisional=true;
      }
      data.nutrients={...data.nutrients,kcal:intake,protein:'38',carbs:'132',fat:'35'};
      data.comparableNutrients=data.nutrients;
      return r.fulfill({json:payload});
    });
    await page.goto('/#nutrition-overview');
    const card=page.getByRole('article',{name:'Energija'});
    const dialog=page.locator('dialog.nutrition-profile');
    const open=()=>page.getByRole('button',{name:'Profil i ciljevi prehrane',exact:true}).click();
    const slider=dialog.getByRole('slider',{name:'Prilagodba cilja'});
    const save=async()=>{
      const reply=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/nutrition/profile'));
      await dialog.getByRole('button',{name:'Spremi profil'}).click();
      expect((await (await reply).json()).ok).toBe(true);
      await expect(dialog).not.toHaveAttribute('open','');
    };
    const check=async(goal:string,remaining:string,maintenance:string,title='Do cilja',label='Do održavanja')=>{
      const third=card.locator('.donut').nth(2);
      await expect(card.locator('.ring .reading strong')).toHaveText([Number(intake).toLocaleString('hr-HR'),goal,remaining]);
      const basis=card.locator('dl[aria-label="Osnova dnevnog cilja"]');
      await expect(basis.locator('dt')).toHaveText(['Mirovanje','Aktivno','Održavanje']);
      await expect(basis.locator('dd')).toHaveText(['2.087 kcal',active+' kcal',(2087+active).toLocaleString('hr-HR')+' kcal']);
      await expect(card.locator('.energy-center')).toContainText('prethodnog dana');
      expect(await basis.evaluate(node=>Array.from(node.querySelectorAll('dt,dd')).every(el=>el.scrollWidth<=el.clientWidth+1))).toBe(true);
      await expect(card.locator('.ring .title').last()).toHaveText(title);
      await expect(card.locator('.maintenance')).toHaveCount(1);
      await expect(third.locator('.maintenance span')).toHaveText(label);
      await expect(third.locator('.maintenance b')).toHaveText(maintenance+' kcal');
      await expect(third).toHaveAccessibleName(title+' · '+remaining+' kcal · '+label+' '+maintenance+' kcal · detalji');
      await page.evaluate(()=>document.fonts.ready);
      // The visible ink should fit inside the inner edge of the SVG stroke, including all four corners.
      const bounds=await third.evaluate(node=>{
        const ring=node.querySelector('svg')!.getBoundingClientRect();
        const cx=ring.x+ring.width/2,cy=ring.y+ring.height/2;
        const boxes=Array.from(node.querySelectorAll('strong,small,.maintenance span,.maintenance b'),el=>el.getBoundingClientRect());
        const edge=Math.max(...boxes.map(b=>Math.hypot(Math.max(cx-b.left,b.right-cx),Math.max(cy-b.top,b.bottom-cy))));
        return {inset:.395*ring.width-edge,ordered:boxes.every((b,i)=>!i||b.top>=boxes[i-1].bottom-.1)};
      });
      expect(bounds.ordered).toBe(true);
      expect(bounds.inset).toBeGreaterThan(-1);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    };
    await open();
    await expect(slider).toHaveCount(0);
    await dialog.getByRole('switch',{name:'Postavi automatski iz Garmina'}).click();
    await expect(slider).toHaveValue('0');
    await expect(dialog.locator('.calorie-goal-values dd').last()).toHaveText('2.817 kcal');
    const before=reads;
    await slider.fill('-290');await slider.press('ArrowLeft');
    await dialog.getByRole('button',{name:'Smanji cilj za 10 kcal'}).click();
    await expect(slider).toHaveValue('-310');
    await dialog.getByRole('button',{name:'Povećaj cilj za 10 kcal'}).click();
    await expect(slider).toHaveAttribute('aria-valuetext','Deficit 300 kcal');
    await expect(dialog.locator('.calorie-goal-values dd').last()).toHaveText('2.517 kcal');
    await dialog.getByLabel('Raspodjela makronutrijenata').selectOption('shares');
    await expect(dialog.getByText('346 g',{exact:true})).toBeVisible();
    await dialog.getByLabel('Raspodjela makronutrijenata').selectOption('grams');
    await slider.evaluate(el=>el.scrollIntoView({block:'center'}));
    await slider.blur();
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await expect.poll(()=>dialog.evaluate(el=>Math.abs(el.querySelector('header')!.getBoundingClientRect().top-el.getBoundingClientRect().top))).toBeLessThan(3);
    await dialog.screenshot({path:info.outputPath('slider-'+width+'.png')});
    expect(reads).toBe(before);
    await save();
    await check('2.517','1.519','1.819');
    await expect(card.locator('.result')).toContainText('40 % cilja');
    await card.locator('.energy-center').screenshot({path:info.outputPath('rings-'+width+'.png')});
    await card.getByRole('button',{name:/Do cilja · 1\.519/}).press('Enter');
    await expect(page.getByRole('dialog',{name:'Detalji energije'})).toContainText('2.817 kcal − 300 kcal = 2.517 kcal');
    await page.keyboard.press('Escape');
    await page.evaluate(()=>sessionStorage.setItem('test-theme','light'));
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-studio-theme','light');
    await check('2.517','1.519','1.819');
    await open();
    await expect(slider).toHaveValue('-300');
    await slider.fill('300');
    await expect(slider).toHaveAttribute('aria-valuetext','Suficit 300 kcal');
    await expect(dialog.locator('.calorie-goal-values dd').last()).toHaveText('3.117 kcal');
    await slider.evaluate(el=>el.scrollIntoView({block:'center'}));
    await slider.blur();
    await dialog.screenshot({path:info.outputPath('slider-light-'+width+'.png')});
    await save();
    await check('3.117','2.119','1.819');
    await card.locator('.energy-center').screenshot({path:info.outputPath('surplus-'+width+'.png')});
    expect((await (await request.get('/api/nutrition/profile')).json()).data.calorieAdjustment).toBe(300);
    active=830;
    await page.reload();
    await check('3.217','2.219','1.919');
    intake='2917';
    await page.reload();
    await check('3.217','300','0','Do cilja','Na održavanju');
    intake='3350';
    await page.reload();
    await check('3.217','133','433','Iznad cilja','Iznad održavanja');
    await card.locator('.energy-center').screenshot({path:info.outputPath('above-'+width+'.png')});
    intake='13930';
    await page.reload();
    await check('3.217','10.713','11.013','Iznad cilja','Iznad održavanja');
    intake='998';
    await page.reload();
    await check('3.217','2.219','1.919');
    await open();
    await dialog.getByRole('button',{name:'Vrati na održavanje'}).click();
    await expect(slider).toHaveValue('0');
    await expect(dialog.locator('.calorie-goal-values dd').last()).toHaveText('2.917 kcal');
    await save();
    await expect(card.locator('.ring .reading strong')).toHaveText(['998','2.917','−1.919']);
    await expect(card.locator('dl[aria-label="Osnova dnevnog cilja"] dd')).toHaveText(['2.087 kcal','830 kcal','2.917 kcal']);
    await expect(card.locator('.maintenance')).toHaveCount(0);
    // A saved future preference belongs only to that and subsequent days.
    const profile=(await (await request.get('/api/nutrition/profile')).json()).data;
    const tomorrow=new Date(profile.effectiveDate+'T12:00:00Z');
    tomorrow.setUTCDate(tomorrow.getUTCDate()+1);
    const future=await request.put('/api/nutrition/profile',{data:{expectedVersion:profile.version,
      effectiveDate:tomorrow.toISOString().slice(0,10),calorieGoalMode:'garmin',calorieAdjustment:500}});
    expect(future.ok()).toBe(true);
    await page.reload();
    await open();
    await expect(slider).toHaveValue('0');
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
  });
}
