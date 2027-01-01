import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { days } from '../frontend/src/readiness/examples.ts';
import { level, morningStats, remaining } from '../frontend/src/readiness/readiness.ts';

test('Garmin score bands and recovery units', () => {
  for (const [min, max, name] of [[1,24,'Loša'], [25,49,'Niska'], [50,74,'Umjerena'],
    [75,94,'Visoka'], [95,100,'Potpuna']]) {
    for (let score = min; score <= max; score++) assert.equal(level(score)?.name, name);
  }
  for (const score of [null, 0, -1, 101, 2.5, NaN, '74']) assert.equal(level(score), undefined);
  assert.equal(remaining(null), 'Nema podatka');
  assert.equal(remaining(0), 'Oporavak završen');
  assert.equal(remaining(1520), '25 h');
  assert.equal(remaining(1596), '27 h');
  assert.equal(remaining(1590), '27 h');
  assert.equal(remaining(29), 'Manje od 1 h');
  assert.equal(remaining(30), '1 h');
});

test('missing morning never falls back to later reading or zero', () => {
  assert.deepEqual(morningStats(days), {count:13, mean:63});
  assert.deepEqual(morningStats([days[9]]), {count:0, mean:null});
  assert.deepEqual(morningStats([{readings:[{moment:'Buđenje',score:0}]}]), {count:0, mean:null});
});

test('one score per day even with a pre-wake event and two resets', () => {
  const readings = [
    {moment:'Ažuriranje',score:2}, {moment:'Buđenje',score:71},
    {moment:'Buđenje',score:55}, {moment:'Nakon aktivnosti',score:46},
  ];
  assert.deepEqual(morningStats([{readings}]), {count:1,mean:71});
  assert.deepEqual(morningStats([{readings}],true), {count:1,mean:55});
});

test('portable file works offline and brings selected day into view on touch', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({offline:true, hasTouch:true, isMobile:true,
    viewport:{width:360,height:740}, timezoneId:'Pacific/Honolulu'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (!r.url().startsWith('file:')) errors.push(r.url()); });
  await page.goto(new URL('../tmp/Training-Readiness.html', import.meta.url).href);
  const score = () => page.locator('.tr-summary svg .value').textContent();
  assert.equal(await score(), '56');
  assert.equal(await page.locator('.tr-factors summary').count(), 6);
  await page.getByRole('button',{name:/Nakon trčanja/}).tap();
  assert.equal(await score(), '38');
  await page.locator('.tr-bars button').nth(9).tap();
  assert.equal(await score(), '55');
  assert.ok((await page.locator('.tr-date').boundingBox()).y >= 0);
  assert.match(await page.locator('.tr-summary').textContent(), /Nema jutarnje/);
  assert.equal(await page.locator('time').getAttribute('datetime'), '2026-12-12');
  await page.getByRole('button',{name:/Zadnje očitanje/}).tap();
  assert.equal(await score(), '56');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  assert.deepEqual(errors, []);
});
