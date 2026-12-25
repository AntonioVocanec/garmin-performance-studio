// Reuse locale formatters across signals, dates and frequently updated pointer labels.
const numbers=new Map<number,Intl.NumberFormat>();
export function numberFormat(places:number) {
  let formatter=numbers.get(places);
  if(!formatter){
    formatter=new Intl.NumberFormat('hr-HR',{maximumFractionDigits:places});
    numbers.set(places,formatter);
  }
  return formatter;
}
