import { expect, test } from '@playwright/test';
import { dashboardPayload, mockDashboardApi } from './fixtures';

test.use({serviceWorkers:'block'});

function syntheticProfiles(end:string,oxygen=97) {
  return Array.from({length:28}, (_,i) => {
    const date = new Date(Date.parse(end)-(27-i)*86400000).toISOString().slice(0,10);
    return {date,average:oxygen,hours:Array.from({length:24}, (_,hour) => ({
      date,hour,spo2:oxygen,elevation:120+i,samples:[0,6,12,18,24].map(t=>[t,120+i])
    }))};
  });
}

test.beforeEach(async ({page}) => {
  await mockDashboardApi(page);
  await page.route('**/api/analytics/health?**',r=>{
    const q=new URL(r.request().url()).searchParams;
    const start=q.get('start')!,end=q.get('end')!;
    const expectedDays=1+(Date.parse(end)-Date.parse(start))/86400000;
    return r.fulfill({json:{ok:true,start,end,rows:[],coverage:{
      daySpO2:{source:'dailySummaries',scopeAvailable:true,expectedDays,missingDates:[]}
    }}});
  });
  await page.route('**/api/pulse-ox**', route => route.fulfill({json:{ok:false}}));
  await page.route('**/api/dashboard**', route => {
    const date = new URL(route.request().url()).searchParams.get('date')!;
    const payload = dashboardPayload(date);
    const failed = date === '2026-03-02';
    Object.assign(payload.sources, {dailySummaries: {ok:!failed}});
    Object.assign(payload.normalized, {
      dailySummary:{date, daySpO2:date === '2026-03-03' ? 94 : 96, daySpO2Latest:99},
      recoveryTrends:[],
    });
    return route.fulfill({json:payload});
  });
});

test('opening Pulse Ox preserves the shared navigation and page width', async ({page}) => {
  await page.goto('/#view-performance');
  const link = page.locator('.quick-nav a[href="#pulse-ox-acclimation"]');
  await expect(link).toBeVisible();
  const overflow = () => page.locator('.quick-nav-links').evaluate(el => el.scrollWidth-el.clientWidth);
  const before = await overflow();
  await link.click();
  await expect(page.locator('#pulse-ox-panel')).toHaveAttribute('open','');
  await expect(page.locator('#pulse-ox-root .ox')).toBeAttached();
  expect(await overflow()).toBeLessThanOrEqual(before+1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width+1);
});

test('direct link uses the selected dashboard date and clears unavailable data', async ({page}) => {
  await page.goto('/#pulse-ox-acclimation');
  const panel = page.locator('#pulse-ox-panel');
  await expect(page.getByRole('tab', {name:'Trening & Load'})).toHaveAttribute('aria-selected','true');
  await expect(panel).toHaveAttribute('open','');
  await expect(panel.locator('.stats strong').first()).toHaveText(/96\s*%/);
  await expect(panel.locator('.stats strong').last()).toHaveText(/99\s*%/);
  await page.locator('#date').fill('2026-03-03');
  await page.locator('#date').press('Tab');
  await expect(panel.locator('.reading')).toContainText('94 %');
  await page.locator('#date').fill('2026-03-02');
  await page.locator('#date').press('Tab');
  await expect(panel.locator('[role=status]')).toContainText('nisu dostupni');
  await expect(panel.locator('.empty')).toBeVisible();
  await expect(panel.locator('.stats')).not.toContainText(/99\s*%/);
  await expect(panel.getByRole('slider')).toHaveCount(0);
  await expect(panel.getByRole('button',{name:'Simulacija uspona'})).toHaveCount(0);
  await expect(panel.getByText(/izmišljenim podacima/i)).toHaveCount(0);
});

