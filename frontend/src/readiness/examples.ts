import type { ReadinessDay, Snapshot } from './readiness';

// Deliberately authored examples. Scores are inputs, never inferred from the six factors.
function day(date: string, sleep: number, hrv: string | null, nights: string | null, stress: string | null,
  ...readings: Snapshot[]): ReadinessDay {
  return {date: '2026-12-' + date, sleep, hrv, nights, stress, readings};
}
function wake(time: string, score: number, recovery: number, load: number): Snapshot {
  return {moment: 'Buđenje', time, score, recovery, load};
}

export const days = [
  day('03', 82, 'Uravnotežen', 'Dobra', 'Nizak', wake('06:35', 79, 120, 642)),
  day('04', 71, 'Uravnotežen', 'Dobra', 'Umjeren', wake('07:05', 61, 620, 798)),
  day('05', 64, 'Neuravnotežen', 'Osrednja', 'Visok', wake('06:52', 42, 1095, 892)),
  day('06', 51, 'Nizak', 'Loša', 'Visok', wake('05:41', 19, 2085, 1070),
    {moment:'Navečer', time:'20:15', score:32, recovery:1210, load:998}),
  day('07', 77, 'Neuravnotežen', 'Osrednja', 'Umjeren', wake('08:01', 54, 630, 879)),
  day('08', 86, 'Uravnotežen', 'Osrednja', 'Umjeren', wake('07:24', 77, 0, 765)),
  day('09', 94, 'Uravnotežen', 'Dobra', 'Nizak', wake('06:46', 96, 0, 678),
    {moment:'Nakon trčanja', time:'12:18', score:47, recovery:1490, load:868},
    {moment:'Navečer', time:'20:18', score:59, recovery:1010, load:838}),
  day('10', 70, 'Uravnotežen', 'Dobra', 'Nizak', wake('06:51', 65, 377, 793)),
  day('11', 76, 'Uravnotežen', 'Dobra', 'Umjeren', wake('07:12', 71, 130, 760)),
  day('12', 68, null, null, 'Umjeren',
    {moment:'Popodne', time:'16:20', score:55, recovery:null, load:895}),
  day('13', 62, 'Neuravnotežen', 'Osrednja', 'Visok', wake('06:08', 36, 1320, 1002)),
  day('14', 78, 'Neuravnotežen', 'Osrednja', 'Umjeren', wake('06:49', 57, 245, 870)),
  day('15', 83, 'Uravnotežen', 'Dobra', 'Umjeren', wake('07:13', 74, 0, 764)),
  day('16', 88, 'Uravnotežen', 'Dobra', 'Nizak', wake('06:42', 82, 90, 712),
    {moment:'Nakon trčanja', time:'10:15', score:38, recovery:1520, load:942},
    {moment:'Navečer', time:'19:45', score:56, recovery:950, load:900}),
];
