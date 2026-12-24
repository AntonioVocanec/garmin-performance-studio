import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
for(const width of [320,1366])for(const [view,hash] of [['overview','view-overview'],['performance','vo2-max'],['nutrition','nutrition-diary'],['lab','blood-labs']]){
  test('retired activity tool never starts or appears from '+view+' at '+width,async({page})=>{
    await page.setViewportSize({width,height:844});
    await mockDashboardApi(page,{expandedOverview:true});
    const oldRequests:string[]=[];
    await page.route('**/api/analytics/activity-sync**',r=>{oldRequests.push(r.request().method());return r.fulfill({status:404,json:{detail:'Not Found'}})});
    await page.goto('/#'+hash);
    await expect(page.locator('main.shell')).toHaveAttribute('data-active-view',view);
    await expect(page.locator('#gps-activity-sync-dialog')).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Provjeri Garmin prijavu u postavkama sinkronizacije aktivnosti'})).toHaveCount(0);
    if(view==='overview'){
      await page.locator('#v1-prefs').click();
      const dlg=page.locator('#v1-preferences');
      await expect(dlg).toBeVisible();
      await expect(dlg.locator('[data-settings=garmin]')).toHaveCount(0);
      for(const tab of ['cards','metrics','view']){
        await dlg.locator('[data-settings='+tab+']').click();
        await expect(dlg.locator('#prefs-save')).toBeVisible();
      }
      await dlg.getByRole('button',{name:'Zatvori postavke'}).click();
      await expect(dlg).not.toBeVisible();
    }
    await page.waitForTimeout(100);
    expect(oldRequests).toEqual([]);
  });
}
