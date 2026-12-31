import {test,expect} from './vo2-offline-guard';
import {mockDashboardApi,dashboardPayload} from './fixtures';
const anchor='2026-12-20', shift=(n:number)=>new Date(Date.parse(anchor)+n*86400000).toISOString().slice(0,10);
for(const width of [390,1366]) {
 test.describe('window '+width,()=>{
  test.use({viewport:{width,height:900},hasTouch:width===390});
  test('Training economy tracks the last reported class, not the reference slider or older selection',async({page})=>{
    await page.clock.setFixedTime(new Date(anchor+'T11:00:00Z'));await mockDashboardApi(page);
    await page.route('**/api/garmin-profile**',r=>r.fulfill({json:{ok:true,data:{date:anchor,runningEconomy:{history:[
      {date:shift(-3),score:190,classification:'EXPERT'},{date:shift(-2),score:194,classification:'EXPERT'},
      {date:anchor,score:206,classification:'TRAINED'}
    ]}}}}));
    await page.goto('/#running-economy');
    const root=page.locator('#running-economy-root'),plot=root.locator('.plot');
    await expect(root.locator('.classification')).toHaveText('Utrenirano');
    await expect(root.locator('.classification')).toHaveCSS('color','rgb(255, 167, 112)');
    await expect(plot.locator('polyline').first()).toHaveAttribute('stroke','#ffa770');
    await expect(plot.locator('stop').first()).toHaveAttribute('stop-color','#ffa770');
    await expect(plot.locator('polygon').first()).toHaveAttribute('fill',/^url/);
    const theme=page.getByRole('button',{name:'Svijetla tema',exact:true});
    const line=plot.locator('polyline').first();
    await expect(line).toHaveCSS('stroke','rgb(255, 167, 112)');
    await theme.click();
    await expect(line).not.toHaveCSS('stroke','rgb(255, 167, 112)');
    await expect(line).toHaveAttribute('stroke','#ffa770');
    const ink=await line.evaluate(node=>getComputedStyle(node).stroke);
    expect(ink).not.toBe('none');
    await expect(plot.locator('stop').first()).toHaveCSS('stop-color',ink);
    await theme.click();
    await expect(line).toHaveCSS('stroke','rgb(255, 167, 112)');
    const previous=await plot.locator('svg').innerHTML();
    await root.locator('aside input[type=range]').press('Home');
    await expect(root.locator('aside input[type=range]')).toHaveAttribute('aria-valuetext',/Elitno/);
    await expect(root.locator('.classification')).toHaveText('Utrenirano');
    await plot.press('Home');
    await expect(root.locator('.classification')).toHaveText('Vrlo utrenirano');
    expect(await plot.locator('svg').innerHTML()).toBe(previous);
  });
  test('Hill Score 41 derives orange from the same existing zone, and auxiliary metrics keep their colors',async({page})=>{
    await page.clock.setFixedTime(new Date(anchor+'T11:00:00Z'));await mockDashboardApi(page);
    const days=Array.from({length:7},(_,i)=>({date:shift(i-6),score:i<5?53:41,strength:31,endurance:27,vo2:50}));
    await page.route('**/api/analytics/hill-score**',r=>r.fulfill({json:{ok:true,refreshing:false,stale:false,
      progress:null,retryAfter:0,issues:[],updated:anchor+'T10:00:00Z',snapshot:{start:days[0].date,end:anchor,days,activities:[]}}}));
    await page.goto('/#hill-score');
    const root=page.locator('#hill-score-root'),line=root.locator('.hill-series-line'),stops=root.locator('.hill-plot stop');
    await expect(root.locator('.hill-score b')).toHaveText('41');
    await expect(root.locator('.hill-result > div:last-child > strong')).toHaveCSS('color','rgb(255, 175, 100)');
    await expect(line.first()).toHaveCSS('stroke','rgb(255, 175, 100)');
    await expect(stops.first()).toHaveCSS('stop-color','rgb(255, 175, 100)');
    await root.locator('.hill-part').first().click();
    await expect(line.first()).toHaveCSS('stroke','rgb(255, 189, 124)');
    await root.locator('.hill-return').click();
    await expect(line.first()).toHaveCSS('stroke','rgb(255, 175, 100)');
  });
  for(const scope of ['measured','uncovered','absent'])test('VO2 class for the actual measurement date: '+scope,async({page},info)=>{
    const verified=scope==='measured';
    await page.clock.setFixedTime(new Date(anchor+'T11:00:00Z'));await mockDashboardApi(page);
    await page.route('**/api/dashboard?**',r=>{
      const p=dashboardPayload(anchor);
      if(scope!=='absent')Object.assign(p.normalized,{vo2RatingProfile:{sex:'male',bands:[{from:verified?shift(-3):anchor,to:anchor,band:30}]}});
      Object.assign(p.normalized.garminTraining.vo2Max,{history:[{date:shift(-3),value:61},{date:shift(-1),value:61}],date:shift(-1),watchValue:61});
      return r.fulfill({json:p});
    });
    await page.goto('/#vo2-max');
    const root=page.locator('#vo2-max-root'),chart=root.locator('svg.vo-data'),ratings=root.locator('.vo-ratings');
    await expect(chart.locator('line[data-join]').first()).toHaveAttribute('stroke',verified?'#c4a0ff':'#9bb7c8');
    await expect(chart.locator('polygon').first()).toHaveAttribute('fill',verified?'#c4a0ff':'#9bb7c8');
    await expect(chart.locator('[data-observed="'+anchor+'"]')).toHaveCount(0);
    if(verified){await expect(ratings.locator('[data-actual-class]')).toHaveAttribute('data-actual-class','superior'); await expect(root.locator('[data-vo-chart-grade]')).toHaveText('Superiorno'); await expect(chart.locator('line[data-join]').first()).toHaveCSS('stroke','rgb(196, 160, 255)'); await expect(chart.locator('polygon').first()).toHaveCSS('fill','rgb(196, 160, 255)'); await expect(chart.locator('polygon').first()).toHaveAttribute('fill-opacity','.27');}
    else await expect(ratings.locator('[data-actual-class],.check')).toHaveCount(0);
    if(width===390)await root.locator('.vo-plot').screenshot({path:info.outputPath(verified?'confirmed-purple.png':'unverified-neutral.png')});
    const before=await chart.innerHTML();
    await ratings.getByRole('slider').press('Home');
    await expect(ratings.locator('.sample-grade')).toHaveText('Slabo');
    expect(await chart.innerHTML()).toBe(before);
  });
 });
}

