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
  await expect(card.locator('.additional,.ov-switch,.ov-zone')).toHaveCount(0);
  await expect(card.getByRole('group',{name:'Vrsta mjerenja'})).toHaveCount(0);
  await expect(card.locator('.goals-list')).toBeVisible();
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

function nextRain(end:number){
  return {ok:true,cols:11,rows:7,now:end,fetchedAt:end-60,stale:false,
    frames:Array.from({length:8},(_,i)=>({time:end+(i+1)*900,mm:Array.from({length:77},(_,k)=>{
      if(i===7)return 0
      if(k===38)return (i+1)*0.25
      const d=(k%11+i*0.5-6)**2+(Math.floor(k/11)-2)**2
      return d<8?Math.round((8-d)**2)/20:0
    })}))}
}

for(const width of [320,390,1440])test('snimke i prognoza prelaze granicu Sada na istoj karti '+width,async({page},info)=>{
  await prepare(page)
  await page.setViewportSize({width,height:900})
  const end=Date.parse(day+'T11:00:00Z')/1000
  // The radar is already interactive if the hourly forecast arrives later.
  let release!:()=>void
  const delayed=new Promise<void>(resolve=>{release=resolve})
  await page.route('**/api/weather/forecast',async route=>{await delayed;await route.fallback()})
  const requests:number[]=[]
  await page.route('**/api/weather/radar',r=>r.fulfill({json:{ok:true,frames:[end-1200,end-600,end],stale:false}}))
  await page.route(/\/api\/weather\/radar\/\d+/,r=>{
    requests.push(Number(new URL(r.request().url()).pathname.split('/').at(-1)))
    return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"/>'})
  })
  let forecastRequests=0
  await page.route('**/api/weather/radar/forecast',r=>{
    forecastRequests++
    return r.fulfill({json:nextRain(end)})
  })
  await page.goto('/#day-weather')
  const radar=page.locator('#day-weather .radar')
  const time=radar.locator('time')
  const slider=radar.getByRole('slider')
  const now=radar.getByRole('button',{name:'Najnovija snimka'})
  await expect(now).toHaveAttribute('aria-pressed','true')
  await expect(time).toContainText('12:00')
  await expect(slider).toHaveValue('2')
  await expect(radar.locator('.map image')).toHaveCount(1)
  const position=()=>slider.evaluate(async control=>{
    await document.fonts.ready
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    return control.getBoundingClientRect().top
  })
  await slider.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
  const before=await position()
  release()
  await expect(page.locator('#day-weather .slots')).toBeVisible()
  expect(Math.abs(await position()-before)).toBeLessThan(22)
  const mapStyle=()=>radar.evaluate(node=>{
    const image=node.querySelector('image')!;
    return {shape:['width','height','opacity','x','y'].map(key=>image.getAttribute(key)),
      scale:[...node.querySelectorAll('.legend i')].map(i=>getComputedStyle(i).backgroundColor),
      height:node.querySelector('.map')!.getBoundingClientRect().height,
      mapOffset:node.querySelector('.map')!.getBoundingClientRect().top-node.getBoundingClientRect().top}
  })
  const observed=await mapStyle()
  expect(observed.scale).toHaveLength(9)
  await slider.press('ArrowRight')
  await expect(time).toContainText('Prognoza · 12:00–12:15')
  await expect(radar.locator('.rain-reading')).toContainText('0,25 mm')
  await expect(radar.locator('.map image')).toHaveAttribute('href',/^data:image\/png/)
  const forecast=await mapStyle()
  expect(forecast.shape).toEqual(observed.shape)
  expect(forecast.scale).toEqual(observed.scale)
  // Firefox reports fractional DOMRect coordinates after scrolling the slider.
  expect(forecast.height).toBeCloseTo(observed.height,2)
  expect(forecast.mapOffset).toBeCloseTo(observed.mapOffset,2)
  await expect(radar).not.toContainText('Bez odraza')
  await expect(slider).toHaveAttribute('aria-valuetext','Prognoza 12:00–12:15')
  await slider.press('ArrowRight')
  await expect(radar.locator('.rain-reading')).toContainText('0,5 mm')
  await expect(radar.getByRole('link',{name:'Open-Meteo'})).toBeVisible()
  expect(await radar.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2)
  if (process.env.STUDIO_CAPTURE_RADAR==='1') await radar.screenshot({path:info.outputPath('forecast-'+width+'.png')})
  await slider.press('End')
  await expect(time).toContainText('13:45–14:00')
  await expect(radar).toContainText('Bez očekivanih oborina')
  await expect(radar.locator('.map image')).toHaveCount(0)
  await now.click()
  await expect(time).toContainText('12:00')
  await expect(radar.locator('.map image')).toHaveAttribute('href','/api/weather/radar/'+end)
  await expect(radar.getByRole('link',{name:/RainViewer/})).toBeVisible()
  await radar.getByRole('button',{name:/Snimke/}).click()
  await expect(time).toContainText('11:40')
  await radar.getByRole('button',{name:/Prognoza/}).click()
  await expect(time).toContainText('12:00–12:15')
  await radar.getByRole('button',{name:'Pokreni radar'}).click()
  await expect(time).toContainText('12:15–12:30')
  await radar.getByRole('button',{name:'Pauziraj radar'}).click()
  expect(requests.every(t=>t<=end)).toBe(true)
  expect(forecastRequests).toBe(1)
})

test('prognoza ostaje dostupna bez snimke, odbacuje manjkave podatke i može se ponoviti',async({page})=>{
  await prepare(page)
  const end=Date.parse(day+'T11:00:00Z')/1000
  let count=0
  await page.route('**/api/weather/radar/forecast',r=>{
    const report=nextRain(end)
    if(count++===0)report.frames[2].mm.pop()
    else report.stale=true
    return r.fulfill({json:report})
  })
  await page.goto('/#day-weather')
  const radar=page.locator('#day-weather .radar')
  await expect(radar).toContainText('Prognoza oborina nije dostupna')
  await expect(radar).not.toContainText('Bez očekivanih')
  await radar.getByRole('button',{name:'Ponovno učitaj prognozu'}).click()
  await expect(radar).toContainText('Zadnja dostupna prognoza')
  await expect(radar.locator('.rain-reading')).toContainText('0,25 mm')
  await expect(radar.getByRole('button',{name:'Najnovija snimka'})).toBeDisabled()
  await expect(radar.getByRole('button',{name:'Kraj prognoze'})).toBeEnabled()
  await radar.getByRole('button',{name:'Kraj prognoze'}).click()
  await expect(radar.locator('time')).toContainText('13:45–14:00')
})
