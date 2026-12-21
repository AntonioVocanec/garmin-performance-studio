import {test,expect} from '@playwright/test'; import {mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
test('changing mobile folds in a second tab must not reset saved desktop layout',async({context,page,baseURL})=>{
 const origin=new URL(baseURL!).origin;
 await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 const mobile=await context.newPage();
 for(const [tab,width] of [[page,1366],[mobile,390]] as const){
   await tab.setViewportSize({width,height:820});
   await mockDashboardApi(tab); await tab.goto('/');
   await expect(tab.locator('.v1')).toBeVisible();
 }
 await page.locator('#v1-prefs').click();await page.locator('[data-mode=compact]').click();
 await page.locator('#prefs-save').click();await expect(page.locator('.v1')).toHaveAttribute('data-density','compact');
 // Mobile had loaded before the desktop change; a single expansion writes only the mobile layout by intent.
 await mobile.locator('#day-week .v1-fold').click();
 await expect(mobile.locator('#day-week .v1-fold')).toHaveAttribute('aria-expanded','true');
 await page.reload();await expect(page.locator('.v1')).toHaveAttribute('data-density','compact');
 await mobile.reload();await expect(mobile.locator('#day-week .v1-fold')).toHaveAttribute('aria-expanded','true');
});
import {createProfileStore,normalize,defaultProfile,storageKey} from '../../frontend/src/overview/presentation';

test('same-device different controls merge; explicit reset replaces that device alone',()=>{
  let raw:string|null=null;
  const mem={getItem:()=>raw,setItem:(_key:string,z:string)=>{raw=z}};
  const a=createProfileStore(()=>mem),b=createProfileStore(()=>mem);
  const oldA=a.readProfiles().profiles,oldB=b.readProfiles().profiles;
  const n=normalize(oldA);n.desktop.density='compact';n.desktop.timing.wake=60;
  expect(a.saveProfiles(n,oldA)).toBe(true);
  const second=normalize(oldB);second.desktop.timing.evening=1260;second.mobile.days=28;
  expect(b.saveProfiles(second,oldB)).toBe(true);
  let result=a.readProfiles().profiles;
  expect(result.desktop).toMatchObject({density:'compact',timing:{wake:60,evening:1260}});
  expect(result.mobile.days).toBe(28);
  // An explicit reset in another stale tab means reset, even if its own snapshot already showed defaults.
  expect(b.saveProfiles(normalize(oldB),oldB,['desktop'])).toBe(true);
  result=a.readProfiles().profiles;expect(result.desktop).toEqual(defaultProfile());expect(result.mobile.days).toBe(28);
});
test('failed save keeps pending choices on recovery without overwriting another device',()=>{
  let raw:string|null=null,denied=true;
  const mem={getItem:()=>raw,setItem:(_k:string,v:string)=>{if(denied)throw Error('quota');raw=v}};
  const a=createProfileStore(()=>mem),b=createProfileStore(()=>mem);
  const prev=a.readProfiles().profiles,n=normalize(prev);n.desktop.days=90;
  expect(a.saveProfiles(n,prev)).toBe(false);expect(a.readProfiles().available).toBe(false);
  denied=false;
  const remote=b.readProfiles().profiles,withMobile=normalize(remote);withMobile.mobile.density='compact';
  expect(b.saveProfiles(withMobile,remote)).toBe(true);
  const retry=a.readProfiles().profiles;retry.desktop.reduce=true;
  expect(a.saveProfiles(retry,n)).toBe(true);expect(mem.getItem()).not.toBeNull();
  const after=b.readProfiles().profiles;expect(after.mobile.density).toBe('compact');expect(after.desktop.days).toBe(90);expect(after.desktop.reduce).toBe(true);
});
