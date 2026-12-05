import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

for (const [width,kcal,target,remaining,caption] of [
  [390,'558','2062','1.504','kcal do cilja'],
  [836,'2162','2062','100','kcal iznad cilja'],
  [1440,'0','2062','2.062','kcal do cilja'],
  [320,null,null,'—','kcal do cilja'],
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
      status:'available',activeCalories:width===1440?0:701,provisional:true}}}));
    await page.goto('/#nutrition-overview');
    const card=page.getByRole('article',{name:'Energija'});
    await expect(card.locator('.reading strong')).toHaveText(remaining);
    const layout=await card.evaluate(node=>{
      const energy=node.closest('.nutrition-nutrient-card')!.getBoundingClientRect();
      const diary=document.getElementById('nutrition-diary')!.getBoundingClientRect();
      return {verticalGap:diary.top-energy.bottom, horizontalOffset:diary.left-energy.left};
    });
    expect(layout.verticalGap).toBeGreaterThanOrEqual(0);
    expect(Math.abs(layout.horizontalOffset)).toBeLessThan(2);
    await expect(card.locator('.reading small')).toHaveText(caption);
    await expect(card.locator('.side').last().locator('strong')).toHaveText(width===320?'—':width===1440?'0':'701');
    await expect(card.getByText('70 / 330 g')).toBeVisible();
    await expect(card.getByText('4 g',{exact:true})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await card.screenshot({path:info.outputPath('energija.png')});
    if(width===1440)await page.screenshot({path:info.outputPath('moj-dan-desktop.png')});
    const toggle=card.getByRole('switch',{name:'Dnevnik je potpun'});
    await toggle.press('Space');
    await expect(toggle).toBeChecked();
    await card.getByRole('button',{name:'Uredi ciljeve prehrane'}).click();
    await expect(page.locator('.nutrition-profile')).toHaveAttribute('open','');
  });
}

test('completed diary shows its streak, week and a 28-day average with historical goals', async({page,request})=>{
  const [monday,tuesday,wednesday]=['2024-01-15','2024-01-16','2024-01-17'];
  const api=async(method:string,path:string,data?:object)=>{
    const response=await request.fetch('/api/nutrition'+path,{method,data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  for(const [effectiveDate,calories] of [[monday,1000],[wednesday,1800]] as const){
    const profile=await api('GET','/profile');
    await api('PUT','/profile',{effectiveDate,calories,expectedVersion:profile.version});
  }
  const known=await api('POST','/foods',{name:'Probne kalorije '+crypto.randomUUID(),source:'Test',nutrients:{kcal:100}});
  const unknown=await api('POST','/foods',{name:'Bez energetskog podatka '+crypto.randomUUID(),source:'Test'});
  for(const [date,sourceId,quantity] of [[monday,known.id,'1500'],[tuesday,unknown.id,'100'],[wednesday,known.id,'1400']]){
    await api('POST','/diary/entries',{date,meal:'lunch',kind:'food',sourceId,quantity,consumeInventory:false});
    if(date!==wednesday)await api('PUT','/diary/days/'+date,{complete:true});
  }
  await mockDashboardApi(page);
  await page.setViewportSize({width:320,height:680});
  await page.goto('/#nutrition-overview');
  await page.locator('#date').fill(wednesday);
  await page.locator('#date').dispatchEvent('change');
  await expect(page.locator('.nutrition-toolbar time')).toHaveAttribute('datetime',wednesday);
  const toggle=page.getByRole('switch',{name:'Dnevnik je potpun'});
  await toggle.click();
  const summary=page.getByRole('dialog',{name:'Dnevnik je potpun'});
  await expect(summary.locator('.streak')).toHaveText('3 dana zaredom');
  await expect(summary.getByRole('listitem',{name:'Pon, potvrđen'})).toBeVisible();
  await expect(summary.getByRole('listitem',{name:'Sri, potvrđen'})).toHaveAttribute('aria-current','date');
  await expect(summary.getByRole('listitem',{name:'Čet, nakon odabranog datuma'})).toBeVisible();
  await expect(summary).toContainText('Prosječno 50 kcal dnevno iznad cilja.');
  await expect(summary).toContainText('Izračun iz 2 od 28 dana.');
  await summary.getByRole('button',{name:'Gotovo'}).click();
  await expect(toggle).toBeFocused();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(summary).toBeHidden();
});
