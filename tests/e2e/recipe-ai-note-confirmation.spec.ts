import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
for(const width of [390,1366]) test('ignored AI naputak stays a draft, local confirmation never calls AI again '+width,async({page,request})=>{
 const name='Synthetic AI thermometer '+crypto.randomUUID().slice(0,8);
 const f=await request.post('/api/nutrition/foods',{data:{name:'Synthetic food '+name,source:'Test declaration',nutrients:{kcal:'100',protein:'5',carbs:'15',fat:'1',fiber:'1'}}});
 expect(f.ok()).toBeTruthy(); const food=(await f.json()).data;
 const create=await request.post('/api/nutrition/recipes',{data:{name,portions:'2',ingredients:[{foodId:food.id,quantity:'100'}],steps:['Skuhaj.']}});
 expect(create.ok()).toBeTruthy();const old=(await create.json()).data;
 await page.setViewportSize({width,height:844});await mockDashboardApi(page);
 let ai=0,local=0;
 const note='Koristi termometar. Snijeg dodaj na 75-80 C.';
 await page.route('**/api/nutrition/recipes/*/review-and-save',r=>{
  ai++;expect(r.request().postDataJSON().aiReviewNotes).toBe(note);
  return r.fulfill({status:409,json:{ok:false,error:'AI nacrt ceka tvoju potvrdu.',details:{code:'recipe_review_pending',draftId:'synthetic-review',steps:['Izmijesaj i posluzi.'],stepMinutes:[2],stepIngredients:[[1]],notes:note,
     checks:[{quote:'Koristi termometar.',status:'unfulfilled',stepRefs:[],evidence:'',reason:'Temperatura nije navedena.'}],issues:['AI nije provjerio cijeli naputak. Pregledaj izvorni tekst i dopuni korake.']}}});
 });
 await page.route('**/api/nutrition/recipes/review-confirm',async r=>{
  local++;const b=r.request().postDataJSON();
  expect(b.draftId).toBe('synthetic-review');expect(b.confirmed).toBe(true);
  expect(b.aiReviewNotes).toBe(note);expect(b.steps.join(' ')).toContain('75-80 C');
  const {draftId,confirmed,substitutionPositions,...data}=b;
  const patched=await request.patch('/api/nutrition/recipes/'+old.id,{data});
  expect(patched.ok()).toBeTruthy();return r.fulfill({json:await patched.json()});
 });
 await page.goto('/#nutrition-recipes');await page.getByLabel('Pretraži recepte').fill(name);
 const card=page.getByRole('article').filter({has:page.getByRole('heading',{name,exact:true})});
 await card.getByRole('button',{name:'Uredi',exact:true}).click();
 const editor=page.getByRole('dialog',{name:'Uredi recept'});await expect(editor).toBeVisible();
 await editor.getByLabel('Naputak za AI').fill(note);
 await editor.getByRole('button',{name:'Spremi novu verziju',exact:true}).click();
 const review=editor.getByRole('region',{name:'Provjera AI naputka'});
 await expect(review).toBeVisible();await expect(review).toContainText('Nije ispunjen');await expect(review).toContainText('Temperatura nije navedena.');
 const savedBefore=(await (await request.get('/api/nutrition/recipes/'+old.id)).json()).data;expect(savedBefore.version).toBe(old.version);
 const commit=editor.getByRole('button',{name:'Spremi bez AI-ja',exact:true});await expect(commit).toBeDisabled();
 await editor.getByLabel(/Upute za pripremu/).fill('Izmjeri kremu termometrom, dodaj snijeg na 75-80 C.');
 await review.getByRole('checkbox').check();await expect(commit).toBeEnabled();await commit.click();await expect(editor).toBeHidden();
 const saved=(await (await request.get('/api/nutrition/recipes/'+old.id)).json()).data;
 expect(saved.version).toBe(old.version+1);expect(saved.steps.join(' ')).toContain('75-80 C');expect(ai).toBe(1);expect(local).toBe(1);
});
