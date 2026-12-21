import {test,expect} from './smoke-review-static-guard';
import {mockDashboardApi,dashboardPayload} from './fixtures';

const day='2026-12-19', latest='2026-12-17', older='2026-12-15';
for(const width of [320,390,1366])test.describe('VO₂ Max chart date controls · '+width,()=>{
  test.use({hasTouch:width<600});
  test('arrows step through empty dates, table and last measurement still work',async({page},info)=>{
    await page.setViewportSize({width,height:900});
    await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
    await mockDashboardApi(page);
    await page.route('**/api/dashboard?**', r=>{
      const p=dashboardPayload(day);
      Object.assign(p.normalized.garminTraining.vo2Max,{
        date:latest,history:[{date:'2026-11-18',value:52},{date:older,value:53},{date:latest,value:55}],watchValue:55
      });
      return r.fulfill({json:p});
    });
    let requests=0;
    await page.route('**/api/analytics/vo2-history?**',r=>r.fulfill({status:503,json:{ok:false}}));
    await page.route('**/api/analytics/training-log?**',r=>{
      requests++;
      return r.fulfill({json:{ok:true,date:day,coverage:{[latest]:true},history:[],activities:[
        {id:'123',name:'Testno trčanje',date:latest,type:'running',isRun:true},
        {id:'124',name:'Ne pripada odabiru',date:'2026-12-18',type:'running',isRun:true}
      ]}});
    });

    await page.goto('/#vo2-max');
    const pageDate=page.locator('#date'), root=page.locator('#vo2-max-root'), selector=root.locator('.vo-selector');
    const prev=selector.getByRole('button',{name:'Prethodni dan na grafu',exact:true});
    const next=selector.getByRole('button',{name:'Sljedeći dan na grafu',exact:true});
    const picker=root.locator('[data-chart-day-activities]');
    const slider=root.getByRole('slider',{name:'Odaberi dan na grafu',exact:true});
    const step=(button:typeof prev)=>width<600?button.tap():button.click();
    async function selected(d:number,measured=false){
      await expect(selector).toContainText(d+'. 12. 2026.');
      await expect(selector.locator('strong')).toHaveText(measured?(d===17?'55':'53'):'Bez zapisa');
      await expect(slider).toHaveAttribute('aria-valuetext',new RegExp(d+'\\. 12\\. 2026\\..*'+(measured?'ml/kg/min':'bez zapisa')));
      await expect(pageDate).toHaveValue(day);
    }
    await expect(prev).toHaveCount(1);await expect(next).toHaveCount(1);
    await selected(17,true);
    await step(next);await selected(18);await expect(picker).toBeHidden();
    await step(next);await selected(19);await expect(next).toBeDisabled();await expect(picker).toBeHidden();
    await step(prev);await selected(18);await expect(picker).toBeHidden();
    expect(requests).toBe(0);
    if(width===390)await root.locator('.vo-layout article').screenshot({path:info.outputPath('vo2-dan-bez-zapisa-390.png')});

    await root.getByRole('button',{name:'Na zadnji zapis'}).click();await selected(17,true);
    await expect(picker.getByRole('button',{name:/Otvori Testno trčanje/})).toBeVisible();
    expect(requests).toBe(1);
    await step(prev);await selected(16);await expect(picker).toBeHidden();
    await step(prev);await selected(15,true);
    await step(prev);await selected(14);await expect(picker).toBeHidden();
    await step(prev);await selected(13);await expect(prev).toBeDisabled();await expect(picker).toBeHidden();
    await root.getByRole('button',{name:'Svi dani',exact:true}).click();
    const row=root.locator('tbody tr').filter({hasText:'14. 12. 2026.'});
    await expect(row).toContainText('Bez zapisa');
    await row.getByRole('button').click();await selected(14);await expect(picker).toBeHidden();
    await root.getByRole('button',{name:'Na zadnji zapis'}).click();await selected(17,true);
    await expect(picker.getByRole('button',{name:/Otvori Testno trčanje/})).toBeVisible();
    expect(requests).toBe(1); // Measured choices reuse the same local archive response.
    await expect(page).toHaveURL(/#vo2-max$/);
    await root.getByRole('button',{name:'90 dana',exact:true}).click();
    const stats=root.getByRole('region',{name:'Osobna statistika',exact:true});
    await expect(stats).toHaveCount(1);
    await expect(stats).toContainText('3/90 dana s procjenom');
    const labels=stats.locator('dt');
    await expect(labels).toHaveCount(4);
    await expect(labels.nth(0)).toContainText('Prosjek');
    await expect(labels.nth(1)).toContainText('Najviša');
    await expect(labels.nth(2)).toContainText('Najniža');
    await expect(labels.nth(3)).toContainText('Od prethodnog zapisa');
    await expect(stats).toContainText('Odstupanje zadnje procjene od prosjeka za 90 dana');
    await expect(stats).toContainText('Promjena kroz 7 dana');
    expect(requests).toBe(1);
  });
});

test('7-day chart clips an earlier recorded edge without adding a Dec 14 measurement',async({page},info)=>{
  test.setTimeout(30000);
  const target='2026-12-20', first='2026-12-15', before='2026-12-12';
  await page.setViewportSize({width:390,height:900});
  await page.clock.setFixedTime(new Date(target+'T11:00:00Z'));
  await mockDashboardApi(page);
  await page.route('**/api/dashboard?**', r=>{
    const p=dashboardPayload(target);
    Object.assign(p.normalized,{vo2RatingProfile:{sex:'male',bands:[{from:'2026-01-01',to:target,band:30}]}});
    Object.assign(p.normalized.garminTraining.vo2Max,{
      date:target,watchValue:61,history:[{date:before,value:49},{date:first,value:52},{date:target,value:61}]
    });
    return r.fulfill({json:p});
  });
  let calls=0;
  await page.route('**/api/analytics/vo2-history?**',r=>r.fulfill({status:503,json:{ok:false}}));
  await page.route('**/api/analytics/training-log?**',r=>{++calls;return r.fulfill({status:503,json:{ok:false}});});
  await page.goto('/#vo2-max');
  const root=page.locator('#vo2-max-root'), chart=root.locator('svg.vo-data');
  const clipped=chart.locator('line[data-join="range-entry"]');
  await expect(clipped).toHaveAttribute('x1','0%');
  expect(parseFloat((await clipped.getAttribute('y1'))!)).toBeCloseTo(95.4545,3);
  await expect(clipped).toHaveAttribute('x2','16.666666666666668%');
  await expect(chart.locator('polygon[data-vo-area="range-entry"]')).toHaveCount(1);
  await expect(chart.locator('circle[data-observed]')).toHaveCount(2);
  await expect(chart.locator('[data-observed="2026-12-14"]')).toHaveCount(0);
  await expect(chart.locator('[data-observed="'+first+'"]')).toHaveAttribute('fill','#7ebaff');
  for(const hex of await chart.locator('line[data-join]').evaluateAll(lines=>lines.map(l=>l.getAttribute('stroke'))))
    expect(hex).toBe('#c4a0ff');
  for(const hex of await chart.locator('polygon[data-vo-area]').evaluateAll(g=>g.map(x=>x.getAttribute('fill'))))
    expect(hex).toBe('#c4a0ff');
  const slider=root.getByRole('slider',{name:'Odaberi dan na grafu',exact:true});
  await slider.press('Home');
  await expect(slider).toHaveAttribute('aria-valuetext',/14\. 12\. 2026\..*bez zapisa/);
  await expect(root.locator('.vo-selector')).toContainText('Bez zapisa');
  await expect(root.locator('[data-chart-day-activities]')).toBeHidden();
  await expect(clipped).toHaveAttribute('stroke','#c4a0ff');
  await expect(page.locator('#date')).toHaveValue(target);
  expect(calls).toBe(0);
  await slider.blur();
  await root.locator('.vo-layout article').screenshot({path:info.outputPath('vo2-srce-grafa-390.png')});
});

