import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block'});

type Choice = {use:string[];avoid:string[]};
type Chat = {items:string[];includeRecipe?:boolean;threadId?:string;lastRequestId?:string;bases?:Choice};
const label:Record<string,string>={rice:'Riža',beans:'Grah',pasta:'Tjestenina',lentils:'Leća',couscous:'Kus-kus',potato:'Krumpir',oats:'Zob'};
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
const dialog=(page:Page)=>page.getByRole('dialog',{name:'Osnova jela'});
const open=async(page:Page)=>{
  await button(page,'Prikaži sadržaj za slanje').click();
  await expect(dialog(page)).toBeVisible();
};
const confirm=async(page:Page)=>{
  await page.getByLabel(/Potvrđujem slanje/).check();
  await button(page,'Generiraj recept').click();
  await expect(page.locator('.assistant h3').last()).toBeVisible();
};

async function fixture(page:Page){
  await mockDashboardApi(page);
  const errors:string[]=[],previews:Chat[]=[],sends:unknown[]=[];
  page.on('pageerror',err=>errors.push(err.message));
  const recipe={
    name:'Integralna tjestenina s lećom',portions:'2',category:'lunch',steps:['Skuhaj.'],
    ingredients:[
      {name:'Integralna tjestenina',searchName:'Whole wheat spaghetti',quantity:'180',unit:'g',baseId:'pasta'},
      {name:'Crvena leća',searchName:'Red lentils',quantity:'50',unit:'g',baseId:'lentils'},
      {name:'Češnjak u prahu',searchName:'Garlic powder',quantity:'2',unit:'g'},
      {name:'Rižin ocat',searchName:'Rice vinegar',quantity:'5',unit:'ml'},
    ],
  };
  await page.route('**/api/nutrition/ai/conversations',route=>route.fulfill({json:{ok:true,data:{threads:[],tastes:{revision:0,items:[]}}}}));
  await page.route('**/api/nutrition/ai/preview',route=>{
    const {chat,...brief}=route.request().postDataJSON();
    previews.push(chat);
    const names=(ids:string[])=>ids.map(id=>label[id]??id);
    const context=chat.includeRecipe?{previousRecipe:recipe}:chat.bases?{bases:{use:names(chat.bases.use),avoid:names(chat.bases.avoid)}}:{};
    return route.fulfill({json:{ok:true,data:{previewId:'p'+previews.length,brief,staticInstructions:'Test',context}}});
  });
  await page.route('**/api/nutrition/ai/generate',route=>{
    sends.push(route.request().postDataJSON());
    return route.fulfill({json:{ok:true,data:{requestId:'r'+sends.length,drafts:[{id:'d'+sends.length,recipe}]}}});
  });
  await page.goto('/#nutrition-ai-recipes');
  await expect(page.getByLabel('Naputci za AI')).toBeVisible();
  return {previews,sends,errors};
}

