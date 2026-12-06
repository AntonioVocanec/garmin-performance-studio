import { expect, test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

test('AI recipe accepts a budget in notes without a separate budget field',async({page})=>{
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/ai/preview',route=>{
    const brief=route.request().postDataJSON();
    expect(brief).not.toHaveProperty('budget');
    expect(brief.notes).toBe('Budžet do 9,50 EUR za cijeli recept.');
    return route.fulfill({json:{ok:true,data:{previewId:'notes-budget',brief,staticInstructions:'Test'}}});
  });
  await page.goto('/#nutrition-ai-recipes');
  await expect(page.getByRole('switch',{name:'Budžet za cijeli recept'})).toHaveCount(0);
  await expect(page.getByLabel('Budžet za cijeli recept · EUR')).toHaveCount(0);
  await page.getByLabel('Naputci za AI').fill('Budžet do 9,50 EUR za cijeli recept.');
  await page.getByRole('button',{name:'Prikaži sadržaj za slanje'}).click();
  await expect(page.getByText('Budžet do 9,50 EUR za cijeli recept.',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Generiraj recept',exact:true})).toBeDisabled();
});

test('quick recipe preferences join the notes and prevent incompatible choices',async({page})=>{
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/ai/preview',route=>{
    const brief=route.request().postDataJSON();
    expect(brief).toMatchObject({maxMinutes:20,preferences:['more-protein','mexican'],notes:'Iskoristi baby mrkvu.'});
    return route.fulfill({json:{ok:true,data:{previewId:'quick',brief,staticInstructions:'Test',
      quickInstructions:['Daj prednost sastojcima bogatijim proteinima.','Inspiriraj se meksičkom kuhinjom.']}}});
  });
  await page.goto('/#nutrition-ai-recipes');
  await page.getByLabel('Naputci za AI').fill('Iskoristi baby mrkvu.');
  await page.getByText('Dodaj brze naputke',{exact:true}).click();
  await page.getByText('Vrijeme i priprema',{exact:true}).click();
  await page.getByRole('button',{name:'Do 20 min'}).click();
  await expect(page.getByLabel('Najdulje vrijeme pripreme · min')).toHaveValue('20');
  await page.getByLabel('Način pripreme').selectOption('oven');
  await page.getByRole('checkbox',{name:'Bez kuhanja',exact:true}).check();
  await expect(page.getByRole('alert')).toContainText('promijeni način pripreme');
  await page.getByRole('button',{name:'Ukloni naputak Bez kuhanja'}).click();
  await page.getByLabel('Način pripreme').selectOption('');
  await page.getByText('Nutritivni naglasak',{exact:true}).click();
  await page.getByRole('checkbox',{name:'Više proteina'}).check();
  await page.getByText('Okusi i kuhinja',{exact:true}).click();
  await page.getByRole('combobox',{name:'Kuhinja',exact:true}).selectOption('mexican');
  await page.getByText('Prehrana i ograničenja',{exact:true}).click();
  await page.getByRole('checkbox',{name:'Vegansko',exact:true}).check();
  await page.getByRole('checkbox',{name:'S ribom',exact:true}).check();
  const preview=page.getByRole('button',{name:'Prikaži sadržaj za slanje'});
  await expect(preview).toBeDisabled();
  await expect(page.getByRole('alert')).toContainText('Vegansko ili S ribom');
  await page.getByRole('button',{name:'Ukloni naputak S ribom'}).click();
  await page.getByRole('button',{name:'Ukloni naputak Vegansko'}).click();
  await expect(page.getByLabel('Naputci za AI')).toHaveValue('Iskoristi baby mrkvu.');
  await preview.click();
  const selected=page.getByRole('list',{name:'Brzi naputci za slanje'});
  await expect(selected).toContainText('meksičkom kuhinjom');
  await expect(selected).toContainText('proteinima');
});

