import { test, expect } from '@playwright/test';
import { matchingFoods } from '../../frontend/src/lib/foodSearch';
import type { Food } from '../../frontend/src/lib/nutritionApi';

test('saved Norwegian and USDA labels retain original searchable names after local rename', () => {
  const rice = {id:'rice',name:'Moje ri\u017eino pi\u0107e',nutritionData:{matvaretabellen:{
    foodId:'13.100',release:'2026',description:'Rice based beverage'}}} as Food;
  const oats = {id:'oats',name:'Moje zobene',nutritionData:{usda:{description:'Oats, whole grain, dry'}}} as Food;
  const manual = {id:'manual',name:'Domaci kruh'} as Food;
  const foods=[manual,oats,rice];const ids=(term:string)=>matchingFoods(foods,term).map(food=>food.id);
  expect(ids('rice based beverage')).toEqual(['rice']);
  expect(ids('moje rizino pice')).toEqual(['rice']);
  expect(ids('Oats, whole grain, dry')).toEqual(['oats']);
  expect(ids('Moje zobene')).toEqual(['oats']);
  expect(ids('Domaci kruh')).toEqual(['manual']);
  expect(ids('pancake batter')).toEqual([]);
  const other = {...rice,id:'second-rice',name:'Za utrku'};
  const saved = [rice,other];
  expect(matchingFoods(saved,'Rice based beverage').map(f=>f.id).sort()).toEqual(['rice','second-rice']);
  expect(saved.map(f=>f.name)).toEqual([rice.name,'Za utrku']);

});
