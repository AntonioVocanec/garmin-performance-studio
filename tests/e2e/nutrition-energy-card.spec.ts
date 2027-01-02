import {expect,test} from '@playwright/test';
import {isolatedTest} from './isolated-api';
import {mockDashboardApi} from './fixtures';

// These routes own the day mock, including its PUT. A controlling worker
// would bypass interception and save into the integration server instead.
test.use({serviceWorkers:'block'});

for (const [width,kcal,target,remaining,caption] of [
  [390,'558','2062','−1.504','Ispod prehrambenog cilja'],
  [836,'3877','2062','+1.815','Iznad prehrambenog cilja'],
  [1024,'2062','2062','0','Cilj ostvaren'],
  [1440,'5145','4045','+1.100','Iznad prehrambenog cilja'],
  [320,null,null,'—','Nema usporedbe'],
] as const) {
  test('daily energy budget at '+width+' px',async({page},info)=>{
    await mockDashboardApi(page);
    await page.setViewportSize({width,height:900});
    let complete=false;
    await page.route('**/api/nutrition/diary?**',route=>{
      const nutrients={kcal,protein:'60',carbs:'72',fiber:'4',fat:'18'};
      return route.fulfill({json:{ok:true,data:{date:new URL(route.request().url()).searchParams.get('date'),
        entries:[],targets:{calories:target,protein:'83',carbs:'330',fat:'60'},nutrients,
        comparableNutrients:{...nutrients,carbs:'70'},complete}}});
    });
    await page.route('**/api/nutrition/diary/days/*',route=>{
      complete=route.request().postDataJSON().complete;
      return route.fulfill({json:{ok:true,data:{}}});
    });
    await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{
      date:width===320?'1999-01-01':new URL(route.request().url()).searchParams.get('date'),
      status:'available',activeCalories:width===1440?0:701,restingCalories:width===836?null:1055,provisional:true,
      workoutStatus:width===1440?'available':'partial',workouts:width===1440?[]:[
        {name:'Road Cycling',type:'road_biking',activeCalories:null,calories:258},
        {name:'Jutarnje trčanje',type:'running',activeCalories:0,calories:220},
        {name:null,type:'running',activeCalories:403,calories:440},
        {name:null,type:'indoor_cycling',activeCalories:null,calories:280},
        {name:'Dugačak naziv aktivnosti u kabini nakon završetka treninga',type:'other',isSauna:true,activeCalories:0,calories:null},
        {name:null,type:'indoor_cardio',activeCalories:null,calories:null},
      ]}}}));
    await page.goto('/#nutrition-overview');
    const card=page.getByRole('article',{name:'Energija'});
    await expect(card.locator('.donut strong').last()).toHaveText(remaining);
    const layout=await card.evaluate(node=>{
      const container=node.closest('.nutrition-nutrient-card')!;
      const energy=container.getBoundingClientRect();
      const tabs=container.querySelector('[role=tablist]')!.getBoundingClientRect();
      const diary=document.getElementById('nutrition-diary')!.getBoundingClientRect();
      return {verticalGap:diary.top-energy.bottom,horizontalOffset:diary.left-energy.left,
        tabCenterOffset:(tabs.left+tabs.width/2)-(energy.left+energy.width/2)};
    });
    expect(layout.verticalGap).toBeGreaterThanOrEqual(0);
    expect(Math.abs(layout.horizontalOffset)).toBeLessThan(2);
    expect(Math.abs(layout.tabCenterOffset)).toBeLessThan(2);
    const rings=card.locator('.donut');
    await expect(rings).toHaveCount(3);
    await expect(card.locator('.result')).toContainText(caption);
    const boxes=await rings.evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect()));
    expect(boxes[1].left).toBeGreaterThan(boxes[0].right);
    expect(boxes[2].left).toBeGreaterThan(boxes[1].right);
    if(target!==null){
      await expect(card.locator('.result')).toContainText(Math.round(Number(kcal)/Number(target)*100)+' % cilja');
      await expect(card.locator('.context')).toContainText('Aktivno · '+(width===1440?0:701)+' kcal');
    }
    const workouts=card.getByRole('region',{name:'Kalorije po aktivnosti'});
    await expect(card.locator('dl[aria-label="Osnova dnevnog cilja"]')).toHaveCount(0);
    if(width===320||width===836)await expect(card.locator('.context')).not.toContainText('Mirovanje ·');
    else await expect(card.locator('.context')).toContainText('Mirovanje · 1.055 kcal');
    if(width===320){
      await expect(workouts).toContainText('Treninzi nisu dostupni.');
    }else if(width===1440){
      await expect(workouts).toContainText('Nema zabilježenih treninga.');
    }else{
      await expect(workouts).not.toContainText('Ukupno za trening');
      await expect(workouts).not.toContainText('kretanje izvan treninga');
      await expect(workouts.getByRole('listitem')).toHaveText([
        /^\s*Road Cycling\s*258 kcal\s*$/, /^\s*Jutarnje trčanje\s*0 aktivnih kcal\s*$/,
        /Trčanje.*403 aktivnih kcal/, /Sobni bicikl.*280 kcal/, /Dugačak.*0 aktivnih kcal/, /Indoor cardio.*Kalorije nisu dostupne/,
      ]);
      expect(await workouts.locator('svg').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('data-activity-icon')))).toEqual(['cycling','running','running','cycling','sauna','activity']);
      await expect(workouts.getByRole('img',{name:'Cestovni biciklizam'})).toBeVisible();
      const row=workouts.getByRole('listitem').nth(4);
      expect(await row.evaluate(el=>el.scrollWidth<=el.clientWidth && el.querySelector('strong')!.getBoundingClientRect().right<=el.getBoundingClientRect().right+1)).toBe(true);
      await workouts.screenshot({path:info.outputPath('aktivnosti.png')});
      await expect(workouts).toContainText('Popis treninga može biti nepotpun.');
    }
    await expect(card.getByText('70 / 330 g')).toBeVisible();
    await expect(card.getByText('4 g',{exact:true})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await card.screenshot({path:info.outputPath('energija.png')});
    if(width===1440)await page.screenshot({path:info.outputPath('moj-dan-desktop.png')});
    const toggle=card.getByRole('switch',{name:/^Dnevnik je (otvoren|potpun)$/});
    await toggle.press('Space');
    await expect(toggle).toBeChecked();
    await expect.poll(()=>complete).toBe(true);
    const actions=card.getByRole('group',{name:'Postavke i osvježavanje prehrane'});
    const settings=actions.getByRole('button',{name:'Profil i ciljevi prehrane',exact:true});
    const refresh=actions.getByRole('button',{name:'Osvježi prehranu',exact:true});
    await expect(page.getByRole('button',{name:/Uredi ciljeve prehrane|Profil i ciljevi prehrane/})).toHaveCount(1);
    await expect(page.getByRole('button',{name:'Osvježi prehranu',exact:true})).toHaveCount(1);
    await expect(refresh).toBeVisible();
    await expect(refresh.locator('svg[aria-hidden=true]')).toBeVisible();
    await expect(refresh).toHaveAccessibleName('Osvježi prehranu');
    if(width===390){
      await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
      await expect(settings).toBeHidden();
      await expect(refresh).toBeHidden();
      await page.getByRole('tab',{name:'Energija',exact:true}).click();
      const request=page.waitForRequest(request=>request.url().includes('/api/nutrition/energy?'));
      await refresh.click();
      await request;
    }
    await settings.click();
    const modal=page.getByRole('dialog',{name:'Profil i ciljevi prehrane'});
    await expect(modal.getByRole('heading',{name:'Profil i ciljevi prehrane'})).toBeFocused();
    expect(await modal.evaluate(element=>element.matches(':modal')&&element.scrollWidth<=element.clientWidth+1)).toBe(true);
    const calories=modal.getByLabel('Energija · kcal',{exact:true});
    const savedCalories=await calories.inputValue();
    await calories.fill('2900');
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();
    await expect(settings).toBeFocused();
    await settings.click();
    await expect(calories).toHaveValue(savedCalories);
  });
}

