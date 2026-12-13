import {test, expect} from '@playwright/test';
import type {DashboardPayload} from '../../frontend/src/lib/api';
import {overviewHealth} from '../../frontend/src/lib/overviewHealth';

const day = '2026-03-30', yesterday = '2026-03-29', tomorrow = '2026-03-31';
const skin = {date:day, currentDeviationC:-0.2};

function dashboard(): DashboardPayload {
  return {
    ok: true, date:day, generatedAt: day + 'T09:00:00+02:00',
    normalized: {
      sleep: {date:day, score:87, totalSeconds:27000, remSeconds:5300, lightSeconds:16100,
        deepSeconds:5600, awakeSeconds:600, napSeconds:0, averageSpO2:98, averageHeartRate:48, averageRespiration:13.6},
      dailySummary:{date:day, daySpO2:97, dayRespiration:15.1, hydrationMl:0, hydrationGoalMl:2400,
        floorsAscended:8, floorsDescended:0, minHeartRate:39, maxHeartRate:174},
      recovery:{stressLevel:0, hrvLastNight:69, restingHeartRate:46, restStressSeconds:9000,
        bodyBattery:78, bodyBatteryCharged:50, bodyBatteryDrained:9, bodyBatteryHistory:{date:day, points:[
          {time:'00:05', level:37, timestamp:Date.parse('2026-03-29T22:05:00Z')},
          {time:'08:15', level:78},
        ]}},
      garminTraining:{date:day, vo2Max:{date:yesterday, value:58.3}},
      heartRateZones:{floors:[99,121,139,154,166]},
      overviewZones:{date:day, dayRuns:1, runs:2, zones:Array.from({length:5}, (_, i) =>
        ({zone:i+1, daySeconds:i*10, dayCovered:1, seconds:i*25, covered:2}))},
    },
  };
}

test('Overview separates measured zeroes, sleep, day, profile, and latest dated VO₂ estimate', () => {
  const data = overviewHealth(day, dashboard(), skin, day);
  expect(data).toMatchObject({
    sleepScore:87, totalSeconds:27000, deepSeconds:5600, lightSeconds:16100, remSeconds:5300,
    awakeSeconds:600, napSeconds:0, sleepHeartRate:48, sleepRespiration:13.6, dailyRespiration:15.1,
    sleepSpO2:98, dailySpO2:97, skinDeviationC:-0.2, stressLevel:0, hydrationMl:0, hydrationGoalMl:2400,
    floorsAscended:8, floorsDescended:0, vo2Max:58.3, vo2Date:yesterday,
    restingHeartRate:46, hrvLastNight:69, minHeartRate:39, maxHeartRate:174,
    bodyBattery:78, bodyBatteryCharged:50, bodyBatteryDrained:9, restStressSeconds:9000,
    batteryPoints:[{time:'00:05',level:37},{time:'08:15',level:78}],
  });
  expect(data.zones[0]).toEqual({zone:1,floor:99,daySeconds:0,seconds:0});
  expect(data.zones[2]).toEqual({zone:3,floor:139,daySeconds:20,seconds:50});
  expect(new Set(Object.values(data.coverage))).toEqual(new Set(['available']));
  const historical = overviewHealth(day, dashboard(), skin, tomorrow);
  expect(historical.zones[2]).toEqual({zone:3, floor:null, daySeconds:20, seconds:50});
});

test('a late response, an invalid date or a future selection cannot populate Overview', () => {
  for (const [selected, today] of [[day, yesterday], [yesterday, day], ['2026-02-29', day], ['bad', day]]) {
    const data = overviewHealth(selected, dashboard(), skin, today);
    expect(new Set(Object.values(data.coverage))).toEqual(new Set(['missing']));
    expect(data.batteryPoints).toEqual([]);
    expect(data.vo2Date).toBeNull();
  }
  const payload = dashboard();
  Object.assign(payload.normalized, {
    sleep:{date:yesterday, score:88, deepSeconds:7000, history:[{date:yesterday, score:90}]},
    dailySummary:{date:tomorrow, hydrationMl:500},
    recovery:{date:yesterday, hydrationMl:800, hrvLastNight:84, bodyBattery:90, stressLevel:9},
    garminTraining:{date:day, vo2Max:{date:tomorrow, value:45}},
    overviewZones:{date:yesterday, zones:[{zone:1,daySeconds:100}]},
  });
  const result = overviewHealth(day, payload, {date:tomorrow,currentDeviationC:0.1},day);
  expect(result).toMatchObject({sleepScore:null, deepSeconds:null, hydrationMl:null, hrvLastNight:null,
    bodyBattery:null, stressLevel:null, vo2Max:null, vo2Date:null, skinDeviationC:null});
  expect(result.zones[0].daySeconds).toBeNull();
});

