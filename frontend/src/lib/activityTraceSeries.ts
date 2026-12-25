// Construct the activity chart from measured samples, not from duration or
// interpolated estimates. Missing metric rows inside the measured extent are
// explicit gaps; trailing nulls must never extend the plotted time axis.
type Sample = [number,number|null];
type SelectedSample = Sample | {value:Sample; symbol:'circle';symbolSize:number};
function observed(value:unknown) {
  if(value==null||value==='')return null;
  const n=Number(value);
  return Number.isFinite(n)?n:null;
}
export function activityTraceSeries(points:Record<string,unknown>[], key:string) {
  const rows:Sample[]=[];
  let first=-1,last=-1,count=0;
  for(const point of points){
    const elapsed=observed(point.elapsedSeconds), value=observed(point[key]);
    if(elapsed==null)continue;
    if(value!=null){if(first<0)first=rows.length;last=rows.length;count++;}
    rows.push([elapsed,value]);
  }
  if(!count)return {data:[] as SelectedSample[],lastElapsed:null,count,showSymbol:false,symbolSize:4};
  const extent=rows.slice(first,last+1);
  let isolated=false;
  const data=extent.map((row,i):SelectedSample=>{
    // Dense curves normally have no symbols. Keep a single genuine point
    // between two gaps visible rather than making it disappear with the line.
    if(count>24 && row[1]!=null && extent[i-1]?.[1]==null && extent[i+1]?.[1]==null){
      isolated=true;return {value:row,symbol:'circle',symbolSize:4};
    }
    return row;
  });
  return {data,count,lastElapsed:rows[last][0], showSymbol:count<=24||isolated,symbolSize:count<=24?4:0};
}
