import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import {cards, createProfileStore, defaultProfile, normalize, storageKey} from '../../frontend/src/overview/presentation';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const unchanged=cards.filter(card=>card!=='sazetak'&&card!=='trening');

for(const [device,width,first,second] of [
  ['desktop',1366,'sazetak','trening'], ['mobile',390,'trening','sazetak'],
] as const) test(device+': stale tab cannot reveal unrelated cards by hiding the last visible card',async({page,context,baseURL})=>{
  const origin=new URL(baseURL!).origin;
  await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.setViewportSize({width,height:840});
  await mockDashboardApi(page);await page.goto('/');await page.locator('#v1-prefs').click();
  for(const k of unchanged)await page.locator('[data-hide="'+k+'"]').click();
  await page.locator('#prefs-save').click();
  const b=await context.newPage();await b.setViewportSize({width,height:840});
  await mockDashboardApi(b);await b.goto('/');
  for(const p of [page,b])await p.locator('#v1-prefs').click();
  await page.locator('[data-hide="'+first+'"]').click();await page.locator('#prefs-save').click();
  await b.locator('[data-hide="'+second+'"]').click();await b.locator('[data-mode=compact]').click();await b.locator('#prefs-save').click();
  // Preserve the most recent valid visibility, but still save the independent choice.
  const layout=await b.evaluate(k=>JSON.parse(localStorage.getItem(k)!),storageKey);
  expect(layout[device].hidden.sort()).toEqual([...unchanged,first].sort());
  expect(layout[device].density).toBe('compact');
  expect(layout[device==='desktop'?'mobile':'desktop']).toEqual(defaultProfile());
  await page.reload();await expect(page.locator('.v1')).toHaveAttribute('data-density','compact');
  await expect(page.locator('#overview-sections > [data-card]:not([hidden])')).toHaveCount(1);
  await expect(page.locator('#overview-sections > [data-card="'+second+'"]')).toBeVisible();
  await page.locator('#v1-prefs').click();
  await expect(page.locator('[data-hide="'+second+'"]')).toBeDisabled();
});

test('a concurrent conflict preserves the latest valid selection; an explicit reset still restores only its own profile',()=>{
  let raw:string|null=null;
  const mem={getItem:()=>raw,setItem:(_key:string,z:string)=>{raw=z}};
  const a=createProfileStore(()=>mem),b=createProfileStore(()=>mem);
  const init=normalize();init.desktop.hidden=[...unchanged];init.mobile.hidden=['vrijeme'];init.mobile.days=28;
  expect(a.saveProfiles(init)).toBe(true);
  const left=a.readProfiles().profiles,right=b.readProfiles().profiles;
  const n=normalize(left);n.desktop.hidden.push('trening');expect(a.saveProfiles(n,left)).toBe(true);
  const m=normalize(right);m.desktop.hidden.push('sazetak');m.desktop.days=90;
  expect(b.saveProfiles(m,right)).toBe(true);
  const valid=a.readProfiles().profiles;
  expect(valid.desktop.hidden.sort()).toEqual([...unchanged,'trening'].sort());
  expect(valid.desktop.days).toBe(90);expect(valid.mobile).toEqual(init.mobile);
  const reset=normalize(right);reset.desktop=defaultProfile();
  expect(b.saveProfiles(reset,right,['desktop'])).toBe(true);
  const after=a.readProfiles().profiles;expect(after.desktop).toEqual(defaultProfile());expect(after.mobile).toEqual(init.mobile);
});