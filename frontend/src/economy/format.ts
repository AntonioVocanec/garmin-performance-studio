const fmt = new Intl.NumberFormat('hr-HR',{maximumFractionDigits:2});
const full = new Intl.DateTimeFormat('hr-HR',{day:'numeric', month:'long',year:'numeric',timeZone:'UTC'});
const short = new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'numeric',timeZone:'UTC'});
const numeric = new Intl.DateTimeFormat('hr-HR',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'});
export function numericDate(day:string) {
  return numeric.format(new Date(day));
}
export function signed(value:number) {
  return (value<0?'−':value>0?'+':'')+numberText(Math.abs(value));
}
export function dateText(day:string, compact=false) {
  return (compact ? short : full).format(new Date(day));
}
export function numberText(value:number) {
  return fmt.format(value);
}
