import {number,validDay} from './loadFocusModel.js'

export const CHRONIC_SOURCE='garmin-primary-chronic-load-v1'

// Input is deliberately separate from dashboard snapshots, Load Ratio, and
// Acute history. Only accept provenance from the verified primary-record
// adapter; this portable renderer does not obtain or derive observations.
function datedChronic(observations){
  const values=new Map(), conflicts=new Set()
  for(const row of Array.isArray(observations)?observations:[]){
    if(row?.source!==CHRONIC_SOURCE||row?.primaryDeviceVerified!==true||
       !validDay(row.date)||row.sourceDate!==row.date)continue
    const v=number(row.chronicLoad)
    if(v==null||!Number.isFinite(v*1.5))continue
    if(values.has(row.date)&&values.get(row.date)!==v)conflicts.add(row.date)
    values.set(row.date,v)
  }
  for(const date of conflicts)values.delete(date)
  return values
}

export function addChronicBands(rows,observations){
  const dated=datedChronic(observations)
  return rows.map(row=>{
    const chronicLoad=dated.get(row.date)??null
    if(chronicLoad==null)return {...row,chronicLoad,band:null,bandState:null}
    const min=chronicLoad*4/5,max=chronicLoad*3/2
    if(!Number.isFinite(min)||!Number.isFinite(max))return {...row,chronicLoad:null,band:null,bandState:null}
    const acute=number(row.acute)
    const bandState=acute==null?null:acute<min?'below':acute>max?'above':'within'
    return {...row,chronicLoad,band:{min,max},bandState}
  })
}

