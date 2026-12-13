export interface FiberInfo {
  knownSum: string | null;
  withReferences?:string;
  references?:{fdcId:number;name:string;fiber:string;grams:string;per100g:string}[];
  partial: boolean;
  estimated: boolean;
  covered: number;
  total: number;
  incomplete?: number;
  missing?: {name:string; reason:string}[];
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

export function fiberReading(info?:FiberInfo, fallback?:string|null, goal?:number):string {
  const grams = info?.knownSum ?? fallback;
  return fiberText(grams, info?.partial && Number(grams) > 0, info?.estimated, goal);
}
