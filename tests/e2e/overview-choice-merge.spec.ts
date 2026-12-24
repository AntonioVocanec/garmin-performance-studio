import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import {cards,createProfileStore,defaultProfile,normalize,type Indicator,type Profiles} from '../../frontend/src/overview/presentation';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
test.beforeEach(async({context,baseURL})=>{const origin=new URL(baseURL!).origin;await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())});
async function open(p:Page,width:number,section:'cards'|'metrics'){
  await p.setViewportSize({width,height:840});await mockDashboardApi(p);await p.goto('/');await p.locator('#v1-prefs').click();await p.locator('[data-settings='+section+']').click();
}
for(const [width,first,second] of [[390,'sleep','hrv'],[1366,'hrv','sleep']] as const)test('independent indicator switches persist after keyboard save and reload at '+width,async({page,context})=>{
  const other=await context.newPage();await open(page,width,'metrics');await open(other,width,'metrics');
  await page.locator('[data-toggle-metric='+first+']').press('Space');await page.locator('#prefs-save').press('Enter');
  await other.locator('[data-toggle-metric='+second+']').press('Space');await other.locator('#prefs-save').press('Enter');await page.reload();
  await page.locator('#v1-prefs').click();await page.locator('[data-settings=metrics]').click();
  for(const k of ['sleep','hrv'])await expect(page.locator('[data-toggle-metric='+k+']')).toHaveAttribute('aria-checked','false');
  for(const k of ['bb','rhr'])await expect(page.locator('[data-toggle-metric='+k+']')).toHaveAttribute('aria-checked','true');
  await page.locator('#v1-preferences [data-device='+(width===390?'desktop':'mobile')+']').click();await expect(page.locator('[data-toggle-metric=sleep]')).toHaveAttribute('aria-checked','true');
});
for(const width of [390,1366])test('independent manual order moves survive either save order at '+width,async({page,context})=>{
  const b=await context.newPage();await open(page,width,'cards');await open(b,width,'cards');
  await page.locator('[data-up=trening]').press('Enter');await b.locator('[data-up=vrijeme]').press('Enter');
  for(const p of width===390?[page,b]:[b,page]) await p.locator('#prefs-save').press('Enter');await page.reload();
  await expect(page.locator('#overview-sections > [data-card]')).toHaveCount(cards.length);
  expect(await page.locator('#overview-sections > [data-card]').evaluateAll(cs=>cs.map(c=>c.getAttribute('data-card')))).toEqual(['trening','sazetak','tjedan','tijek','ciljevi','vrijeme','mjerenja','opterecenje']);
});
function stores(metrics:Indicator[]){
  let raw:string|null=null;const mem={getItem:()=>raw,setItem:(_k:string,v:string)=>{raw=v}};
  const a=createProfileStore(()=>mem),b=createProfileStore(()=>mem);
  const x=normalize();x.desktop.metrics=metrics;x.mobile.days=28;expect(a.saveProfiles(x)).toBe(true);
  return {a,b,base:a.readProfiles().profiles};
}
type Store=ReturnType<typeof createProfileStore>;
function edit(s:Store,base:Profiles,desired:Indicator[]){const e=normalize(base);e.desktop.metrics=desired;expect(s.saveProfiles(e,base)).toBe(true);return s.readProfiles().profiles.desktop.metrics}
test('duplicate removal stays removed; an untouched stale metric cannot reappear; explicit re-add can move it',()=>{
  const {a,b,base}=stores(['sleep','bb','hrv','rhr']);edit(a,base,['bb','hrv','rhr']);
  expect(edit(b,base,['bb','rhr'])).toEqual(['bb','rhr']);
  const fresh=b.readProfiles().profiles;expect(edit(a,fresh,['rhr','sleep','bb'])).toEqual(['rhr','sleep','bb']);
  expect(a.readProfiles().profiles.mobile.days).toBe(28);
});
test('a stale addition respects six slots without evicting an independent indicator; a simultaneous final removal leaves one',()=>{
  let h=stores(['sleep','debt','bb','hrv','rhr']);edit(h.a,h.base,['sleep','debt','bb','hrv','rhr','stress']);
  expect(edit(h.b,h.base,['sleep','debt','bb','hrv','rhr','steps'])).toEqual(['sleep','debt','bb','hrv','rhr','stress']);
  h=stores(['sleep','bb']);edit(h.a,h.base,['bb']);expect(edit(h.b,h.base,['sleep'])).toEqual(['bb']);
});
test('an unrelated newly chosen indicator survives a reorder, independently moved cards stay moved, desktop reset leaves mobile intact',()=>{
  const {a,b,base}=stores(['sleep','bb','hrv']);
  edit(a,base,['sleep','bb','hrv','steps']);expect(edit(b,base,['hrv','sleep','bb'])).toEqual(['hrv','sleep','bb','steps']);
  const fresh=a.readProfiles().profiles, reset=normalize(base);reset.desktop=defaultProfile();
  expect(a.saveProfiles(reset,fresh,['desktop'])).toBe(true);expect(a.readProfiles().profiles.desktop).toEqual(defaultProfile());expect(a.readProfiles().profiles.mobile.days).toBe(28);
});
