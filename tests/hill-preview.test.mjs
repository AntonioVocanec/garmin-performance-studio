import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

test('Hill Score opens from disk and isolates readings, gaps and zone boundaries', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const file = pathToFileURL('build/Hill-Score.html').href;
  const page = await browser.newPage({offline:true, viewport:{width:320,height:800}});
  const errors = [], requests = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', request => { if (request.url() !== file) requests.push(request.url()); });
  page.setDefaultTimeout(5000);
  await page.goto(file);
  const score = page.locator('.hill-score b');
  const source = page.locator('.hill-source');
  assert.equal(await score.innerText(), '72');
  for (const [span, count] of [[7,7],[28,27],[90,85]]) {
    await page.getByRole('button',{name: span+' dana'}).click();
    assert.ok((await page.locator('.hill-stat').innerText()).includes(count+'/'+span));
  }
  const add = page.locator('.hill-controls button[aria-expanded]');
  const submit = page.locator('.hill-form button');
  const input = page.locator('[name=score]');
  const date = page.locator('input[type=date]');
  const cases = [
    [0,'Izvan zona'],[1,'Rekreacijski'],[24,'Rekreacijski'],[25,'Izazivač'],[49,'Izazivač'],
    [50,'Trenirani trkači'],[69,'Trenirani trkači'],[70,'Dobri trkači'],[84,'Dobri trkači'],
    [85,'Iskusni trkači'],[94,'Iskusni trkači'],[95,'Elitni trkači'],[100,'Elitni trkači'],
  ];
  for (const [i, [value, zone]] of cases.entries()) {
    await add.click();
    if (i) assert.ok(await submit.isDisabled());
    await date.fill('2024-02-'+String(3+2*i).padStart(2,'0'));
    await input.fill('101');
    assert.equal(await input.evaluate(el => el.checkValidity()), false);
    await input.fill(String(value));
    await submit.click();
    assert.equal(await score.innerText(), String(value));
    assert.equal(await page.locator('.hill-readout strong').innerText(), zone);
    assert.ok((await source.innerText()).includes('Ručni unos'));
  }
  assert.equal(await page.locator('.hill-plot polyline').count(), cases.length);
  assert.ok((await page.locator('.hill-change').innerText()).includes('+100'));
  await page.getByRole('button',{name:'Prethodni dan'}).click();
  assert.equal(await score.innerText(), '—');
  await page.getByRole('button',{name:/Prikaži trend · Snaga/}).click();
  assert.equal(await page.locator('.hill-plot').count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.reload();
  assert.equal(await score.innerText(),'72');
  assert.equal(await source.locator('button').count(),0);
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
});