isolatedTest('completed diary shows its streak, week and both averages with historical goals', async({page,request,browserName},info)=>{
  const [monday,tuesday,wednesday]=browserName==='firefox'
    ? ['2025-02-10','2025-02-11','2025-02-12']
    : ['2024-01-15','2024-01-16','2024-01-17'];
  const api=async(method:string,path:string,data?:object)=>{
    const response=await request.fetch('/api/nutrition'+path,{method,data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const earlier=browserName==='firefox'?'2025-02-02':'2024-01-07';
  for(const [effectiveDate,calories] of [[earlier,1000],[wednesday,1800]] as const){
    const profile=await api('GET','/profile');
    await api('PUT','/profile',{effectiveDate,calories,expectedVersion:profile.version});
  }
  const known=await api('POST','/foods',{name:'Probne kalorije '+crypto.randomUUID(),source:'Test',nutrients:{kcal:100}});
  const unknown=await api('POST','/foods',{name:'Bez energetskog podatka '+crypto.randomUUID(),source:'Test'});
  for(const [date,sourceId,quantity] of [[earlier,known.id,'229'],[monday,known.id,'1500'],[tuesday,unknown.id,'100'],[wednesday,known.id,'1906']]){
    await api('POST','/diary/entries',{date,meal:'lunch',kind:'food',sourceId,quantity,consumeInventory:false});
    if(date!==wednesday)await api('PUT','/diary/days/'+date,{complete:true});
  }
  await mockDashboardApi(page);
  await page.setViewportSize({width:320,height:680});
  await page.goto('/#nutrition-overview');
  await page.locator('#date').fill(wednesday);
  await page.locator('#date').dispatchEvent('change');
  await expect(page.locator('.nutrition-toolbar time')).toHaveAttribute('datetime',wednesday);
  const toggle=page.getByRole('switch',{name:/^Dnevnik je (otvoren|potpun)$/});
  const calendarStatus=page.locator('.nutrition-toolbar').getByText(/Dnevnik nije zaključen|Potvrđen dan/);
  await expect(toggle).not.toBeChecked();
  await expect(page.locator('.donut').first()).toContainText('1.906');
  await toggle.evaluate(element=>element.scrollIntoView({block:'center',behavior:'instant'}));
  await expect(calendarStatus).toHaveCount(0);
  await toggle.click();
  const summary=page.getByRole('dialog',{name:'Dnevnik je potpun'});
  await expect(summary.locator('.streak')).toHaveText('3 dana zaredom');
  await expect(summary.getByRole('listitem',{name:'Pon, potvrđen'})).toBeVisible();
  await expect(summary.getByRole('listitem',{name:'Sri, potvrđen'})).toHaveAttribute('aria-current','date');
  await expect(summary.getByRole('listitem',{name:'Čet, nakon odabranog datuma'})).toBeVisible();
  await expect(summary.locator('.period')).toHaveCount(2);
  for (const [i, length] of [7, 28].entries()) {
    const row=summary.locator('.period').nth(i);
    await expect(row).toContainText('Zadnjih '+length+' dana');
    await expect(row).toContainText(i===0?'303 kcal iznad cilja dnevno':'55 kcal ispod cilja dnevno');
    await expect(row).toContainText((i===0?2:3)+' od '+length+' dana');
  }
  await page.screenshot({path:info.outputPath('completion.png')});
  await summary.getByRole('button',{name:'Gotovo'}).click();
  await expect(toggle).toBeChecked();
  await expect(calendarStatus).toHaveCount(0);
  await expect(page.getByText('Dan je potvrđen.',{exact:true})).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(summary).toBeHidden();
  await expect(page.getByText('Dnevnik je ponovno otvoren.',{exact:true})).toHaveCount(0);
});

test('compact diary summaries keep exact progress and put source coverage in details',async({page})=>{
  await mockDashboardApi(page);
  const nutrients={kcal:'800',protein:'73.7',carbs:'260.5028',fat:'44.8',fiber:null};
  const fiberInfo={knownSum:'0',covered:1,total:2,estimated:false,partial:true};
  const entries=['0',null].map((fiber,i)=>({
    id:'sample'+i,meal:'snack',name:'Test '+i,quantity:'100',unit:'g',
    nutrients:{kcal:'120',protein:'2.5',carbs:'9',fiber,fat:'1.2'},
  }));
  entries.push({id:'extra',meal:'lunch',name:'Test',quantity:'100',unit:'g',
    nutrients:{kcal:'560',protein:'68.7',carbs:'242.5028',fiber:'0',fat:'42.4'}});
  await page.route('**/api/nutrition/diary?**',route=>route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'),complete:false,entries,nutrients,
    targets:{carbs:327.8,protein:100,fat:50,fiber:30},comparableNutrients:{...nutrients,carbs:null},
    fiberInfo:{...fiberInfo,covered:2,total:3},mealFiber:{snack:fiberInfo},
  }}}));
  await page.goto('/#nutrition-overview');
  const macros=page.locator('.nutrition-day-summary .macros');
  const meal=page.getByRole('region',{name:'Međuobrok',exact:true}).locator('.macros');
  await expect(macros.locator('strong')).toHaveText(['74 / 100 g','260 / 328 g','45 / 50 g','0 / 30 g']);
  await expect(macros.locator('.carbs progress')).toHaveAttribute('value','260.5028');
  await expect(macros).not.toContainText(/Okvirno|prema zapisima|Najmanje|djelomično|Potpuno/);
  await expect(meal.locator('span')).toHaveText(['5 g proteina','18 g ugljikohidrata','0 g vlakana','2 g masti']);
  for(const width of [320,360,390,1366]){
    await page.setViewportSize({width,height:844});
    for(const [name,section] of [['meal',meal],['totals',macros]] as const){
      await section.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      expect(await section.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      await page.screenshot({path:'tmp/macros/'+name+'-'+width+'.png'});
    }
  }
  await macros.getByRole('button',{name:/vlaknima/}).click();
  await expect(page.locator('#fiber-details')).toContainText('Potpuni podaci za 2 od 3 unosa');
});

