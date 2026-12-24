import { expect, test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

// Keep WebKit API requests under Playwright routing after the first navigation.
test.use({serviceWorkers:'block'});

function response(score:number) {
  const days = Array.from({length:90}, (_,i)=>({
    date:new Date(Date.UTC(2026,1,1+i)).toISOString().slice(0,10), score,
    strength:12, endurance:27, vo2:51
  }));
  const activities = [1,2].map(n=>({
    key:'activity'+n, date:days[89].date, kind:'run', distance:400, gain:n*4, covered:400,
    profile:[0,n*4,n*4,n*4,n*4],
    climbs:[{start:0,length:100,gain:n*4,seconds:40,hr:122,bins:[[n*4,40,122]]}]
  }));
  return {
    ok:true, updated:'2026-05-01T10:00:'+score+'+02:00', refreshing:false,
    progress:null, retryAfter:0, issues:[], message:null, stale:false,
    snapshot:{start:days[0].date,end:days[89].date,days,activities}
  };
}

test('Hill Score keeps the selected activity while polling, pauses when closed and recovers after failure', async ({page})=>{
  await page.clock.install();
  await mockDashboardApi(page);
  let result:unknown = {...response(54),snapshot:null,updated:null,refreshing:true,progress:{done:4,total:12}};
  const calls:string[] = [];
  await page.route('**/api/analytics/hill-score**',route=>{
    calls.push(route.request().url());
    return result ? route.fulfill({json:result}) : route.abort();
  });
  await page.goto('/#hill-score');
  const root = page.locator('#hill-score-root');
  const refresh = root.locator('.hill-sync button');
  const score = root.locator('.hill-score b');
  const summary = page.locator('#hill-score-panel > summary');
  await expect(root).toContainText('4/12');
  await expect(root).not.toContainText('Ogledni podaci');
  await expect(refresh).toBeDisabled();
  result = response(55);
  await page.clock.fastForward(3000);
  await expect(score).toHaveText('55');
  await root.locator('.hill-personal-picker').selectOption('1');
  result = response(56);
  await refresh.click();
  await expect(score).toHaveText('56');
  expect(calls.at(-1)).toContain('force=true');
  await expect(root.locator('.hill-personal-picker')).toHaveValue('1');
  await expect(root.locator('.hill-personal-segment')).toContainText('+8 m');
  await summary.click();
  const n=calls.length;
  await page.clock.fastForward(62000);
  expect(calls.length).toBe(n);
  result = null;
  await summary.click();
  await expect(root).toContainText('Veza s aplikacijom nije dostupna');
  await expect(score).toHaveText('56');
  result = {...response(57), stale:true, message:'Privremeno nedostupno'};
  await page.clock.fastForward(32000);
  await expect(root).toContainText('Privremeno nedostupno');
  result = response(58);
  await page.clock.fastForward(62000);
  await expect(score).toHaveText('58');
  await expect(root).not.toContainText('Privremeno nedostupno');
});


test.describe('Hill Score and Health Status with both styles loaded', () => {
  test.use({hasTouch:true, reducedMotion:'reduce'});
  for (const width of [320,390,768,1366,1440,1920]) {
    for (const first of ['hill-score','health-status']) {
      test(first+' first at '+width, async ({page})=>{
        await page.setViewportSize({width,height:860});
        await mockDashboardApi(page);
        const result = response(55);
        const {days} = result.snapshot;
        const payload = {...result,snapshot:{...result.snapshot,
          days:days.map((d,i)=>i===88 ? {...d,score:null} : d)
        }};
        const errors:string[] = [];
        page.on('pageerror', e=>errors.push(e.message));
        await page.route('**/api/analytics/hill-score**',r=>r.fulfill({json:payload}));
        await page.goto('/#'+first);
        await expect(page.locator('#date')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
        const original = await page.locator('#date').inputValue();
        const hill = page.locator('#hill-score-root');
        const names = page.locator('#health-status .hs-name');
        const go = async (id:string) => {
          await page.locator('.quick-nav a[href="#'+id+'"]').click();
          await expect(page.locator('#'+id+'-panel')).toHaveAttribute('open','');
        };
        const checkHealth = async () => {
          await expect(names).toHaveCount(5);
          return names.evaluateAll(nodes => nodes.map(n=>{
            const amount = n.parentElement!.querySelector('.hs-amount')!;
            const label = n.getBoundingClientRect(), value = amount.getBoundingClientRect();
            if (getComputedStyle(n).position==='absolute' || label.width<65 || value.width<15 ||
                label.right>value.left+1 || value.right>n.parentElement!.getBoundingClientRect().right+1)
              throw Error('Health Status label or value collapsed or overlaps');
            return Math.round(label.width);
          }));
        };
        const before = first==='health-status' ? await checkHealth() : null;
        if (before) await go('hill-score');
        await expect(hill.locator('.hill-score b')).toHaveText('55');
        await expect(hill.locator('.hill-scale i')).toHaveCount(6);
        await expect(hill.locator('.hill-scale b')).toBeVisible();
        const plot = hill.locator('.hill-plot');
        const slider = plot.locator('input');
        for (const name of ['Snaga','Izdržljivost','VO₂ max']) {
          const card = hill.getByRole('button',{name:new RegExp('Prikaži trend · '+name)});
          await card.tap();
          await expect(card).toHaveAttribute('aria-pressed','true');
          await expect(hill.locator('.hill-trend h2')).toContainText(name);
        }
        await hill.locator('.hill-return').press('Enter');
        await expect(hill.locator('.hill-trend h2')).toBeFocused();
        await expect(hill.locator('.hill-trend h2')).toContainText('Hill Score');
        for (const n of [28,90,7]) {
          await hill.getByRole('button',{name:n+' dana'}).click();
          await expect(slider).toHaveAttribute('max',String(n-1));
          await expect(plot.locator('.hill-gap')).toHaveCount(1);
          await expect(plot.locator('.hill-grid')).toHaveCount(5);
          expect(await plot.evaluate(el=>{
            const box = el.getBoundingClientRect();
            const ticks = Array.from(el.querySelectorAll('.hill-grid span')).map(t=>t.getBoundingClientRect());
            return ticks.every((t,i)=>t.height<25 && t.right<box.left && t.left>=0 &&
              Math.abs(t.top+t.height/2-(box.bottom-box.height*i/4))<3);
          })).toBe(true);
        }
        await slider.tap();
        await expect(slider).toHaveValue('3');
        await slider.click({position:{x:1,y:25}});
        await expect(slider).toHaveValue('0');
        await slider.press('End');
        await slider.press('ArrowLeft');
        await expect(slider).toBeFocused();
        await expect(hill.locator('.hill-score b')).toHaveText('—');
        await expect(hill.locator('.hill-readout')).toContainText('Bez mjerenja');
        await hill.locator('.hill-heading button').press('Enter');
        await expect(hill.locator('#hill-personal')).toBeFocused();
        const pick = hill.locator('.hill-personal-picker');
        await pick.selectOption('1');
        await expect(hill.locator('.hill-personal-segment')).toContainText('+8 m');
        const profile = hill.locator('.hill-personal-profile');
        const originalProfile = await profile.innerHTML();
        await hill.locator('.hill-guide summary').last().click();
        await hill.locator('.hill-slope input').last().press('Home');
        await expect(hill.locator('.hill-slope output')).toContainText('0 % · Ispod praga');
        await expect(hill.locator('.hill-score b')).toHaveText('55');
        await expect(pick).toHaveValue('1');
        expect(await profile.innerHTML()).toBe(originalProfile);
        await hill.locator('.hill-part').first().click();
        const checkSelection = async () => {
          await expect(pick).toHaveValue('1');
          await expect(hill.locator('.hill-personal-profile')).toBeVisible();
          await expect(slider).toHaveValue('6');
          await expect(slider).toHaveAttribute('max','6');
          await expect(hill.locator('.hill-trend h2')).toContainText('Snaga');
          await expect(hill.locator('.hill-hero time')).toHaveAttribute('datetime',days[89].date);
          await expect(page.locator('#date')).toHaveValue(original);
          expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
          expect(await hill.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
        };
        await go('health-status');
        const widths = await checkHealth();
        if (before) expect(widths).toEqual(before);
        await go('hill-score');
        await checkSelection();
        await page.locator('#dashboard-tab-overview').click();
        await expect(hill).toBeHidden();
        await page.locator('#dashboard-tab-performance').click();
        await go('hill-score');
        await checkSelection();
        expect(errors).toEqual([]);
      });
    }
  }
});

test('Partial and empty Hill Score archives use the snapshot end, not the global date or example', async ({page})=>{
  await mockDashboardApi(page);
  const initial = response(51);
  const {days} = initial.snapshot;
  let result = {...initial,snapshot:{...initial.snapshot,days:days.slice(0,-2)}};
  await page.route('**/api/analytics/hill-score**',r=>r.fulfill({json:result}));
  await page.goto('/#hill-score');
  const root = page.locator('#hill-score-root');
  await expect(root.locator('.hill-hero time')).toHaveAttribute('datetime',days[87].date);
  await expect(root.locator('.hill-sync')).toContainText('Snimka do 1. 5. 2026.');
  await expect(root.locator('.hill-sync')).toContainText('Preuzeto');
  // Trailing unmeasured days are no longer charted.
  await expect(root.locator('.hill-gap')).toHaveCount(0);
  await expect(root.locator('.hill-plot input')).toHaveAttribute('max','4');
  result = {...response(50),snapshot:{...initial.snapshot,days:days.slice(0,40)}};
  await root.locator('.hill-sync button').click();
  // Default seven-day window remains empty; explicit latest-reading action opens 90 days.
  await expect(root.locator('.hill-trend')).toContainText('Nema mjerenja');
  await expect(root.locator('.hill-plot input')).toHaveCount(0);
  await root.getByRole('button',{name:/Zadnje mjerenje/}).click();
  await expect(root.locator('.hill-hero time')).toHaveAttribute('datetime',days[39].date);
  await expect(root.locator('.hill-plot input')).toHaveValue('39');
  result = {...response(52),snapshot:{...initial.snapshot,days:[],activities:[]}};
  await root.locator('.hill-sync button').click();
  await expect(root.locator('.hill-score b')).toHaveText('—');
  await expect(root.locator('.hill-trend')).toContainText('Nema mjerenja');
  await expect(root.locator('#hill-personal')).toContainText('Nema trčanja');
  await expect(root).not.toContainText('Ogledni podaci');
});

test('Hill Score keeps a valid profile, focus and day when the 90-day snapshot rolls forward', async ({page})=>{
  await page.clock.install();
  await mockDashboardApi(page);
  let result = response(55);
  await page.route('**/api/analytics/hill-score**',r=>r.fulfill({json:result}));
  await page.goto('/#hill-score');
  const hill = page.locator('#hill-score-root');
  await hill.getByRole('button',{name:'7 dana'}).click();
  await hill.locator('.hill-part').last().click();
  const pick = hill.locator('.hill-personal-picker');
  await pick.selectOption('1');
  await pick.focus();
  const previous = result.snapshot;
  const next = {...previous.days[89],date:'2026-05-02'};
  result = {...result,updated:'2026-05-02T10:00:00+02:00',snapshot:{
    ...previous,start:previous.days[1].date,end:next.date,days:[...previous.days.slice(1),next],
    activities:[...previous.activities].reverse()
  }};
  await page.clock.fastForward(62000);
  await expect(hill.locator('.hill-plot input')).toHaveValue('5');
  await expect(hill.locator('.hill-trend h2')).toContainText('VO₂ max');
  await expect(hill.locator('.hill-hero time')).toHaveAttribute('datetime',previous.end);
  await expect(pick).toBeFocused();
  await expect(pick).toHaveValue('0');
  await expect(hill.locator('.hill-personal-segment')).toContainText('+8 m');
});
