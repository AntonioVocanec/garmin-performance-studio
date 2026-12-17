// Self-contained chart data lets a page be replaced without a global chart registry.
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const colors = ['#078477', '#8b81e8', '#de8455'];
const dot = v => Math.round(v * 100) / 100;
let sequence = 0;

function scale(points, bars, min, max, stepCount) {
  let low = Math.min(...points), high = Math.max(...points);
  if (bars) {
    low = Math.min(0, low);
    high = Math.max(0, high);
  }
  if (Number.isFinite(min)) low = Math.min(low, min);
  if (Number.isFinite(max)) high = Math.max(high, max);
  if (low === high) {
    const pad = Math.abs(low) * 0.1 || 1;
    if (low) low -= pad;
    high += pad;
  }
  const raw = (high - low) / stepCount;
  const base = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find(f => f * base >= raw * 0.99) * base;
  const start = Math.floor(low / step + 1e-8);
  const count = Math.ceil(high / step - 1e-8) - start;
  return Array.from({length:count+1}, (_,i) => Number(((start+i)*step).toPrecision(12)));
}

/** Format supplies the numeric part of tick and tooltip labels. Units appear in the tooltip. */
export function plot({id, labels, axisLabels, series, unit='', digits=0, kind='line',
  height=246, format, min, max}) {
  const bars = kind === 'bar';
  const fmt = new Intl.NumberFormat('hr-HR', {minimumFractionDigits:digits, maximumFractionDigits:digits});
  const print = format || (v => fmt.format(v));
  const rows = series.map(({name, color, values}, k) => {
    const data = labels.map((_,i) => Number.isFinite(values[i]) ? values[i] : null);
    return {
      name, color:/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color) ? color : colors[k%colors.length],
      data, values:data.map(v => v == null ? '—' : String(print(v)) + (unit ? ' ' + unit : ''))
    };
  });
  const points = rows.flatMap(r => r.data).filter(Number.isFinite);
  if (!points.length) return '<div class="tl-plot-empty">Nema mjerenja za odabrano razdoblje.</div>';
  height = clamp(Number(height)||246, 108, 900);
  const ticks = scale(points, bars, min, max, height > 205 ? 5 : 3);
  let tickLabels = ticks.map(v => String(print(v)));
  if (new Set(tickLabels).size !== ticks.length) {
    // Narrow numeric ranges may need finer ticks than the headline number.
    tickLabels = ticks.map(v => v.toLocaleString('hr-HR',{maximumFractionDigits:6}));
  }
  const state = {bars, labels, axisLabels:axisLabels||labels, rows, ticks, tickLabels};
  const aria = rows.map(r => r.name).join(', ') + '. Strelicama odaberi mjerenje.';
  return `<div class="tl-plot" style="height:${height}px" data-plot="${esc(id)}"
    data-chart="${esc(JSON.stringify(state))}" role="slider" tabindex="0"
    aria-label="${esc(aria)}" aria-valuemin="1" aria-valuemax="${labels.length}"
    aria-valuenow="${labels.length}"></div>`;
}

// Cubic interpolation through uniformly spaced samples. A zero tangent at
// local extrema keeps the curve inside its measured range.
function line(points) {
  const slope = points.map((p, i) => {
    if (!i) return (points[1]?.y ?? p.y) - p.y;
    if (i===points.length-1) return p.y - points[i-1].y;
    const a = p.y - points[i-1].y, b = points[i+1].y - p.y;
    return a*b <= 0 ? 0 : (2*a*b)/(a+b);
  });
  let path = 'M'+dot(points[0].x)+' '+dot(points[0].y);
  for (let i=1; i<points.length; i++) {
    const a = points[i-1], b = points[i], dx = (b.x-a.x)/3;
    path += `C${dot(a.x+dx)} ${dot(a.y+slope[i-1]/3)} ${dot(b.x-dx)} ${dot(b.y-slope[i]/3)} ${dot(b.x)} ${dot(b.y)}`;
  }
  return path;
}

