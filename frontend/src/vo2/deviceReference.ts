import { validBand, validSex, type ReferenceKind } from './ratings';

// Owner-controlled local reference; this is not a Garmin profile, DOB or measurement.
export const deviceReferenceKey='performance-studio.vo2.current-reference.v1';
export function readDeviceReference(raw:string|null):ReferenceKind|null {
  try {
    const value=JSON.parse(raw??'null');
    return value && validSex(value.sex) && validBand(value.band) ?
      {sex:value.sex,band:value.band} : null;
  } catch {return null;}
}
export function loadDeviceReference():ReferenceKind|null {
  try {return readDeviceReference(localStorage.getItem(deviceReferenceKey));}
  catch {return null;}
}
export function storeDeviceReference(choice:ReferenceKind|null) {
  try {
    if(choice===null)localStorage.removeItem(deviceReferenceKey);
    else {
      if(!validSex(choice.sex)||!validBand(choice.band))return false;
      localStorage.setItem(deviceReferenceKey,JSON.stringify({sex:choice.sex,band:choice.band}));
    }
    return true;
  } catch {return false;}
}