test('same-day evidence and source freshness apply independently to each measurement', () => {
  const payload = dashboard();
  Object.assign(payload.normalized.sleep as object, {history:[{date:day, totalSeconds:25200, napSeconds:1800}]});
  Object.assign(payload.normalized.dailySummary as object, {summaryRestingHeartRate:47});
  payload.sources = {
    sleep:{ok:false}, sleepHistory:{ok:true,partial:true}, heartRate:{ok:false}, hrv:{ok:true,count:0},
    dailySummaries:Object.assign({ok:true}, {freshness:'stale'}),
    activities:{ok:false}, heartRateZones:{ok:true,partial:true},
  };
  const result = overviewHealth(day, payload, {...skin,partial:true}, day);
  expect(result).toMatchObject({totalSeconds:25200, napSeconds:1800, sleepScore:null, deepSeconds:null,
    restingHeartRate:47, hrvLastNight:null, hydrationMl:0, coverage:{
      totalSeconds:'partial', napSeconds:'partial', sleepScore:'missing', restingHeartRate:'stale',
      hydrationMl:'stale', skinDeviationC:'partial', zoneSeconds:'missing', zoneFloors:'partial'}});
  expect(result.zones[0]).toMatchObject({daySeconds:null, seconds:null, floor:99});
});

test('non-finite, sentinel, out-of-range and intraday samples from other days stay absent', () => {
  const payload = dashboard();
  Object.assign(payload.normalized, {
    dailySummary:{date:day, daySpO2:105, dayRespiration:-1, hydrationGoalMl:0, hydrationMl:'0', floorsAscended:NaN},
    recovery:{hrvLastNight:Infinity, stressLevel:-1, bodyBattery:62, bodyBatteryHistory:{date:day, points:[
      {time:'25:99', level:49}, {time:'06:00', level:-1}, {time:'07:00', level:104},
      {time:'23:55', level:62, timestamp:Date.parse('2026-03-29T21:55:00Z')},
    ]}},
    sleep:{date:day, deepSeconds:-1, averageSpO2:0, lightSeconds:true, awakeSeconds:99999},
  });
  const result = overviewHealth(day, payload, {...skin,currentDeviationC:0}, day);
  expect(result).toMatchObject({dailySpO2:null, dailyRespiration:null, hydrationGoalMl:null, hydrationMl:null,
    floorsAscended:null, hrvLastNight:null, stressLevel:null, bodyBattery:null, batteryPoints:[],
    deepSeconds:null, sleepSpO2:null, lightSeconds:null, awakeSeconds:null, skinDeviationC:0});
});

test('partially measured zones and legacy summaries do not manufacture a measured zero', () => {
  const payload = dashboard();
  payload.normalized.overviewZones = {date:day, dayRuns:1, runs:3, zones:[
    {zone:1, daySeconds:0, dayCovered:1, seconds:49, covered:2},
  ]};
  const result = overviewHealth(day, payload, null, day);
  expect(result.coverage).toMatchObject({zoneSeconds:'partial', zoneSeconds7d:'partial'});
  expect(result.zones[0]).toMatchObject({daySeconds:0, seconds:49});
  expect(result.zones[1]).toMatchObject({daySeconds:null, seconds:null});
  delete payload.normalized.overviewZones;
  payload.normalized.training = {heartRateZones7d:[{zone:1,seconds:90},{zone:2,seconds:0}]};
  const older = overviewHealth(day, payload, null, day);
  expect(older.zones[0]).toMatchObject({daySeconds:null, seconds:90});
  expect(older.zones[1]).toMatchObject({daySeconds:null, seconds:null});
  expect(older.coverage.zoneSeconds7d).toBe('partial');
});
