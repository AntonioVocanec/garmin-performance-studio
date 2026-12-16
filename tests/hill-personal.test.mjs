import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium, firefox, webkit } from '@playwright/test';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Build the actual private export against a synthetic cache outside the project.
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(),'hill-offline-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const days = Array.from({length:90},(_,i)=>({
    date:new Date(Date.UTC(2026,1,1+i)).toISOString().slice(0,10),
    score:i===88 ? null : 43+i%3, strength:10, endurance:20, vo2:i%3 ? 55.2 : null
  }));
  const activities = [89,88,84,80,74,50,5].map((i,n)=>({
    date:days[i].date,kind:n===2?'walk':'run',distance:500,gain:6+n,covered:500,
    profile:[0,6+n,6+n,5,4,3], climbs:[{start:0,length:100,gain:6+n,seconds:40,hr:122,bins:[[6+n,40,122]]}]
  }));
  const profiles = Object.fromEntries(activities.map((a,i)=>['entry'+i,{
    metadata:{latitude:45},summary:{...a,activityId:i}
  }]));
  const cache = {days,profiles,start:days[0].date,end:days[89].date,
    updated:'2026-05-01T10:00:00+02:00',account:'private',issues:[]};
  const input = join(dir,'tmp/hill-private');
  await mkdir(input,{recursive:true});
  await writeFile(join(input,'seed.sqlite3-hill.json'),JSON.stringify(cache));
  execFileSync(process.execPath,[resolve('scripts/hill-preview.mjs'),'--personal','--cache'],{cwd:dir});
  return pathToFileURL(join(dir,'build/Hill-Score-V2.html')).href;
}

for (const engine of [chromium, firefox, webkit]) {
  test('Offline V2 · '+engine.name(),async t=>{
    const browser = await engine.launch();
    t.after(()=>browser.close());
    const url = await fixture(t);
    const p = await browser.newPage({offline:true,viewport:{width:375,height:820}});
    const errors = [];
    p.on('pageerror',()=>errors.push('runtime error'));
    p.on('request',r=>{ if(r.url()!==url) errors.push('network request'); });
    p.setDefaultTimeout(7500);
    await p.goto(url);
    const data = await p.locator('#hill-data').evaluate(el=>JSON.parse(el.textContent));
    assert.equal(data.days.length,90);
    assert.ok(!/latitude|longitude|token|deviceId|userProfile|activityId|timestamp|account|metadata/i.test(JSON.stringify(data)));
    assert.equal(await p.locator('.hill-source time').getAttribute('datetime'),'2026-05-01T08:00:00.000Z');
    const button = name=>p.getByRole('button',{name,exact:true});
    const shown = async sel=>p.locator(sel).innerText();
    const fits = async ()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const fmt = n=>n.toLocaleString('hr-HR',{maximumFractionDigits:2});
    const pick = p.locator('.hill-personal-picker');
    assert.equal(await shown('.hill-score b'), String(data.days.at(-1).score ?? '—'));
    for (const n of [28,7,90]) {
      await button(n+' dana').click();
      const since = data.days.at(-n).date;
      const runs = data.activities.filter(a=>a.date>=since && a.kind==='run');
      const climbs = runs.flatMap(a=>a.climbs);
      const meters = climbs.reduce((s,c)=>s+c.length,0);
      assert.equal(await pick.locator('option').count(),runs.length+1);
      assert.equal(await shown('.hill-personal-facts div:nth-child(3) strong'),fmt(meters/1000)+' km');
      await p.getByRole('button',{name:/Prikaži trend · VO₂ max/}).click();
      const count = data.days.slice(-n).filter(d=>d.vo2!=null).length;
      assert.ok((await shown('.hill-chart-footer')).includes(count+'/'+n));
      await button('← Hill Score').click();
      await fits();
    }
    await button('Sve aktivnosti na nogama').click();
    assert.equal(await pick.locator('option').count(),data.activities.length+1);
    for(let i=0;i<data.activities.length;i++) {
      await pick.selectOption(String(i));
      const a=data.activities[i];
      assert.equal(await pick.inputValue(),String(i));
      assert.equal(await p.locator('.hill-hero time').getAttribute('datetime'),a.date);
      assert.equal(await p.locator('.hill-personal-segment').count(),a.climbs.length);
      assert.equal(await p.locator('.hill-personal-inspect line').count(),a.climbs.reduce((s,c)=>s+c.length/100,0));
      assert.ok(!/NaN|Infinity|undefined/.test(await shown('#hill-personal')));
    }
    for (const order of ['rise','long','steep','date']) {
      await p.locator('select[aria-label="Redoslijed aktivnosti"]').selectOption(order);
      await pick.selectOption('0');
      await fits();
    }
    await button('Trčanje').click();
    await button('28 dana').click();
    await p.locator('#hill-personal summary').first().click();
    for (const width of [320,390,768,1366,1440,1920]) {
      await p.setViewportSize({width,height:800});
      await fits();
    }
    await pick.selectOption('0');
    const before = async () => [await pick.inputValue(), await shown('.hill-score b'), await p.locator('.hill-personal-profile').innerHTML()];
    const real = await before();
    await p.locator('.hill-guide summary').last().click();
    await p.locator('.hill-slope input').first().press('End');
    await p.locator('.hill-slope input').last().press('Home');
    assert.match(await shown('.hill-slope output'),/0 % · Ispod praga/);
    assert.deepEqual(await before(),real);
    await p.locator('.hill-controls button[aria-expanded]').click();
    await p.fill('[name=score]','97');
    await p.locator('.hill-form button').click();
    assert.equal(await p.locator('#hill-personal').isVisible(),false);
    await button('Prikaži Garmin').click();
    assert.deepEqual(await before(),real);
    assert.equal(await p.locator('#hill-personal').isVisible(),true);
    assert.deepEqual(errors,[]);
  });
}
