import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('closing a meal stops all unfinished source reads and permits a fresh reopen',async({page})=>{
  await mockDashboardApi(page);
  await page.addInitScript(()=>{
    const original=window.fetch.bind(window);
    const pending=new Set<string>();
    const seen=new Set<string>();
    window.fetch=(input,init)=>{
      const path=new URL(input instanceof Request?input.url:String(input),location.href).pathname;
      if(!/^\/api\/nutrition\/(foods|diary\/recent-foods|inventory)$/.test(path)||seen.has(path))
        return original(input,init);
      seen.add(path);
      pending.add(path);
      document.documentElement.dataset.pendingMeal=String(pending.size);
      const signal=init?.signal??(input instanceof Request?input.signal:null);
      return new Promise<Response>((_,reject)=>signal?.addEventListener('abort',()=>{
        pending.delete(path);
        document.documentElement.dataset.pendingMeal=String(pending.size);
        reject(signal.reason);
      },{once:true}));
    };
  });
  await page.goto('/#nutrition-diary');
  const add=page.getByRole('button',{name:/^Dodaj unos/}).first();
  const dialog=page.getByRole('dialog',{name:'Dodaj obrok'});
  await add.click();
  await expect(page.locator('html')).toHaveAttribute('data-pending-meal','3');
  await dialog.getByRole('button',{name:'Zatvori',exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('data-pending-meal','0');
  const fresh=page.waitForResponse(r=>r.url().endsWith('/api/nutrition/foods')&&r.ok());
  await add.click();
  await fresh;
  await expect(dialog).toBeVisible();
});
