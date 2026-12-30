export type MapPacket={available:true;metersPerUnit:number;features:[string,string,number[][]][]};

type Box={x:number;y:number;w:number;h:number;c:number;s:number};
type Label={name:string;x:number;y:number;angle:number;length:number;priority:number;size:number;place:boolean};

// Half extents along the text baseline and its normal. Rotated street names can
// fit alongside one another even when their axis-aligned bounding boxes overlap.
function overlaps(a:Box,b:Box){
  const dx=b.x-a.x,dy=b.y-a.y;
  const c=Math.abs(a.c*b.c+a.s*b.s),s=Math.abs(a.c*b.s-a.s*b.c);
  return Math.abs(dx*a.c+dy*a.s)<a.w+c*b.w+s*b.h &&
    Math.abs(dy*a.c-dx*a.s)<a.h+s*b.w+c*b.h &&
    Math.abs(dx*b.c+dy*b.s)<b.w+c*a.w+s*a.h &&
    Math.abs(dy*b.c-dx*b.s)<b.h+s*a.w+c*a.h;
}

// The canvas transform already contains the device pixel ratio. All style sizes
// below use CSS pixels, independent of the quantised map projection.
export function drawMap(ctx:CanvasRenderingContext2D,packet:MapPacket,theme:'dark'|'light',
    width:number,height:number,tx:number,ty:number,scale:number):void{
  if(!(width>0&&height>0&&scale>0))return;
  const ink=(night:string,day:string)=>theme==='dark'?night:day;
  const factor=scale/100,mpp=packet.metersPerUnit/scale;
  const detail=Math.max(.5,Math.min(3.2,(4/mpp)**.45));
  const X=(x:number)=>x*factor+tx,Y=(y:number)=>y*factor+ty;
  const left=(-14-tx)/factor,right=(width+14-tx)/factor,top=(-14-ty)/factor,bottom=(height+14-ty)/factor;
  function visible(line:number[],area:boolean){
    if(line.length<(area?6:4)||line.length%2)return false;
    let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
    for(let i=0;i<line.length;i+=2){
      const x=line[i],y=line[i+1];
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
    }
    return l<=right&&r>=left&&t<=bottom&&b>=top&&(!area||(r-l)*(b-t)*factor*factor>=.7);
  }
  const groups=new Map<string,MapPacket['features']>();
  for(const feature of packet.features){
    const kind=feature[0];
    if(!groups.has(kind))groups.set(kind,[]);
    groups.get(kind)!.push(feature);
  }
  function trace(path:Path2D,line:number[]){
    path.moveTo(X(line[0]),Y(line[1]));
    for(let i=2;i<line.length;i+=2)path.lineTo(X(line[i]),Y(line[i+1]));
  }
  function stroke(path:Path2D,color:string,size:number,dash:number[]=[]){
    ctx.strokeStyle=color;ctx.lineWidth=size;ctx.setLineDash(dash);ctx.stroke(path);
  }
  ctx.save();
  const clip=new Path2D();
  clip.rect(0,0,width,height);
  ctx.clip(clip);
  ctx.lineJoin='round';ctx.lineCap='round';
  ctx.fillStyle=ink('#192b33','#f3f0e6');
  ctx.fillRect(0,0,width,height);

  function area(kind:string,color:string,edge?:string){
    if(!groups.has(kind))return;
    ctx.fillStyle=color;
    const batch=new Path2D();
    for(const [,,rings] of groups.get(kind)!){
      // Holes belong to their own feature. Applying evenodd to the entire
      // layer would erase every overlap between neighbouring areas.
      const single=rings.length===1;
      let path:Path2D|undefined;
      for(const ring of rings){
        if(!visible(ring,true))continue;
        path??=single?batch:new Path2D();
        trace(path,ring);path.closePath();
      }
      if(path&&!single){
        ctx.fill(path,'evenodd');
        if(edge)stroke(path,edge,.7);
      }
    }
    ctx.fill(batch);
    if(edge)stroke(batch,edge,.7);
  }
  area('farmland',ink('#243831','#e9ead3'));
  area('residential_area',ink('#22333e','#ece9df'));
  area('industrial',ink('#303842','#e3dee0'));
  area('grass',ink('#254539','#d6e5c4'));
  area('forest',ink('#183e36','#bbd7b6'));
  area('park',ink('#24503f','#c4dfbc'));
  area('pitch',ink('#2a5b49','#b5d9bb'),ink('#467465','#93bfa1'));
  area('beach',ink('#514c3c','#f3e5b9'));
  area('water',ink('#164660','#a8d7e9'));
  if(mpp<4)area('building',ink('#354959','#ded7ca'),mpp<1.6?ink('#253641','#cfc4b4'):undefined);

  const labels:Label[]=[];
  // Join short, nearly collinear edges. Clip a straight stretch to the
  // viewport before centring the name, including when both ends are offscreen.
  function street(line:number[],name:string,priority:number){
    const size=Math.min(12.5,(priority>=5?11:10.5)+detail*.55);
    const minimum=Math.max(26,name.length*size*.32);
    function offer(ax:number,ay:number,bx:number,by:number){
      const dx=bx-ax,dy=by-ay,d=Math.hypot(dx,dy);
      if(d<minimum)return;
      let lo=0,hi=1;
      if(dx){lo=Math.max(lo,((dx>0?0:width)-ax)/dx);hi=Math.min(hi,((dx>0?width:0)-ax)/dx)}
      if(dy){lo=Math.max(lo,((dy>0?0:height)-ay)/dy);hi=Math.min(hi,((dy>0?height:0)-ay)/dy)}
      const length=(hi-lo)*d;
      if(length<minimum)return;
      const t=(lo+hi)/2,x=ax+t*dx,y=ay+t*dy;
      if(x<0||x>width||y<0||y>height)return;
      const angle=dx<0?Math.atan2(-dy,-dx):Math.atan2(dy,dx);
      labels.push({name,x,y,length,angle,priority,size,place:false});
    }
    let ax=X(line[0]),ay=Y(line[1]),bx=ax,by=ay;
    for(let i=2;i<line.length;i+=2){
      const x=X(line[i]),y=Y(line[i+1]),dx=bx-ax,dy=by-ay,u=x-bx,v=y-by;
      const dot=dx*u+dy*v,cross=Math.abs(dx*v-dy*u);
      if(dot<0||cross>.37*dot||cross>4*Math.hypot(dx,dy)){
        offer(ax,ay,bx,by);ax=bx;ay=by;
      }
      bx=x;by=y;
    }
    offer(ax,ay,bx,by);
  }
  function layer(kind:string,priority=0){
    const path=new Path2D();
    for(const [,name,lines] of groups.get(kind)??[]){
      for(const line of lines){
        if(!visible(line,false))continue;
        trace(path,line);
        if(name&&priority)street(line,name,priority);
      }
    }
    return path;
  }
  if(mpp<28)stroke(layer('stream'),ink('#28586d','#95c9de'),Math.max(.7,detail));
  stroke(layer('river'),ink('#226081','#8dc9e1'),detail*2.7);
  if(mpp<13){
    stroke(layer('path'),ink('#918971','#a59880'),detail*.74,[3,3]);
    stroke(layer('cycleway'),ink('#5e9789','#6aa897'),detail*.87,[5,3]);
  }
  const rail=layer('rail');
  stroke(rail,ink('#57646a','#bcb7ae'),1.8*detail);
  stroke(rail,ink('#25343d','#f3efe5'),.9*detail,[4,5]);

  // Low to high priority. Shared casings keep junctions open between streets.
  const roads:[string,number,string,number,number][]=[
    ['service',1.25,ink('#465967','#fcfaf4'),14,2],
    ['street',2.1,ink('#526674','#fffefa'),50,6],
    ['tertiary',2.65,ink('#627684','#fffdf7'),100,9],
    ['secondary',3.1,ink('#7d8582','#f9e9bd'),Infinity,13],
    ['primary',3.65,ink('#a28a69','#f4d494'),Infinity,17],
    ['motorway',4.2,ink('#b58d71','#edba91'),Infinity,21]
  ];
  const fills:[Path2D,string,number][]=[];
  roads.forEach(([kind,size,color,limit,names],i)=>{
    if(mpp>limit||!groups.has(kind))return;
    const path=layer(kind,mpp<=names?i+1:0),w=size*detail;
    stroke(path,ink('#15232d','#d5cdbf'),w+Math.max(1.05,detail*.93));
    fills.push([path,color,w]);
  });
  for(const [path,color,w] of fills)stroke(path,color,w);

  const places:[string,number,number][]=[
    ['city',17,Infinity],['town',15,Infinity],['suburb',13,22],['village',13,45],['hamlet',12,16]
  ];
  places.forEach(([kind,size,limit],i)=>{
    if(mpp>limit)return;
    for(const [,name,points] of groups.get(kind)??[]){
      if(!name)continue;
      for(const [u,v] of points){
        const x=X(u),y=Y(v);
        if(x>=0&&x<=width&&y>=0&&y<=height)
          labels.push({name,x,y,priority:12-i,size,place:true,length:0,angle:0});
      }
    }
  });
  labels.sort((a,b)=>b.priority-a.priority||b.length-a.length);
  const occupied:Box[]=[
    {x:23,y:33,w:23,h:33,c:1,s:0},
    {x:width-28,y:67,w:28,h:67,c:1,s:0}
  ];
  const printed=new Set<string>();
  ctx.setLineDash([]);ctx.textAlign='center';ctx.textBaseline='middle';
  for(const label of labels){
    const {name,x,y,angle,size,place,length}=label;
    if(printed.has(name))continue;
    ctx.font=(place?'700 ':'500 ')+size+'px "Segoe UI", Arial, sans-serif';
    const w=ctx.measureText(name).width/2+(place?9:5),h=size*.55+(place?5:3);
    if(!place&&length<2*w)continue;
    const c=Math.cos(angle),s=Math.sin(angle);
    const rx=w*c+h*Math.abs(s),ry=w*Math.abs(s)+h*c;
    const shift=(length/2-w)*.78;
    for(const delta of !place&&shift>22?[0,shift,-shift]:[0]){
      const box={x:x+c*delta,y:y+s*delta,w,h,c,s};
      if(box.x<rx||box.x>width-rx||box.y<ry||box.y>height-ry-24||occupied.some(b=>overlaps(box,b)))continue;
      occupied.push(box);printed.add(name);
      ctx.save();ctx.translate(box.x,box.y);ctx.rotate(angle);
      ctx.strokeStyle=ink('#14242de8','#faf8efe8');
      ctx.lineWidth=place?4:3;
      ctx.fillStyle=place?ink('#edf2ed','#334347'):ink('#cfdbdd','#505c61');
      ctx.strokeText(name,0,0);ctx.fillText(name,0,0);ctx.restore();
      break;
    }
  }
  ctx.restore();
}
