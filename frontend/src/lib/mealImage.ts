async function jpegResize(file:File):Promise<ImageBitmapOptions|undefined>{
  const header=new DataView(await file.slice(0,256*1024).arrayBuffer());
  if(header.byteLength<4||header.getUint16(0)!==0xffd8)return;
  for(let offset=2;offset+9<header.byteLength;){
    if(header.getUint8(offset)!==0xff)return;
    const marker=header.getUint8(offset+1);
    if(marker===0xff){offset++;continue}
    if(marker===0xda||marker===0xd9)return;
    const length=header.getUint16(offset+2);
    if(length<2)return;
    if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&length>=8){
      const height=header.getUint16(offset+5),width=header.getUint16(offset+7);
      const side=Math.max(width,height);
      // One dimension preserves the aspect ratio, including rotated camera JPEGs.
      if(side>1024)return {resizeWidth:Math.max(1,Math.round(1024*Math.min(width,height)/side)),resizeQuality:'medium'};
      return;
    }
    offset+=2+length;
  }
}

export async function prepareMealImage(file:File):Promise<Blob>{
  const image=await createImageBitmap(file,await jpegResize(file));
  const canvas=document.createElement('canvas');
  try{
    const factor=Math.min(1,1024/Math.max(image.width,image.height));
    canvas.width=Math.max(1,Math.round(image.width*factor));
    canvas.height=Math.max(1,Math.round(image.height*factor));
    const context=canvas.getContext('2d');
    if(!context)throw new Error();
    context.fillStyle='white';
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image,0,0,canvas.width,canvas.height);
  }finally{image.close()}
  const jpeg=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',0.82));
  if(!jpeg||jpeg.size>1024*1024)throw new Error();
  return jpeg;
}
