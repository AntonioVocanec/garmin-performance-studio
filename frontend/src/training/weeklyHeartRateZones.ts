type ActivitySource = {ok?: boolean; partial?: boolean; freshness?: string};
type WeeklyTraining = {heartRateZones7d?: unknown; runCount7d?: number};
type Zone = {number: number; color: string; seconds: number | null};

const colors = ['#58c7bb', '#70c9a1', '#aedb7c', '#efc66f', '#ef9185'];
const percent = new Intl.NumberFormat('hr-HR', {style: 'percent', maximumFractionDigits: 1});
const formatShare = (share: number) => share < 0.001 ? '<' + percent.format(0.001)
  : share > 0.999 && share < 1 ? '>' + percent.format(0.999) : percent.format(share);
const labels = new Intl.ListFormat('hr-HR', {style: 'long', type: 'conjunction'});

function confirmedZones(raw: unknown): Zone[] {
  const values = new Map<number, number | null>();
  for (const row of Array.isArray(raw) ? raw : []) {
    if (!row || !Number.isInteger(row.zone) || row.zone < 1 || row.zone > 5) continue;
    // The existing source normalizes an omitted zone to zero. A zero here
    // does not prove that the watch measured zero seconds for that zone.
    const positive = typeof row.seconds === 'number' && Number.isFinite(row.seconds) && row.seconds > 0;
    values.set(row.zone, !values.has(row.zone) && positive ? row.seconds : null);
  }
  return colors.map((color, index) => ({number: index + 1, seconds: values.get(index + 1) ?? null, color}));
}

export function renderWeeklyHeartRateZones(training: WeeklyTraining, source: ActivitySource | undefined,
  duration: (seconds: number) => string) {
  const list = document.getElementById('zone-bars');
  const summary = document.getElementById('zone-dominant');
  const note = document.getElementById('zone-note');
  const insight = document.getElementById('zone-aerobic-insight');
  if (!list || !summary || !note || !insight) return;

  const zones = confirmedZones(training.heartRateZones7d);
  const total = zones.reduce((sum, zone) => sum + (zone.seconds ?? 0), 0);
  const unavailable = source?.ok === false || source?.freshness === 'unavailable';
  const partial = source?.partial || source?.freshness === 'partial';
  const stale = source?.freshness === 'stale';
  summary.hidden = true;
  insight.hidden = true;
  summary.textContent = '';
  list.replaceChildren();
  list.removeAttribute('role');
  if (unavailable || !Number.isFinite(total) || total <= 0) {
    const empty = document.createElement('div');
    empty.className = 'quiet';
    empty.textContent = unavailable ? 'Garminova povijest aktivnosti nije dostupna.'
      : source?.ok === true && !partial && !stale && training.runCount7d === 0
        ? 'Nema zabilježenih trčanja u ovih 7 dana.'
        : 'Nema zabilježenog vremena u zonama pulsa za ovih 7 dana.';
    list.append(empty);
    note.textContent = partial && !unavailable ? 'Garminova povijest treninga je djelomična.' : '';
    note.hidden = !note.textContent;
    return;
  }

  const max = Math.max(...zones.map(z => z.seconds ?? 0));
  const leading = zones.filter(z => z.seconds === max);
  const heading = document.createElement('span');
  heading.className = 'zone-dominant-label';
  heading.textContent = 'Najviše vremena';
  const detail = document.createElement('strong');
  detail.className = 'zone-dominant-value';
  const highlight = document.createElement('span');
  highlight.className = 'zone-dominant-percent';
  highlight.textContent = formatShare(max / total);
  if (leading.length > 1) {
    detail.append('Po ', highlight, ' u zonama ' + labels.format(leading.map(z => String(z.number))));
  } else {
    detail.append(highlight, ' u zoni ' + leading[0].number);
  }
  summary.append(heading, detail);
  summary.hidden = false;
  list.setAttribute('role', 'list');
  for (const zone of zones) {
    const row = document.createElement('div');
    row.className = 'zone-row';
    row.setAttribute('role', 'listitem');
    const label = document.createElement('span');
    label.textContent = 'Z' + zone.number;
    label.setAttribute('aria-label', 'Zona ' + zone.number);
    const track = document.createElement('div');
    track.className = 'zone-track';
    track.setAttribute('aria-hidden', 'true');
    const share = document.createElement('strong');
    share.className = 'zone-share';
    const elapsed = document.createElement('span');
    elapsed.className = 'zone-time';
    if (zone.seconds !== null) {
      const fraction = zone.seconds / total;
      const fill = document.createElement('i');
      fill.style.width = (fraction * 100) + '%';
      fill.style.setProperty('--zone-color', zone.color);
      track.append(fill);
      share.textContent = formatShare(fraction);
      elapsed.textContent = zone.seconds < 60 ? Math.max(1, Math.round(zone.seconds)) + ' s' : duration(zone.seconds);
    } else {
      share.textContent = '—';
      share.setAttribute('aria-label', 'Nema zabilježenog vremena');
      elapsed.textContent = '—';
      elapsed.setAttribute('aria-hidden', 'true');
    }
    row.append(label, track, share, elapsed);
    list.append(row);
  }
  const easySeconds = (zones[0].seconds ?? 0) + (zones[1].seconds ?? 0);
  insight.hidden = !(easySeconds > total / 2);
  note.textContent = 'Udio zabilježenog vremena u zonama pulsa tijekom trčanja.'
    + (zones.some(z => z.seconds === null) ? ' Crtica znači da nema zabilježenog vremena za zonu.' : '')
    + (partial ? ' Garminova povijest treninga je djelomična.' : '')
    + (stale ? ' Prikazani su spremljeni Garminovi zapisi.' : '');
  note.hidden = false;
}

