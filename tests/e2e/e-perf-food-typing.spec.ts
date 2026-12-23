import {test, expect} from '@playwright/test';
import {mockDashboardApi,openRecipeIngredientPicker,setRecipePortions} from './fixtures';
for(const form of ['diary','recipe'])test('E02 rapid typing resolves only final HR query and preserves latest owner after delayed previous response '+form,async({page})=>{
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  await page.goto('/#nutrition-'+(form==='diary'?'overview':'recipes'));
  let picker;
  if(form==='diary'){const add=page.getByRole('button',{name:/Dodaj unos/}).first();await expect(add).toBeEnabled();await add.press('Enter');picker=page.getByRole('dialog',{name:'Dodaj obrok'});}
  else{await page.getByText('Novi recept',{exact:true}).click();await page.getByRole('textbox',{name:'Naziv',exact:true}).fill('Synthetic');await setRecipePortions(page,'2');picker=await openRecipeIngredientPicker(page);}
  const q=picker.getByRole('searchbox').first();const queries:string[]=[];let release!:()=>void;
  const gate=new Promise<void>(r=>release=r);
  await page.route('**/api/nutrition/food-search?**',async r=>{
    const term=new URL(r.request().url()).searchParams.get('q')??'';queries.push(term);
    if(term==='stari upit'){await gate;await r.fulfill({json:{ok:true,data:[{provider:'usda',release:'syn-local',sourceId:'123000',name:'STARI ODGOVOR'}]}}).catch(()=>{});}
    else await r.fulfill({json:{ok:true,data:Array.from({length:15},(_,i)=>({
      provider:'usda',release:'syn-local',sourceId:String(124000+i),name:'Smrznuti grašak '+i
    }))}});
  });
  const result=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/nutrition/food-search'&&new URL(r.url()).searchParams.get('q')==='smrznutog graška');
  for(const s of ['s','sm','smr','smrznutog','smrznutog graška'])await q.fill(s);
  const hits=(await (await result).json()).data;expect(hits).toHaveLength(15);expect(hits[0].provider).toBe('usda');
  expect(queries).toEqual(['smrznutog graška']);await expect(picker.getByRole('button',{name:'Pregledaj '+hits[0].name,exact:true}).first()).toBeVisible();
  const old=page.waitForRequest(r=>new URL(r.url()).searchParams.get('q')==='stari upit');await q.fill('stari upit');await old;
  const rep=page.waitForResponse(r=>new URL(r.url()).searchParams.get('q')==='smrznutog graška');await q.fill('smrznutog graška');expect((await (await rep).json()).data).toEqual(hits);
  release();await expect(picker.getByText('STARI ODGOVOR')).toHaveCount(0);await expect(q).toHaveValue('smrznutog graška');
});
