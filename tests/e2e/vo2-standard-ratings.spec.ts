import {test,expect} from './vo2-offline-guard';
import {mockDashboardApi,dashboardPayload} from './fixtures';
const anchor='2026-12-19', prior='2026-12-18';
for(const width of [320,390,1366])test('VO2 classifications, optional chooser and independent reference at '+width,async({page},info)=>{
  await page.setViewportSize({width,height:900});
  await page.clock.setFixedTime(new Date(anchor+'T12:00:00Z'));
  await mockDashboardApi(page);
  let lookups=0;
  await page.route('**/api/dashboard?**',r=>{
    const p=dashboardPayload(anchor);
    const periods=[{from:'2025-12-20',to:prior,band:20},{from:anchor,to:anchor,band:30}];
    Object.assign(p.normalized,{vo2RatingProfile:{sex:'male',bands:periods}});
    Object.assign(p.normalized.garminTraining.vo2Max,{history:[{date:prior,value:54.2},{date:anchor,value:54.2}],watchValue:54,date:anchor});
    return r.fulfill({json:p});
  });
  await page.route('**/api/analytics/vo2-history?**',r=>r.fulfill({status:503,json:{ok:false}}));
  await page.route('**/api/analytics/training-log?**',r=>{
    lookups++;
    return r.fulfill({json:{ok:true,date:anchor,coverage:{[prior]:true,[anchor]:true},history:[],activities:[
      {id:'101',date:prior,type:'running',name:'Jutarnje trčanje',isRun:true},
      {id:'102',date:prior,type:'cycling',name:'Bicikl',isRun:false},
      {id:'103',date:anchor,type:'running',name:'Drugi dan',isRun:true}
    ]}});
  });
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/#vo2-max');
  const root=page.locator('#vo2-max-root'), ratings=root.locator('.vo-ratings');
  await expect(ratings.locator('[data-actual-class]')).toHaveAttribute('data-actual-class','superior');
  const chart=root.locator('svg.vo-data'), ownRating=ratings.locator('[data-actual-class]');
  await expect(ownRating).toHaveAttribute('data-actual-class','superior');
  await expect(ownRating).toContainText('Superiorno');
  await expect(ownRating).toBeVisible();
  await expect(ownRating).toHaveCSS('color','rgb(196, 160, 255)');
  await expect(root.locator('[data-actual-class]')).toHaveCount(1);
  await expect(root.locator('.vo-layout > article + .vo-ratings')).toHaveCount(1);
  await expect(root.locator('.vo-hint')).toContainText('Točka označava Garminov zapis');
  await expect(root.locator('.vo-stats')).toHaveCount(0);
  await expect(root.getByText('Osobna statistika',{exact:true})).toHaveCount(0);
  const content=await root.locator('.vo-layout article').boundingBox();
  const reference=await ratings.boundingBox();
  expect(content).not.toBeNull();expect(reference).not.toBeNull();
  if(width===1366){expect(reference!.x).toBeGreaterThan(content!.x+content!.width);expect(Math.abs(reference!.y-content!.y)).toBeLessThan(1);}
  else expect(reference!.y).toBeGreaterThan(content!.y+content!.height);
  if(width!==320)await root.locator('.vo-layout').screenshot({path:info.outputPath('vo2-raspored-'+width+'.png')});
  await expect(chart.locator('line[data-join]')).toHaveAttribute('stroke','#c4a0ff');
  await expect(chart.locator('polygon')).toHaveAttribute('fill','#c4a0ff');
  await expect(chart.locator('[data-observed="'+prior+'"]')).toHaveAttribute('fill','#7ebaff');
  const original=await chart.innerHTML(), day=await page.locator('#date').inputValue();
  const actual=ratings.locator('[aria-label="Tvoj stvarni razred"]');
  await expect(actual).toHaveCount(1);
  await ratings.getByRole('button',{name:'Žene'}).click();
  await ratings.getByRole('combobox').selectOption('70');
  await expect(ratings.locator('li').first()).toContainText('36,7');
  await expect(actual).toHaveCount(0);
  await ratings.getByRole('slider').press('Home');
  await expect(ratings.locator('.sample-grade')).toHaveText('Slabo');
  await expect(ownRating).toContainText('Superiorno');
  expect(await chart.innerHTML()).toBe(original);
  await ratings.getByRole('button',{name:'Vrati na moj VO₂ Max'}).click();
  await expect(ratings.getByRole('combobox')).toHaveValue('30');
  await expect(ratings.getByRole('button',{name:'Muškarci'})).toHaveAttribute('aria-pressed','true');
  await expect(actual).toHaveCount(1);await expect(ratings.locator('.sample-grade')).toHaveText('Superiorno');
  expect(await chart.innerHTML()).toBe(original);
  expect(await ratings.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  if(width!==320)await ratings.screenshot({path:info.outputPath('garminovi-razredi-'+width+'.png')});
  expect(lookups).toBe(0);
  await root.getByRole('button',{name:'Prethodni dan na grafu'}).click();
  await expect(root.locator('.vo-point-rating')).toHaveText('Izvrsno');
  await expect(chart.locator('line[data-join]')).toHaveAttribute('stroke','#c4a0ff');
  await expect(chart.locator('polygon')).toHaveAttribute('fill','#c4a0ff');
  await expect(ratings.locator('[data-actual-class]')).toHaveAttribute('data-actual-class','superior');
  const choices=root.locator('[data-chart-day-activities=running]');
  await expect(choices.getByRole('button',{name:/Otvori Jutarnje trčanje/})).toBeVisible();
  await expect(choices.getByRole('button')).toHaveCount(1);
  if(width!==320)await root.locator('.vo-layout article').screenshot({path:info.outputPath('vo2-graf-'+width+'.png')});
  expect(lookups).toBe(1);
  await expect(page).toHaveURL(/#vo2-max$/);await expect(page.locator('#date')).toHaveValue(day);
  await choices.getByRole('button').click();
  await expect(page).toHaveURL(/#activity-details$/);await expect(page.locator('#date')).toHaveValue(day);
  expect(errors).toEqual([]);
});
test('VO2 missing real profile keeps manual table and neutral chart, no personal check',async({page})=>{
  await mockDashboardApi(page);await page.goto('/#vo2-max');
  const r=page.locator('#vo2-max-root .vo-ratings');
  await expect(r).toContainText('Osobni razred nije potvrđen');
  await expect(r.locator('[data-actual-class],.check')).toHaveCount(0);
  await expect(page.locator('#vo2-max-root [data-observed]').first()).toHaveAttribute('fill','#9bb7c8');
  await r.getByRole('button',{name:'Žene'}).click();
  await expect(r.locator('[data-actual-class],.check')).toHaveCount(0);
});
