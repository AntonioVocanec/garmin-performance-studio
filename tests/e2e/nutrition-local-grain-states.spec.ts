import { test, expect } from '@playwright/test';
import { mockDashboardApi, openRecipeIngredientPicker, setRecipePortions } from './fixtures';

for (const form of ['diary', 'recipe']) test('offline whole buckwheat/barley and localized quinoa state keep exact publisher identity: '+form, async ({page}) => {
  const width = form==='diary'?390:1366;
  await page.setViewportSize({width,height:844}); await mockDashboardApi(page);
  await page.goto('/?local-grain-states#nutrition-'+(form==='diary'?'overview':'recipes'));
  let picker;
  if (form==='diary') {
    const trigger=page.getByRole('button',{name:/Dodaj unos/}).first();
    // Keyboard activation addresses the named control even while the energy card settles.
    await expect(trigger).toBeEnabled(); await trigger.press('Enter');
    picker=page.getByRole('dialog',{name:'Dodaj obrok'});
  } else {
    await page.getByText('Novi recept',{exact:true}).click();
    await page.getByRole('textbox',{name:'Naziv',exact:true}).fill('Synthetic whole grain lookup');
    await setRecipePortions(page,'2'); picker=await openRecipeIngredientPicker(page);
  }
  await expect(picker).toBeVisible();
  const checks=[
    ['buckwheat',['05.231'],['05.132','05.529']],
    ['buckwheat flour',['05.132'],['05.231']],
    ['barley',['05.447','05.001','05.443'],['05.002','10.172']],
    ['barley flour',['05.002'],['05.447','05.001']],
    ['quinoa flour',['05.527'],['06.615','06.616']],
    ['kuhana quinoa',['06.616'],['06.615','05.527']],
    ['Brand Z quinoa cakes',[],[]],
    ['heljda',['05.231'],['05.132','05.529']],
    ['ječam',['05.447','05.001','05.443'],['05.002','10.172']],
    ['kvinoja',['06.615','06.616'],['05.527']],
    ['kuhana kvinoja',['06.616'],['06.615','05.527']],
    ['Brand Z kvinoja cakes',[],[]],
    ['sirova quinoa',['06.615'],['06.616','05.527']],
    ['sirova kvinoja',['06.615'],['06.616','05.527']],
    ['kuhan ječam',['05.447'],['05.001','05.002']],
    ['sirov ječam',['05.001'],['05.447','05.002']],
    ['kvinoja suha',['06.615'],['06.616','05.527']],
    ['Brand Z suha kvinoja',[],[]],
    ['kvinoja kuhana sirova',[],[]],
    ['nekuhana kvinoja',['06.615'],['06.616','05.527']]
  ] as const;
  for (const [q,top,absent] of checks) {
    const wait=page.waitForResponse(resp=>{const url=new URL(resp.url());return url.pathname==='/api/nutrition/food-search'&&url.searchParams.get('q')===q});
    await picker.getByRole('searchbox').first().fill(q);
    const resp=await wait;
    expect(resp.status()).toBe(200);expect(new URL(resp.url()).searchParams.get('provider')).toBe('auto');
    const hits=(await resp.json()).data as {name:string,provider:string,sourceId:string}[];
    const displayed=picker.getByRole('button',{name:/^Pregledaj /});
    if (top.length) {
      expect(top).toContain(hits[0].sourceId);expect(hits[0].provider).toBe('matvaretabellen');
      const ids=hits.map(h=>h.sourceId); for(const wrong of absent) expect(ids).not.toContain(wrong);
      await expect(displayed.first()).toHaveAccessibleName('Pregledaj '+hits[0].name);
    } else {expect(hits).toHaveLength(0);await expect(displayed).toHaveCount(0)}
  }
  const read=page.waitForResponse(resp=>new URL(resp.url()).pathname.endsWith('/06.615/preview'));
  await picker.getByRole('button',{name:'Pregledaj Quinoa, uncooked',exact:true}).click();
  const draft=(await(await read).json()).data;expect(draft.nutritionData.matvaretabellen.foodId).toBe('06.615');expect(draft.nutritionData.usda??null).toBeNull();
  const edit=page.getByRole('dialog',{name:form==='diary'?'Pregled deklaracije':'Nova namirnica za recept'});
  await expect(edit.getByLabel(/Energija.*100 g/).first()).toHaveValue(String(draft.nutrients.kcal));
});
