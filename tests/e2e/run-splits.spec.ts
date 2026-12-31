import {runTab} from './run-navigation';
import {expect, test, type Page} from '@playwright/test';
import {mockOutdoorPair,selectOutdoorRun} from './run-conditions-fixture';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});

const segments=[
  {km:1,meters:1000,coverage:1,head:-12.5,cross:6.1,pace:305,hr:130,ascent:0},
  {km:2,meters:1000,coverage:1,head:-9.8,cross:8.4,pace:308,hr:136,ascent:1.6},
  {km:3,meters:1000,coverage:1,head:11.2,cross:7.9,pace:326,hr:142,ascent:1.4},
  {km:4,meters:1000,coverage:1,head:14.8,cross:4.1,pace:329,hr:146,ascent:0},
];

async function open(page:Page,partial=false){
  await mockDashboardApi(page);
  await mockOutdoorPair(page);
  const calls:string[]=[];
  await page.route('**/api/activities/*/conditions',route=>{
    const activityId=new URL(route.request().url()).pathname.split('/')[3];
    calls.push(activityId);
    const rows=activityId==='1002'?segments.slice(0,1):partial?[
      {...segments[0],head:0,cross:0},
      {...segments[1],km:3,coverage:.75,pace:305,hr:null},
      {km:4,meters:170,coverage:0,head:null,cross:null,pace:null,hr:null,ascent:null},
    ]:segments;
    return route.fulfill({json:{
      ok:true,activityId,reason:null,
      weather:{status:'available',source:'Open-Meteo Archive',temp:12.5,humidity:77,rain:0,wind:16,direction:274,gust:19},
      wind:activityId==='1002'
        ?{status:'available',coverage:1,headMeters:0,tailMeters:1000,crossMeters:0}
        :partial
          ?{status:'partial',coverage:1750/3170,headMeters:0,tailMeters:750,crossMeters:0,calmMeters:1000}
          :{status:'available',coverage:1,headMeters:1850,tailMeters:1640,crossMeters:510},
      segments:rows,
    }});
  });
  await page.goto('/#activity-details');
  await selectOutdoorRun(page);
  await page.locator('#activity-conditions-root').getByRole('link',{name:'Otvori analizu trčanja'}).click();
  await runTab(page.locator('#run-analysis-panel'),'Pokazatelji');
  const region=page.locator('#run-analysis-panel').getByRole('region',{name:'Vrijeme i vjetar na ruti'});
  const summary=region.locator('summary');
  await summary.press('Enter');
  const list=region.getByRole('list',{name:'Uvjeti po kilometrima'});
  await expect(list).toBeVisible();
  const panel=region.getByRole('region',{name:'Usporedba dionica'});
  const table=panel.getByRole('table',{name:'Mjerenja odabranih dionica'});
  const row=(name:RegExp)=>table.getByRole('row').filter({has:page.getByRole('rowheader',{name})}).getByRole('cell');
  const first=panel.getByRole('combobox',{name:'Prva dionica'});
  const second=panel.getByRole('combobox',{name:'Druga dionica'});
  const swap=panel.getByRole('button',{name:'Zamijeni redoslijed'});
  const compare=region.getByRole('button',{name:'Usporedi dionice',exact:true});
  return {region,summary,list,panel,table,first,second,swap,compare,row,calls};
}