test('strict stock preview shows quantities and offers a smaller recipe after shortage',async({page})=>{
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/ai/preview',route=>{
    const brief=route.request().postDataJSON();
    expect(brief.stockOnly).toBe(true);
    return route.fulfill({json:{ok:true,data:{previewId:'stock',brief,staticInstructions:'Test',
      stockItems:[{stockRef:1,name:'Mrkva',quantity:'150',unit:'g',state:'raw'}]}}});
  });
  await page.route('**/api/nutrition/ai/generate',route=>route.fulfill({json:{ok:true,data:{drafts:[{id:'stock-draft',recipe:{
    name:'Mrkva za dvije porcije',stockOnly:true,ingredients:[],steps:[],
    review:{linkedCount:1,kcalPerPortion:null,kcalPartial:true,stock:{maxPortions:'1.5',
      issues:[{name:'Mrkva',unit:'g',missing:'50',kind:'shortage'}]}},targets:{kcalPerPortion:null}
  }}]}}}));
  await page.goto('/#nutrition-ai-recipes');
  await page.getByText('Dodaj brze naputke',{exact:true}).click();
  await page.getByText('Budžet i zalihe',{exact:true}).click();
  const stock=page.getByRole('checkbox',{name:'Samo iz mojih zaliha',exact:true});
  await expect(stock).not.toBeChecked();
  await stock.check();
  await page.getByRole('button',{name:'Prikaži sadržaj za slanje'}).click();
  await expect(page.getByRole('list',{name:'Zalihe za slanje'})).toContainText('Mrkva · 150 g');
  await page.getByRole('checkbox',{name:/Potvrđujem slanje/}).check();
  await page.getByRole('button',{name:'Generiraj recept',exact:true}).click();
  await expect(page.getByText('Mrkva · Nedostaje 50 g')).toBeVisible();
  await page.getByRole('button',{name:'Pripremi novi upit za 1,5 porcija'}).click();
  await expect(page.getByLabel('Broj porcija',{exact:true})).toHaveValue('1.5');
  await expect(stock).toBeChecked();
});

