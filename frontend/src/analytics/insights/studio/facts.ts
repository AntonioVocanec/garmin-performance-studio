import {clock,stamp,stepFlight,validCadence,type Model} from './data.ts';
import {num} from '../overview/metrics.ts';
export function factsFor(m:Model){
  const {s,weather:w}=m.run,{distance,duration,profile,math}=m;
  type Field=[string,string];
  const value=(n:number|undefined|null,unit='',digits=0)=>n==null||!Number.isFinite(n)?'—':num(n,digits)+(unit?' '+unit:'');
  const v=(key:string,unit='',digits=0)=>value(s[key],unit,digits);
  const x=(key:string,unit:string,digits=0)=>value(w[key],unit,digits);
  const cadence=validCadence(s.averageCadence)?s.averageCadence:null;
  const flight=stepFlight(cadence,s.groundContactTime);
  const data:Record<string,Field[]>={
    puls:[['Prosječni puls',v('avgHeartRate','bpm')],['Najviši puls',v('maxHeartRate','bpm')],
      ['Prosjek / HRmax',value(s.avgHeartRate&&profile.max?s.avgHeartRate*100/profile.max:null,'%',1)],
      ['Energija',v('calories','kcal')],['Aerobni učinak',v('trainingEffect','',1)],['Anaerobni učinak',v('anaerobicEffect','',1)],
      ['Garminovo opterećenje',v('trainingLoad')],['TRIMP · procjena',value(math.overview.trimp)],['Pa:Hr · procjena',value(m.paceDrift,'%',1)],['Pw:Hr · procjena',value(m.powerDrift,'%',1)]],
    tempo:[['Prosječni tempo',clock(m.pace)+' /km'],['Prosječna brzina',value(distance*3600/duration,'km/h',1)],
      ['Najviša brzina',value(s.maxSpeedMps&&3.6*s.maxSpeedMps,'km/h',1)],['Najbrži tempo',s.maxSpeedMps?clock(1000/s.maxSpeedMps)+' /km':'—'],
      ['Efektivni VO₂max',value(math.overview.vo2,'',2)],['Metri po otkucaju',value(s.avgHeartRate?distance*60000/duration/s.avgHeartRate:null,'m',2)],
      ['Pauze',s.elapsedSeconds==null?'—':clock(s.elapsedSeconds-duration)]],
    snaga:[['Prosječna snaga',v('power','W')],['Najviša snaga',v('maxPower','W')],['Relativna snaga',v('powerPerKg','W/kg',2)],['Učinkovitost trčanja',value(s.powerPerKg?distance*1000/duration/s.powerPerKg:null,'kg/N',2)],
      ['Snaga / puls',value(s.power!=null&&s.avgHeartRate?s.power/s.avgHeartRate:null,'W/bpm',2)],
      ['Brzina / snaga',value(s.power?distance*60000/duration/s.power:null,'m/min/W',2)]],
    visina:[['Udaljenost',value(distance,'km',2)],['Uspon',v('elevationGain','m')],['Silazak',v('elevationLoss','m')],
      ['Uspon po kilometru',value(s.elevationGain!=null?s.elevationGain/distance:null,'m/km',1)]],
    dinamika:[['Kadenca',value(cadence,'spm')],['Duljina koraka',v('strideLength','m',2)],['Vertikalna oscilacija',v('verticalOscillation','cm',1)],
      ['Vertikalni omjer',v('verticalRatio','%',1)],['Dodir s tlom',v('groundContactTime','ms')],['Vrijeme leta · procjena',value(flight.ms,'ms')],['Udio leta · procjena',value(flight.fraction,'%',1)],
      ['Koraci · procjena',value(cadence===null?null:cadence*duration/60)]],
    uvjeti:[['Početak',stamp(m.run)],['RPE',v('rpe','/ 10')],['Osjećaj',v('feel','/ 100')],
      ['Temperatura',x('temperature','°C',1)],['Vlažnost',x('humidity','%')],['Vjetar',x('wind','km/h',1)],['Udari',x('gust','km/h',1)],['Smjer vjetra',x('direction','°')],['Kiša',x('rain','mm',1)]]
  };
  return data;
}
