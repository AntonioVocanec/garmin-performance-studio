/** Cooper Institute reference as published in Garmin's Forerunner 970 manual.
 * Cutoffs are inclusive lower bounds, never rounded before comparison. */
export const SOURCE='https://www8.garmin.com/manuals/webhelp/GUID-025D75CF-3445-49E1-8D81-1AA74AB4E00F/EN-US/GUID-1FBCCD9E-19E1-4E4C-BD60-1793B5B97EB3.html';
export const ages=[20,30,40,50,60,70] as const;
export type Band=(typeof ages)[number];
export type Sex='male'|'female';
export type ReferenceKind={sex:Sex;band:Band};
export const levels=[
  {id:'superior',label:'Superiorno',en:'Superior',tone:'#c4a0ff'},
  {id:'excellent',label:'Izvrsno',en:'Excellent',tone:'#7ebaff'},
  {id:'good',label:'Dobro',en:'Good',tone:'#7ddc9e'},
  {id:'fair',label:'Zadovoljavajuće',en:'Fair',tone:'#ebce73'},
  {id:'poor',label:'Slabo',en:'Poor',tone:'#f9a870'}
] as const;
export const neutral='#9bb7c8';
const thresholds={
  male:[[55.4,54,52.5,48.9,45.7,42.1],[51.1,48.3,46.4,43.4,39.5,36.7],[45.4,44,42.4,39.2,35.5,32.3],[41.7,40.5,38.5,35.6,32.3,29.4]],
  female:[[49.6,47.4,45.3,41.1,37.8,36.7],[43.9,42.4,39.7,36.7,33,30.9],[39.5,37.8,36.3,33,30,28.1],[36.1,34.4,33,30.1,27.5,25.9]]
} as const;
export const validBand=(v:unknown):v is Band=>(ages as readonly unknown[]).includes(v);
export const validSex=(v:unknown):v is Sex=>v==='male'||v==='female';
export const validDay=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function cutoff(sex:Sex,band:Band,level:number){return thresholds[sex][Math.min(3,level)][ages.indexOf(band)];}
export function classify(value:number|null|undefined,sex:Sex|null|undefined,band:Band|null|undefined) {
  if(typeof value!=='number'||!(value>0)||!Number.isFinite(value)||!validSex(sex)||!validBand(band))return null;
  const index=thresholds[sex].findIndex((_,i)=>value>=cutoff(sex,band,i));
  return levels[index===-1?4:index];
}
export type RatingProfile={sex:Sex, bands:{from:string;to:string;band:Band}[]};
export function profileBand(raw:unknown,date:string):{sex:Sex,band:Band}|null {
  if(!validDay(date)||!raw||typeof raw!=='object')return null;
  const p=raw as Record<string,unknown>;
  if(!validSex(p.sex)||!Array.isArray(p.bands))return null;
  const rows=p.bands.filter(r=>r&&validDay(r.from)&&validDay(r.to)&&r.from<=date&&date<=r.to&&validBand(r.band));
  return rows.length===1?{sex:p.sex,band:rows[0].band}:null;
}
export function actualRating(profile:unknown,date:string,value:number|null|undefined) {
  const personal=profileBand(profile,date);
  return personal?classify(value,personal.sex,personal.band):null;
}
