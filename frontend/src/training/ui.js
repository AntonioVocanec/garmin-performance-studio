const paths={
  moon:'M20.7 14.3A9 9 0 0 1 9.7 3.3 9 9 0 1 0 20.7 14.3Z',
  run:'M15 5a1.7 1.7 0 1 0 0-3.4A1.7 1.7 0 1 0 15 5 M4 11l3-4 5 1 4 4 4-2M12 8l-3 6 6 2 1 5 M9 14l-2 4H2',
  bike:'M6 17a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M22 17a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 17l5-8h8l-5 8H2M6 6l4 11M4 6h4m10 11L14 4h3',
  walk:'M13 5a1.7 1.7 0 1 0 0-3.4A1.7 1.7 0 1 0 13 5 M5 13l2-4 5-2 4 5h4M12 7l-2 8 5 2 2 5M10 15l-4 7',
  refresh:'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
  arrow:'M4 12h16m-7-7 7 7-7 7',left:'M15 6l-6 6 6 6',right:'M9 6l6 6-6 6',chevron:'M6 9l6 6 6-6',
  chart:'M4 20v-6m5 6V7m6 13V4m5 16v-9', trend:'M3 17l7-7 4 4 7-9 M14 5h7v7',
  info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 11v5m0-9v.4',
  calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M3 10h18M8 3v4m8-4v4M8 14h1m5 0h1m-7 3h1',
  clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 6v6l4 2',
  compare:'M4 7h15l-4-4M20 17H5l4 4',check:'M4 12l5 5L20 6',plus:'M4 12h16M12 4v16',close:'M5 5l14 14m0-14L5 19',
  heart:'M12 21S2 14 2 8a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3c0 6-10 13-10 13Z',
  shoe:'M3 6l4-1q2 5 6 2l3 5 4 1q2 1 2 4v2H3q-2-5 0-13ZM3 16h18M14 9l-3 2m4 0-2 2',
  sauna:'M3 16h18v5H3zM6 21v1m12-1v1M7 13c-3-3 3-4 0-7m5 7c-3-3 3-4 0-7m5 7c-3-3 3-4 0-7',
  dumbbell:'M2 10v4m3-6v8m3-7v6m8-6v6m3-7v8m3-6v4M8 12h8',
  swim:'M2 18c2-2 4-2 6 0s4 2 6 0 4-2 8 0M3 22c2-2 4-2 6 0s4 2 6 0 4-2 7 0M5 14l5-3 3 2m-3-2 4-5 4 2M21 11a1.7 1.7 0 1 0-3.4 0 1.7 1.7 0 1 0 3.4 0',
  row:'M3 15h18l-3 4H6zm2-6 14 4M8 10l-3 2-3-2 3-2m9 6 3-8 3 1M14 4a1.4 1.4 0 1 0-2.8 0 1.4 1.4 0 1 0 2.8 0',
  ski:'M2 17l16 2h2l2-2M3 21l17 1 2-2M6 14l5-5 5 3m-5-3 1 5 3 3M5 8l2 2-2 6M13 5a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 1 0 0 3.2',
  search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
  edit:'M16 4l4 4M3 21l5-1L21 7q1-1 0-2l-2-2q-1-1-2 0L4 16Z',
  target:'M21 12a9 9 0 1 1-9-9M17 12a5 5 0 1 1-5-5m0 5 9-9m-4 0v4h4',
  mountain:'M2 19l8-15 4 8 3-5 5 12ZM7 10l3 2 2-2',
  activity:'M2 12h5l3-9 4 18 3-9h5',bolt:'M14 2 4 14h7l-1 8 10-12h-7Z',
  settings:'M3 7h5m5 0h8M3 17h10m5 0h3M8 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M13 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
  download:'M4 16v4h16v-4M12 3v12m-5-5 5 5 5-5', pulse:'M12 2C7 8 5 11 5 14a7 7 0 1 0 14 0c0-3-2-6-7-12ZM9 15q0 2 2 2',
  award:'M19 9a7 7 0 1 1-14 0 7 7 0 1 1 14 0M8 15 6 22l6-3 6 3-2-7',
  grid:'M4 4h6v6H4ZM14 4h6v6h-6ZM4 14h6v6H4ZM14 14h6v6h-6Z',
  dots:'M4 12h.2m7.8 0h.2m7.8 0h.2', compass:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M16 8l-2.5 5.5L8 16l2.5-5.5Z',
  route:'M8 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0m8-11a2.5 2.5 0 1 1 5 0 2.5 2.5 0 1 1-5 0M8 17h10a3 3 0 1 0 0-6H6a2.5 2.5 0 1 1 0-5h10',
  gauge:'M3 18a10 10 0 1 1 18 0H3ZM12 14l5-6', expand:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',back:'M20 12H4m7-7-7 7 7 7'
}
export const icon=(name,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name==='dots'?3:1.75}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]||paths.info}"/></svg>`
export const esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
// These three precisions are reused in Training tables, chart labels and summaries.
const fixedNumbers=[0,1,2].map(d=>new Intl.NumberFormat('hr-HR',{minimumFractionDigits:d,maximumFractionDigits:d}))
export const num=(n,d=0)=>!Number.isFinite(n)?'—':fixedNumbers[d]?.format(n)
  ?? n.toLocaleString('hr-HR',{minimumFractionDigits:d,maximumFractionDigits:d})
// A measured distance must remain distinguishable from a confirmed rest day.
export const kmNumber=(km,digits=1)=>km>0&&km<0.005?'<0,01':num(km,km>0&&km<0.05?2:digits)
export const signed=(n,d=1,unit=' %')=>Number.isFinite(n)?(n>0?'+':'')+num(n,d)+unit:'—'
export const pad=n=>String(n).padStart(2,'0')
export const pace=s=>Number.isFinite(s)?Math.floor(Math.round(s)/60)+':'+pad(Math.round(s)%60):'—'
export const time=s=>!Number.isFinite(s)?'—':Math.round(s)<3600?pace(s):Math.floor(Math.round(s)/3600)+':'+pad(Math.floor(Math.round(s)%3600/60))+':'+pad(Math.round(s)%60)
export const month=['sij','velj','ožu','tra','svi','lip','srp','kol','ruj','lis','stu','pro']
export const fmt=date=>+date.slice(-2)+'. '+month[+date.slice(5,7)-1]
export const weekday=date=>['Ned','Pon','Uto','Sri','Čet','Pet','Sub'][new Date(date).getUTCDay()]
export function download(filename,rows){
  const field=s=>'"'+String(s??'').replace(/^(?=\s*[=+@-])/, "'").replaceAll('"','""')+'"'
  const text='\ufeff'+rows.map(row=>row.map(field).join(';')).join('\r\n')
  const link=document.createElement('a')
  link.download=filename.endsWith('.csv')?filename:filename+'.csv'
  link.href=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}))
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),3000)
}
