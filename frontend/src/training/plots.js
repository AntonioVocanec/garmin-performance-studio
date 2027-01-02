// Self-contained chart data lets a page be replaced without a global chart registry.
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const colors = ['var(--ui-teal)', 'var(--ui-violet)', 'var(--ui-orange)'];
// Only plain hex and Studio's named colours may reach the SVG attributes.
const plotInk = value => typeof value === 'string' &&
  (/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value) ||
   /^var\(--ui-(?:blue|teal|violet|green|yellow|orange|rose|bluegrey)\)$/.test(value));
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
  height=246, format, min, max, notifySelection=false, band, shade=true, showDots=false, showEmptyReference=false,
  selectedIndex, retainSelection=false, inlineSelection=false, tapSelection=false, straight=false, connectMissing=false, avoidAxisLabelOverlap=false}) {
  const bars = kind === 'bar';
  const fmt = new Intl.NumberFormat('hr-HR', {minimumFractionDigits:digits, maximumFractionDigits:digits});
  const print = format || (v => fmt.format(v));
  const rows = series.map(({name, color, values}, k) => {
    const data = labels.map((_,i) => Number.isFinite(values[i]) ? values[i] : null);
    return {
      name, color:plotInk(color) ? color : colors[k%colors.length],
      data, values:data.map(v => v == null ? '—' : String(print(v)) + (unit ? ' ' + unit : ''))
    };
  });
  const points = rows.flatMap(r => r.data).filter(Number.isFinite);
  if (!points.length&&!showEmptyReference) return '<div class="tl-plot-empty">Nema mjerenja za odabrano razdoblje.</div>';
  const printBound=typeof band?.format==='function'?band.format:print;
  const range = !bars && band ? {
    name: band.name, color:plotInk(band.color) ? band.color : 'var(--ui-green)',
    opacity:Number.isFinite(band.opacity)?clamp(band.opacity,.1,.6):.29,
    curved:band.curved===true?true:undefined,
    days:labels.map((_,i) => {
      const row = band.values?.[i];
      return Number.isFinite(row?.min) && Number.isFinite(row?.max) && row.min<=row.max
        ? {min:row.min,max:row.max,text:printBound(row.min)+' – '+printBound(row.max),note:typeof row.note==='string'?row.note:''}
        : null;
    })
  } : null;
  if (range) for (const day of range.days) if (day) points.push(day.min,day.max);
  if (!points.length) return '<div class="tl-plot-empty">Nema mjerenja za odabrano razdoblje.</div>';
  height = clamp(Number(height)||246, 108, 900);
  const ticks = scale(points, bars, min, max, height > 205 ? 5 : 3);
  let tickLabels = ticks.map(v => String(print(v)));
  if (new Set(tickLabels).size !== ticks.length) {
    // Narrow numeric ranges may need finer ticks than the headline number.
    tickLabels = ticks.map(v => v.toLocaleString('hr-HR',{maximumFractionDigits:6}));
  }
  const initial=Number.isInteger(selectedIndex)?clamp(selectedIndex,0,labels.length-1):labels.length-1;
  const state = {bars, labels, axisLabels:axisLabels||labels, rows, ticks, tickLabels, notifySelection,range,shade,showDots,initial,retainSelection,inlineSelection,straight,...(tapSelection?{tapSelection}:{}),...(connectMissing?{connectMissing}:{}),...(avoidAxisLabelOverlap?{avoidAxisLabelOverlap}:{})};
  const aria = rows.map(r => r.name).join(', ') + (range?' i '+range.name.toLowerCase()+'. Strelicama odaberi dan.':'. Strelicama odaberi mjerenje.');
  return `<div class="tl-plot" style="height:${height}px" data-plot="${esc(id)}"
    data-chart="${esc(JSON.stringify(state))}" role="slider" tabindex="0"
    aria-label="${esc(aria)}" aria-valuemin="1" aria-valuemax="${labels.length}"
    aria-valuenow="${initial+1}"></div>`;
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

// Curve one contiguous range segment in plot-coordinate space (smaller y is
// the upper edge). Match both edges' x controls and keep paired y controls
// ordered so even a narrowing or touching range cannot cross between dates.
// Limit each tangent by its adjacent secants to preserve monotone intervals,
// never overshoot a sampled edge, and keep a continuous tangent at each join.
export function acuteBandPaths(upper, lower) {
  function tangent(points, i) {
    const p=points[i], a=points[i-1], b=points[i+1];
    const left=a?(p[1]-a[1])/(p[0]-a[0]):null;
    const right=b?(b[1]-p[1])/(b[0]-p[0]):null;
    if (left==null || right==null) return left??right??0;
    return left*right<=0?0:Math.sign(left)*Math.min(Math.abs(left),Math.abs(right));
  }
  const slopes=upper.map((p,i)=>{
    const up=tangent(upper,i), low=tangent(lower,i), spread=lower[i][1]-p[1];
    const step=Math.max(i?p[0]-upper[i-1][0]:0,i+1<upper.length?upper[i+1][0]-p[0]:0);
    const skew=Math.abs(low-up)*step;
    const scale=skew?Math.min(1,3*spread/skew):1;
    return [up*scale,low*scale];
  });
  const point=([x,y])=>dot(x)+' '+dot(y);
  const cubic=([a,b,c])=>'C'+point(a)+' '+point(b)+' '+point(c);
  function edge(points,index) {
    return points.slice(1).map((b,j)=>{
      const a=points[j], dx=(b[0]-a[0])/3;
      return [a,[a[0]+dx,a[1]+slopes[j][index]*dx],
        [b[0]-dx,b[1]-slopes[j+1][index]*dx],b];
    });
  }
  const top=edge(upper,0),bottom=edge(lower,1);
  const upPath='M'+point(upper[0])+top.map(c=>cubic(c.slice(1))).join('');
  const downPath='M'+point(lower[0])+bottom.map(c=>cubic(c.slice(1))).join('');
  return {upper:upPath,lower:downPath,
    fill:upPath+'L'+point(lower.at(-1))+bottom.slice().reverse().map(c=>cubic([c[2],c[1],c[0]])).join('')+'Z'};
}

function mount(el) {
  const {bars, labels, axisLabels, rows, ticks, tickLabels, notifySelection,range,shade,showDots,initial,retainSelection,inlineSelection,tapSelection,straight,connectMissing,avoidAxisLabelOverlap} = JSON.parse(el.dataset.chart);
  const n = labels.length, end = n-1, fill = 'tl-shade-'+(++sequence);
  const estimate = s => String(s).length * 6.7;
  const left = Math.ceil(Math.max(...tickLabels.map(estimate))) + 12;
  const low = ticks[0], high = ticks.at(-1), top = 11;
  let w, h, bottom, step, x, y, tip, marker, guide, selected=initial??end, committed=selected, visible=false;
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
    const getDates = count => Array.from({length:count}, (_,j) => {
      const i = count===1 ? end : Math.round(j*end/(count-1));
      const width = estimate(axisLabels[i]);
      return {i,width,xx:clamp(x(i), width/2+1, w-width/2-1)};
    });
    let count = Math.min(n,Math.max(1, Math.floor((right-left)/(maxLabel+18))+1),9);
    let dateTicks = getDates(count);
    if (avoidAxisLabelOverlap) {
      // Rounding to a real point and clamping the last date at the edge shorten the effective gap.
      const fit = points => points.every(({xx,width},i) => !i ||
        xx-width/2 >= points[i-1].xx+points[i-1].width/2+4);
      while (count>1&&!fit(dateTicks)) dateTicks=getDates(--count);
    }
    const dates = dateTicks.map(({i,xx}) =>
      `<text x="${dot(xx)}" y="${h-5}" text-anchor="middle">${esc(axisLabels[i])}</text>`
    ).join('');
    const layers = [], traces = [], bands=[];
    if (range) {
      let segment=[];
      const finishRange=()=>{
        if (!segment.length) return;
        let upper=segment.map(({i,max})=>[x(i),y(max)]),lower=segment.map(({i,min})=>[x(i),y(min)]);
        if (segment.length===1) {
          const xx=upper[0][0],r=Math.min(5,step*.42);
          upper=[[Math.max(left,xx-r),upper[0][1]],[Math.min(right,xx+r),upper[0][1]]];
          lower=[[Math.max(left,xx-r),lower[0][1]],[Math.min(right,xx+r),lower[0][1]]];
        }
        const points=p=>p.map(([px,py])=>dot(px)+' '+dot(py)).join('L');
        // A single valid day keeps its small flat patch; null days already
        // close the current segment and never get bridged.
        const curves=range.curved&&segment.length>1?acuteBandPaths(upper,lower):null;
        const area=curves?curves.fill:'M'+points(upper)+'L'+points(lower.slice().reverse())+'Z';
        const edge=curves?curves.upper+curves.lower:'M'+points(upper)+'M'+points(lower);
        bands.push(`<path class="tl-range-area" d="${area}" fill="${range.color}" fill-opacity="${range.opacity}"/>`,
          `<path class="tl-range-edge" d="${edge}" fill="none" stroke="${range.color}" stroke-opacity=".85"${curves?'':' stroke-dasharray="3 3"'}/>`);
        segment=[];
      };
      range.days.forEach((v,i)=>{if(v)segment.push({i,...v});else finishRange();});
      finishRange();
    }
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
      if (connectMissing) {
        // The SVG joins adjacent *observations*; the data/selection remain exact-date.
        // Keep the existing curve for uninterrupted days and use a straight join
        // across gaps, where the shape of the curve is unknown.
        const groups = [[]];
        const pointAt = (v, i) => ({x:x(i),y:y(v),i});
        data.forEach((v,i) => {
          if (v == null) {
            if (groups.at(-1).length) groups.push([]);
          } else groups.at(-1).push(pointAt(v,i));
        });
        if (!groups.at(-1).length) groups.pop();
        const points = groups.flat(), a=points[0], b=points.at(-1);
        if (!a) return;
        const coord=p=>dot(p.x)+' '+dot(p.y);
        if (points.length>1) {
          const path=groups.map((group,j)=>{
            const stroke=straight?group.map((p,i)=>(i?'L':'M')+coord(p)).join(''):line(group);
            return j?'L'+stroke.slice(1):stroke;
          }).join('');
          if (!k&&shade!==false) layers.push('<path class="tl-series-area" d="'+path+'L'+b.x+' '+bottom+'H'+a.x+'Z" fill="url(#'+fill+')"/>');
          traces.push('<path class="tl-series-line" d="'+path+'" fill="none" stroke="'+color+
            '" stroke-width="'+(k?2:2.6)+'" stroke-linecap="round" stroke-linejoin="round"/>');
        }
        if (showDots||points.length===1) for (const point of points)
          traces.push('<circle class="tl-day-dot" data-i="'+point.i+'" cx="'+dot(point.x)+'" cy="'+dot(point.y)+
            '" r="2.75" fill="'+color+'" stroke="#14252c" stroke-width=".6"/>');
        return;
      }
      let segment = [];
      function finish() {
        const a = segment[0], b = segment.at(-1);
        if (!a) return;
        if (segment.length === 1) {
          traces.push(`<circle cx="${a.x}" cy="${a.y}" r="3" fill="${color}"/>`);
        } else {
          const path = straight
            ? segment.map((p,i)=>(i?'L':'M')+dot(p.x)+' '+dot(p.y)).join('')
            : line(segment);
          if (!k&&shade!==false) layers.push(`<path d="${path}L${b.x} ${bottom}H${a.x}Z" fill="url(#${fill})"/>`);
          traces.push(`<path d="${path}" fill="none" stroke="${color}" stroke-width="${k?2:2.6}"
            stroke-linecap="round" stroke-linejoin="round" ${k?'stroke-dasharray="5 5"':''}/>`);
          if (showDots) for (const point of segment) traces.push(`<circle class="tl-day-dot" cx="${dot(point.x)}" cy="${dot(point.y)}" r="2.75" fill="${color}" stroke="#14252c" stroke-width=".6"/>`);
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
        <stop stop-color="${rows[0].color}" stop-opacity="${connectMissing?'.14':'.24'}"/>
        <stop offset="1" stop-color="${rows[0].color}" stop-opacity=".012"/>
      </linearGradient></defs>
      ${grid}${dates}${connectMissing?layers.join('')+bands.join(''):bands.join('')+layers.join('')}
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
    const window=range?.days?.[selected], note=window?.note;
    const valueOf=r=>connectMissing&&r.data[selected]===null?'nema očitanja':r.values[selected];
    const caption = rows.map(r=>r.name+' '+valueOf(r)).join(', ')
      +(range?', '+range.name+' '+(window?.text??'nije dostupan')+(note?', '+note:''):'');
    el.setAttribute('aria-valuenow',selected+1);
    el.setAttribute('aria-valuetext',labels[selected]+', '+caption);
    guide.setAttribute('x1',xx);
    guide.setAttribute('x2',xx);
    guide.style.opacity = (active || inlineSelection) && !bars ? '1' : '0';
    if (bars) {
      for (const bar of el.querySelectorAll('.tl-column')) bar.classList.toggle('is-lit',Number(bar.dataset.i)===selected);
    } else {
      marker.innerHTML = rows.map(({color,data}) => data[selected]==null?'':`
        <circle cx="${xx}" cy="${y(data[selected])}" r="8" fill="${color}" opacity=".13"/>
        <circle cx="${xx}" cy="${y(data[selected])}" r="4.3" fill="${color}" stroke="white" stroke-width="2"/>`).join('');
    }
    tip.hidden = !active || inlineSelection;
    if (!active || inlineSelection) return;
    tip.innerHTML = `<strong>${esc(labels[selected])}</strong>` + rows.map(r =>
      `<span><i style="background:${r.color}"></i>${esc(r.name)}<b>${esc(valueOf(r))}</b></span>`).join('')
      +(range?`<span><i style="background:${range.color}"></i>${esc(range.name)}<b>${esc(window?.text??'nije dostupan')}</b></span>`:'')
      +(note?`<small class="tl-range-tip-note">${esc(note)}</small>`:'');
    const width = tip.offsetWidth;
    const pos = xx+width+14 > w ? xx-width-14 : xx+14;
    tip.style.left = clamp(pos,0,w-width)+'px';
  }
  const hide = () => select(retainSelection?committed:end,false);
  function point(event) {
    if (!tip) return;
    const px = event.clientX-el.getBoundingClientRect().left;
    const i = Math.round((px-x(0))/step);
    if (!visible || i!==selected) select(i,true);
  }
  const notify=()=>{
    if(retainSelection)committed=selected;
    if(notifySelection)el.dispatchEvent(new CustomEvent('plot:select',{detail:selected}));
  };
  let tapStart;
  el.addEventListener('pointermove',event=>{
    if(!inlineSelection)point(event);
  });
  el.addEventListener('pointerdown',event=>{
    if((inlineSelection||tapSelection)&&event.pointerType==='touch'){
      tapStart=[event.clientX,event.clientY];
    }else{point(event);notify();}
  });
  if(inlineSelection||tapSelection)el.addEventListener('pointerup',event=>{
    if(event.pointerType==='touch'&&tapStart&&Math.hypot(event.clientX-tapStart[0],event.clientY-tapStart[1])<10){
      point(event);notify();
    }
    tapStart=undefined;
  });
  el.addEventListener('pointercancel',()=>{tapStart=undefined;hide();});
  el.addEventListener('pointerleave',e=>{ if(e.pointerType!=='touch') hide(); });
  el.addEventListener('focus',()=>{ if(el.matches(':focus-visible')) select(selected,true); });
  el.addEventListener('blur',hide);
  el.addEventListener('keydown',e=>{
    const idx = {ArrowRight:selected+1,ArrowUp:selected+1,ArrowLeft:selected-1,ArrowDown:selected-1,Home:0,End:end};
    if (e.key==='Escape') hide();
    else if (Object.hasOwn(idx,e.key)) {
      e.preventDefault();
      select(idx[e.key],true);
      notify();
    }
  });
  draw();
  return {draw, choose(index) {
    if(!marker||!Number.isInteger(index)||index<0||index>end)return false;
    select(index,false);
    notify();
    return true;
  }};
}

const renders = new WeakMap();
let observer;
/** Use the same committed selection/event path as plot keyboard and pointer input. */
export function choosePlotIndex(el,index) {
  return el?renders.get(el)?.choose(index)??false:false;
}
export function initPlots(root=document) {
  if (!observer) observer = new ResizeObserver(entries=>{
    for (const entry of entries) renders.get(entry.target)?.draw();
  });
  observer.disconnect();
  for (const el of root.querySelectorAll('.tl-plot[data-chart]')) {
    if (!renders.has(el)) renders.set(el,mount(el));
  }
  // Keep other mounted cards responsive when only one card is rerendered.
  for (const el of document.querySelectorAll('.tl-plot')) if (renders.has(el)) observer.observe(el);
}