test('a kilometre opens its neighbour, reverses signed differences and returns focus to the selected run split',async({page})=>{
  const {region,list,panel,first,second,swap,table,row,calls}=await open(page);
  const third=list.getByRole('button',{name:'Usporedi 3. km'});
  await third.press('Enter');
  await expect(panel.getByRole('heading',{name:'Usporedba dionica'})).toBeFocused();
  await expect(list).toBeHidden();
  await expect(first).toHaveValue('2');
  await expect(second).toHaveValue('3');
  await expect(first.locator('option[value="3"]')).toHaveJSProperty('disabled',true);
  await expect(second.locator('option[value="2"]')).toHaveJSProperty('disabled',true);
  await expect(panel).toContainText('Na 3. km puls je bio 6 bpm viši, a tempo 18 s/km sporiji u odnosu na 2. km.');
  await expect(row(/^Tempo/)).toHaveText(['5:08','5:26','+18 s/km']);
  await expect(row(/^Puls/)).toHaveText(['136','142','+6']);
  await expect(row(/^Uspon/)).toHaveText(['1,6','1,4','−0,2']);
  await expect(row(/^U prsa ili u leđa/)).toContainText(['U leđa','U prsa','Promjena smjera']);
  await expect(row(/^Bočno/)).toHaveText(['8,4','7,9','−0,5']);
  await expect(table).not.toContainText('21 km/h');
  await swap.press('Space');
  await expect(first).toHaveValue('3');
  await expect(second).toHaveValue('2');
  await expect(row(/^Tempo/)).toHaveText(['5:26','5:08','−18 s/km']);
  await expect(row(/^Puls/)).toHaveText(['142','136','−6']);
  await expect(row(/^Uspon/)).toHaveText(['1,4','1,6','+0,2']);
  await expect(row(/^Bočno/)).toHaveText(['7,9','8,4','+0,5']);
  await expect(panel).toContainText('6 bpm niži, a tempo 18 s/km brži');
  await second.selectOption('4');
  await expect(row(/^U prsa ili u leđa/).last()).toHaveText('+3,6');
  await first.selectOption('1');
  await expect(row(/^Uspon/)).toHaveText(['0','0','0']);
  await expect(panel).toContainText('ne možemo izdvojiti učinak');
  await panel.getByRole('button',{name:'Natrag na trening'}).click();
  await expect(third).toBeFocused();
  await expect(region.getByText('Dostupno',{exact:true})).toHaveCount(2);
  expect(calls).toEqual(['1001']);
});

test('short and uncovered splits retain measured zeroes, missing metrics and usable mobile controls',async({page})=>{
  await page.setViewportSize({width:320,height:820});
  const {region,compare,panel,first,second,row,swap}=await open(page,true);
  await compare.click();
  await expect(first).toHaveValue('1');
  await expect(second).toHaveValue('3');
  await expect(panel).toContainText('Djelomični podaci');
  await expect(row(/^Tempo/)).toHaveText(['5:05','5:05','0 s/km']);
  await expect(row(/^Puls/)).toHaveText(['130','—','—']);
  await expect(row(/^Pokrivenost/)).toContainText(['100 %','75 %']);
  await expect(row(/^U prsa ili u leđa/).first()).toHaveText('0');
  await expect(row(/^U prsa ili u leđa/).last()).toHaveText('+9,8');
  await second.selectOption('4');
  await expect(panel).toContainText('Za 4. km prikazano je 170 m');
  await expect(panel).toContainText('Za usporedbu pulsa i tempa nedostaju podaci');
  await expect(row(/^Tempo/)).toHaveText(['5:05','—','—']);
  for(const name of [/^U prsa ili u leđa/,/^Bočno/,/^Uspon/])await expect(row(name)).toHaveText(['0','—','—']);
  for(const width of [320,390,768,1366]){
    await page.setViewportSize({width,height:844});
    expect(await region.evaluate(element=>[element,...element.querySelectorAll('table,td,th,select')]
      .every(node=>node.scrollWidth<=node.clientWidth+1))).toBe(true);
    for(const control of [first,second,swap]){
      expect(await control.evaluate(element=>element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    }
  }
  await swap.press('Escape');
  await expect(compare).toBeFocused();
});

test('a stationary press survives a scroll jump that expands the run selector',async({page})=>{
  await page.setViewportSize({width:320,height:820});
  const {compare,first,second}=await open(page,true);
  const selector=page.locator('#run-analysis-panel #izbor');
  await compare.evaluate(button=>button.scrollIntoView({block:'center',behavior:'instant'}));
  await expect(selector).toHaveClass(/compact/);
  await compare.hover();
  await page.mouse.down();
  await page.locator('#app-content').evaluate(root=>root.scrollTo({top:0,behavior:'instant'}));
  await expect(selector).not.toHaveClass(/compact/);
  await page.mouse.up();
  await expect(first).toHaveValue('1');
  await expect(second).toHaveValue('3');
});

test('a new activity cannot inherit a split comparison and one kilometre cannot compare with itself',async({page})=>{
  const {compare,panel,summary,list,calls}=await open(page);
  await compare.click();
  await expect(panel).toBeVisible();
  await page.locator('#run-analysis-panel').getByLabel('Odaberi trčanje',{exact:true}).selectOption('1002');
  await runTab(page.locator('#run-analysis-panel'),'Pokazatelji');
  await expect(summary).toBeVisible();
  await expect(panel).toHaveCount(0);
  await summary.click();
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(compare).toHaveCount(0);
  await expect(list.getByRole('button')).toHaveCount(0);
  expect(calls).toEqual(['1001','1002']);
});
