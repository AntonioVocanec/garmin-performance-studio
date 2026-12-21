import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

for (const mode of ['overview-to-diary','diary-to-overview','direct-diary','direct-overview','direct-lab','diary-to-lab','double-change']) {
  test('startup gate follows the final destination: '+mode, async ({page}) => {
    await mockDashboardApi(page);
    const diary = mode==='overview-to-diary'||mode==='direct-diary';
    const lab=mode==='diary-to-lab'||mode==='direct-lab';
    const entry = mode==='direct-lab'?'#blood-labs':mode==='diary-to-lab'||mode==='diary-to-overview'||mode==='direct-diary'?'#nutrition-overview':'';
    const changes = mode==='diary-to-lab'?['#blood-labs']:mode==='double-change'?['#nutrition-overview','#overview']:mode==='diary-to-overview'?['#overview']:mode==='overview-to-diary'?['#nutrition-overview']:[];
    await page.setViewportSize({width:diary?390:1366,height:840});
    let resume!:()=>void, held!:()=>void;
    const loaded=new Promise<void>(r=>held=r), release=new Promise<void>(r=>resume=r);
    await page.route(/\/assets\/main-[^/]+\.js(?:$|\?)/,async route=>{held();await release;await route.continue()});
    const base='/?route-gate='+mode;
    try {
      await page.goto(base+entry,{waitUntil:'domcontentloaded'});
      await loaded;
      for(const hash of changes) await page.goto(base+hash,{waitUntil:'commit'});
      await expect(page.locator('#startup-status')).toHaveCount(1);
    } finally { resume() }
    await expect(page.locator('#startup-status')).toHaveCount(0,{timeout:10000});
    await expect(page.locator('main.shell')).toHaveAttribute('data-active-view',diary?'nutrition':lab?'lab':'overview');
    await expect(page.locator('#date')).not.toHaveValue('');
    expect(new URL(page.url()).hash).toBe(changes.at(-1)??entry);
    if(lab) await expect(page.locator('#blood-labs')).toBeVisible();
    if(diary) await expect(page.getByRole('button',{name:/Dodaj unos/}).first()).toBeVisible();
  });
}

test('wrong-view events never unblock the selected diary or show retry',async({page})=>{
  await mockDashboardApi(page);
  let held!:()=>void, resume!:()=>void;
  const started=new Promise<void>(r=>held=r), release=new Promise<void>(r=>resume=r);
  await page.route(/\/api\/nutrition\/diary\?/,async route=>{held();await release;await route.fallback()});
  try {
    await page.goto('/#nutrition-overview',{waitUntil:'domcontentloaded'});await started;
    await expect(page.locator('main.shell')).toHaveAttribute('data-active-view','nutrition');
    await page.evaluate(()=>{window.dispatchEvent(new Event('dashboard:initial-error'));window.dispatchEvent(new Event('dashboard:initial-ready'))});
    await expect(page.locator('#startup-status')).toHaveCount(1);
    await expect(page.locator('#startup-status button')).toBeHidden();
  }finally{resume()}
  await expect(page.locator('#startup-status')).toHaveCount(0);
  await expect(page.getByRole('button',{name:/Dodaj unos/}).first()).toBeVisible();
});
