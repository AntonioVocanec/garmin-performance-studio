import {expect, test, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce',timezoneId:'Europe/Zagreb'});
const today='2026-11-21';
function forecast(start=today) {
  const days=Array.from({length:8},(_,i)=>{
    const date=new Date(Date.parse(start)+i*86400000).toISOString().slice(0,10);
    const hours=Array.from({length:24},(_,h)=>({
      time:date+'T'+String(h).padStart(2,'0')+':00',temp:h,wind:2*h,rain:h*3,humidity:80
    }));
    return {date,code:0,low:0,high:23,rainChance:0,hours};
  });
  return {days,updatedAt:start+'T08:00:00+01:00',stale:false};
}
async function prepare(page:Page){
  await mockDashboardApi(page,{expandedOverview:true});
  await page.clock.setFixedTime(new Date(forecast().updatedAt));
  let calls=0;
  await page.route('**/api/weather/forecast',r=>{calls++;return r.fulfill({json:forecast()})});
  return ()=>calls;
}
async function chooseDate(page:Page,value:string){
  const field=page.locator('#date');
  await field.fill(value);
  // WebKit commits an edited native date when the control loses focus.
  await field.blur();
}
test('a late weather fragment reveal cannot cancel an active native date edit',async({page})=>{
  await prepare(page);
  await page.goto('/#day-weather');
  await expect(page.locator('#day-weather .reading')).toBeVisible();
  const field=page.locator('#date');
  await field.focus();
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('overview:jump',{detail:{key:'vrijeme',nav:true}})));
  await expect(field).toBeFocused();
  await chooseDate(page,'2026-11-22');
  await expect(page.locator('#day-weather h2')).toContainText('Sutra');
});
for(const width of [320,390,836,1440]){
  test('weather hours are keyboard reachable in the selected day at '+width,async({page})=>{
    const count=await prepare(page);
    await page.setViewportSize({width,height:900});
    await page.goto('/?pregled=klasicni#day-weather');
    const card=page.locator('#day-weather');
    await expect(card).toBeVisible();
    await expect(card.locator('[data-hour]')).toHaveCount(8);
    await expect(page.locator('#day-studio .v1-card')).toHaveCount(1);
    const first=card.locator('[data-hour="0"]');
    await first.focus();await page.keyboard.press('Enter');
    await expect(first).toHaveAttribute('aria-pressed','true');
    await expect(card.locator('.reading')).toContainText('00:00');
    await expect(card.locator('dd').last()).toHaveText('0 %');
    await page.keyboard.press('Tab');await page.keyboard.press('Space');
    await expect(card.locator('.reading')).toContainText('03:00');
    await expect(card.locator('dd').first()).toHaveText('6 km/h');
    await card.locator('.reset').click();await expect(card.locator('.reading')).toContainText('12:00');
    expect(await card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
    expect(count()).toBe(1);
  });
}

test('Garmin insight remains visible while forecast is pending or unavailable',async({page})=>{
  await prepare(page);
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>release=resolve);
  await page.route('**/api/weather/forecast',async r=>{await gate;await r.fulfill({status:503,json:{}})},{times:1});
  await page.goto('/#day-weather',{waitUntil:'domcontentloaded'});
  try {
    await expect(page.locator('#day-weather')).toContainText('Učitavam prognozu');
    await expect(page.locator('[data-health=hrv]')).toContainText('64');
  } finally {release()}
  await expect(page.locator('#day-weather')).toContainText('nije dostupna');
  await page.locator('#day-weather .retry').click();
  await expect(page.locator('#day-weather .reading')).toContainText('12:00');
});

test('a stale forecast identifies last update and source',async({page})=>{
  await prepare(page);
  await page.route('**/api/weather/forecast',r=>r.fulfill({json:{...forecast(),stale:true}}));
  await page.goto('/#day-weather');
  await expect(page.locator('#day-weather .meta')).toContainText('Zadnja dostupna prognoza u 08:00');
  await expect(page.locator('#day-weather .meta a')).toHaveAttribute('href','https://open-meteo.com/');
  await expect(page.locator('#day-weather .retry')).toBeEnabled();
});

test('forecast follows Zagreb midnight after backgrounding on a historical date',async({page})=>{
  const count=await prepare(page);
  await page.goto('/#day-weather');
  await expect(page.locator('#day-weather .reading')).toBeVisible();
  await chooseDate(page,'2026-11-20');
  await expect(page.locator('#day-weather')).toContainText('prošle dane');
  await page.clock.setFixedTime(new Date('2026-11-22T00:01:00+01:00'));
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(count).toBe(2);
  await expect(page.locator('#date')).toHaveValue('2026-11-22');
  await expect(page.locator('#day-weather')).toContainText('nije dostupna');
});

test('the selected hour is scoped to the date and updates temperature, wind and rain',async({page})=>{
  const count=await prepare(page);await page.goto('/#day-weather');
  const card=page.locator('#day-weather');
  await card.locator('[data-hour="18"]').click();
  await expect(card.locator('.reading')).toContainText('18 °C');
  await expect(card.locator('dd')).toHaveText(['36 km/h','—','80 %','54 %']);
  await chooseDate(page,'2026-11-22');
  await expect(card.locator('h2')).toContainText('Sutra');
  await expect(card.locator('.reading')).toContainText('12:00');
  expect(count()).toBe(1);
});

test('unavailable hours do not cover the daily range or invent zeroes',async({page})=>{
  await prepare(page);
  const data=forecast();data.days[0].hours=[];
  await page.route('**/api/weather/forecast',r=>r.fulfill({json:data}));
  await page.goto('/#day-weather');
  await expect(page.locator('#day-weather')).toContainText('0 °C do 23 °C');
  await expect(page.locator('#day-weather [data-hour]')).toHaveCount(0);
});

for (const date of ['2026-11-20','2026-11-28','2026-11-29']) {
  test('day-specific forecast bounds keep recovery signals tied to the selected date '+date,async({page})=>{
    const count=await prepare(page);await page.goto('/#day-weather');
    await expect(page.locator('#day-weather .reading')).toBeVisible();
    await chooseDate(page,date);
    await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date',date);
    if(date.endsWith('28'))await expect(page.locator('#day-weather .reading')).toContainText('12:00');
    else await expect(page.locator('#day-weather')).toContainText(date<today?'prošle dane':'najviše sedam dana');
    if(date>today)await expect(page.locator('[data-health=hrv]')).toBeHidden();
    else await expect(page.locator('[data-health=hrv]')).toContainText('64');
    expect(count()).toBe(1);
  });
}
