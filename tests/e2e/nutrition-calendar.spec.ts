import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

for(const width of [390,1440])test('one diary plans recipes and preserves legacy entries at '+width+'px',async({page,request},info)=>{
  const post=async(path:string,data:object)=>{
    const response=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const suffix=crypto.randomUUID().slice(0,8);
  const day='2032-06-'+((width===390?11:12)+(info.project.name==='firefox'?10:0));
  const food=await post('/foods',{name:'Plan '+suffix,source:'Test',nutrients:{kcal:100,fiber:4}});
  const recipe=await post('/recipes',{name:'Ručak '+suffix,portions:'2',ingredients:[{foodId:food.id,quantity:'100'}]});
  const saved=async()=>(await (await request.get('/api/nutrition/diary?date='+day)).json()).data;
  const baseline=(await saved()).nutrients;
  const old=await post('/plan/entries',{date:day,meal:'lunch',recipeVersionId:recipe.versionId,portions:'2'});
  const reads:string[]=[],errors:string[]=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('request',req=>{if(req.method()==='GET')reads.push(new URL(req.url()).pathname)});
  await page.clock.setFixedTime(new Date('2026-12-06T12:00:00+01:00'));
  await mockDashboardApi(page);
  await page.setViewportSize({width,height:820});
  await page.goto('/#nutrition-overview');
  const dates=page.getByRole('group',{name:'Datum dnevnika'});
  await expect(dates.locator('time')).toContainText('Danas, nedjelja, 6. prosinca 2026.');
  const diary=page.locator('.nutrition-nutrient-card + #nutrition-diary');
  const note=diary.getByText('Unosi za budući datum spremaju se bez skidanja zaliha.');
  await expect(diary).toBeVisible();
  await dates.getByRole('button',{name:'Prethodni dan'}).click();
  await expect(dates.locator('time')).toHaveAttribute('datetime','2026-12-05');
  await expect(diary).toBeVisible();
  await expect(note).toHaveCount(0);
  await dates.getByRole('button',{name:'Sljedeći dan'}).click();
  await expect(dates.locator('time')).toHaveAttribute('datetime','2026-12-06');
  await page.locator('#date').fill(day);
  await expect(note).toBeVisible();
  await expect(page.getByRole('heading',{name:'Plan obroka'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Dodaj u plan'})).toHaveCount(0);
  expect(reads.filter(path=>/\/(?:plan|recipes)$/.test(path))).toEqual([]);
  const lunch=diary.getByRole('region',{name:'Ručak',exact:true});
  const dinner=diary.getByRole('region',{name:'Večera',exact:true});
  const itemName='Detalji unosa · '+recipe.name;
  await expect(lunch.getByRole('button',{name:itemName})).toContainText('100 kcal');
  await dinner.getByRole('button',{name:'Dodaj unos · Večera'}).click();
  const add=page.getByRole('dialog',{name:'Dodaj obrok'});
  await add.getByRole('tab',{name:'Recepti'}).click();
  await add.getByRole('searchbox',{name:'Pretraži recepte'}).fill(recipe.name);
  await add.getByRole('list',{name:'Spremljeni recepti'}).getByRole('button',{name:new RegExp(recipe.name)}).click();
  await add.getByLabel(/Količina ·/).fill('1,5');
  await add.getByRole('button',{name:'Potvrdi unos'}).click();
  await expect(add).toBeHidden();
  await expect(dinner.getByRole('button',{name:itemName})).toContainText('75 kcal');
  await lunch.getByRole('button',{name:itemName}).click();
  const editor=page.getByRole('dialog',{name:'Detalji unosa'});
  await expect(editor.getByRole('button',{name:'Evidentiraj kao pojedeno'})).toHaveCount(0);
  await editor.getByLabel(/Količina ·/).fill('3');
  await expect(editor.getByRole('region',{name:'Pregled nutritivnih vrijednosti'})).toContainText('150 kcal');
  await editor.getByRole('button',{name:'Spremi količinu'}).click();
  await expect(editor).toBeHidden();
  await page.reload();
  await expect(dates.locator('time')).toHaveAttribute('datetime','2026-12-06');
  await page.locator('#date').fill(day);
  await expect(dates.locator('time')).toHaveAttribute('datetime',day);
  await expect(lunch.getByRole('button',{name:itemName})).toContainText('150 kcal');
  const data=await saved();
  expect(data.entries.filter((e:{id:string})=>e.id===old.id)).toHaveLength(1);
  expect(Number(data.nutrients.kcal)-Number(baseline.kcal)).toBe(225);
  expect(Number(data.nutrients.fiber)-Number(baseline.fiber)).toBe(9);
  await dinner.getByRole('button',{name:itemName}).click();
  await editor.getByRole('button',{name:'Obriši unos'}).click();
  await page.getByRole('dialog',{name:'Obriši unos'}).getByRole('button',{name:'Obriši',exact:true}).click();
  await expect(dinner.getByRole('button',{name:itemName})).toHaveCount(0);
  expect(Number((await saved()).nutrients.kcal)-Number(baseline.kcal)).toBe(150);
  const cleanup=await request.delete('/api/nutrition/plan/entries/'+old.id+'?expectedVersion=2');
  expect(cleanup.ok()).toBe(true);
  expect(reads.filter(path=>path.endsWith('/plan'))).toEqual([]);
  expect(errors).toEqual([]);
});

test('realizes a due recipe once after confirming the inventory shortage',async({page,request})=>{
  const post=async(path:string,data:object)=>{
    const response=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const day='2024-06-05', name='Plan '+crypto.randomUUID();
  const food=await post('/foods',{name,source:'Test',nutrients:{kcal:100}});
  const recipe=await post('/recipes',{name,portions:'1',ingredients:[{foodId:food.id,quantity:'100'}]});
  await post('/plan/entries',{date:day,meal:'lunch',recipeVersionId:recipe.versionId,portions:'1'});
  await mockDashboardApi(page);
  await page.goto('/#nutrition-overview');
  await page.locator('#date').fill(day);
  const row=page.getByRole('button',{name:'Detalji unosa · '+name});
  await row.click();
  const details=page.getByRole('dialog',{name:'Detalji unosa'});
  await details.getByRole('button',{name:'Evidentiraj kao pojedeno'}).click();
  await expect(details.getByRole('alert')).toContainText('Zalihe su preniske');
  await details.getByRole('button',{name:'Evidentiraj unatoč manjku'}).click();
  await expect(details).toBeHidden();
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('100 kcal');
  await expect(row).not.toContainText('Planirano');
  await page.reload();
  const dateLabel=page.getByRole('group',{name:'Datum dnevnika'}).locator('time');
  await expect(dateLabel).toContainText('Danas,');
  await page.locator('#date').fill(day);
  await expect(dateLabel).toHaveAttribute('datetime',day);
  await expect(row).toHaveCount(1);
  await row.click();
  await expect(details.getByRole('button',{name:'Evidentiraj kao pojedeno'})).toHaveCount(0);
});

test('monthly calendar compares Garmin by default and remembers a separate calorie budget',async({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-05T12:00:00+01:00'));
  await mockDashboardApi(page);
  const rows=[
    {date:'2026-12-01',complete:true,nutrients:{kcal:'2200'}},
    {date:'2026-12-02',complete:true,nutrients:{kcal:'2400'}},
    {date:'2026-12-03',complete:false,nutrients:{kcal:'2300'}},
    {date:'2026-12-05',complete:true,nutrients:{kcal:'2600'}},
  ];
  const expenses=[
    {date:'2026-12-01',totalCalories:2500,provisional:false},
    {date:'2026-12-02',totalCalories:2000,provisional:false},
    {date:'2026-12-03',totalCalories:2000,provisional:false},
    {date:'2026-12-05',totalCalories:2100,provisional:true},
  ];
  await page.route('**/api/nutrition/analytics?**',route=>{
    const params=new URL(route.request().url()).searchParams;
    return route.fulfill({json:{ok:true,data:rows.filter(row=>row.date>=params.get('start')!&&row.date<=params.get('end')!)}});
  });
  await page.route('**/api/nutrition/trends/expenditure?**',route=>{
    const params=new URL(route.request().url()).searchParams;
    return route.fulfill({json:{ok:true,data:{status:'available',history:expenses.filter(row=>row.date>=params.get('start')!&&row.date<=params.get('end')!)}}});
  });
  await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{date:new URL(route.request().url()).searchParams.get('date'),status:'unavailable'}}}));
  await page.route('**/api/nutrition/diary?**',route=>route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'),complete:false,targets:{calories:2000},entries:[],nutrients:{},
  }}}));

  await page.setViewportSize({width:320,height:800});
  await page.goto('/#nutrition-overview');
  const trigger=page.getByRole('button',{name:/Otvori kalendar/});
  await expect(trigger).toContainText('Danas, subota, 5. prosinca 2026.');
  await trigger.click();
  const calendar=page.getByRole('dialog',{name:'Kalendar kalorija'});
  const dateButton=(day:number)=>calendar.getByRole('button',{name:new RegExp('^'+day+'\\. prosinca')});
  await expect(calendar.getByRole('button',{name:/Garminova potrošnja|Vlastiti budžet/})).toHaveCount(0);
  await expect(dateButton(1)).toHaveAccessibleName(/procijenjeni deficit, 88 %/i);
  await expect(dateButton(2)).toHaveAccessibleName(/procijenjeni suficit, 120 %, 20 % iznad cilja/i);
  const gauge=dateButton(2).locator('.gauge');
  await expect(gauge).toHaveCSS('--total-progress','180deg');
  expect(parseFloat(await gauge.evaluate(el=>getComputedStyle(el).getPropertyValue('--goal-progress')))).toBeCloseTo(150);
  await expect(dateButton(3)).toHaveAccessibleName(/dnevnik nije potvrđen/i);
  await expect(dateButton(5)).toHaveAccessibleName(/bilanca nije dostupna/i);
  const week=calendar.getByRole('group',{name:/^Week 49/});
  await expect(week).toHaveAccessibleName('Week 49 · Over 100 kcal · 2 / 5 dana u izračunu');
  await expect(week.getByText('Over',{exact:true})).toHaveCSS('color','rgb(255, 156, 156)');
  await expect(calendar.getByRole('group',{name:/^Week 50/})).not.toContainText('Under');

  await expect(dateButton(6)).toBeEnabled();
  await expect(calendar.getByRole('button',{name:'Sljedeći mjesec'})).toBeEnabled();

  const profile=page.getByRole('button',{name:'Profil i ciljevi prehrane',exact:true});
  const settings=page.getByRole('form',{name:'Postavke kalendara kalorija'});
  const reference=settings.getByLabel('Referenca kalendara');
  async function setReference(mode:'garmin'|'budget', value?:string){
    await calendar.getByRole('button',{name:'Zatvori',exact:true}).click();
    await profile.click();
    await reference.selectOption(mode);
    if(value!==undefined)await settings.getByRole('spinbutton',{name:'Dnevni budžet · kcal'}).fill(value);
    await settings.getByRole('button',{name:'Spremi postavke kalendara'}).click();
    await expect(settings.getByRole('status')).toContainText('spremljene');
    await page.getByRole('dialog',{name:'Profil i ciljevi prehrane'}).getByRole('button',{name:'Zatvori',exact:true}).click();
    await trigger.click();
  }
  await setReference('budget','2200');
  await expect(dateButton(1)).toHaveAccessibleName(/na budžetu, 100 %/i);
  await expect(dateButton(2)).toHaveAccessibleName(/iznad budžeta, 109 %/i);
  await expect(dateButton(5)).toHaveAccessibleName(/iznad budžeta, 118 %/i);
  await expect(week).toHaveAccessibleName('Week 49 · Over 600 kcal · 3 / 5 dana u izračunu');
  await setReference('budget','2600');
  await expect(week).toHaveAccessibleName('Week 49 · Under 600 kcal · 3 / 5 dana u izračunu');
  await expect(week.getByText('Under',{exact:true})).toHaveCSS('color','rgb(129, 223, 172)');
  await setReference('budget','2200');
  await expect(week).toHaveAccessibleName('Week 49 · Over 600 kcal · 3 / 5 dana u izračunu');

  expect(await calendar.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await calendar.getByRole('button',{name:'Prethodni mjesec'}).click();
  await expect(calendar).toContainText('studeni 2026.');
  await calendar.getByRole('button',{name:'Sljedeći mjesec'}).click();
  await expect(dateButton(1)).toHaveAccessibleName(/na budžetu, 100 %/i);
  await dateButton(1).click();
  await expect(calendar).toBeHidden();
  await expect(page.locator('#date')).toHaveValue('2026-12-01');
  await expect(trigger).toContainText('1. prosinca 2026.');

  await page.reload();
  await expect(trigger).toContainText('Danas, subota, 5. prosinca 2026.');
  await page.locator('#date').fill('2026-12-01');
  await page.locator('#date').press('Tab');
  await expect(trigger).toContainText('1. prosinca 2026.');
  await profile.click();
  await expect(reference).toHaveValue('budget');
  await expect(settings.getByRole('spinbutton',{name:'Dnevni budžet · kcal'})).toHaveValue('2200');
  await page.getByRole('dialog',{name:'Profil i ciljevi prehrane'}).getByRole('button',{name:'Zatvori',exact:true}).click();
  await trigger.click();
  await expect(dateButton(1)).toHaveAccessibleName(/na budžetu, 100 %/i);
  await setReference('garmin');
  await expect(dateButton(1)).toHaveAccessibleName(/procijenjeni deficit, 88 %/i);
});