for (const width of [390,1440]) {
  test.describe(width+' px',()=>{
    test.use({viewport:{width,height:844},hasTouch:width===390,isMobile:width===390,serviceWorkers:'block'});
    test('AI brief opens a new recipe, resolves one ingredient and logs half a serving',async({page,request})=>{
      const suffix=crypto.randomUUID().slice(0,8);
      const title='Pečena baby mrkva '+suffix;
      const carrot='Baby mrkva '+suffix;
      const rice='Kuhana riža '+suffix;
      const broccoli='Brokula '+suffix;
      const createFood=async(name:string,state:string,kcal:number)=>{
        const created=await request.post('/api/nutrition/foods',{data:{name,state,source:'Test',nutrients:{kcal}}});
        expect(created.ok()).toBe(true);
        return (await created.json()).data;
      };
      const localCarrot=await createFood(carrot,'raw',40);
      await createFood(rice,'cooked',120);
      const localBroccoli=await createFood(broccoli,'raw',30);
      await mockDashboardApi(page);
      let generated=0,adopted=0,substitutionRequests=0;
      await page.route('**/api/nutrition/ai/preview',async route=>{
        const brief=route.request().postDataJSON();
        expect(brief).toMatchObject({portions:'2',kcalPerPortion:500,maxMinutes:30,method:'oven',
          category:'lunch',notes:'Iskoristi baby mrkvu. Vegetarijanski bez jaja. Budžet do 9,50 EUR.'});
        expect(brief).not.toHaveProperty('lotIds');
        expect(brief).not.toHaveProperty('budget');
        expect(brief).not.toHaveProperty('tags');
        return route.fulfill({json:{ok:true,data:{previewId:'verified-draft',brief,staticInstructions:'Testne upute'}}});
      });
      await page.route('**/api/nutrition/ai/generate',route=>{
        generated++;
        return route.fulfill({json:{ok:true,data:{drafts:[{id:'one-draft',recipe:{
          name:title,author:'OpenAI',portions:'2',minutes:24,method:'oven',category:'lunch',iconId:'carrot',tags:['vegetarijansko'],
          ingredients:[
            {foodId:localCarrot.id,name:carrot,quantity:'100',unit:'g',state:'raw',match:'matched'},
            {foodId:null,name:rice,searchName:rice,quantity:'200',unit:'g',state:'cooked',match:'ambiguous'},
          ],
          review:{linkedCount:1,kcalPerPortion:'20',kcalPartial:true,pricedCount:0,cost:null},
          targets:{kcalPerPortion:500,budget:null},steps:['Peci mrkvu.','Posluži s rižom.'],
        }}]}}});
      });
      const searches:string[]=[];
      await page.route('**/api/nutrition/food-search?**',route=>{
        searches.push(new URL(route.request().url()).searchParams.get('q')??'');
        return route.fulfill({json:{ok:true,data:[]}});
      });
      let releaseSubstitution: (()=>void)|undefined;
      await page.route('**/api/nutrition/ai/drafts/one-draft/substitutions',async route=>{
        substitutionRequests++;
        const body=route.request().postDataJSON();
        expect(body).toMatchObject({confirmation:true,ingredientIndex:0,notes:'Ne volim mrkvu.',recipe:{
          portions:'2',ingredients:[{name:carrot,quantity:'100'},{name:rice,quantity:'200'}],
          steps:['Peci mrkvu.','Posluži s rižom.'],
        }});
        await new Promise<void>(resolve=>{releaseSubstitution=resolve});
        return route.fulfill({json:{ok:true,data:{options:[{
          replacements:[{foodId:localBroccoli.id,name:broccoli,searchName:'raw broccoli',
            unit:'g',state:'raw',quantity:'100',match:'matched'}],
          ratio:'1:1',note:'Brokulu peci kraće.',stepUpdates:[{position:1,instruction:'Peci brokulu.'}],
          applicable:true,restricted:false,stockIssues:[],
          review:{linkedCount:1,kcalPerPortion:'15',kcalPartial:true,pricedCount:0,cost:null},
        }]}}});
      });
      await page.route('**/api/nutrition/ai/drafts/one-draft/adopt',async route=>{
        adopted++;
        const data=route.request().postDataJSON();
        expect(data).toMatchObject({name:title,portions:'2',author:'OpenAI',iconId:'carrot',
          ingredients:[{foodId:localCarrot.id,quantity:'100'},{quantity:'200'}],steps:['Peci mrkvu.','Posluži s rižom.']});
        const response=await request.post('/api/nutrition/recipes',{data,headers:{'Idempotency-Key':'fixture-'+suffix}});
        return route.fulfill({response});
      });

      await page.goto('/#nutrition-ai-recipes');
      await page.getByLabel('Cilj kcal po porciji').fill('500');
      await page.getByLabel('Najdulje vrijeme pripreme · min').fill('30');
      await page.getByLabel('Način pripreme').selectOption('oven');
      await expect(page.getByLabel('Prehrambene oznake',{exact:true})).toHaveCount(0);
      await page.getByLabel('Naputci za AI').fill('Iskoristi baby mrkvu. Vegetarijanski bez jaja. Budžet do 9,50 EUR.');
      await page.getByRole('button',{name:'Prikaži sadržaj za slanje'}).click();
      const generate=page.getByRole('button',{name:'Generiraj recept',exact:true});
      await expect(generate).toBeDisabled();
      await page.getByRole('checkbox',{name:/Potvrđujem slanje/}).check();
      await generate.click();
      await expect(page.getByText('Najmanje 20 kcal po porciji.',{exact:false})).toBeVisible();
      expect(generated).toBe(1);

      const substitutions=page.getByRole('dialog',{name:'Zamjena sastojka',exact:true});
      const replace=async()=>{
        const trigger=page.getByRole('button',{name:'Pronađi zamjenu',exact:true});
        await expect(trigger).toHaveCount(1);
        await trigger.click();
        await substitutions.getByRole('combobox',{name:'Sastojak',exact:true}).selectOption({index:1});
        await substitutions.getByLabel('Dodatna uputa AI-ju').fill('Ne volim mrkvu.');
        await substitutions.getByRole('button',{name:'Generiraj zamjenu'}).click();
        await expect(substitutions.getByRole('progressbar',{name:'AI traži zamjene…'})).toBeVisible();
        await expect.poll(()=>Boolean(releaseSubstitution)).toBe(true);
        releaseSubstitution?.();
        releaseSubstitution=undefined;
        await expect(substitutions.getByRole('progressbar')).toHaveCount(0);
      };
      await replace();
      await expect(substitutions).toContainText('Brokulu peci kraće.');
      await expect(substitutions).toContainText('Omjer · 1:1');
      await substitutions.getByRole('button',{name:'Primijeni zamjenu'}).click();
      await expect(page.getByText('Peci brokulu.',{exact:true})).toBeVisible();
      await expect(page.getByText('Najmanje 15 kcal po porciji.',{exact:false})).toBeVisible();
      await page.getByRole('button',{name:'Poništi zamjenu'}).click();
      await expect(page.getByText('Peci mrkvu.',{exact:true})).toBeVisible();

      await page.getByRole('link',{name:'Otvori kao novi recept'}).click();
      const editor=page.getByRole('region',{name:'Detalji recepta'});
      await expect(editor.getByLabel('Naziv',{exact:true})).toHaveValue(title);
      await expect(editor.getByLabel('Autor')).toHaveValue('OpenAI');
      await expect(editor.getByLabel('Prehrambena oznaka',{exact:true})).toHaveValue('vegetarijansko');
      await expect(editor.getByRole('button',{name:/Odaberi ikonu recepta/})).toContainText('Mrkva');
      await page.getByRole('button',{name:'Spremi recept',exact:true}).click();
      await expect(page.getByRole('alert')).toContainText('Poveži deklaracije');
      expect(adopted).toBe(0);
      await page.getByRole('button',{name:'Odaberi deklaraciju'}).click();
      const picker=page.getByRole('dialog',{name:'Deklaracija sastojka'});
      await expect(picker.getByRole('searchbox')).toHaveValue(rice);
      await expect.poll(()=>searches).toContain(rice);
      await picker.getByRole('list',{name:'Pronađeni sastojci'}).getByRole('button',{name:new RegExp(rice)}).click();
      await expect(picker.getByLabel('Količina novog sastojka · g')).toHaveValue('200');
      await picker.getByRole('button',{name:'Potvrdi deklaraciju'}).click();
      await expect(page.getByText('280 kcal ukupno · 140 kcal po porciji')).toBeVisible();
      await replace();
      await substitutions.getByRole('button',{name:'Primijeni zamjenu'}).click();
      const steps=page.getByLabel('Upute za pripremu · svaki korak u novom retku');
      await expect(steps).toHaveValue('Peci brokulu.\nPosluži s rižom.');
      await expect(page.getByText('270 kcal ukupno · 135 kcal po porciji')).toBeVisible();
      await page.getByRole('button',{name:'Poništi zamjenu'}).click();
      await expect(steps).toHaveValue('Peci mrkvu.\nPosluži s rižom.');
      expect(substitutionRequests).toBe(2);

      await page.getByRole('button',{name:'Spremi i evidentiraj porciju'}).click();
      const log=page.getByRole('dialog',{name:'Dodaj obrok'});
      await log.getByLabel('Količina · porcija').fill('0,5');
      await log.getByRole('button',{name:'Potvrdi unos'}).click();
      const shortage=log.getByRole('button',{name:'Spremi unatoč manjku'});
      await expect(shortage).toBeVisible();
      await shortage.click();
      await expect(log).toBeHidden();
      await expect(page.getByRole('button',{name:'Detalji unosa · '+title,exact:true})).toBeVisible();
      const date=await page.locator('#date').inputValue();
      const day=await request.get('/api/nutrition/diary?date='+date);
      expect((await day.json()).data.entries).toContainEqual(expect.objectContaining({name:title,quantity:'0.5',
        nutrients:expect.objectContaining({kcal:'70'})}));
      expect(adopted).toBe(1);
    });
  });
}
