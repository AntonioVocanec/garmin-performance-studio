/** Base values are stored per 100 g, in thousandths. Never infer a missing mass. */
const decimal = (raw:string) => {
 const s=raw.trim().replace(',','.');
 if(!/^\d{1,12}(?:\.\d{1,8})?$/.test(s))return null;
 const [whole,frac='']=s.split('.');
 return {n:BigInt(whole+frac),d:10n**BigInt(frac.length)};
};
const render=(n:bigint,digits:number)=>{
 const s=n.toString().padStart(digits+1,'0');
 return (s.slice(0,-digits)+'.'+s.slice(-digits)).replace(/0+$/,'').replace(/\.$/,'');
};
export function perPiece(raw:string,mass:string){
 if(!raw.trim())return '';
 const v=decimal(raw),g=decimal(mass);
 if(!v||!g||!g.n)return '';
 return render(v.n*g.n*100000000n/(100n*v.d*g.d),8);
}
export function perHundred(raw:string,mass:string):string|null{
 if(!raw.trim())return '';
 const v=decimal(raw),g=decimal(mass);
 if(!v||!g||!g.n)return null;
 const numerator=v.n*100000n*g.d, denominator=v.d*g.n;
 const scaled=(numerator*2n+denominator)/(denominator*2n);
 if(scaled>999999999999n || (v.n>0n && scaled===0n))return null;
 return render(scaled,3);
}