function mount(el) {
  const {bars, labels, axisLabels, rows, ticks, tickLabels} = JSON.parse(el.dataset.chart);
  const n = labels.length, end = n-1, fill = 'tl-shade-'+(++sequence);
  const estimate = s => String(s).length * 6.7;
  const left = Math.ceil(Math.max(...tickLabels.map(estimate))) + 12;
  const low = ticks[0], high = ticks.at(-1), top = 11;
  let w, h, bottom, step, x, y, tip, marker, guide, selected=end, visible=false;
  function draw() {
    if (!el.clientWidth || (el.clientWidth === w && el.clientHeight === h)) return;
    w = el.clientWidth;
    h = el.clientHeight;
    bottom = h-29;
    const right = w-10;
    step = (right-left)/Math.max(1, bars ? n : end);
    x = i => n===1 ? (right+left)/2 : left + step * (i + (bars?0.5:0));
    y = v => bottom - (v-low)/(high-low)*(bottom-top);
    const grid = ticks.map((t,i) => {
      const yy = dot(y(t));
      return `<path d="M${left} ${yy}H${right}" stroke="${t===0?'#dce4e6':'#ebf0f1'}"/>
        <text x="${left-10}" y="${yy+4}" text-anchor="end">${esc(tickLabels[i])}</text>`;
    }).join('');
    const maxLabel = Math.max(...axisLabels.map(estimate));
    const count = Math.min(n,Math.max(1, Math.floor((right-left)/(maxLabel+18))+1),9);
    const dates = Array.from({length:count}, (_,j) => {
      const i = count===1 ? end : Math.round(j*end/(count-1));
      const width = estimate(axisLabels[i]);
      const xx = clamp(x(i), width/2+1, w-width/2-1);
      return `<text x="${dot(xx)}" y="${h-5}" text-anchor="middle">${esc(axisLabels[i])}</text>`;
    }).join('');
    const layers = [], traces = [];
    rows.forEach(({color,data},k) => {
      if (bars) {
        const group = Math.min(52, step*0.68), dx = group/rows.length;
        const width = Math.max(0.7,dx*0.92);
        const zero = y(0);
        data.forEach((value,i) => {
          if (value==null) return;
          const xx = x(i)-group/2+dx*k+(dx-width)/2;
          const yy = y(value), r = Math.min(5,width/2,Math.abs(yy-zero));
          const sign = value<0 ? -1 : 1;
          const shape = value === 0 ? `M${xx} ${zero}h${width}v-1h-${width}Z`
            : `M${xx} ${zero}V${yy+sign*r}q0 ${-sign*r} ${r} ${-sign*r}h${width-2*r}q${r} 0 ${r} ${sign*r}V${zero}Z`;
          traces.push(`<path d="${shape}" fill="${color}" class="tl-column" data-i="${i}"/>`);
        });
        return;
      }
      let segment = [];
      function finish() {
        const a = segment[0], b = segment.at(-1);
        if (!a) return;
        if (segment.length === 1) {
          traces.push(`<circle cx="${a.x}" cy="${a.y}" r="3" fill="${color}"/>`);
        } else {
          const path = line(segment);
          if (!k) layers.push(`<path d="${path}L${b.x} ${bottom}H${a.x}Z" fill="url(#${fill})"/>`);
          traces.push(`<path d="${path}" fill="none" stroke="${color}" stroke-width="${k?2:2.6}"
            stroke-linecap="round" stroke-linejoin="round" ${k?'stroke-dasharray="5 5"':''}/>`);
        }
        segment=[];
      }
      data.forEach((v,i) => {
        if (v == null) finish();
        else segment.push({x:x(i),y:y(v)});
      });
      finish();
    });
    el.innerHTML = `<svg width="${w}" height="${h}" aria-hidden="true">
      <defs><linearGradient id="${fill}" x1="0" x2="0" y1="${top}" y2="${bottom}" gradientUnits="userSpaceOnUse">
        <stop stop-color="${rows[0].color}" stop-opacity=".24"/>
        <stop offset="1" stop-color="${rows[0].color}" stop-opacity=".012"/>
      </linearGradient></defs>
      ${grid}${dates}${layers.join('')}
      <line y1="${top}" y2="${bottom}" stroke="#91aaa9" stroke-dasharray="3 4"/>
      ${traces.join('')}<g></g></svg>
      <div class="tl-tip" aria-hidden="true"></div>`;
    marker = el.querySelector('g');
    guide = el.querySelector('line');
    tip = el.querySelector('.tl-tip');
    select(selected,visible);
  }
  function select(index, active) {
    if (!marker) return;
    selected = clamp(index,0,end);
    visible = active;
    const xx = x(selected);
    const caption = rows.map(r=>r.name+' '+r.values[selected]).join(', ');
    el.setAttribute('aria-valuenow',selected+1);
    el.setAttribute('aria-valuetext',labels[selected]+', '+caption);
    guide.setAttribute('x1',xx);
    guide.setAttribute('x2',xx);
    guide.style.opacity = active && !bars ? '1' : '0';
    if (bars) {
      for (const bar of el.querySelectorAll('.tl-column')) bar.classList.toggle('is-lit',Number(bar.dataset.i)===selected);
    } else {
      marker.innerHTML = rows.map(({color,data}) => data[selected]==null?'':`
        <circle cx="${xx}" cy="${y(data[selected])}" r="8" fill="${color}" opacity=".13"/>
        <circle cx="${xx}" cy="${y(data[selected])}" r="4.3" fill="${color}" stroke="white" stroke-width="2"/>`).join('');
    }
    tip.hidden = !active;
    if (!active) return;
    tip.innerHTML = `<strong>${esc(labels[selected])}</strong>` + rows.map(r =>
      `<span><i style="background:${r.color}"></i>${esc(r.name)}<b>${esc(r.values[selected])}</b></span>`).join('');
    const width = tip.offsetWidth;
    const pos = xx+width+14 > w ? xx-width-14 : xx+14;
    tip.style.left = clamp(pos,0,w-width)+'px';
  }
  const hide = () => select(end,false);
  function point(event) {
    if (!tip) return;
    const px = event.clientX-el.getBoundingClientRect().left;
    const i = Math.round((px-x(0))/step);
    if (!visible || i!==selected) select(i,true);
  }
  el.addEventListener('pointermove',point);
  el.addEventListener('pointerdown',point);
  el.addEventListener('pointercancel',hide);
  el.addEventListener('pointerleave',e=>{ if(e.pointerType!=='touch') hide(); });
  el.addEventListener('focus',()=>{ if(el.matches(':focus-visible')) select(selected,true); });
  el.addEventListener('blur',hide);
  el.addEventListener('keydown',e=>{
    const idx = {ArrowRight:selected+1,ArrowUp:selected+1,ArrowLeft:selected-1,ArrowDown:selected-1,Home:0,End:end};
    if (e.key==='Escape') hide();
    else if (Object.hasOwn(idx,e.key)) {
      e.preventDefault();
      select(idx[e.key],true);
    }
  });
  draw();
  return draw;
}

const renders = new WeakMap();
let observer;
export function initPlots(root=document) {
  if (!observer) observer = new ResizeObserver(entries=>{
    for (const entry of entries) renders.get(entry.target)?.();
  });
  observer.disconnect();
  for (const el of root.querySelectorAll('.tl-plot[data-chart]')) {
    if (!renders.has(el)) renders.set(el,mount(el));
  }
  // Keep other mounted cards responsive when only one card is rerendered.
  for (const el of document.querySelectorAll('.tl-plot')) if (renders.has(el)) observer.observe(el);
}
