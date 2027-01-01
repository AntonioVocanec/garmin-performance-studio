import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce',timezoneId:'Europe/Zagreb'});
const day='2026-11-21';
async function prepare(page:Page){
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
  await mockDashboardApi(page,{expandedOverview:true});
  await page.route('**/api/weather/forecast',r=>r.fulfill({json:{stale:false,updatedAt:day+'T11:00:00Z',
    days:Array.from({length:8},(_,n)=>{
      const date=new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
      return {date,low:-3,high:7,rainChance:70,hours:Array.from({length:24},(_,i)=>({
      time:date+'T'+String(i).padStart(2,'0')+':00',temp:i-12,rain:i*3,wind:10,direction:270,gust:14,humidity:82,feels:i-14
    }))};
    })}}));
}
test('goals use Nutrition’s confirmed previous resting value, current active zero and actual historic total separately',async({page})=>{
  await prepare(page);
  const seen:string[]=[];
  await page.route('**/api/nutrition/profile/calorie-goal?*',async r=>{
    const date=new URL(r.request().url()).searchParams.get('date');
    const active=date===day?0:345;
    const base=date==='2026-11-20'?null:1900;
    seen.push(date!);
    return r.fulfill({json:{ok:true,data:{date,status:base===null?'missingBase':'available',
      activeCalories:active,restingCalories:base,targetCalories:base===null?null:active+base}}});
  });
  await page.goto('/#day-movement');
  const card=page.locator('#day-movement');
  const energy=card.locator('.expenditure');
  await expect(energy.locator('dd')).toHaveText(['0',/1[.\s]?900/,/1[.\s]?900/]);
  await expect(energy).toContainText('20. 11.');
  await expect(page.locator('#day-load,#day-measurements')).toHaveCount(0);
  await card.locator('.additional summary').click();
  const selected=card.locator('.additional [aria-pressed=true]').first();
  await expect(selected).toHaveText('Oporavak');
  expect(await selected.evaluate(b=>{
    const css=getComputedStyle(b);
    const y=(s:string)=>s.match(/[0-9.]+/g)!.slice(0,3).map(n=>Number(n)/255)
      .reduce((l,v,i)=>l+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4),0);
    const a=y(css.color),bg=y(css.backgroundColor);
    return (Math.max(a,bg)+.05)/(Math.min(a,bg)+.05);
  })).toBeGreaterThanOrEqual(4.5);
  await expect(card.getByRole('group',{name:'Vrsta mjerenja'}).getByRole('button')).toHaveText(['Oporavak','Kretanje','Zone pulsa']);
  await page.locator('.v1-date [aria-label="Prethodni dan"]').click();
  await expect(energy.locator('dd')).toHaveText(['345','—','—']);
  await expect(energy).toContainText('19. 11.');
  expect(seen).toContain('2026-11-20');
});
test('unavailable calorie goal can recover without turning the missing base into zero',async({page})=>{
  await prepare(page);
  let broken=true;
  await page.route('**/api/nutrition/profile/calorie-goal?*',r=>r.fulfill(broken?{status:503,json:{ok:false}}:
    {json:{ok:true,data:{date:day,status:'available',restingCalories:1800,activeCalories:380,targetCalories:2180}}}));
  await page.goto('/#day-movement');
  const energy=page.locator('#day-movement .expenditure');
  await expect(energy.locator('dd').last()).toHaveText('—');
  broken=false;
  await energy.getByRole('button',{name:'Pokušaj ponovno'}).click();
  await expect(energy.locator('dd').last()).toHaveText(/2[.\s]?180/);
});
for(const width of [320,390,1440])test('radar time, playback, keyboard hour, independent retry and layout '+width,async({page})=>{
  await prepare(page);
  await page.setViewportSize({width,height:900});
  const end=Date.parse(day+'T11:00:00Z')/1000;
  let missing=true;
  let outside=0;
  page.on('request',req=>{if(/^https?:/.test(req.url())&&new URL(req.url()).hostname!=='127.0.0.1'&&new URL(req.url()).hostname!=='localhost')outside++});
  await page.route('**/api/weather/radar',r=>r.fulfill({json:{ok:true,frames:[end-1200,end-600,end],stale:false}}));
  await page.route(/\/api\/weather\/radar\/\d+/,r=>{
    const ts=Number(new URL(r.request().url()).pathname.split('/').at(-1));
    if(ts===end-600&&missing)return r.fulfill({status:404});
    return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">'+
      (ts===end?'':'<rect width="100" height="100" fill="#0077aa"/>')+'</svg>'});
  });
  await page.goto('/#day-weather');
  const radar=page.locator('#day-weather .radar');
  const forecast=page.locator('#day-weather .v1-forecast');
  const slider=radar.getByRole('slider');
  await expect(radar.locator('time')).toContainText('12:00');
  await expect(radar).toContainText('Bez odraza');
  await forecast.getByRole('combobox').selectOption('16:00');
  await expect(forecast.locator('.reading')).toContainText('16:00');
  await expect(radar.locator('time')).toContainText('12:00');
  await slider.press('ArrowLeft');
  await expect(radar).toContainText('zadnja učitana');
  await expect(radar.locator('time')).toContainText('12:00');
  missing=false;
  await radar.getByRole('button',{name:'Pokušaj ponovno'}).click();
  await expect(radar.locator('time')).toContainText('11:50');
  await expect(radar).not.toContainText('Bez odraza');
  await slider.press('Home');
  await expect(radar.locator('time')).toContainText('11:40');
  await radar.getByRole('button',{name:'Pokreni radar'}).click();
  await expect(radar.locator('time')).toContainText('12:00');
  await expect(forecast.locator('.reading')).toContainText('16:00');
  const a=(await forecast.boundingBox())!,b=(await radar.boundingBox())!;
  expect(width>900?b.x>a.x+a.width:b.y>a.y+a.height).toBe(true);
  expect(await page.locator('#day-weather').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  expect(outside).toBe(0);
});