for (const average of [96,null]) test('hourly source works independently and preserves altitude through oxygen gaps, average '+average, async ({page}) => {
  await page.route('**/api/dashboard**', route => {
    const date = new URL(route.request().url()).searchParams.get('date')!;
    const payload = dashboardPayload(date);
    Object.assign(payload.sources, {dailySummaries:{ok:false}, spo2:{ok:true}});
    const hours = Array.from({length:24}, (_, hour) => ({
      date, hour, spo2:hour === 4 ? 96 : null, elevation:100+hour, samples:[[0,100+hour]]
    }));
    Object.assign(payload.normalized,{pulseOx:{date,hours,average}});
    return route.fulfill({json:payload});
  });
  await page.goto('/#pulse-ox-acclimation');
  const panel = page.locator('#pulse-ox-panel');
  await panel.getByRole('button',{name:'Po satu',exact:true}).click();
  await expect(panel.locator('.reading')).toContainText('96 %');
  await panel.locator('.ox').getByRole('slider').press('ArrowRight');
  await expect(panel.locator('.reading')).toContainText('Nema mjerenja SpO₂');
  await expect(panel.locator('.reading')).toContainText('105 m');
  await panel.locator('.samples summary').click();
  await expect(panel.locator('.samples b')).toHaveText('105 m');
  await panel.locator('.ox .periods').getByText('7 dana',{exact:true}).click();
  if(average===null)await expect(panel.locator('.empty')).toBeVisible();
  else{
    await expect(panel.locator('.reading')).toContainText('96 %');
    await expect(panel.locator('.stats strong').nth(2)).toHaveText(/1\s*\/\s*7/);
  }
});

test('does not round a small change down to no change', async ({page}) => {
  await page.route('**/api/dashboard**', route => {
    const date = new URL(route.request().url()).searchParams.get('date')!;
    const payload = dashboardPayload(date);
    const recoveryTrends = Array.from({length:56}, (_, i) => ({
      date:new Date(Date.parse(date) - i * 86400000).toISOString().slice(0,10),
      daySpO2:i === 0 ? 98 : 97
    }));
    Object.assign(payload.normalized,{recoveryTrends, dailySummary:{date}});
    return route.fulfill({json:payload});
  });
  await page.goto('/#pulse-ox-acclimation');
  const panel = page.locator('#pulse-ox-panel');
  await panel.locator('.ox .periods').getByText('28 dana',{exact:true}).click();
  await expect(panel.locator('.change')).toContainText('Porast manji od 0,1 postotnog boda');
});

test('opens on demand with measured readings only on mobile', async ({page}) => {
  await page.setViewportSize({width:360,height:800});
  await page.goto('/');
  await page.getByRole('tab',{name:'Trening & Load'}).click();
  const panel = page.locator('#pulse-ox-panel');
  await expect(panel.locator('.ox')).toHaveCount(0);
  await page.locator('.quick-nav a[href="#pulse-ox-acclimation"]').click();
  await expect(panel.locator('.reading')).toContainText('96 %');
  await expect(panel.getByRole('button',{name:'Simulacija uspona'})).toHaveCount(0);
  await expect(panel.getByText(/izmišljenim podacima/i)).toHaveCount(0);
  await expect(panel.locator('.source')).toContainText('Garmin');
  await expect(panel.locator('.reading')).toContainText('96 %');
  await expect(panel.locator('.alt')).toHaveCount(0);
  await panel.locator('.ox .periods').getByText('28 dana',{exact:true}).click();
  await expect(panel.locator('tbody tr').first()).not.toBeVisible();
  await panel.getByText('Tablica mjerenja').click();
  await expect(panel.locator('tbody tr')).toHaveCount(28);
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});

