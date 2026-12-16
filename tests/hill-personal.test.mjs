import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium, firefox, webkit } from '@playwright/test';

for (const engine of [chromium, firefox, webkit]) {
  test('Offline V2 · '+engine.name(),async t=>{
    const browser = await engine.launch();
    t.after(()=>browser.close());
    const url = pathToFileURL('build/Hill-Score-V2.html').href;
    const p = await browser.newPage({offline:true,viewport:{width:375,height:820}});
    const errors = [];
    p.on('pageerror',()=>errors.push('runtime error'));
    p.on('request',r=>{ if(r.url()!==url) errors.push('network request'); });
    p.setDefaultTimeout(7500);
    await p.goto(url);
    const data = await p.locator('#hill-data').evaluate(el=>JSON.parse(el.textContent));
    assert.equal(data.days.length,90);
    assert.ok(!/latitude|longitude|token|deviceId|userProfile|activityId|timestamp/i.test(JSON.stringify(data)));
    const button = name=>p.getByRole('button',{name,exact:true});
    const shown = async sel=>p.locator(sel).innerText();
    const fits = async ()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const fmt = n=>n.toLocaleString('hr-HR',{maximumFractionDigits:2});
    const pick = p.locator('.picker');
    assert.equal(await shown('.hs-score b'), String(data.days.at(-1).score ?? '—'));
    for (const n of [28,7,90]) {
      await button(n+' dana').click();
      const since = data.days.at(-n).date;
      const runs = data.activities.filter(a=>a.date>=since && a.kind==='run');
      const climbs = runs.flatMap(a=>a.climbs);
      const meters = climbs.reduce((s,c)=>s+c.length,0);
      assert.equal(await pick.locator('option').count(),runs.length+1);
      assert.equal(await shown('.facts div:nth-child(3) strong'),fmt(meters/1000)+' km');
      await button('VO₂ max').click();
      const count = data.days.slice(-n).filter(d=>d.vo2!=null).length;
      assert.ok((await shown('.hs-chart-footer')).includes(count+'/'+n));
      await button('Hill Score').click();
      await fits();
    }
    await button('Sve aktivnosti na nogama').click();
    assert.equal(await pick.locator('option').count(),data.activities.length+1);
    for(let i=0;i<data.activities.length;i++) {
      await pick.selectOption(String(i));
      const a=data.activities[i];
      assert.equal(await pick.inputValue(),String(i));
      assert.equal(await p.locator('.hs-hero time').getAttribute('datetime'),a.date);
      assert.equal(await p.locator('.segment').count(),a.climbs.length);
      assert.equal(await p.locator('.inspect line').count(),a.climbs.reduce((s,c)=>s+c.length/100,0));
      assert.ok(!/NaN|Infinity|undefined/.test(await shown('.personal')));
    }
    for (const order of ['rise','long','steep','date']) {
      await p.locator('select[aria-label="Redoslijed aktivnosti"]').selectOption(order);
      await pick.selectOption('0');
      await fits();
    }
    await button('Trčanje').click();
    await button('28 dana').click();
    await p.locator('.personal summary').first().click();
    for (const width of [320,390,768,1280]) {
      await p.setViewportSize({width,height:800});
      await fits();
    }
    await p.locator('.hs-controls button').click();
    await p.fill('[name=score]','97');
    await p.locator('.hs-form button').click();
    assert.equal(await p.locator('.personal').count(),0);
    await button('Prikaži Garmin').click();
    assert.equal(await shown('.hs-score b'),String(data.days.at(-1).score ?? '—'));
    assert.equal(await p.locator('.personal').count(),1);
    assert.deepEqual(errors,[]);
  });
}
