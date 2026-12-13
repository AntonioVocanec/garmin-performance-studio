import {test, expect} from '@playwright/test';
import type {DashboardPayload} from '../../frontend/src/lib/api';
import {overviewTraining, overviewWeather} from '../../frontend/src/lib/overviewTraining';

const today = '2026-03-29';
const yesterday = '2026-03-28';
const tomorrow = '2026-03-30';
const run = {id:1234,date:today+' 10:15:40',name:'Uz rijeku',type:'running',isRun:true,
  distanceMeters:5000,elapsedSeconds:1630,durationSeconds:1600,calories:330,avgHeartRate:132};
const plan = {
  date:today, start:today+'T07:30:00Z', title:'🏃 5km Easy Run • 5km',
  description:'Easy Run • 5km • 25m - 30m\n2km warm up\n3km at a conversational pace',
  durationRangeSeconds:[1500,1800], runnaUrl:'https://club.runna.com/workout',
};
function payload(date = today):DashboardPayload {
  return {
    ok:true,date,generatedAt:today+'T09:00:00+02:00',
    sources:{activities:{ok:true,count:1}, runnaCalendar:{ok:true,configured:true}},
    normalized:{
      activitiesOnDate:[run],activities:[run],
      training:{runCount7d:1,runDistance7dKm:5,trainingLoad7d:20},
      garminTraining:{date, trainingStatus:{date,feedback:'PRODUCTIVE',acuteLoad:0,chronicLoad:172,loadRatio:0},
        loadFocus:{date,feedback:'BALANCED'}},
      runnaSchedule:{ok:true,configured:true, referenceDate:today,nextRun:plan,upcomingRuns:[plan],
        plan7d:{runCount:1,distanceCoverage:0,knownDistanceKm:null}},
    },
  };
}

test('Overview selects only the declared day and passes the exact Garmin identity to both destinations', () => {
  const data = payload();
  const bike = {...run,id:'2345',isRun:false,type:'indoor_cycling',averageSpeedMps:7.5,averagePower:154};
  data.normalized.activitiesOnDate = [
    bike, run, {...run,id:4567,name:'Sauna'}, {...run,id:9567,date:yesterday},
    {...run,id:'99999',type:'treadmill_running'},
  ];
  const t = overviewTraining(data,today);
  expect(t.activities).toHaveLength(4);
  expect(t.activities.map(a => a.canAnalyse)).toEqual([false,true,false,true]);
  expect(t.activities[0]).toMatchObject({km:5,power:154,pace:null,speed:27});
  expect(t.latestRun).toMatchObject({
    id:'1234',date:today,time:'10:15',seconds:1630,pace:320,km:5,canAnalyse:true,
    activity:{...run,id:'1234'},
  });
  expect(t.actualKm).toBe(10);
  expect(t.week).toEqual({count:1,km:5,load:20});
  expect(t.status).toMatchObject({label:'Produktivan',acute:0,chronic:172,ratio:0});
  expect(overviewTraining(payload(tomorrow),today).activities).toEqual([]);
  expect(overviewTraining(payload(tomorrow),today).status.acute).toBeNull();
});

test('No accidental default run link when an ID is absent, invalid or imprecise', () => {
  const data = payload();
  data.normalized.activitiesOnDate = [undefined,'invalid',Number.MAX_SAFE_INTEGER+1,'0000123'].map(id=>({...run,id}));
  const t = overviewTraining(data,today);
  expect(t.activities.map(a=>a.canAnalyse)).toEqual([false,false,false,true]);
  expect(t.latestRun?.id).toBe('0000123');
});

test('Empty, partial, missing and stale-day activity data are distinct', () => {
  const data = payload();
  data.normalized.activitiesOnDate = [];
  data.normalized.activities = [{...run,date:yesterday}];
  data.normalized.training = {runCount7d:0,runDistance7dKm:0,trainingLoad7d:0};
  data.normalized.garminTraining = {date:today,trainingStatus:{date:yesterday,acuteLoad:51}};
  const noRun = overviewTraining(data,today);
  expect(noRun.latestRun?.date).toBe(yesterday);
  expect(noRun.status.acute).toBeNull();
  expect(noRun.actualKm).toBe(0);
  expect(noRun.week).toEqual({count:0,km:0,load:0});
  data.sources!.activities.partial = true;
  expect(overviewTraining(data,today)).toMatchObject({partial:true,actualKm:null,week:{count:null,km:null,load:null}});
  data.sources!.activities.ok = false;
  expect(overviewTraining(data,today)).toMatchObject({available:false,latestRun:null,activities:[]});
});

test('Overview avoids presenting stale or uncovered running totals as measured zero', () => {
  const data = payload();
  Object.assign(data.normalized.training as object,{
    trainingLoad7d:0,
    trainingBalance:{current:{sports:[{key:'running',activityCount:1,distanceCoverage:1,loadCoverage:0}]}},
  });
  expect(overviewTraining(data,today).week).toEqual({count:1,km:5,load:null});
  Object.assign(data.sources!.activities,{freshness:'stale'});
  expect(overviewTraining(data,today)).toMatchObject({partial:true,actualKm:null});
  data.sources!.activities.count = 0;
  expect(overviewTraining(data,today)).toMatchObject({activities:[],latestRun:null,week:{count:null,km:null,load:null}});
  data.sources!.activities = {ok:true,count:0};
  expect(overviewTraining(data,today)).toMatchObject({activities:[],latestRun:null,week:{count:0,km:0,load:0}});
});

