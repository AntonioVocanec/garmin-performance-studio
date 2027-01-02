// Same fixed Web Mercator bounds as the roads and the visible radar tile.
// Each frame is the modelled accumulation for the 15 minutes ending at time.
export type ForecastFrame = {time:number;mm:number[]};
export type RadarForecast = {now:number;fetchedAt:number|null;cols:number;rows:number;frames:ForecastFrame[];stale:boolean};
// Same Universal Blue anchors as RainViewer's smooth rain tiles (2/1_0).
// https://www.rainviewer.com/api/color-schemes.html
export const rainScale = [
  '#88ddee','#00a3e0','#0077aa','#005588','#ffee00','#ffaa00','#ff4400','#c10000','#ffaaff'
] as const;
export const visibleRain = 0.005; // minimum non-zero amount at two decimal places

export function usableForecast(data:RadarForecast){
  return data.cols===11 && data.rows===7 && Number.isSafeInteger(data.now) && data.now>0 && data.now<1e11 &&
    Array.isArray(data.frames) && data.frames.length>0 && data.frames.length<=9 &&
    data.frames.every((f,i)=>f.time===(Math.floor(data.now/900)+i+1)*900 &&
      Array.isArray(f.mm) && f.mm.length===77 && f.mm.every(n=>Number.isFinite(n)&&n>=0&&n<=500));
}

// Approximate the visual intensity of liquid rain, never a measured dBZ value.
// The Marshall–Palmer Z–R convention only places colours on this scale.
// https://www.weather.gov/tae/research-zrpaper
const anchors = [
  [0,0x827b69,73], [5,0x928871,100], [10,0xcec087,150], [14,0xded097,190],
  ...rainScale.map((color,i)=>[15+i*5,Number.parseInt(color.slice(1),16),255]),
  [34,0x004768,255],[44,0xff8100,255],[54,0x5d0000,255]
].sort((a,b)=>a[0]-b[0]);

// Build the lookup once. An hourly rate is four times the quarter-hour depth.
const colors = new Uint8ClampedArray(4*551);
for(let i=0, j=0; i<=550; i++){
  const db=i/10;
  while(j+2<anchors.length && anchors[j+1][0]<db)j++;
  const [lo,a,alpha]=anchors[j], [hi,b,beta]=anchors[j+1];
  const t=(db-lo)/(hi-lo);
  for(let c=0;c<3;c++){
    const shift=16-8*c;
    colors[4*i+c]=((a>>shift)&255)*(1-t)+((b>>shift)&255)*t;
  }
  colors[4*i+3]=alpha*(1-t)+beta*t;
}

// Shape-preserving cubic interpolation rounds the corners of the coarse grid
// without negative precipitation, extra peaks or rain inside an all-dry cell.
function slope(a:number,b:number){
  return a*b>0 ? 2*a*b/(a+b) : 0;
}
function sample(line:ArrayLike<number>,index:number,step:number,t:number,first:boolean,last:boolean){
  const a=line[index], b=line[index+step], delta=b-a;
  if(!delta)return a;
  const left=first?delta:slope(a-line[index-step],delta);
  const right=last?delta:slope(delta,line[index+2*step]-b);
  return a+t*(left+t*(3*delta-2*left-right+t*(left+right-2*delta)));
}

export function paintForecast(mm:number[],pixels:Uint8ClampedArray){
  const width=512, height=328;
  const scan=new Float64Array(7*width);
  for(let row=0;row<7;row++)for(let x=0;x<width;x++){
    const u=(x+.5)*10/width, col=Math.floor(u);
    scan[row*width+x]=sample(mm,11*row+col,1,u-col,col===0,col===9);
  }
  for(let y=0;y<height;y++){
    const v=(y+.5)*6/height, row=Math.floor(v);
    for(let x=0;x<width;x++){
      const n=(y*width+x)*4;
      const amount=sample(scan,row*width+x,width,v-row,row===0,row===5);
      if(amount<visibleRain){pixels[n+3]=0;continue}
      const level=10*Math.log10(200)+16*Math.log10(amount*4);
      const i=4*Math.min(550,Math.max(0,Math.round(level*10)));
      pixels[n]=colors[i];
      pixels[n+1]=colors[i+1];
      pixels[n+2]=colors[i+2];
      pixels[n+3]=colors[i+3]*Math.min(1,amount/.015);
    }
  }
}

export function rainLayer(mm:number[]){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=512;
  const ctx=canvas.getContext('2d');
  if(!ctx)return null;
  const pixels=ctx.createImageData(512,328);
  paintForecast(mm,pixels.data);
  // Preserve the exact tile, visible crop and projection of the native radar.
  ctx.putImageData(pixels,0,92);
  try {return canvas.toDataURL()} catch {return null}
}
