import {expect, test, type Page} from '@playwright/test';
import {dashboardPayload, mockDashboardApi} from './fixtures';

type Sample = {zone: number; seconds: number | null};
type Window = {zones: Sample[]; unavailable?: boolean; partial?: boolean; runCount?: number; stale?: boolean};

function samples(...values: (number | null)[]): Sample[] {
  return values.map((seconds, index) => ({zone:index+1, seconds}));
}

async function setup(page: Page, fixture: () => Window, origin = '') {
  // Default blocked first so all unrelated API requests stay off the network
  // (also allows read-only inspection of the currently served frontend).
  await page.route('**/api/**', route => route.fulfill({status:404}));
  await mockDashboardApi(page);
  await page.route('**/api/analytics/training-log?*',route=>{
    const date=new URL(route.request().url()).searchParams.get('day');
    return route.fulfill({json:{ok:true,date,coverage:{},activities:[],history:[]}});
  });
  await page.route('**/api/dashboard**', route => {
    const date = new URL(route.request().url()).searchParams.get('date')!;
    const p = dashboardPayload(date);
    const window = fixture();
    Object.assign(p.normalized.training,{runCount7d:window.runCount ?? 3,heartRateZones7d:window.zones});
    Object.assign(p.sources.activities,{
      ok: !window.unavailable, partial: Boolean(window.partial),
      freshness: window.unavailable ? 'unavailable' : window.stale ? 'stale' : window.partial ? 'partial' : 'fresh',
    });
    return route.fulfill({json:p});
  });
  await page.goto(origin + '/#training-load');
  if (origin && await page.locator('#training-load-zones').count()===0) {
    await page.getByRole('button',{name:'Volumen i zone',exact:true}).click();
  } else await page.locator('#training-load-zones > summary').click();
  const card=page.locator('#zone-bars').locator('..');
  await expect(card).toBeVisible();
  await expect(page.locator('#dashboard-view-performance')).toHaveAttribute('data-rendered-date',await page.locator('#date').inputValue());
  return card;
}

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
for(const width of [320,390,1366]) test('Seven-day zone minutes and shares fit at '+width,async({page})=>{
  await page.setViewportSize({width,height:900});
  const card=await setup(page,()=>({zones:samples(2700,900,450,300,150)}));
  await expect(card.getByRole('heading',{name:'Vrijeme u HR zonama'})).toBeVisible();
  await expect(card.getByText('7 dana',{exact:true})).toBeVisible();
  await expect(card.locator('.zone-dominant-label')).toHaveText('Najviše vremena');
  await expect(card.locator('.zone-dominant-value')).toHaveText('60 % u zoni 1');
  expect(await card.locator('#zone-dominant').evaluate(bubble=>{
    const label=bubble.querySelector('.zone-dominant-label')!;
    const value=bubble.querySelector('.zone-dominant-value')!;
    return parseFloat(getComputedStyle(value).fontSize)>parseFloat(getComputedStyle(label).fontSize)
      && value.getBoundingClientRect().top>=label.getBoundingClientRect().bottom
      && bubble.scrollWidth<=bubble.clientWidth+1;
  })).toBe(true);
  await expect(card.locator('.zone-share')).toHaveText(['60 %','20 %','10 %','6,7 %','3,3 %']);
  await expect(card.locator('.zone-time')).toHaveText(['45 min','15 min','7 min','5 min','2 min']);
  await expect(card.locator('#zone-note')).toHaveText('Udio zabilježenog vremena u zonama pulsa tijekom trčanja.');
  expect(await card.locator('.zone-row').evaluateAll(nodes=>nodes.every(row=>{
    const track=row.querySelector('.zone-track')!.getBoundingClientRect();
    const share=row.querySelector('.zone-share')!.getBoundingClientRect();
    const time=row.querySelector('.zone-time')!.getBoundingClientRect();
    const bounds=row.getBoundingClientRect();
    return track.width>10 && track.right<share.left && share.right<time.left && time.right<=bounds.right+1;
  }))).toBe(true);
  expect(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&getComputedStyle(el).overflowY!=='auto')).toBe(true);
  await expect(card.getByRole('listitem')).toHaveCount(5);
  const insight=card.getByRole('complementary',{name:'Aerobna baza'});
  await expect(insight).toContainText('Većina zabilježenog vremena bila je u zonama 1–2.');
  await expect(insight.locator('.zone-insight-range')).toHaveCSS('white-space','nowrap');
  expect(await insight.evaluate(box=>{
    const rows=box.previousElementSibling!;
    const bounds=box.getBoundingClientRect();
    return rows.matches('#zone-bars') && bounds.top>rows.getBoundingClientRect().bottom
      && box.scrollWidth<=box.clientWidth+1&&getComputedStyle(box).overflowY!=='auto';
  })).toBe(true);
  if(process.env.GPS_ZONES_PREVIEW==='1'&&width===390)await card.screenshot({path:'tmp/zones-preview-390.png',animations:'disabled'});
});

