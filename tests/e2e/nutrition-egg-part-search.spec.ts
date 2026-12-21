import {test,expect} from '@playwright/test';import {mockDashboardApi,openRecipeIngredientPicker,setRecipePortions} from './fixtures';
for(const [form,width] of [['diary',390],['recipe',1366]] as const) test('edible egg part plural and singular refer to same locally published records in '+form,async({page,baseURL})=>{
 const origin=new URL(baseURL!).origin,offsite:string[]=[];
 await page.context().route('**/*',r=>{if(new URL(r.request().url()).origin===origin)return r.continue();offsite.push(new URL(r.request().url()).hostname);return r.abort()});await mockDashboardApi(page);
 await page.setViewportSize({width,height:844});await page.goto('/?r14-food-plurals#nutrition-'+(form==='diary'?'overview':'recipes'));let pick;
 if(form==='diary'){await page.getByRole('button',{name:/Dodaj unos/}).first().click();pick=page.getByRole('dialog',{name:'Dodaj obrok'})}else{await page.getByText('Novi recept',{exact:true}).click();await page.getByLabel('Naziv',{exact:true}).fill('Synthetic plural witness');await setRecipePortions(page,'2');pick=await openRecipeIngredientPicker(page)}
 const o:Record<string,string[]>={};for(const q of ['egg whites','egg white','egg yolks','egg yolk','raw egg whites','boiled egg yolks']){
 const res=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/nutrition/food-search'&&new URL(r.url()).searchParams.get('q')===q);await pick.getByRole('searchbox').first().fill(q);const rp=await res;const records=(await rp.json()).data;for(const rec of records)expect(rec.provider).toBe('matvaretabellen');const ids=records.map((e:{sourceId:string})=>String(e.sourceId));expect(rp.status()).toBe(200);if(records.length)await expect(pick.getByRole('button',{name:'Pregledaj '+records[0].name,exact:true})).toBeVisible();else await expect(pick.getByText(/Nema rezultata/)).toBeVisible();o[q]=ids;
 }
 const preview=page.waitForResponse(resp=>new URL(resp.url()).pathname.endsWith('/02.040/preview'));
 await pick.getByRole('button',{name:'Pregledaj Egg yolk, boiled',exact:true}).click();
 const declaration=(await(await preview).json()).data;
 expect(declaration.provider).toBe('matvaretabellen');
 expect(declaration.nutritionData.matvaretabellen).toBeTruthy();
 expect(declaration.nutritionData.usda??null).toBeNull();
 const editor=page.getByRole('dialog',{name:form==='diary'?'Pregled deklaracije':'Nova namirnica za recept'});
 await expect(editor.getByLabel(/Energija.*100 g/).first()).toHaveValue(String(declaration.nutrients.kcal));
 expect(offsite).toEqual([]);for(const q of ['egg white','egg whites'])expect(o[q].sort()).toEqual(['02.002','02.039']);
 for(const q of ['egg yolk','egg yolks'])expect(o[q].sort()).toEqual(['02.003','02.040']);
 expect(o['raw egg whites']).toEqual(['02.002']);expect(o['boiled egg yolks']).toEqual(['02.040']);
});