test('Dated archive, live instructions, Runna coverage and safe links stay separate', () => {
  const data = payload();
  const archive = {date:yesterday,plans:[{title:'Lagano',distanceKm:4,durationMinSeconds:1200,durationMaxSeconds:1580}]};
  const t = overviewTraining(data,today,archive);
  expect(t.plannedKm).toBe(5);
  expect(t.plan7d).toEqual({runCount:1,distanceCoverage:1,knownDistanceKm:5});
  expect(t.plan14d).toBeNull();
  expect(t.upcoming).toHaveLength(1);
  expect(t.next).toMatchObject({
    title:'5km Easy Run',time:'09:30',steps:['2km warm up','3km at a conversational pace'],
    minSeconds:1500,maxSeconds:1800,km:5,url:plan.runnaUrl,
  });
  const past = overviewTraining(payload(yesterday),today,archive);
  expect(past.selectedPlans[0]).toMatchObject({date:yesterday,title:'Lagano',archived:true});
  expect(past.plannedKm).toBe(4);
  expect(past.next?.date).toBe(today);
  expect(overviewTraining(payload(yesterday),today,{...archive,date:today}).plannedKm).toBeNull();
  data.normalized.runnaSchedule = {ok:true,configured:true,nextRun:{...plan,title:'Intervals',description:'4 x 1 km',
    durationRangeSeconds:null,allDay:true,durationSeconds:86400,runnaUrl:'https://club.runna.com.example.com/workout'}};
  expect(overviewTraining(data,today).next).toMatchObject({url:'',time:'',seconds:null,km:null});
  data.sources!.runnaCalendar.ok = false;
  expect(overviewTraining(data,today).next).toBeNull();
});

test('A cached Runna completion cannot replace its original plan or count as a second workout', () => {
  const data = payload();
  const original = {...plan,title:'22km Block Long Run',distanceKm:22,
    description:'5km warm up\n12km at 5:00/km\n5km cool down'};
  const report = {...original,distanceKm:null,distanceStatus:'ambiguous',
    description:'📊 Summary:\nDistance: 21.8km\nTime: 2:00:00\nAvg Pace: 5:30/km\n📋 Description: 5km warm up\n♻️ Laps: 1km'};
  const totals = {runCount:2,distanceCoverage:1,knownDistanceKm:22};
  for (const [nextRun,upcomingRuns] of [
    [report,[original,report]], [original,[report,original]], [report,[original]]
  ] as const) {
    data.normalized.runnaSchedule = {ok:true,nextRun,upcomingRuns,plan7d:totals,plan14d:totals};
    const t = overviewTraining(data,today);
    expect(t.upcoming).toHaveLength(1);
    expect(t.selectedPlans).toHaveLength(1);
    expect(t.next).toMatchObject({km:22,steps:original.description.split('\n')});
    expect(t).toMatchObject({plannedKm:22,actualKm:5,plan7d:null,plan14d:null});
  }
  data.normalized.runnaSchedule = {ok:true,nextRun:report,upcomingRuns:[report]};
  expect(overviewTraining(data,today,{date:today,plans:[report]}))
    .toMatchObject({upcoming:[],selectedPlans:[],plannedKm:null,next:null});
  expect(overviewTraining(data,today,{date:today,plans:[original]}).selectedPlans[0])
    .toMatchObject({archived:true,km:22});
});

test('Runna keeps ambiguous workouts, duplicate starts and regular instructions that mention pace', () => {
  const data = payload();
  const first = {...plan,title:'Block Long Run',distanceStatus:'ambiguous',description:'Summary: 3km warm up and 4km at pace'};
  const second = {...first,description:'Distance: 4km. Time: 25m. Avg Pace: 6:15/km'};
  const later = {...plan,date:'2026-04-08',description:' Summary: Distance: 5km Time: 25m Average Pace: 5:00/km'};
  const stats = {runCount:2,distanceCoverage:0,knownDistanceKm:null};
  data.normalized.runnaSchedule={ok:true,nextRun:first,upcomingRuns:[first,second,later],plan7d:stats,plan14d:stats};
  const t=overviewTraining(data,today);
  expect(t.upcoming.map(p=>p.steps.join(' '))).toEqual([first.description,second.description]);
  expect(t.selectedPlans).toHaveLength(2);
  expect(t).toMatchObject({plannedKm:null,plan7d:stats,plan14d:null});
});

test('Runna uses Bjelovar local time across the DST switch and never borrows a different forecast day', () => {
  const t = overviewTraining(payload(),today);
  const forecast = {
    days:[{date:today,low:-4,high:0,rainChance:0,code:0,
      hours:[{time:today+'T09:00',temp:-1,rain:0,wind:0},{time:tomorrow+'T09:00',temp:10}]},
      {date:tomorrow,hours:[{time:tomorrow+'T09:00',temp:10}]}],
    current:{time:today+'T07:30',temp:-2,humidity:77},stale:true,
  };
  const weather = overviewWeather(forecast,today,t.next);
  expect(weather?.hours).toHaveLength(1);
  expect(weather).toMatchObject({low:-4,high:0,rainChance:0,code:0,stale:true,
    current:{time:'07:30',temp:-2,humidity:77},atRun:{time:'09:00',temp:-1,rain:0,wind:0}});
  expect(overviewWeather(forecast,tomorrow,t.next)).toMatchObject({current:null,atRun:null});
  expect(overviewWeather(forecast,yesterday,t.next)).toBeNull();
});
