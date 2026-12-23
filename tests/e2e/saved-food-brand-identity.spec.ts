import { test,expect } from '@playwright/test';
import { matchingFoods } from '../../frontend/src/lib/foodSearch';
import type { Food } from '../../frontend/src/lib/nutritionApi';

test('saved USDA lookup disambiguates the full publisher brand without merging equal product names',()=>{
 const row=(id:string,brand:string,name='Orange juice, fresh',description='Orange juice, fresh')=>({id,name,nutritionData:{usda:{description,brand}}} as Food);
 const a=row('a','Amber Orchard'), b=row('b','Violet Valley'), c=row('c','Sugar Free Kitchen');
 const renamed=row('r','Aunt May','Moj sok','Grape juice');
 const ids=(q:string)=>matchingFoods([a,b,c,renamed],q).map(x=>x.id).sort();
 expect(ids('Amber Orchard orange juice')).toEqual(['a']);
 expect(ids('orange juice VIOLET VALLEY')).toEqual(['b']);
 expect(ids('Sugar Free Kitchen')).toEqual(['c']);
 expect(ids('Aunt May Moj sok')).toEqual(['r']);
 expect(ids('grape juice Aunt May')).toEqual(['r']);
 expect(ids('orange juice')).toEqual(['a','b','c']);
 expect(ids('sugar free orange juice')).toEqual([]);
 expect(ids('Violet Valley orange juice without salt')).toEqual([]);
 expect(ids('separate label orange juice')).toEqual([]);
});
test('removing an exact brand qualifier does not remove a percentage bound or nutrition qualifier',()=>{
 const row=(id:string,description:string)=>({id,name:'Moj sok',nutritionData:{usda:{description,brand:'Hill Farm'}}} as Food);
 const rows=[row('a','Juice 1% with milk'),row('b','Juice <1% without milk'),row('c','Juice 0.1%')];
 const ids=(q:string)=>matchingFoods(rows,q).map(x=>x.id).sort();
 expect(ids('Hill Farm juice <1%')).toEqual(['b']);
 expect(ids('juice 1% Hill Farm')).toEqual(['a']);
 expect(ids('Hill Farm juice 0,10%')).toEqual(['c']);
 expect(ids('Hill Farm juice with milk')).toEqual(['a']);expect(ids('juice without milk Hill Farm')).toEqual(['b']);
 expect(ids('Hill Farm juice 2%')).toEqual([]);expect(ids('Hill juice')).toEqual([]);
});