test('Kartice su zadano uključene, neobvezne i mogu se trajno isključiti',async({page})=>{
  const {previews,sends,errors}=await fixture(page);
  await open(page);
  await expect(dialog(page)).toContainText('Riža');
  await expect(dialog(page)).toContainText('1 od 4');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).not.toBeVisible();
  expect(previews).toHaveLength(0);
  await expect(page.getByLabel('Naputci za AI')).toHaveValue('');
  await open(page);
  await button(page,'Želim').click();
  await button(page,'Preskoči').click();
  await expect(page.locator('.consent')).toBeVisible();
  expect(previews).toEqual([{items:[]}]);
  await button(page,'Uredi poruku').click();
  await button(page,'Postavke recepta').click();
  const toggle=page.getByRole('switch',{name:'Kartice za izbor osnove'});
  await expect(toggle).toBeChecked();
  await toggle.click();
  await page.reload();
  await button(page,'Prikaži sadržaj za slanje').click();
  await expect(page.locator('.consent')).toBeVisible();
  expect(previews[1]).toEqual({items:[]});
  expect(sends).toHaveLength(0);
  await confirm(page);
  await button(page,'Prikaži sadržaj za slanje').click();
  await expect(page.locator('.consent')).toBeVisible();
  expect(previews[2]).toEqual({items:[],threadId:'r1',lastRequestId:'r1',includeRecipe:false});
  await button(page,'Uredi poruku').click();
  await button(page,'Postavke recepta').click();
  await toggle.click();
  await open(page);
  await expect(dialog(page)).toContainText('Tjestenina');
  await button(page,'Preskoči').click();
  await expect(page.locator('.consent')).toBeVisible();
  expect(previews[3]).toEqual(previews[2]);
  expect(sends).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('Pisanje bira Tekst, a ručne Kartice čuvaju naputke',async({page})=>{
  const {previews,sends,errors}=await fixture(page);
  const field=page.getByLabel('Naputci za AI');
  const request='Ručak za dvoje. Imam 15 minuta. Želim rižu s gljivama. Bez luka.';
  await expect(button(page,'Kartice')).toHaveAttribute('aria-pressed','true');
  await field.fill('   ');
  await expect(button(page,'Kartice')).toHaveAttribute('aria-pressed','true');
  await field.fill(request);
  await expect(button(page,'Tekst')).toHaveAttribute('aria-pressed','true');
  await field.press('Enter');
  await expect(page.locator('.consent')).toContainText(request);
  expect(previews).toEqual([{items:[]}]);
  await button(page,'Uredi poruku').click();
  await field.fill('Brzi ručak');
  await button(page,'Kartice').click();
  await open(page);
  await button(page,'Želim').click();
  await button(page,'Nastavi').click();
  await expect(page.locator('.consent')).toContainText('Brzi ručak');
  expect(previews[1].bases).toEqual({use:['rice'],avoid:[]});
  await button(page,'Uredi poruku').click();
  await button(page,'Tekst').click();
  await expect(field).toHaveValue('Brzi ručak');
  await field.press('Enter');
  await expect(page.locator('.consent')).toContainText('Brzi ručak');
  expect(previews[2]).toEqual({items:[]});
  expect(sends).toHaveLength(0);
  expect(errors).toEqual([]);
});

test('Novo jelo odvaja osnove od dorade, otkriva odstupanja i zaboravlja izbor nakon odgovora',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const {previews,sends,errors}=await fixture(page);
  await open(page);
  await button(page,'Preskoči').click();
  await confirm(page);
  await expect(button(page,'Novo jelo')).toHaveAttribute('aria-pressed','true');
  await open(page);
  const box=dialog(page);
  await expect(box).toContainText('Tjestenina');
  await expect(box).toContainText('Leća');
  await expect(box).not.toContainText('Češnjak');
  await button(page,'Sve osnove').click();
  await button(page,'Riža · Želim').click();
  await button(page,'Grah · Želim').click();
  await expect(button(page,'Leća · Želim')).toBeDisabled();
  await button(page,'Nastavi').click();
  const preview=page.locator('.consent');
  await expect(preview).toContainText('Riža, Grah');
  await expect(preview).toContainText('Tjestenina, Leća');
  await expect(preview).not.toContainText('Prethodni recept');
  expect(previews[1].bases).toEqual({use:['rice','beans'],avoid:['pasta','lentils']});
  expect(sends).toHaveLength(1);
  await button(page,'Uredi poruku').click();
  await open(page);
  await button(page,'Sve osnove').click();
  await button(page,'Grah · Želim').click();
  await button(page,'Leća · Želim').click();
  await button(page,'Nastavi').click();
  await expect(preview).toContainText('Riža, Leća');
  expect(previews[2].bases).toEqual({use:['rice','lentils'],avoid:['pasta']});
  await confirm(page);
  const response=page.locator('.assistant').last();
  await expect(response).toContainText('Tjestenina');
  await expect(response).toContainText('Riža');
  await open(page);
  await button(page,'Nastavi').click();
  await expect(preview).toBeVisible();
  expect(previews[3].bases).toEqual({use:[],avoid:['pasta','lentils']});
  await button(page,'Uredi poruku').click();
  await button(page,'Doradi recept').click();
  await button(page,'Prikaži sadržaj za slanje').click();
  await expect(preview).toContainText('Prethodni recept');
  expect(previews[4]).toEqual({items:[],threadId:'r1',lastRequestId:'r2',includeRecipe:true});
  expect(sends).toEqual([{previewId:'p1',confirmation:true},{previewId:'p3',confirmation:true}]);
  expect(errors).toEqual([]);
});

test('Povlačenje, poništavanje i tipke ostaju na četiri kartice i istom mjestu',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const {previews,sends,errors}=await fixture(page);
  await open(page);
  const box=dialog(page);
  const swipe=async(dx:number,dy=0)=>{
    const region=(await box.getByRole('group',{name:/Kartica ·/}).boundingBox())!;
    const x=region.x+region.width/2,y=region.y+region.height/2;
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:5});
    await page.mouse.up();
  };
  const top=async()=>(await button(page,'Želim').boundingBox())!.y;
  const y=await top();
  await swipe(14);
  await swipe(75,90);
  await expect(box).toContainText('1 od 4');
  await swipe(100);
  await expect(box).toContainText('2 od 4');
  await swipe(-111);
  await expect(box).toContainText('3 od 4');
  expect(Math.abs(await top()-y)).toBeLessThan(3);
  await button(page,'Poništi').click();
  await expect(box).toContainText('2 od 4');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(box).toContainText('4 od 4');
  await page.keyboard.press('ArrowRight');
  await expect(button(page,'Nastavi')).toBeFocused();
  expect([previews.length,sends.length]).toEqual([0,0]);
  await page.keyboard.press('Enter');
  await expect(page.locator('.consent')).toBeVisible();
  expect(previews[0].bases).toEqual({use:['rice','lentils'],avoid:['beans','pasta']});
  expect(sends).toHaveLength(0);
  expect(errors).toEqual([]);
});

test('Samo iz zaliha prikazuje raspoložive osnove i omogućuje preskakanje bez zaliha',async({page})=>{
  const {previews,errors}=await fixture(page);
  let stock=true;
  await page.route('**/api/nutrition/ai/stock-bases',route=>
    route.fulfill({json:{ok:true,data:stock?['rice','couscous']:[]}}));
  await button(page,'Postavke recepta').click();
  await page.getByText('Dodaj brze naputke',{exact:true}).click();
  await page.getByText('Budžet i zalihe',{exact:true}).click();
  await page.getByRole('checkbox',{name:'Samo iz mojih zaliha',exact:true}).check();
  await open(page);
  await expect(dialog(page)).toContainText('1 od 2');
  await button(page,'Sve osnove').click();
  await expect(button(page,'Riža · Želim')).toBeVisible();
  await expect(button(page,'Kus-kus · Želim')).toBeVisible();
  await expect(dialog(page)).not.toContainText('Leća');
  await button(page,'Zatvori izbor').click();
  stock=false;
  await open(page);
  await expect(dialog(page)).toContainText('nema prepoznatih osnova');
  await button(page,'Preskoči').click();
  await expect(page.locator('.consent')).toBeVisible();
  expect(previews).toEqual([{items:[]}]);
  expect(errors).toEqual([]);
});
