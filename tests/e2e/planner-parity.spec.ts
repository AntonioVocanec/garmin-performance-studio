import {test, expect} from '@playwright/test';
import {createEngine} from '../../frontend/src/nutrition/planner/engine.js';
import {values} from '../../frontend/src/lib/nutritionIntelligence';
import {macroRows} from '../../frontend/src/lib/energyBalance';

test('planner projections match saved diary and trends after additions, single and whole meal replacements',async({request})=>{
  const date='2021-08-03';
  const post=async(path:string,data:object)=>{
    const res=await request.post('/api/nutrition/'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(res.ok(),await res.text()).toBe(true);
    return (await res.json()).data;
  };
  const get=async(path:string)=>(await (await request.get('/api/nutrition/'+path)).json()).data;
  const food=async(fiber?:number)=>post('foods',{name:'Parity '+crypto.randomUUID(),source:'QA',
    nutrients:{kcal:351,protein:24,carbs:37,fat:10,fiber}});
  const a=await food(4), b=await food();
  const recipe=await post('recipes',{name:'Parity '+crypto.randomUUID(),portions:3,
    ingredients:[{foodId:a.id,quantity:125}],steps:['Test']});
  const engine=createEngine({meals:{},foods:[],recipes:[],days:[]});
  const read=(x:Parameters<typeof values>[0])=>{
    const v=values(x), entries=Object.entries(v);
    return {...Object.fromEntries(entries.map(([k,r])=>[k,r.value])),
      partial:entries.filter(([,r])=>r.partial).map(([k])=>k),
      estimated:entries.filter(([,r])=>r.estimated).map(([k])=>k)};
  };
  const log=(sourceId:string,meal:string,quantity:number,kind='food')=>
    post('diary/entries',{date,meal,kind,sourceId,quantity,consumeInventory:false});
  const diary=()=>get('diary?date='+date);
  const trend=async()=>(await get('analytics?summary=true&trendDetails=true&start='+date+'&end='+date))[0];
  const sample=async()=>{
    const d=await diary(), t=await trend();
    const snapshot=read(d);
    if(d.entries.length){
      expect(read(t)).toEqual(snapshot);
      for(const row of macroRows(d))expect(row.grams).toBe(snapshot[row.key]);
    }
    return {values:snapshot,entries:d.entries.map((e:Parameters<typeof read>[0])=>({...e,values:read(e)}))};
  };
  const check=async(mode:'add'|'single'|'meal',q:number)=>{
    const before=await sample();
    const removed=before.entries.filter((e:{meal:string;name:string})=>mode==='meal'?e.meal==='lunch':mode==='single'&&e.name===b.name);
    if(mode!=='add')expect(removed.length).toBe(mode==='single'?1:2);
    const after=engine.baseLine(before,removed,[engine.scaled(read(recipe.nutritionPerPortion),q)]);
    for(const entry of removed)await post('operations/'+entry.operation_id+'/reverse',{});
    await log(recipe.versionId,'lunch',q,'recipe');
    const saved=(await sample()).values;
    for(const k of engine.keys){
      expect(after[k],mode+' '+k).toBeCloseTo(saved[k],8);
      expect(after.partial.includes(k),mode+' '+k+' partial').toBe(saved.partial.includes(k));
      expect(after.estimated.includes(k),mode+' '+k+' estimate').toBe(saved.estimated.includes(k));
    }
  };
  await check('add',1.125);
  await log(a.id,'breakfast',85);
  await log(b.id,'lunch',70);
  await check('single',0.667);
  await check('meal',1.25);
  await check('add',0.375);
});
