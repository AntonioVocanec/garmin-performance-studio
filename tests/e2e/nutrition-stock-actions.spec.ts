import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('stock actions use long press, keyboard, confirmation and cross-tab refresh',async({page,request,context})=>{
  const name='Synthetic archive '+crypto.randomUUID().slice(0,8);
  const added=await request.post('/api/nutrition/foods',{data:{name,unit:'g',state:'label',source:'Synthetic',nutrients:{kcal:'120'}},
    headers:{'Idempotency-Key':crypto.randomUUID()}});
  expect(added.ok(),await added.text()).toBe(true);
  await mockDashboardApi(page);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#nutrition-catalog');
  await page.getByRole('searchbox',{name:'Pretraži katalog'}).fill(name);
  const row=page.locator('.catalog-row').filter({hasText:name});
  const identity=row.getByRole('button',{name:/Detalji namirnice/});
  await expect(identity).toBeVisible();
  const trigger=row.getByRole('button',{name:'Radnje namirnice: '+name,exact:true});
  const menu=page.getByRole('dialog',{name:'Radnje namirnice'});
  for(const width of [320,390,1366]){
    await page.setViewportSize({width,height:844});
    await expect(trigger).toBeVisible();
    const box=await trigger.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await expect(row.getByRole('button',{name:/Dopuni zalihu/})).toHaveCount(0);
    await trigger.click();
    await expect(menu).toBeVisible();
    for(const action of ['Dopuni','Uredi','Obriši'])await expect(menu.getByRole('button',{name:action,exact:true})).toBeVisible();
    await menu.getByRole('button',{name:'Zatvori'}).click();
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
  await page.setViewportSize({width:390,height:844});
  await trigger.press('Enter');
  await menu.getByRole('button',{name:'Uredi',exact:true}).click();
  const edit=page.getByRole('dialog',{name:'Uredi deklaraciju'});
  await expect(edit).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(edit).toBeHidden();
  await expect(trigger).toBeFocused();
  // Ordinary tap continues to expand details, not the action dialog.
  await identity.click();
  await expect(identity).toHaveAttribute('aria-expanded','true');
  await identity.click();
  await expect(identity).toHaveAttribute('aria-expanded','false');
  await identity.dispatchEvent('pointerdown',{pointerId:8,pointerType:'touch',isPrimary:true,button:0,clientX:80,clientY:100});
  await identity.dispatchEvent('pointermove',{pointerId:8,pointerType:'touch',isPrimary:true,clientX:80,clientY:145});
  await page.waitForTimeout(650);
  await expect(page.getByRole('dialog',{name:'Radnje namirnice'})).toHaveCount(0);
  // Mobile-sized row hold opens actions; releasing must not expand the row.
  const box=await identity.boundingBox();
  if(!box)throw new Error('row missing');
  await page.mouse.move(box.x+10,box.y+10);
  await page.mouse.down();
  await expect(menu).toBeVisible();
  await page.mouse.up();
  for(const action of ['Dopuni','Uredi','Obriši'])await expect(menu.getByRole('button',{name:action,exact:true})).toBeVisible();
  await menu.getByRole('button',{name:'Obriši'}).click();
  const confirmation=page.getByRole('dialog',{name:'Obriši namirnicu'});
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button',{name:'Odustani'}).click();
  await menu.getByRole('button',{name:'Zatvori'}).click();
  await expect(menu).toHaveCount(0);
  await expect(identity).toBeVisible();
  await identity.focus();
  await expect(identity).toBeFocused();
  // The keyboard alternative works without a touch gesture.
  await identity.press('Shift+F10');
  await expect(menu).toBeVisible();
  await menu.getByRole('button',{name:'Dopuni',exact:true}).click();
  const receipt=page.getByRole('dialog',{name:'Prijem namirnica'});
  await expect(receipt).toContainText(name);
  await page.keyboard.press('Escape');
  await expect(receipt).toBeHidden();
  const other=await context.newPage();
  await mockDashboardApi(other);
  await other.goto('/#nutrition-catalog');
  await other.getByRole('searchbox',{name:'Pretraži katalog'}).fill(name);
  await expect(other.locator('.catalog-row').filter({hasText:name})).toBeVisible();
  await page.bringToFront();
  await identity.click({button:'right'});
  await expect(menu).toBeVisible();
  await menu.getByRole('button',{name:'Obriši'}).click();
  await confirmation.getByRole('button',{name:'Potvrdi brisanje'}).click();
  await expect(confirmation).toHaveCount(0);
  await expect(row).toHaveCount(0);
  await expect(other.locator('.catalog-row').filter({hasText:name})).toHaveCount(0);
  await other.close();
});
