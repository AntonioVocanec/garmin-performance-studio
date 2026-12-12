import {test, expect} from '@playwright/test';
test('installed shell survives network loss and resumes navigation',async({page,context})=>{
 await page.goto('/#nutrition-overview');
 await page.evaluate(async()=>{await navigator.serviceWorker.ready});
 await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
 const open=page.getByRole('button',{name:'Dodaj unos · Ručak'});await open.click();
 const qty=page.getByRole('dialog',{name:'Dodaj obrok'}).getByLabel(/Količina ·/);await qty.fill('123');
 await context.setOffline(true);await expect(qty).toHaveValue('123');
 await context.setOffline(false);await expect(qty).toHaveValue('123');
 await page.getByRole('button',{name:'Zatvori',exact:true}).click();
 await page.reload();await open.waitFor();
 const keys=await page.evaluate(async()=>{const names=(await caches.keys()).filter(k=>k.startsWith('garmin-performance-shell-'));if(names.length!==1)throw Error('Missing or ambiguous shell cache');const cache=await caches.open(names[0]);return (await cache.keys()).map(r=>new URL(r.url).pathname)});
 expect(keys).toContain('/');expect(keys.some(k=>k.startsWith('/assets/'))).toBe(true);expect(keys.some(k=>k.startsWith('/api/'))).toBe(false);
 await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await expect(page.locator('body')).toBeVisible();
 await context.setOffline(false);await page.reload();await open.waitFor();
});
