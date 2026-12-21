import {test, expect, type Locator} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

async function observe(button: Locator) {
  return button.evaluate(el => {
    const box = el.getBoundingClientRect();
    const root = document.getElementById('app-content')!.getBoundingClientRect();
    const dock = document.querySelector('.navigation-dock')!.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const top = Math.max(0, root.top), bottom = Math.min(innerHeight, root.bottom, dock.top);
    return {
      h: innerHeight, top: box.top, size: box.height, bottom,
      focused: el === document.activeElement && el.matches(':focus-visible'),
      visible: Math.max(0, Math.min(box.bottom, bottom) - Math.max(box.top, top)) / box.height,
      hits: [box.top + 2, box.top + box.height / 2, box.bottom - 2].every(y => el.contains(document.elementFromPoint(x, y))),
      hash: location.hash, date: (document.querySelector('#date') as HTMLInputElement).value,
    };
  });
}
for (const inset of [0, 44]) {
  test('keyboard-owned meal remains hittable above the dock across small height changes: '+inset, async ({page}) => {
    await page.setViewportSize({width:390,height:844});
    await mockDashboardApi(page);
    const writes: string[] = [];
    page.on('request', req => { if (!['GET','HEAD','OPTIONS'].includes(req.method())) writes.push(req.url()); });
    await page.goto('/#nutrition-overview');
    const add = page.getByRole('button', {name:/^Dodaj unos/}).first();
    await expect(add).toBeAttached();
    if (inset) await page.locator('.navigation-dock').evaluate((dock: HTMLElement, n) => dock.style.setProperty('--dock-inset', n+'px'), inset);
    // Browser/platform tab sequences differ. Use genuine presses, never locator.focus().
    for (let n=0; n<110; n++) {
      await page.keyboard.press('Tab');
      if (await add.evaluate(el => el === document.activeElement)) break;
    }
    await expect(add).toBeFocused();
    await page.waitForTimeout(2400);
    const first = await observe(add);
    expect(first.visible).toBeGreaterThan(.95); expect(first.hits).toBe(true);
    async function check() {
      const current = await observe(add);
      expect(current.focused).toBe(true); expect(current.hash).toBe(first.hash); expect(current.date).toBe(first.date);
      expect(current.visible).toBeGreaterThan(.95); expect(current.hits).toBe(true);
    }
    async function resize(height: number) {
      await page.setViewportSize({width:390,height});
      await page.waitForTimeout(650); await check();
      await page.waitForTimeout(1750); await check();
    }
    await resize(763);
    // Stop the natural resize where an uncorrected dock cuts through the control. No synthetic scroll/focus.
    for (let i=0; i<3; i++) {
      const v = await observe(add);
      const h = Math.round(v.h - (v.bottom - (v.top + .28*v.size)));
      if (h<390 || h>900) break;
      await resize(h);
    }
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog',{name:'Dodaj obrok',exact:true})).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog:modal')).toHaveCount(0); expect(writes).toEqual([]);
  });
}