test('personal analysis is loaded only on demand and is scoped to the current date', async ({page}) => {
  let reads = 0;
  await page.route('**/api/pulse-ox**', route => {
    const end = new URL(route.request().url()).searchParams.get('date')!;
    if (++reads > 1) return route.fulfill({json:{ok:false}});
    const profiles = syntheticProfiles(end);
    return route.fulfill({json:{ok:true,profiles,analysis:{end,earlier:[],native:null}}});
  });
  await page.goto('/#view-performance');
  const panel = page.locator('#pulse-ox-panel');
  await expect(panel).toBeAttached();
  expect(reads).toBe(0);
  await page.locator('.quick-nav a[href="#pulse-ox-acclimation"]').click();
  await expect(panel.getByRole('button',{name:'7 noći',exact:true})).toHaveAttribute('aria-pressed','true');
  await panel.getByRole('button',{name:'Sve dostupne'}).click();
  await expect(panel.locator('.metrics strong').last()).toHaveText(/27\s*\/\s*27/);
  await expect(panel.locator('.metrics strong').first()).toHaveText(/97\s*%/);
  await panel.getByRole('checkbox').check();
  await page.setViewportSize({width:360,height:800});
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await panel.getByRole('button',{name:'Mjerenja',exact:true}).click();
  await panel.getByRole('button',{name:'Po satu',exact:true}).click();
  await expect(panel.locator('.date-picker option')).toHaveCount(28);
  await panel.getByText('Osobna analiza',{exact:true}).click();
  await expect(panel.getByRole('checkbox')).toBeChecked();
  await page.locator('#date').fill('2026-03-03');
  await page.locator('#date').press('Tab');
  await expect(panel.locator('.reading')).toContainText('94 %');
  await expect(panel.locator('.analysis')).toHaveCount(0);
  expect(reads).toBe(2);
});

test('preserves range, day, hour, height visibility and filters across personal views', async ({page}) => {
  const requests:string[] = [];
  await page.route('**/api/pulse-ox**', route => {
    const end = new URL(route.request().url()).searchParams.get('date')!;
    requests.push(end);
    const profiles = syntheticProfiles(end,end==='2026-03-03'?93:97);
    return route.fulfill({json:{ok:true,profiles,analysis:{end,earlier:[],native:null}}});
  });
  await page.goto('/#pulse-ox-acclimation');
  const panel = page.locator('#pulse-ox-panel');
  const button = (name:string) => (name.endsWith(' dana') ? panel.locator('.ox') : panel).getByRole('button',{name,exact:true});
  const ox = panel.locator('.ox');
  const graph = ox.getByRole('slider');
  const visibility = ox.locator('.legend button');
  const reading = ox.locator('.reading');
  const day = ox.locator('.date-picker select');
  await panel.getByRole('checkbox').check();
  await panel.locator('.date select').selectOption({index:4});
  const night = await panel.locator('.date select').inputValue();
  const metrics = await panel.locator('.metrics').innerText();
  await button('Mjerenja').click();
  await button('28 dana').click();
  await graph.press('Home');
  await graph.press('ArrowRight');
  const earlier = await reading.innerText();
  await expect(button('Simulacija uspona')).toHaveCount(0);
  await button('Osobna analiza').click();
  await button('Mjerenja').click();
  await expect(button('28 dana')).toHaveAttribute('aria-pressed','true');
  await expect(reading).toHaveText(earlier);
  await expect(visibility).toHaveAttribute('aria-pressed','true');
  await graph.hover();
  await expect(graph).toHaveAttribute('aria-valuenow','2');
  await ox.locator('.drill').click();
  await expect(day).toHaveValue('1');
  await graph.press('Home');
  await graph.press('PageUp');
  await visibility.click();
  const hour = await reading.innerText();
  await button('Osobna analiza').click();
  await button('Mjerenja').click();
  await expect(visibility).toHaveAttribute('aria-pressed','false');
  await expect(day).toHaveValue('1');
  await expect(reading).toHaveText(hour);
  await button('Osobna analiza').click();
  await expect(panel.getByRole('checkbox')).toBeChecked();
  await expect(panel.locator('.date select')).toHaveValue(night);
  expect(await panel.locator('.metrics').innerText()).toBe(metrics);
  await button('Mjerenja').click();
  await expect(reading).toHaveText(hour);
  await page.getByRole('tab',{name:'Pregled',exact:true}).click();
  await page.locator('#date').fill('2026-03-03');
  await page.locator('#date').press('Tab');
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date','2026-03-03');
  expect(requests).toHaveLength(1);
  await page.getByRole('tab',{name:'Trening & Load'}).click();
  await page.locator('.quick-nav a[href="#pulse-ox-acclimation"]').click();
  await expect(button('Simulacija uspona')).toHaveCount(0);
  await button('Po satu').click();
  await expect(day).toHaveValue('27');
  await expect(reading).toContainText('93 %');
  expect(requests).toHaveLength(2);
  expect(requests[1]).toBe('2026-03-03');
});

