import {test,expect} from '@playwright/test';import {mockDashboardApi,openRecipeIngredientPicker,setRecipePortions} from './fixtures';
for(const form of ['diary','recipe'])test('generic grain should rank a real grain before flour, explicit flour retained '+form,async({page})=>{
 const obs:Record<string,{provider:string|null,code:number,ids:string[][]}>={};await mockDashboardApi(page);
 await page.setViewportSize({width:form==='diary'?390:1366,height:844});await page.goto('/?grain-identity#nutrition-'+(form==='diary'?'overview':'recipes'));let pick;
 if(form==='diary'){await page.getByRole('button',{name:/Dodaj unos/}).first().click();pick=page.getByRole('dialog',{name:'Dodaj obrok'})}else{await page.getByText('Novi recept',{exact:true}).click();await page.getByLabel('Naziv',{exact:true}).fill('Synthetic grain identity review');await setRecipePortions(page,'2');pick=await openRecipeIngredientPicker(page)}
 for(const q of ['quinoa','quinoa flour','quinoa, cooked','quinoa, uncooked']){
  const res=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/nutrition/food-search'&&new URL(r.url()).searchParams.get('q')===q);await pick.getByRole('searchbox').first().fill(q);const rp=await res;const records=(await rp.json()).data;obs[q]={provider:new URL(rp.url()).searchParams.get('provider'),code:rp.status(),ids:records.map((e:any)=>[e.name,e.sourceId,e.provider])};expect(rp.status()).toBe(200);expect(records.length).toBeGreaterThan(0);
  const links=pick.getByRole('button',{name:/^Pregledaj /});await expect(links.first()).toHaveAccessibleName('Pregledaj '+records[0].name);expect(obs[q].provider).toBe('auto');
 }
 expect(obs['quinoa flour'].ids[0][1]).toBe('05.527');expect(obs['quinoa, cooked'].ids[0][1]).toBe('06.616');expect(obs['quinoa, uncooked'].ids[0][1]).toBe('06.615');expect(['06.615','06.616']).toContain(obs.quinoa.ids[0][1]);expect(obs.quinoa.ids.map(x=>x[1])).not.toContain('05.527');
 const preview=page.waitForResponse(resp=>new URL(resp.url()).pathname.endsWith('/06.615/preview'));
 await pick.getByRole('button',{name:'Pregledaj Quinoa, uncooked',exact:true}).click();
 const declaration=(await(await preview).json()).data;expect(declaration.provider).toBe('matvaretabellen');expect(declaration.nutritionData.matvaretabellen).toBeTruthy();expect(declaration.nutritionData.usda??null).toBeNull();
 const edit=page.getByRole('dialog',{name:form==='diary'?'Pregled deklaracije':'Nova namirnica za recept'});await expect(edit.getByLabel(/Energija.*100 g/).first()).toHaveValue(String(declaration.nutrients.kcal));
});
