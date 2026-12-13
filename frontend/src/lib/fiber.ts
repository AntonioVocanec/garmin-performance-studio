import {macroGrams} from './nutritionApi';

export type FiberReference = {fdcId:number; fiber:string; grams:string; per100g:string};
export type FiberGap = {name:string; reason:string; reference?:FiberReference};

export interface FiberInfo {
  knownSum: string | null;
  withReferences?:string;
  referencesPartial?:boolean;
  references?:(FiberReference & {name:string})[];
  partial: boolean;
  estimated: boolean;
  covered: number;
  total: number;
  incomplete?: number;
  missing?: FiberGap[];
}

export function fiberNumber(value:string|number):string {
  const grams = Number(value);
  return grams > 0 && grams < 0.05 ? '< 0,1' :
    grams.toLocaleString('hr-HR', {maximumFractionDigits:1});
}

export function fiberText(value:string|number|null|undefined, partial=false, estimated=false, target?:number):string {
  const amount = value == null ? '—' :
    (partial ? 'Najmanje ' : '') + (estimated ? '≈ ' : '') + fiberNumber(value);
  if (target && target > 0) return amount+' / '+fiberNumber(target)+' g';
  return value == null ? amount : amount+' g';
}

export function dailyFiber(info?:FiberInfo, fallback?:string|number|null) {
  const referenced = info?.withReferences != null;
  return {
    grams: info?.withReferences ?? info?.knownSum ?? fallback,
    partial: referenced ? !!info.referencesPartial : !!info?.partial,
    estimated: referenced || !!info?.estimated,
    referenced,
  };
}

export function compactFiber(info?:FiberInfo, fallback?:string|number|null):string {
  const {grams,referenced} = dailyFiber(info,fallback);
  return referenced && grams != null ? '≈ '+fiberNumber(grams) : macroGrams(grams);
}

export function fiberReading(info?:FiberInfo, fallback?:string|null, goal?:number):string {
  const {grams,partial,estimated} = dailyFiber(info,fallback);
  return fiberText(grams, partial && Number(grams) > 0, estimated, goal);
}
