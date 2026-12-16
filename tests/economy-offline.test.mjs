import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import '../scripts/build-economy-preview.mjs';

test('single-file preview works offline, including touch and manual scenarios', async t=>{
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({offline:true,hasTouch:true,viewport:{width:375,height:720}});
  const failures=[];
  page.on('request', r=>{if(!r.url().startsWith('file:')) failures.push(r.url())});
  page.on('pageerror', e=>failures.push(e.message));
  await page.goto(new URL('../tmp/Running-Economy.html',import.meta.url).href);
  const plot=page.locator('.plot');
  await plot.scrollIntoViewIfNeeded();
  const box=await plot.boundingBox();
  const client=await page.context().newCDPSession(page);
  for(const [type,offset] of [['touchStart',0],['touchMove',-60],['touchMove',-120],['touchEnd',null]]){
    const touchPoints=offset===null?[]:[{x:box.x+25,y:box.y+100+offset}];
    await client.send('Input.dispatchTouchEvent',{type,touchPoints});
  }
  const score=page.locator('.measure strong');
  assert.equal(await score.textContent(),'199');
  await plot.tap({position:{x:1,y:50}});
  assert.equal(await score.textContent(),'211');
  await plot.press('End');
  assert.equal(await score.textContent(),'199');
  await page.locator('select').selectOption('manual');
  const add=async(day,value)=>{
    await page.locator('input[type=date]').fill(day);
    await page.locator('input[type=number]').fill(value);
    await page.locator('button[type=submit]').click();
  };
  await add('2025-01-03','250');
  const slider=page.locator('input[type=range]');
  await slider.press('End');
  await slider.press('ArrowLeft');
  await add('2025-01-04','201');
  assert.equal(await slider.inputValue(),'249');
  assert.equal(await page.locator('.sample strong').textContent(),'249');
  assert.equal(await page.locator('.ticks span:visible').count(),2);
  assert.equal(await score.textContent(),'201');
  await page.setViewportSize({width:1280,height:840});
  assert.equal(await page.locator('.ticks span:visible').count(),2);
  await page.reload();
  await page.locator('select').selectOption('manual');
  assert.equal(await score.count(),0);
  assert.deepEqual(failures,[]);
});
