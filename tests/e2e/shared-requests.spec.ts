import {test, expect} from '@playwright/test';
import {dailyRead, freshDaily, changedNutrition, forgetDailyReads} from '../../frontend/src/lib/dailyNutritionCache';
import {nutritionApi} from '../../frontend/src/lib/nutritionApi';

test.beforeEach(()=>forgetDailyReads());

test('a cancelled reader releases only its own subscription',async()=>{
  for(const first of [true,false]){
    const a=new AbortController(),b=new AbortController();
    let finish!: (n:number)=>void, network!:AbortSignal, reads=0;
    const load=(shared:AbortSignal)=>{network=shared;reads++;return new Promise<number>(r=>finish=r)};
    const key='diary:'+first;
    const p=dailyRead(key,a.signal,load,()=>true),q=dailyRead(key,b.signal,load,()=>true);
    await Promise.resolve();
    (first?a:b).abort();
    await expect(first?p:q).rejects.toThrow();
    expect(network.aborted).toBe(false);
    finish(0);
    expect(await (first?q:p)).toBe(0);
    expect(reads).toBe(1);
    expect(freshDaily(key)).toBe(0);
  }
});

test('in-flight invalidation, TTL expiry and failed or abandoned reads can be retried',async()=>{
  const key='diary:2026-03-19', signal=new AbortController().signal;
  let finish!: (v:number)=>void;
  const old=dailyRead(key,signal,()=>new Promise<number>(r=>finish=r),()=>true);
  await Promise.resolve();
  changedNutrition(key, {version:2});
  finish(1);
  expect(await old).toEqual({version:2});
  forgetDailyReads();
  await expect(dailyRead(key,signal,async()=>{throw Error('offline')},()=>true)).rejects.toThrow('offline');
  await dailyRead(key,signal,async()=>1,()=>true,-1);
  let reads=0;
  const read=()=>dailyRead(key,signal,async()=>++reads,()=>true);
  expect(await Promise.all([read(),read(),read()])).toEqual([1,1,1]);
  expect(reads).toBe(1);
  forgetDailyReads();
  const controller=new AbortController();
  const aborted=dailyRead(key,controller.signal,shared=>new Promise((_,reject)=>shared.addEventListener('abort',()=>reject(shared.reason))),()=>true);
  await Promise.resolve();controller.abort();await expect(aborted).rejects.toThrow();
  expect(await read()).toBe(2);
});

test('an uncertain POST reuses its key, success and definite rejection release it',async()=>{
  const original=globalThis.fetch;
  const keys:string[]=[];
  let status=0;
  globalThis.fetch=async(_,options)=>{
    keys.push(new Headers(options?.headers).get('Idempotency-Key')!);
    if(!status)throw TypeError('network');
    return Response.json({ok:status===200,data:{id:'test'}},{status});
  };
  const submit=()=>nutritionApi('/plan/entries','POST',{date:'2026-03-19',portions:'1'});
  try {
    await expect(submit()).rejects.toThrow();
    status=200;await submit();
    status=422;await expect(submit()).rejects.toThrow();
    status=200;await submit();
    expect(keys[0]).toBe(keys[1]);expect(keys[1]).not.toBe(keys[2]);expect(keys[2]).not.toBe(keys[3]);
  } finally {globalThis.fetch=original}
});

test('a burst of overlapping reads releases completed entries above the cache limit',async()=>{
  const keys=Array.from({length:95},(_,i)=>'burst:'+i);
  const controller=new AbortController();
  await Promise.all(keys.map(key=>dailyRead(key,controller.signal,async()=>1,()=>true)));
  expect(keys.filter(key=>freshDaily(key)!==undefined)).toHaveLength(72);
});

test('normal, force and distinct continuation flights share only their own request',async()=>{
  const key='dashboard:2026-03-19', signal=new AbortController().signal;
  const resolve=new Map<string,(result:number)=>void>();
  const load=(channel:string,force=true)=>dailyRead(key,signal,
    ()=>new Promise<number>(done=>resolve.set(channel,done)),()=>true,60_000,force,channel);
  const normal=load('normal',false), forced=load('force'), a=load('continuation:a'), b=load('continuation:b');
  const sameB=load('continuation:b');
  await Promise.resolve();
  expect([...resolve.keys()]).toEqual(['normal','force','continuation:a','continuation:b']);
  resolve.get('continuation:b')!(40);
  expect(await Promise.all([b,sameB])).toEqual([40,40]);
  resolve.get('continuation:a')!(30);
  resolve.get('force')!(20);
  resolve.get('normal')!(10);
  expect(await Promise.all([normal,forced,a])).toEqual([10,20,30]);
  expect(freshDaily(key)).toBe(40);
});

test('registry pressure, repeated 410 and quota responses have bounded recovery',async()=>{
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}});
  try {
    const {finishSourceRefresh}=await import('../../frontend/src/lib/sourceRefresh');
    const {DashboardApiError}=await import('../../frontend/src/lib/api');
    const signal=new AbortController().signal;
    const calls:(string|undefined)[]=[];
    const publish=()=>true;
    expect(await finishSourceRefresh({continuationDeferred:true},signal,async token=>{
      calls.push(token);return {continuationDeferred:false};
    },publish)).toBe(false);
    expect(calls).toEqual([undefined]);
    calls.length=0;
    expect(await finishSourceRefresh({continuation:'a'},signal,async token=>{
      calls.push(token);
      if(token)throw new DashboardApiError('expired',410);
      return {continuation:'b'};
    },publish)).toBe(true);
    expect(calls).toEqual(['a',undefined,'b']);
    calls.length=0;
    expect(await finishSourceRefresh({continuation:'quota'},signal,async token=>{
      calls.push(token);
      throw new DashboardApiError('quota',429);
    },publish)).toBe(true);
    expect(calls).toEqual(['quota']);
  } finally {
    if(descriptor)Object.defineProperty(globalThis,'navigator',descriptor);
    else Reflect.deleteProperty(globalThis,'navigator');
  }
});
