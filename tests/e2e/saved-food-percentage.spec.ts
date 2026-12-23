import { test, expect } from '@playwright/test';
import { matchingFoods } from '../../frontend/src/lib/foodSearch';
import type { Food } from '../../frontend/src/lib/nutritionApi';

test('saved food percentages distinguish fractional points and printed intervals in either locale', () => {
  const stored=(id:string,name:string,label:string)=>({id,name,nutritionData:{matvaretabellen:{description:label}}} as Food);
  const foods=[
    stored('01.237','Moje mlijeko s borovnicom','Milk, cultured, semi-skimmed, 0,1 % fat, blueberry and raspberry, BioQ'),
    stored('01.002','Moje mlijeko Tine','Milk, semi-skimmed, 1,0 % fat, Tine'),
    stored('05.050','Moj domaci kruh','Bread, 25 % wholemeal flour, water, home-made'),
    stored('05.060','Moj bijeli kruh','Bread, white (0-25 %), industrially made'),
    {id:'custom',name:'Moje mlijeko 0,50%',nutritionData:{}} as Food,
    {id:'usda',name:'Moj unos',nutritionData:{usda:{description:'Milk, reduced fat, fluid, 2% milkfat'}}} as Food,
  ];
  const ids=(q:string)=>matchingFoods(foods,q).map(f=>f.id).sort();
  for(const q of ['mlijeko 0,1%','milk 0.10%','milk 00.100 %'])expect(ids(q)).toEqual(['01.237']);
  for(const q of ['milk 1.0%','milk 1%'])expect(ids(q)).toEqual(['01.002']);
  expect(ids('mlijeko 0.5%')).toEqual(['custom']);expect(ids('milk 2,0%')).toEqual(['usda']);
  expect(ids('bread 25%')).toEqual(['05.050']);
  for(const q of ['kruh 0\u201325 %','bread 0-25%','bread 0.0-25.00%'])expect(ids(q)).toEqual(['05.060']);
  expect(ids('0.1%')).toEqual(['01.237']);expect(ids('milk 0.11%')).toEqual([]);
  expect(ids('moje mlijeko')).toEqual(['01.002','01.237','custom']);
  expect(ids('moj kruh')).toEqual(['05.050','05.060']);
});

test('saved exact percentages are not open publisher bounds', () => {
  const name='Moja vanilija',data=(id:string,label:string)=>({id,name,nutritionData:{matvaretabellen:{description:label}}} as Food);
  const foods=[data('01.343','Ice cream, dairy, vanilla, > 25 % cream'),data('point','Vanilla, 25% cream'),data('upper','Vanilla, at most 25% cream')];
  const ids=(q:string)=>matchingFoods(foods,q).map(f=>f.id).sort();
  expect(ids('vanilija 25%')).toEqual(['point']);expect(ids('vanilla >25%')).toEqual(['01.343']);
  expect(ids('vanilla more than 25.0 %')).toEqual(['01.343']);expect(ids('vanilla \u226425%')).toEqual(['upper']);
  expect(ids('vanilla >=25%')).toEqual([]);expect(ids('vanilla')).toEqual(['01.343','point','upper']);
});