test('personal metrics fill the summary and keep numbers and units together', async ({page}) => {
  await page.route('**/api/pulse-ox**', route => {
    const end = new URL(route.request().url()).searchParams.get('date')!;
    const profiles = syntheticProfiles(end,97.25);
    const earlier = Array.from({length:110},(_,i)=>{
      const date = new Date(Date.parse(end)-(137-i)*86400000).toISOString().slice(0,10);
      const hours = [0,1,2,3,4,21,22,23].map(hour=>({
        date,hour,spo2:i%2 ? 96.9 : 97.7,elevation:139.6,sampleCount:5
      }));
      return {date,hours};
    });
    return route.fulfill({json:{ok:true,profiles,analysis:{end,earlier,native:null}}});
  });
  await page.goto('/#pulse-ox-acclimation');
  const metrics = page.locator('#pulse-ox-root .metrics');
  await page.locator('#pulse-ox-root').getByRole('button',{name:'Sve dostupne'}).click();
  await expect(metrics.locator('strong').last()).toHaveText(/137\s*\/\s*137/);
  for (const width of [320,390,400,768,864,1197,1366,1920]) {
    await page.setViewportSize({width,height:900});
    await expect.poll(()=>metrics.evaluate(row=>{
      const card = row.closest('article')!;
      const box = row.getBoundingClientRect();
      const morning = card.querySelector('.current-night')!.getBoundingClientRect();
      return box.width > card.clientWidth * .85 && box.bottom <= morning.top &&
        [...row.querySelectorAll('strong')].every(value=>
          value.scrollWidth <= value.clientWidth+1 &&
          value.getBoundingClientRect().height <= parseFloat(getComputedStyle(value).lineHeight)+1);
    }),{message:'Unbroken, full-width metrics at '+width}).toBe(true);
  }
});

