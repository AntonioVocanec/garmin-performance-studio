import { shift, summarize, type Series } from './model';

// An illustrative day, independent of the dashboard, user clock and personal archive.
const end = '2026-09-12';
const oxygen = [97, 96, 97, 96, 96, 97, 98, 97, 97, 96, null, 95, 94, 94, 93, 92, 93, null, 94, 95, 95, 96, 95, 96];
const altitude = [540, 540, 540, 540, 540, 540, 560, 610, 840, 990, 1320, 1640, 1790, 1980, 2240, 2460, 2330, 1980, 1710, 1420, 1170, 1120, 1120, 1120];
const hours = oxygen.map((spo2, hour) => ({date: end, hour, spo2, elevation: altitude[hour]}));
const days = [97, 96, 97, 97, 98, 97, 96, 96, 97, null, 96, 97, 96, 97, 97, 98, 97, 97, 96, 95, 96, 97, 96, 95, 94, 95, 96, summarize(hours).mean];
const heights = [145, 172, 190, 166, 162, 143, 180, 193, 230, 160, 155, 175, 139, 158, 162, 145, 167, 174, 280, 770, 425, 365, 860, 1430, 2020, 1770, 720, altitude.reduce((sum,h) => sum + h, 0) / altitude.length];

export const ascent: Series = {
  end, hours, latest: {value: 97, time: '23:48'},
  days: days.map((spo2, i) => ({date: shift(end, i - 27), spo2, elevation: heights[i]}))
};
