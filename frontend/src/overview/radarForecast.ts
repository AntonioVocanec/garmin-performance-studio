// Same fixed Web Mercator bounds as the roads and the visible radar tile.
// Each frame is the modelled accumulation for the 15 minutes ending at time.
export type ForecastFrame = {time:number;mm:number[]};
export type RadarForecast = {now:number;fetchedAt:number|null;cols:number;rows:number;frames:ForecastFrame[];stale:boolean};
export const rainScale = [
  [0.01,'#8bd3f4'],[0.1,'#43aee2'],[0.5,'#107fbe'],[1,'#3853b0'],[2,'#8255bd'],[5,'#a13974']
] as const;

export function usableForecast(data:RadarForecast){
  return data.cols===11 && data.rows===7 && Number.isSafeInteger(data.now) && data.now>0 && data.now<1e11 &&
    Array.isArray(data.frames) && data.frames.length>0 && data.frames.length<=9 &&
    data.frames.every((f,i)=>f.time===(Math.floor(data.now/900)+i+1)*900 &&
      Array.isArray(f.mm) && f.mm.length===77 && f.mm.every(n=>Number.isFinite(n)&&n>=0&&n<=500));
}

// Interpolate only the map colours. The figure for Bjelovar always comes directly
// from the centre of the model grid. Do not mix it with radar reflectivity.
export function rainLayer(mm:number[]){
  const canvas=document.createElement('canvas');
  canvas.width=512;
  canvas.height=328;
  const ctx=canvas.getContext('2d');
  if(!ctx)return null;
  const pixels=ctx.createImageData(canvas.width,canvas.height);
  const colors=rainScale.map(([,hex])=>{
    const rgb=parseInt(hex.slice(1),16);
    return [rgb>>16,(rgb>>8)&255,rgb&255,255];
  });
  for(let y=0;y<canvas.height;y++){
    const v=(y+0.5)*6/canvas.height, row=Math.floor(v),t=v-row;
    for(let x=0;x<canvas.width;x++){
      const u=(x+0.5)*10/canvas.width,col=Math.floor(u),s=u-col;
      const i=row*11+col;
      const value=(mm[i]*(1-s)+mm[i+1]*s)*(1-t)+(mm[i+11]*(1-s)+mm[i+12]*s)*t;
      if(value<0.005)continue;
      let band=0;
      while(band+1<rainScale.length && value>=rainScale[band+1][0])band++;
      pixels.data.set(colors[band],(y*canvas.width+x)*4);
    }
  }
  ctx.putImageData(pixels,0,0);
  return canvas.toDataURL();
}
