import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('steps across dates and saves a future recipe as a meal plan',async({page,request})=>{
  const post=async(path:string,data:object)=>{
    const response=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const suffix=crypto.randomUUID().slice(0,8);
  const food=await post('/foods',{name:'Plan '+suffix,source:'Test',nutrients:{kcal:100}});
  const recipe=await post('/recipes',{name:'Ručak '+suffix,portions:'2',ingredients:[{foodId:food.id,quantity:'100'}]});
  await page.clock.setFixedTime(new Date('2026-12-06T12:00:00+01:00'));
  await mockDashboardApi(page);
  await page.setViewportSize({width:320,height:780});
  await page.goto('/#nutrition-overview');
  const dates=page.getByRole('group',{name:'Datum dnevnika'});
  const next=dates.getByRole('button',{name:'Sljedeći dan'});
  const previous=dates.getByRole('button',{name:'Prethodni dan'});
  await expect(dates.locator('time')).toContainText('Danas, nedjelja, 6. prosinca 2026.');
  await previous.click();
  await expect(dates.locator('time')).toHaveAttribute('datetime','2026-12-05');
  await expect(page.getByRole('heading',{name:'Dnevnik prehrane'})).toBeVisible();
  await next.click();
  await next.click();
  const plan=page.getByRole('region',{name:'Plan obroka'});
  await expect(dates.locator('time')).toHaveAttribute('datetime','2026-12-07');
  await plan.getByLabel('Recept').selectOption(recipe.versionId);
  await plan.getByLabel('Obrok').selectOption('lunch');
  await plan.getByLabel('Broj porcija').fill('1,5');
  await plan.getByRole('button',{name:'Dodaj u plan'}).click();
  await expect(plan.getByRole('list')).toContainText('Ručak · '+recipe.name+' · 1,5 porcija');
  await previous.click();
  await expect(dates.locator('time')).toHaveAttribute('datetime','2026-12-06');
  await expect(page.getByRole('heading',{name:'Dnevnik prehrane'})).toBeVisible();
  await next.click();
  await expect(dates.locator('time')).toHaveAttribute('datetime','2026-12-07');
  await expect(plan.getByRole('list')).toContainText(recipe.name);
  const diary=await request.get('/api/nutrition/diary?date=2026-12-07');
  expect((await diary.json()).data.entries).toHaveLength(0);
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
  await profile.click();
  await expect(reference).toHaveValue('budget');
  await expect(settings.getByRole('spinbutton',{name:'Dnevni budžet · kcal'})).toHaveValue('2200');
  await page.getByRole('dialog',{name:'Profil i ciljevi prehrane'}).getByRole('button',{name:'Zatvori',exact:true}).click();
  await trigger.click();
  await expect(dateButton(1)).toHaveAccessibleName(/na budžetu, 100 %/i);
  await setReference('garmin');
  await expect(dateButton(1)).toHaveAccessibleName(/procijenjeni deficit, 88 %/i);
});
