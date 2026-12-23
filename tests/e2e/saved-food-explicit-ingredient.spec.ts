import { test,expect } from '@playwright/test';
import { matchingFoods } from '../../frontend/src/lib/foodSearch';
import type {Food} from '../../frontend/src/lib/nutritionApi';

test('saved publisher ingredient clauses do not borrow milk or salt from the opposing clause',()=>{
 const row=(id:string,name:string,label:string)=>({id,name,nutritionData:{matvaretabellen:{description:label}}} as Food);
 const foods=[row('09.012','Moj kakao bez mlijeka','Cocoa, instant powder, without milk'),
   row('01.196','Moj kakao s mlijekom','Cocoa, prepared with low-fat milk'),
   row('01.337','Moja kaša s mlijekom bez soli','Oat porridge, without salt, with milk'),
   row('10.149','Moja kaša s mlijekom','Oat porridge, with milk')];
 const ids=(q:string)=>matchingFoods(foods,q).map(f=>f.id).sort();
 expect(ids('cocoa with milk')).toEqual(['01.196']);expect(ids('cocoa without milk')).toEqual(['09.012']);
 expect(ids('porridge with salt')).toEqual([]);expect(ids('porridge without milk')).toEqual([]);
 expect(ids('porridge without salt')).toEqual(['01.337']);expect(ids('porridge with milk')).toEqual(['01.337','10.149']);
 expect(ids('kakao s mlijekom')).toEqual(['01.196']);expect(ids('kakao bez mlijeka')).toEqual(['09.012']);
 expect(ids('kaša bez soli')).toEqual(['01.337']);expect(ids('moj kakao')).toEqual(['01.196','09.012']);
});

test('saved ingredient comparison is not an inference from powder/uncertain wording or nutrients',()=>{
 const food=(id:string,description:string)=>({id,name:'Moj izbor',nutritionData:{usda:{description}}} as Food);
 const foods=[food('powder','Cocoa, without milk powder, with milk'),food('milk','Cocoa, with milk'),
   food('both','Cocoa, with milk or cream'),food('choice','Cocoa, with or without milk'),food('nodata','Cocoa'),food('uncertain','Cocoa, not without milk, with milk')];
 const ids=(q:string)=>matchingFoods(foods,q).map(f=>f.id).sort();
 expect(ids('cocoa with milk')).toEqual(['both','choice','milk','powder','uncertain']);expect(ids('moj izbor')).toHaveLength(6);
 expect(matchingFoods([food('x','Cocoa, without milk powder, with milk')],'cocoa without milk')).toEqual([]);
});