isolatedTest('shows known fiber with partial coverage, including recorded zero',async({page,request})=>{
  const create=async(path:string,data:object)=>{
    const response=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const names=['Vlakna 37,565','Vlakna nula','Vlakna nepoznata','Vrlo malo vlakana'];
  const foods=[];
  for(const [index,fiber] of ['37.565','0',null,'0.02'].entries()){
    foods.push(await create('/foods',{name:names[index]+' '+crypto.randomUUID(),source:'Test',nutrients:{kcal:100,fiber,carbs:'15.75',sugars:fiber===null?null:'4.75',saturatedFat:fiber===null?null:'1.6'}}));
  }
  const [mixed,zero,unknown]=['2024-02-13','2024-02-14','2024-02-15'];
  for(const [date,indices] of [[mixed,[0,1,2]],[zero,[1,2]],[unknown,[2]],['2024-02-16',[3]],['2024-02-17',[1]]] as const){
    for(const index of indices){
      await create('/diary/entries',{date,meal:'lunch',kind:'food',sourceId:foods[index].id,quantity:'100',consumeInventory:false});
    }
  }
  await mockDashboardApi(page);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#nutrition-overview');
  const dateInput=page.locator('#date');
  const fiber=page.getByRole('article',{name:'Energija'}).locator('.macro.fiber');
  for(const [date,value,detail] of [[mixed,'38','Najmanje 37,6'],[zero,'0','Potpuni podaci za 1 od 2'],
    [unknown,'—','Nedostaje podatak o vlaknima'],['2024-02-16','< 1','< 0,1'],['2024-02-17','0','0 g']] as const){
    await dateInput.fill(date);
    await dateInput.dispatchEvent('change');
    await expect(fiber.locator('strong')).toHaveText(new RegExp('^'+value+'( / [0-9]+)? g$'));
    await expect(fiber).not.toContainText(/Najmanje|Podaci iz|djelomično/);
    await fiber.getByRole('button').click();
    await expect(page.locator('#fiber-details')).toContainText(detail);
    await expect(page.locator('#fiber-details')).not.toContainText('Najmanje 0 g');
    await fiber.getByRole('button').click();
  }
  const response=await request.get('/api/nutrition/analytics?summary=true&start='+mixed+'&end='+unknown);
  expect(response.ok()).toBe(true);
  const [trend]=(await response.json()).data;
  expect(trend.nutrients).toMatchObject({fiber:null,sugars:null,saturatedFat:null});
  expect(trend.partialNutrients).toMatchObject({fiber:'37.565',sugars:'9.5',saturatedFat:'3.2'});
  await page.goto('/#nutrition-trends');
  await dateInput.fill(unknown);
  await dateInput.dispatchEvent('change');
  const chart=page.locator('#nutrition-macro-chart');
  await page.getByRole('button',{name:/^Ugljikohidrati/}).click();
  await expect(chart).toHaveAttribute('aria-label',/Ugljikohidrati: 47 g · Prema zapisima/);
  await page.getByRole('button',{name:/^Šećeri/}).click();
  await expect(chart).toHaveAttribute('aria-label',/Šećeri: 10 g · Djelomičan unos/);
  await page.getByRole('button',{name:/^Zasićene masti/}).click();
  await expect(chart).toHaveAttribute('aria-label',/Zasićene masti: 3 g · Djelomičan unos/);
  await expect(page.getByRole('button',{name:/^Dodani šećeri/})).toHaveCount(0);
});
