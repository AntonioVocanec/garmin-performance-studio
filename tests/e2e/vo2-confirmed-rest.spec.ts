
import {test,expect} from './vo2-offline-guard';
import {mockDashboardApi,dashboardPayload} from './fixtures';
const day='2026-12-19', shift=(n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
const offsets=[-364,-363,-89,-80,-70,-27,-25,-22,-12,-6,-4,-1,0];
const proven=new Set(['-363:-89','-89:-80','-70:-27','-12:-6','-6:-4']);
const dataDays=offsets.length;
for(const width of [320,390,1366]) test.describe('VO2 confirmed rest '+width,()=>{
  test.use({hasTouch:width<600});
  test('warm archive checks every gap, with no added lookup or measured point',async({page,context,baseURL})=>{
    const origin=new URL(baseURL!).origin;
    await context.route('**/*',r=>{
      const req=r.request(),url=new URL(req.url());
      return url.origin===origin&&req.method()==='GET'&&!url.pathname.startsWith('/api/')?r.continue():r.abort();
    });
    await page.setViewportSize({width,height:900});
    await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
    await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}));
    await mockDashboardApi(page);
    await page.route('**/api/dashboard?**',r=>{
      const chosen=new URL(r.request().url()).searchParams.get('date')!;
      const p=dashboardPayload(chosen);
      p.normalized.garminTraining.vo2Max=null as never;
      return r.fulfill({json:p});
    });
    let logs=0,vo2=0;
    const late=width===320;
    let releaseArchive!:()=>void;
    const permit=late?new Promise<void>(resolve=>{releaseArchive=resolve;}):Promise.resolve();
    const coverage=Object.fromEntries(Array.from({length:365},(_,i)=>[shift(-i),![-2,-26,-75].includes(-i)]));
    await page.route('**/api/analytics/training-log?**',async r=>{
      logs++;
      await permit;
      return r.fulfill({json:{ok:true,date:day,coverage,history:[],activities:[
        {id:'sauna-case',date:shift(-5),type:'sauna',isRun:false},
        {id:'run-case',date:shift(-24),type:'running',isRun:true},
        {id:'untyped-case',date:shift(-15),type:null,isRun:false}
      ]}});
    });
    await page.route('**/api/analytics/vo2-history?**',r=>{
      vo2++;
      return r.fulfill({json:{sport:'running',scope:'account-sport',source:'local-dated-archive',
        initialized:true,windowStart:shift(-364),windowEnd:day,windowDays:365,dataDays,date:day,watchValue:58,
        history:Array.from({length:365},(_,i)=>{
          const index=offsets.indexOf(i-364);
          return {date:shift(i-364),value:index<0?null:57+index/10};
        })}});
    });
    const requested=page.waitForRequest('**/api/analytics/training-log?**');
    await page.goto('/#training-load');
    await requested;
    if(!late)await expect(page.locator('#ps-summary .ps-latest')).toBeVisible();
    await page.evaluate(()=>location.hash='vo2-max');
    const root=page.locator('#vo2-max-root'), chart=root.locator('svg.vo-data');
    try{
      await expect(root.getByRole('button',{name:'7 dana',exact:true})).toHaveAttribute('aria-pressed','true');
      if(late)await expect(chart.locator('[data-join=confirmed-rest]')).toHaveCount(0);
    }finally{
      if(late)releaseArchive();
    }
    await expect(chart.locator('[data-join=confirmed-rest]')).toHaveCount(1);
    for (const length of [7,28,90,365]) {
      await root.getByRole('button',{name:length+' dana',exact:true}).click();
      const points=offsets.filter(d=>d>=1-length);
      const edges=points.slice(1).flatMap((b,i)=>{
        const a=points[i],adj=b-a===1,rest=proven.has(a+':'+b);
        return [{a,b,kind:adj?'adjacent':rest?'confirmed-rest':'visual-gap',dash:null}];
      });
      const lines=chart.locator('line[data-join]:not([data-join="range-entry"])');
      await expect(lines).toHaveCount(edges.length);
      expect(await lines.evaluateAll((els,period)=>els.map(el=>{
        const offset=(attr:string)=>Math.round(parseFloat(el.getAttribute(attr)!)/100*(period-1))-(period-1);
        return {a:offset('x1'),b:offset('x2'),kind:el.getAttribute('data-join'),dash:el.getAttribute('stroke-dasharray')};
      }),length)).toEqual(edges);
      await expect(chart.locator('circle[data-observed]')).toHaveCount(points.length);
      await expect(chart.locator('[data-vo-area]:not([data-vo-area="range-entry"])')).toHaveCount(edges.length);
      await expect(chart.locator('circle[data-observed]').last()).toHaveAttribute('data-observed',day);
      await expect(root.getByRole('button',{name:length+' dana',exact:true})).toHaveAttribute('aria-pressed','true');
      expect(await root.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
      if(length===7) {
        const input=root.getByRole('slider',{name:'Odaberi dan na grafu'});
        await input.scrollIntoViewIfNeeded();
        const b=(await input.boundingBox())!;
        if(width<600)await page.touchscreen.tap(b.x+b.width/6,b.y+b.height/2);
        else await page.mouse.click(b.x+b.width/6,b.y+b.height/2);
        await expect(root.locator('.vo-selector strong')).toHaveText('Bez zapisa');
        await expect(input).toHaveAttribute('aria-valuetext',/14\. 12\. 2026.*bez zapisa/);
        await root.getByRole('button',{name:'Svi dani',exact:true}).click();
        await expect(root.locator('tbody tr').filter({hasText:'14. 12. 2026.'})).toContainText('Bez zapisa');
        await root.getByRole('button',{name:/Prikaži graf/}).click();
      }
    }
    await expect(root).toContainText('Dionica bez točke nije novo mjerenje.');
    expect(vo2).toBe(1);
    expect(logs).toBe(1); // issued by Summary, never VO2 or changing a period
  });
});
test('direct VO2 visually bridges an unknown interval but does not request activities on its unmeasured days',async({page})=>{
  await page.setViewportSize({width:390,height:900});
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}));
  await mockDashboardApi(page);
  let logs=0;
  await page.route('**/api/analytics/training-log?**',r=>{logs++;return r.fulfill({json:{ok:false}});});
  await page.route('**/api/analytics/vo2-history?**',r=>r.fulfill({json:{
    sport:'running',scope:'account-sport',source:'local-dated-archive',initialized:true,
    windowStart:shift(-364),windowEnd:day,windowDays:365,dataDays:2,date:day,
    history:Array.from({length:365},(_,i)=>({date:shift(i-364),value:[360,363].includes(i)?57:null}))
  }}));
  await page.route('**/api/dashboard?**',r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!;
    const p=dashboardPayload(d);p.normalized.garminTraining.vo2Max=null as never;return r.fulfill({json:p});
  });
  await page.goto('/#vo2-max');
  const root=page.locator('#vo2-max-root');
  await expect(root.locator('circle[data-observed]')).toHaveCount(2);
  await expect(root.locator('[data-join=visual-gap]')).toHaveAttribute('x1','40%');
  await expect(root.locator('[data-join=visual-gap]')).toHaveAttribute('x2','100%');
  await expect(root.locator('[data-vo-area=visual-gap]')).toHaveCount(1);
  const slider=root.locator('.vo-plot input');
  for(const key of ['Home','ArrowRight']){
    await slider.press(key);
    await expect(root.locator('.vo-selector strong')).toHaveText('Bez zapisa');
    await expect(slider).toHaveAttribute('aria-valuetext',/bez zapisa/);
    await expect(root.locator('[data-chart-day-activities]')).toBeHidden();
  }
  await expect(root.locator('[data-join=confirmed-rest]')).toHaveCount(0);
  expect(logs).toBe(0);
  await slider.press('ArrowRight'); // measured day is selectable with its own local lookup
  await expect(root.locator('[data-chart-day-activities] [role=status]')).toContainText('nije dostupna');
  expect(logs).toBe(1);
  await slider.press('ArrowRight'); // internal unmeasured day hides the chooser
  await expect(root.locator('.vo-selector strong')).toHaveText('Bez zapisa');
  await expect(root.locator('[data-chart-day-activities]')).toBeHidden();
  await slider.press('End');
  await expect(root.locator('.vo-selector strong')).toHaveText('57');
  await expect(slider).toHaveAttribute('aria-valuetext',/18\. 12\. 2026.*57/);
  await expect(root.getByRole('button',{name:'Sljedeći dan na grafu',exact:true})).toBeDisabled();
});

