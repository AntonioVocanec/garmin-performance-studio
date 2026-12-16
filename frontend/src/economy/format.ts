const fmt = new Intl.NumberFormat('hr-HR',{maximumFractionDigits:2});
const full = new Intl.DateTimeFormat('hr-HR',{day:'numeric', month:'long',year:'numeric',timeZone:'UTC'});
const short = new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'numeric',timeZone:'UTC'});
export function dateText(day:string, compact=false) {
  return (compact ? short : full).format(new Date(day));
}
export function numberText(value:number) {
  return fmt.format(value);
}