test('missing zones and a positive sub-tenth keep their distinct states',async({page})=>{
  const card=await setup(page,()=>({zones:samples(10000,null,0,1),partial:true}));
  await expect(card.locator('.zone-share')).toHaveText(['>99,9 %','—','—','<0,1 %','—']);
  await expect(card.locator('.zone-time').nth(3)).toHaveText('1 s');
  await expect(card.locator('.zone-track i')).toHaveCount(2);
  await expect(card.locator('#zone-note')).toContainText('djelomična');
  await expect(card.locator('#zone-note')).toContainText('Crtica');
});
test('a five-way tie wraps within the bubble at 320 without scrolling',async({page})=>{
  await page.setViewportSize({width:320,height:900});
  const card=await setup(page,()=>({zones:samples(240,240,240,240,240)}));
  await expect(card.locator('.zone-dominant-value')).toHaveText('Po 20 % u zonama 1, 2, 3, 4 i 5');
  expect(await card.locator('#zone-dominant').evaluate(el=>el.scrollWidth<=el.clientWidth+1
    && !['scroll','auto'].includes(getComputedStyle(el).overflowY))).toBe(true);
});

test('aerobic-base insight checks a strict recorded majority, independently of rounding',async({page})=>{
  let fixture:Window = {zones:samples(2500,2500,5000,0,0)};
  const card=await setup(page,()=>fixture);
  const insight=card.locator('#zone-aerobic-insight');
  await expect(insight).toBeHidden();
  fixture={zones:samples(5001,null,4999,0,0),partial:true};
  await page.locator('#ps-prev').click();
  await expect(card.locator('.zone-dominant-value')).toHaveText('50 % u zoni 1');
  await expect(insight).toBeVisible();
  await expect(insight).toContainText('u zonama 1–2');
  fixture={zones:samples(null,0,800,400,0)};
  await page.locator('#ps-prev').click();
  await expect(card.locator('.zone-dominant-value')).toHaveText('66,7 % u zoni 3');
  await expect(insight).toBeHidden();
  fixture={zones:samples(0,0,0,0,0),runCount:0};
  await page.locator('#ps-prev').click();
  await expect(card.locator('#zone-bars')).toHaveText('Nema zabilježenih trčanja u ovih 7 dana.');
  await expect(insight).toBeHidden();
});
test('true ties are named; changing day replaces the leader; no record never yields zero percent',async({page})=>{
  let fixture:Window = {zones:samples(600,600,0,0,0)};
  const card=await setup(page,()=>fixture);
  await expect(card.locator('.zone-dominant-value')).toHaveText('Po 50 % u zonama 1 i 2');
  const old=await page.locator('#date').inputValue();
  fixture={zones:samples(200,100,800,400,0),stale:true};
  await page.locator('#ps-prev').click();
  await expect(page.locator('#date')).not.toHaveValue(old);
  await expect(card.locator('.zone-dominant-value')).toHaveText('53,3 % u zoni 3');
  await expect(card.locator('#zone-note')).toContainText('spremljeni');
  fixture={zones:samples(0,0,0,0,0),runCount:3};
  await page.locator('#ps-prev').click();
  await expect(card.locator('#zone-dominant')).toBeHidden();
  await expect(card.locator('.zone-share')).toHaveCount(0);
  await expect(card.locator('#zone-bars')).toHaveText('Nema zabilježenog vremena u zonama pulsa za ovih 7 dana.');
  fixture={zones:samples(0,0,0,0,0),runCount:0};
  await page.locator('#ps-prev').click();
  await expect(card.locator('#zone-bars')).toHaveText('Nema zabilježenih trčanja u ovih 7 dana.');
  fixture={zones:samples(2700,900,450,300,150),unavailable:true};
  await page.locator('#ps-prev').click();
  await expect(card.locator('#zone-bars')).toHaveText('Garminova povijest aktivnosti nije dostupna.');
  await expect(card.locator('#zone-dominant')).toBeHidden();
});

if(process.env.GPS_ZONES_LIVE_READONLY==='1') test('currently served asset via live navigation, with all data mocked',async({page})=>{
  const card=await setup(page,()=>({zones:samples(2700,900,450,300,150)}), 'http://127.0.0.1:8787');
  await expect(card.getByRole('heading',{name:'Vrijeme u HR zonama'})).toBeVisible();
  await expect(card.locator('#zone-dominant')).toHaveText(/Najviše vremena proveli ste u zoni 1: 60\s%\./);
  await expect(card.locator('.zone-dominant-label')).toHaveCount(0);
  await expect(card.locator('.zone-row')).toHaveCount(5);
  await expect(card.locator('.zone-time').first()).toHaveText('45 min');
});