test.describe('Pulse Ox container and navigation', () => {
  test.use({hasTouch:true});
  for (const width of [320,390,768,1366,1440,1920]) {
    test('direct link, touch and keyboard at '+width, async ({page}) => {
      await page.setViewportSize({width,height:900});
      await page.route('**/api/pulse-ox**', route => {
        const end = new URL(route.request().url()).searchParams.get('date')!;
        const profiles = syntheticProfiles(end).slice(0,-1);
        return route.fulfill({json:{ok:true,partial:true,profiles,analysis:{end,earlier:[],native:null}}});
      });
      await page.goto('/#pulse-ox-acclimation');
      const panel = page.locator('#pulse-ox-panel');
      const fits = async () => {
        await expect.poll(()=>panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
      };
      await expect(panel.locator('.analysis')).toBeVisible();
      await expect(panel.locator('.metrics p').last()).toBeVisible();
      await fits();
      await panel.locator(':scope > summary').tap();
      await expect(panel).not.toHaveAttribute('open','');
      await page.locator('.quick-nav a[href="#pulse-ox-acclimation"]').tap();
      await expect(panel).toHaveAttribute('open','');
      await panel.getByRole('button',{name:'Mjerenja',exact:true}).press('Enter');
      await panel.getByRole('button',{name:'Po satu',exact:true}).tap();
      await expect(panel.locator('.ox [role=status]').filter({hasText:'nema satnih mjerenja'})).toBeVisible();
      const plot = panel.locator('.ox .plot');
      await plot.press('Home');
      await expect(plot).toHaveAttribute('aria-valuenow','1');
      await plot.tap({position:{x:120,y:110}});
      await expect(plot).not.toHaveAttribute('aria-valuenow','1');
      await panel.getByText('Tablica mjerenja',{exact:true}).tap();
      await fits();
      await panel.locator('tbody tr').nth(7).locator('button').tap();
      await expect(plot).toHaveAttribute('aria-valuenow','8');
      await expect(panel.locator('.reading')).toContainText('07:00');
      await expect(panel.getByRole('button',{name:'Simulacija uspona'})).toHaveCount(0);
      await expect(panel.locator('.ox .source')).toContainText('Garmin');
      await fits();
    });
  }
});

test('refreshes visible Pulse Ox with the same day and hour, pauses when closed', async ({page}) => {
  await page.clock.install();
  let calls=0;
  await page.route('**/api/pulse-ox**', route => {
    const end = new URL(route.request().url()).searchParams.get('date')!;
    const profiles = syntheticProfiles(end,++calls===1?97:95);
    if(calls>1) profiles.shift();
    return route.fulfill({json:{ok:true,profiles,analysis:{end,earlier:[],native:null}}});
  });
  await page.goto('/#pulse-ox-acclimation');
  const panel=page.locator('#pulse-ox-panel');
  await panel.locator('nav button').last().click();
  await panel.getByRole('button',{name:'Po satu',exact:true}).click();
  const day=panel.locator('.date-picker select');
  await day.selectOption('4');
  const initialDay=await day.locator('option:checked').textContent();
  const plot=panel.locator('.ox .plot');
  await plot.press('Home');
  await plot.press('ArrowRight');
  const reading=panel.locator('.reading');
  await expect(reading).toContainText('97 %');
  await page.clock.fastForward(302000);
  await expect(reading).toContainText('95 %');
  await expect(day.locator('option:checked')).toHaveText(initialDay!);
  await expect(plot).toHaveAttribute('aria-valuenow','2');
  await panel.locator(':scope > summary').click();
  await page.clock.fastForward(302000);
  expect(calls).toBe(2);
  await panel.locator(':scope > summary').click();
  await expect.poll(()=>calls).toBe(3);
  await page.getByRole('tab',{name:'Pregled',exact:true}).click();
  await page.clock.fastForward(302000);
  expect(calls).toBe(3);
});

for (const width of [390,1366,1920]) {
  test('Overview, Hill, Health and Pulse preserve each other at '+width, async ({page}) => {
    await page.setViewportSize({width,height:844});
    await page.emulateMedia({reducedMotion:'reduce'});
    const days=Array.from({length:90},(_,i)=>({
      date:new Date(Date.UTC(2025,5,i+1)).toISOString().slice(0,10),score:55,strength:12,endurance:27,vo2:51
    }));
    const end=days[89].date;
    await page.route('**/api/analytics/hill-score**',route=>route.fulfill({json:{
      ok:true,refreshing:false,stale:false,issues:[],retryAfter:0,updated:end+'T08:30:00Z',
      snapshot:{start:days[0].date,end,days,activities:[]}
    }}));
    const report=page.locator('#health-status #health-status-panel[open] #health-status-root .night-report');
    const hill=page.locator('#hill-score-panel[open] #hill-score-root .hill-v2 .hill-score b');
    const nav=async(id:string)=>page.locator('.quick-nav a[href="#'+id+'"]').click();
    await page.route('**/api/pulse-ox**', route => {
      const end = new URL(route.request().url()).searchParams.get('date')!;
      const profiles = syntheticProfiles(end);
      // The older response contains only night slots with counts, never a full day.
      const date = new Date(Date.parse(profiles[0].date)-86400000).toISOString().slice(0,10);
      const hours = [0,1,2,3,4,21,22,23].map(hour=>({date,hour,spo2:97,elevation:120,sampleCount:5}));
      return route.fulfill({json:{ok:true,profiles,analysis:{end,earlier:[{date,hours}],native:null}}});
    });
    const panel = page.locator('#pulse-ox-panel[open] #pulse-ox-root');
    const overview = page.locator('.v1 .v1-section').first();
    const shape = () => report.locator('.hs-name').evaluateAll(nodes=>nodes.map(el=>{
      const css = getComputedStyle(el);
      return [css.fontSize,css.position,css.color,el.getBoundingClientRect().width];
    }));
    await page.goto('/#view-overview');
    await expect(overview).toBeVisible();
    await page.locator('#dashboard-tab-performance').click();
    await nav('hill-score');
    await expect(hill).toHaveText('55');
    await nav('health-status');
    await expect(report.locator('.hs-row')).toHaveCount(5);
    const before = await shape();
    await nav('pulse-ox-acclimation');
    await panel.getByRole('button',{name:'28 noći'}).click();
    await expect(panel.locator('.metrics strong').last()).toHaveText(/28\s*\/\s*28/);
    await panel.getByRole('checkbox').check();
    await panel.locator('nav button').last().click();
    await panel.getByRole('button',{name:'Po satu',exact:true}).click();
    await expect(panel.locator('.date-picker option')).toHaveCount(28);
    await expect(panel.locator('.reading')).toContainText('97 %');
    await nav('health-status');
    await expect(report).toBeVisible();
    expect(await shape()).toEqual(before);
    await nav('hill-score');
    await expect(hill).toHaveText('55');
    await expect(page.locator('#hill-score .hill-hero time')).toHaveAttribute('datetime',end);
    await page.locator('#dashboard-tab-overview').click();
    await expect(overview).toBeVisible();
    await page.locator('#dashboard-tab-performance').click();
    await nav('pulse-ox-acclimation');
    await expect(panel.locator('.reading')).toContainText('97 %');
    await panel.locator('nav button').first().click();
    await expect(panel.getByRole('checkbox')).toBeChecked();
    await page.locator('#dashboard-tab-overview').click();
    await expect(overview).toBeVisible();
    await page.goto('/#pulse-ox-acclimation');
    await page.reload();
    await expect(panel.locator('.metrics')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
  });
}

test('Pulse Ox chart labels and lines stay readable in both Studio themes',async({page})=>{
  await page.route('**/api/pulse-ox**', r=>{
    const end=new URL(r.request().url()).searchParams.get('date')!;
    return r.fulfill({json:{ok:true,partial:true,profiles:syntheticProfiles(end),analysis:{end,earlier:[],native:null}}});
  });
  await page.goto('/#pulse-ox-acclimation');
  const panel=page.locator('#pulse-ox-panel');
  await expect(panel.locator('.analysis')).toBeVisible();
  await panel.getByRole('button',{name:'Mjerenja',exact:true}).click();
  const plot=panel.locator('.plot:visible').first();
  await expect(plot.locator('path[data-series=spo2]')).toBeAttached();
  for(const theme of ['dark','light']){
    if(theme==='light')await page.locator('#studio-theme').click();
    await expect(page.locator('html')).toHaveCSS('color-scheme',theme);
    await expect.poll(()=>plot.evaluate(el=>{
      let bg='transparent';
      for(let node:Element|null=el;node;node=node.parentElement){
        const c=getComputedStyle(node).backgroundColor;
        if(c.startsWith('rgb(')){bg=c;break}
      }
      const light=(rgb:string)=>rgb.match(/\d+/g)!.slice(0,3).reduce((sum,v,i)=>{
        const c=Number(v)/255;
        return sum+(.04045>=c?c/12.92:((c+.055)/1.055)**2.4)*[.2126,.7152,.0722][i];
      },0);
      const contrast=(rgb:string)=>{
        const [a,b]=[light(rgb),light(bg)].sort((x,y)=>y-x);
        return (a+.05)/(b+.05);
      };
      const labels=[...el.querySelectorAll('svg text')],lines=[...el.querySelectorAll('path[data-series]')];
      return labels.length>2 && lines.length>0 && labels.every(n=>contrast(getComputedStyle(n).fill)>=4.5)
        && lines.every(n=>contrast(getComputedStyle(n).stroke)>=3);
    })).toBe(true);
  }
});
