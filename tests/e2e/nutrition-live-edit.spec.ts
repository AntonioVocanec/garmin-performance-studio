import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('editing recalculates the saved composition on every keystroke without submitting or compounding', async({page})=>{
  await mockDashboardApi(page);
  await page.setViewportSize({width:320,height:740});
  const nutrients={kcal:'333',protein:'12',carbs:'70',fat:'0',fiber:null,sugars:'4',addedSugars:'0',saturatedFat:null};
  const fiberInfo={knownSum:'8',withReferences:'10.5',partial:true,estimated:false,covered:1,total:2};
  const macroInfo={carbs:{value:'60',estimated:true},protein:{value:'12',partial:true}};
  const entries=[{id:'one',meal:'lunch',name:'Test obrok',quantity:'1.5',unit:'portion',quantityEditable:true,
    nutrients:{...nutrients,sourceKind:'recipe'},macroInfo,fiberInfo,operation_id:'example',
    micronutrients:[{group:'vitamins',name:'Vitamin B12',value:'2.5',unit:'ug',partial:false},
      {group:'minerals',name:'Željezo',value:'1.125',unit:'mg',estimated:true,partial:true}]}];
  await page.route('**/api/nutrition/diary?**',route=>route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'),complete:false,entries,nutrients,targets:{},
    macroInfo,fiberInfo,mealFiber:{lunch:fiberInfo}}}}));
  await page.goto('/#nutrition-overview');
  const button=page.getByRole('button',{name:'Detalji unosa · Test obrok'});
  await button.click();
  const dialog=page.getByRole('dialog',{name:'Detalji unosa'});
  const input=dialog.getByLabel(/Količina ·/);
  const calls:string[]=[];
  page.on('request',r=>{if(r.url().includes('/api/nutrition/'))calls.push(r.method())});
  const reading=(name:string)=>dialog.locator('dl div').filter({has:page.getByText(name,{exact:true})}).locator('dd');
  await dialog.locator('summary').filter({hasText:'Vitamini i minerali'}).click();
  await input.fill('');
  await input.pressSequentially('3');
  await expect(input).toBeFocused();
  await expect(reading('Energija')).toHaveText('666 kcal');
  await expect(reading('Proteini')).toHaveText('≥ 24 g');
  await expect(reading('Ugljikohidrati')).toHaveText('≈ 120 g');
  await expect(reading('Masti')).toHaveText('0 g');
  await expect(reading('Vlakna')).toHaveText('≈ 21 g');
  await expect(reading('Ukupni šećeri')).toHaveText('8 g');
  await expect(reading('Dodani šećeri')).toHaveText('0 g');
  await expect(reading('Zasićene masti')).toHaveCount(0);
  await expect(reading('Vitamin B12')).toHaveText('5 µg');
  await expect(reading('Željezo')).toHaveText('najmanje 2,25 mg · procjena');
  for(const invalid of ['','0','-2','1,','1.0001','abc']){
    await input.fill(invalid);
    await expect(reading('Energija')).toHaveText('—');
    await expect(reading('Vitamin B12')).toHaveText('—');
  }
  for(const [text,kcal] of [['.5','111'],['+1','222'],['1.','222'],['0.5000','111'],['2e0','444']]){
    await input.fill(text);
    await expect(reading('Energija')).toHaveText(kcal+' kcal');
  }
  for(const fraction of ['0,75','0.75']){
    await input.fill(fraction);
    await expect(reading('Energija')).toHaveText('167 kcal');
    await expect(reading('Vitamin B12')).toHaveText('1,25 µg');
    await expect(reading('Vlakna')).toHaveText('≈ 5,3 g');
  }
  await expect(dialog.getByText(/nije spremljeno/)).toBeVisible();
  expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  expect(calls).toEqual([]);
  await page.keyboard.press('Escape');
  await button.click();
  await expect(input).toHaveValue('1.5');
  await expect(reading('Energija')).toHaveText('333 kcal');
});
