import {activityTraceSeries} from './activityTraceSeries';
import {fmtMicronutrient} from './nutritionApi';
import {fiberText} from './fiber';
import {numberFormat} from './numberFormat';
import * as echarts from "echarts/core";
import type { EChartsCoreOption as EChartsOption, EChartsType } from "echarts/core";
import { BarChart, LineChart, ScatterChart } from "echarts/charts";
import {
  AriaComponent,
  DataZoomComponent,
  GridComponent,
  LegendPlainComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";

echarts.use([AriaComponent, BarChart, CanvasRenderer, DataZoomComponent, GridComponent, LegendPlainComponent, LineChart, MarkAreaComponent, MarkLineComponent, MarkPointComponent, ScatterChart, TooltipComponent]);

const chartReferenceColor = "#a0b6c1";

function dayCoverageLabel(total: number, available: number): string {
  if (!total) return "Nema dana za prikaz";
  const days = (count: number) => `${count.toLocaleString("hr-HR")} ${new Intl.PluralRules("hr-HR").select(count) === "one" ? "dan" : "dana"}`;
  const period = days(total);
  if (!available) return `${period} · bez dostupnih vrijednosti`;
  if (available === total) return `${period} · svi dani imaju dostupne vrijednosti`;
  return `${period} · ${days(available)} s vrijednostima`;
}

/** Nutrition uses the dates supplied by its own controls. */
export function renderNutritionSeries(
  id: string,
  points: Point[],
  series: { key: string; label: string; color: string; pointColorKey?: string; dashed?: boolean; referenceOnly?: boolean }[],
  unit: string,
  title = "Prehrana",
  rowKind: "records" | "days" = "records",
  options: {
    extraColumns?: InspectorColumn[];
    weightRange?: { start: string; end: string };
    weightGoal?: { start: string; end: string; target: number; baseline?: number };
    buckets?: boolean; bucketsLabel?:string; allowSingle?:boolean;
    intakeStack?: { intakeKey: string; targetKey: string; aboveColor: string; aboveLabel?: string };
  } = {},
): void {
  const normalized = points.map(point => ({
    ...point,
    ...Object.fromEntries(series.map(item => [item.key, valueOf(point, item.key)])),
  }));
  const numbers = numberFormat(unit === "kg" ? 1 : 0);
  const formatValue = (point: Point, key: string): string => {
    const value = valueOf(point, key);
    const note = key === "intake" && typeof point.intakeNote === "string" && point.intakeNote ? " · " + point.intakeNote : "";
    if ((unit === 'mg' || unit === 'µg') && value !== null) return fmtMicronutrient(value) + ' ' + unit + note;
    if (typeof point.fiberLabel === 'string') {
      if (key === 'intake') return point.fiberLabel + note;
      if (key === 'target' && value != null) return fiberText(value);
    }
    return value == null ? "nema podatka" : `${numbers.format(value)} ${unit}${note}`;
  };
  const describePoint = (point: Point) => series.map(item => `${item.label}: ${formatValue(point, item.key)}`).join(", ");
  const valueCount = normalized.filter(point => series.some(item => !item.referenceOnly && valueOf(point, item.key) != null)).length;
  const endDateKey = options.buckets ? "end" : undefined;
  const formatRange = (point: Point) => options.buckets && point.end !== point.date
    ? `${fullDate(point.date)} – ${fullDate(point.end)}` : fullDate(point.date);
  const coverage = options.bucketsLabel ?? (rowKind === "days" ? dayCoverageLabel(normalized.length, valueCount) : undefined);
  const description = `${title}.${coverage ? ` ${coverage}.` : ""} ${normalized.map(point => `${formatRange(point)}. ${describePoint(point)}.`).join(" ")}`;
  const { weightRange, weightGoal, intakeStack } = options;
  // This renderer also supplies the Lab. Only nutrition panels use the compact legend.
  const nutrition = id.startsWith("nutrition-");
  const target = prepareTarget(id, normalized, description, 220, valueCount, weightRange || options.allowSingle ? 1 : 2);
  const inspectorTarget = target ?? targetFor(id);
  if (inspectorTarget) {
    setChartInspector(inspectorTarget, title, normalized, "date",
      [...series.map(item => ({ label: item.label, value: (point:Point) => formatValue(point, item.key) })),
       ...(options.extraColumns ?? [])], endDateKey, coverage);
    if (!target && coverage) {
      const empty = inspectorTarget.querySelector(".empty-chart");
      if (empty) empty.textContent = coverage + (valueCount ? ". Za graf su potrebna barem dva dana s vrijednostima." : "");
      inspectorTarget.setAttribute("role", "img");
      inspectorTarget.setAttribute("aria-label", description);
    }
  }
  if (!target) return;
  const chart = echarts.getInstanceByDom(target);
  draw(chart, {
    animation: false,
    backgroundColor: "transparent",
    aria: { enabled: true, label: { description } },
    tooltip: {
      ...tooltipBase,
      trigger: weightRange ? "item" : "axis",
      formatter: (params: unknown) => {
        const first = (Array.isArray(params) ? params[0] : params) as { dataIndex?: number };
        const point = normalized[first?.dataIndex ?? -1];
        if (!point) return "";
        return `${escapeTooltip(formatRange(point))}<br/>${series.map(item =>
          `${escapeTooltip(item.label)}: <b>${escapeTooltip(formatValue(point, item.key))}</b>`).join("<br/>")}`;
      },
    },
    legend: { bottom: 0, textStyle: { color: textColor }, selectedMode: !intakeStack,
      ...(nutrition ? {itemWidth: 18, itemHeight: 11} : {}) },
    // Reserve room for a second legend row even after resizing a wide chart to phone width.
    grid: { left: 48, right: 16, top: 20, bottom: nutrition && !weightRange ? 74 : 55 },
    useUTC: Boolean(weightRange),
    xAxis: weightRange
      ? { type: "time", min: Date.parse(weightRange.start), max: Date.parse(weightRange.end), minInterval: 86400000, axisLabel: { hideOverlap: true, color: textColor, formatter: (value: number) => shortDate(new Date(value).toISOString()) } }
      : { type: "category", data: normalized.map(point => shortDate(point.date)), axisLabel: { color: textColor } },
    yAxis: {
      type: "value", name: unit, scale: Boolean(weightRange), minInterval: ['kg','mg','µg'].includes(unit) ? undefined : 1, axisLabel: { color: textColor, ...(nutrition ? {formatter: (value: number) => value.toLocaleString("hr-HR")} : {}) }, splitLine: { lineStyle: { color: gridColor } },
      ...(weightGoal ? {
        min: ({min}: {min:number})=>Math.floor(Math.min(min,weightGoal.target,weightGoal.baseline??min))-.5,
        max: ({max}: {max:number})=>Math.ceil(Math.max(max,weightGoal.target,weightGoal.baseline??max))+.5,
      } : {}),
    },
    series: series.flatMap<Record<string, unknown>>(item => {
      if (intakeStack && item.key === intakeStack.intakeKey) {
        const segments = normalized.map(point => {
          const intake = valueOf(point, item.key);
          const goal = valueOf(point, intakeStack.targetKey);
          if (intake === null) return { base: null, above: null };
          return goal === null ? { base: intake, above: null }
            : { base: Math.min(intake, goal), above: Math.max(0, intake - goal) };
        });
        const column = { type: "bar", stack: "intake", barMaxWidth: 42, z: 2 };
        return [
          { ...column, name: "Unos", data: segments.map(point => point.base), itemStyle: { color: item.color } },
          { ...column, name: intakeStack.aboveLabel ?? "Dio iznad cilja", data: segments.map(point => point.above), itemStyle: { color: intakeStack.aboveColor } },
        ];
      }
      return [{
        name: item.label, type: "line", z: item.referenceOnly ? 2 : 3, connectNulls: false, showSymbol: true, symbolSize: 5,
        data: normalized.map(point => {
          const value = valueOf(point, item.key);
          const color = item.pointColorKey && point[item.pointColorKey];
          if (typeof color === "string" && value !== null) return { value, itemStyle: { color } };
          return weightRange ? [Date.parse(String(point.date)), value] : value;
        }),
        showAllSymbol: true,
        lineStyle: { color: item.color, width: 2.5, type: item.dashed ? "dashed" : "solid" }, itemStyle: { color: item.color },
        ...(weightGoal ? {
          markLine: {
            symbol: "none", silent: true, lineStyle: { color: "var(--ui-green)", type: "dashed" },
            label: { formatter: "Cilj", color: "var(--ui-green)", position: "insideEndTop" },
            data: [[{ coord: [Date.parse(weightGoal.start), weightGoal.target] }, { coord: [Date.parse(weightGoal.end), weightGoal.target] }]],
          },
          markPoint: {
            silent: true, symbol: "circle", symbolSize: 9, itemStyle: { color: "var(--ui-green)" },
            label: { show: true, formatter: "Početak", position: "top", color: "var(--ui-green)" },
            data: weightGoal.baseline===undefined ? [] : [{coord: [Date.parse(weightGoal.start),weightGoal.baseline]}],
          },
        } : {}),
        emphasis: { focus: "series", lineStyle: { width: 4 } }, blur: { lineStyle: { opacity: nutrition ? .15 : .25 } },
      }];
    }),
  } as EChartsOption, { notMerge: true });
  if (chart) bindTimeSeriesInteractions(chart, target, normalized, "date", endDateKey, describePoint, Boolean(weightRange));
}

export function renderAnalyticsSeries(id:string,points:Record<string,unknown>[],series:{key:string;label:string;color:string}[],unit:string,title:string):void {
  renderNutritionSeries(id,points,series,unit,title);
  const target=targetFor(id);
  if(target && !echarts.getInstanceByDom(target))target.setAttribute('aria-label',title);
}

export function renderRunningOverlay(id:string,runs:{name:string;trace?:Record<string,unknown>[]}[],metric:string,byKm=false):void {
 const points=runs.flatMap(r=>r.trace??[]);const target=prepareTarget(id,points,byKm?'Usporedba po kilometrima':'Usporedba trčanja po proteklom vremenu',260,points.filter(p=>p[metric]!=null).length);if(!target)return;
 const colors=['var(--ui-blue)','var(--ui-violet)','#d9a6c8','#78bce8','#c6b4e8'];const chart=echarts.getInstanceByDom(target);
 draw(chart, {animation:false,aria:{enabled:true},tooltip:{trigger:'axis'},legend:{bottom:0,textStyle:{color:textColor}},grid:{left:50,right:20,top:30,bottom:70},xAxis:{type:'value',name:byKm?'km':'min:s',minInterval:1,axisLabel:{color:textColor,hideOverlap:true,formatter:(s:number)=>{if(byKm)return String(s);const whole=Math.round(s);return Math.floor(whole/60)+':'+String(whole%60).padStart(2,'0')}}},yAxis:{type:'value',name:metric==='heartRate'?'bpm':metric==='power'?'W':'s/km',scale:true,axisLabel:{color:textColor},splitLine:{lineStyle:{color:gridColor}}},series:runs.map((r,i)=>{
  const trace=r.trace??[];let isolated=false;
  const data=trace.map((p,j)=>{
   const value=[byKm?p.km:p.elapsedSeconds,p[metric]??null];
   if(p[metric]!=null && trace[j-1]?.[metric]==null && trace[j+1]?.[metric]==null){
    isolated=true;return {value,symbol:'circle',symbolSize:6};
   }
   return value;
  });
  return {name:r.name,type:'line',showSymbol:isolated,symbolSize:0,connectNulls:false,lineStyle:{color:colors[i],width:2.5},itemStyle:{color:colors[i]},emphasis:{focus:'series',lineStyle:{width:4}},data};
 })},{notMerge:true});
}

type Point = Record<string, unknown>;
type ValueFormatter = (value: number) => string;

interface LocalChartCursor {
  quantizedMeasuredMarker?:"tolerance" | "endurance";
  current:()=>string|null;
  bind:(jump:(date:string)=>void)=>void;
}
interface MeasuredPointOptions {
  annotations?: boolean;
  localCursor?: LocalChartCursor;

  visualBridge?: boolean;
  onMeasuredPointSelected?: (point:Point|null)=>void;
  onPointInspected?: (point:Point)=>void;
}

interface LineChartOptions extends MeasuredPointOptions {
  color: string;
  height?: number;
  unit?: string;
  referenceLine?: { value: number; label?: string; color?: string; context?: string };
  dateKey?: string;
  ariaLabel: string;
  formatValue?: ValueFormatter;
  zoom?: boolean;
  connectNulls?: boolean;
  localRange?: boolean;
  sourceLabel?: string;
  endDateKey?: string;
}

interface IntradayLineChartOptions {
  color: string;
  height?: number;
  unit?: string;
  ariaLabel: string;
  formatValue?: ValueFormatter;
  sourceLabel?: string;
}

interface ChartContextOptions {
  dateKey?: string;
  endDateKey?: string;
  periodLabel?: string;
  localRange?: boolean;
  sourceLabel?: string;
  unit?: string;
  referenceLabel?: string;
}

type PairChartOptions = ChartContextOptions & MeasuredPointOptions;

interface MeasuredPointPicker {
  keys: string[];
  localCursor?: LocalChartCursor;
  inspectUnmeasured?: boolean;
  select: (point:Point|null)=>void;
  inspect?: (point:Point)=>void;
  annotations: boolean;
}

interface TimelineSeries {
  key: string;
  label: string;
  color: string;
  formatValue?: ValueFormatter;
  initiallySelected?: boolean;
  areaOpacity?: number;
  joinMeasured?: boolean; // Visual join only: null observations stay null in tooltip, table and CSV.
}

interface TimelineChartOptions extends ChartContextOptions {
  ariaLabel: string;
  height?: number;
  zoom?: boolean;
  dateNavigation?: {host:HTMLElement;anchor:string};
  unit?: string;
}

interface CorrelationPoint extends Point {
  date: string;
  x: number;
  y: number;
}

interface CorrelationChartOptions {
  observationUnit?: "activity";
  xLabel: string;
  yLabel: string;
  xUnit: string;
  yUnit: string;
  xColor: string;
  yColor: string;
  xFormat: ValueFormatter;
  yFormat: ValueFormatter;
  regression?: { slope: number; intercept: number } | null;
  sourceLabel?: string;
}

interface InspectorColumn {
  label: string;
  value: (point: Point) => string;
  exportValue?: (point: Point) => string;
}

interface ChartInspectorData {
  points: Point[];
  dateKey: string;
  endDateKey?: string;
  columns: InspectorColumn[];
}

export interface ChartAnnotation {
  id: string;
  date: string;
  kind: "activity" | "event" | "record";
  title: string;
  detail?: string;
  activityIds?: string[];
}

interface ResizeBinding {
  chart: EChartsType;
  retheme?: () => void;
  observer?: ResizeObserver;
}

const bindings = new WeakMap<HTMLElement, ResizeBinding>();
// A canvas cannot inherit CSS custom properties. Resolve the same palette as
// the SVG charts without changing source values, point labels or series names.
const chartInks: Record<string,string> = {
  "#b0c6d0":"soft", "#a0b6c1":"soft", "#334b58":"edge", "#48616f":"stroke",
  "#14242e":"panel", "#10191f":"inset", "#f4fafc":"ink", "#d5e5e8":"ink",
  "#1b2a30":"raised", "#24363d":"edge", "#45606a":"stroke", "#60777d":"soft",
  "#69d7ef":"blue", "#81dfac":"green", "#b9a2fa":"violet", "#78bce8":"bluegrey",
  "#d9a6c8":"rose", "#c6b4e8":"yellow", "#5bb6d0":"teal", "#8eb0ee":"teal",
  "#c79be8":"orange", "#85deff":"blue", "#87e8cb":"green", "#ff9c99":"rose",
  "#c7b5ff":"violet", "#f8cf82":"yellow", "#f4c66b":"yellow", "#ff9c9c":"rose",
  "#79bbf6":"blue", "#347883":"teal", "#6097dc":"bluegrey", "#91aebb":"soft",
  "#f2a98b":"orange",
};
function chartPalette(){
  const css = getComputedStyle(document.documentElement);
  // Canvas renderers need resolved colours. Allow current CSS tokens as well
  // as the literal colours used by older chart callers, reading each ink once.
  const table:Record<string,string> = {};
  for(const [hex,token] of Object.entries(chartInks)){
    const name='var(--ui-'+token+')';
    table[name] ??= css.getPropertyValue('--ui-'+token).trim() || hex;
    table[hex]=table[name];
  }
  table['var(--ui-wash)']=css.getPropertyValue('--ui-wash').trim();
  return table;
}
let palette = chartPalette();
function paintOption(value: unknown, key = ""): unknown {
  if(typeof value==="string" && /color$/i.test(key))return palette[value.toLowerCase()] ?? value;
  if(!value || typeof value!=="object")return value;
  if(Array.isArray(value)){
    if(key==="data" && !value.some(item=>item && typeof item==="object"&&!Array.isArray(item)))return value;
    return value.map(item=>paintOption(item,key));
  }
  if(Object.getPrototypeOf(value)!==Object.prototype)return value;
  return Object.fromEntries(Object.entries(value).map(([prop,child])=>[prop,paintOption(child,prop)]));
}

function draw(chart: EChartsType | undefined, option:EChartsOption, settings:{notMerge:true;lazyUpdate?:boolean}){
  if(!chart)return;
  const binding=bindings.get(chart.getDom());
  const themed=()=>paintOption({textStyle:{fontFamily:'"DM Sans Variable",system-ui,sans-serif',color:palette["#b0c6d0"]},...option}) as EChartsOption;
  if(binding)binding.retheme=()=>{
    // Merge visual properties only. Keep the current zoom and legend choices.
    const next=themed();
    delete next.dataZoom;
    chart.setOption(next,{silent:true});
  };
  chart.setOption(themed(),settings);
}
window.addEventListener("studio:theme",()=>{
  palette=chartPalette();
  for(const host of document.querySelectorAll<HTMLElement>(".echarts-host")){
    bindings.get(host)?.retheme?.();
  }
});

interface TimeSeriesBinding {
  click: (event: MouseEvent) => void;
  keydown: (event: KeyboardEvent) => void;
  blur: () => void;
  gestures?: AbortController;
}
const timeSeriesBindings = new WeakMap<HTMLElement, TimeSeriesBinding>();
const chartInspectorData = new WeakMap<HTMLDetailsElement, ChartInspectorData>();
const axisFont = 12;
const textColor = "#b0c6d0";
const gridColor = "#334b58";
let activeChartAnnotations: ChartAnnotation[] = [];
interface RangedChart {
  host: HTMLElement;
  render: () => void;
  dirty: boolean;
}

const rangedChartRenderers = new Map<string, RangedChart>();
let annotationSignature = "[]";
let rangedFrame: number | null = null;

function scheduleRangedCharts() {
  if (rangedFrame !== null || !Array.from(rangedChartRenderers.values()).some(chart => chart.dirty)) return;
  rangedFrame = requestAnimationFrame(() => {
    rangedFrame = null;
    for (const [id, chart] of rangedChartRenderers) {
      if (targetFor(id) !== chart.host) rangedChartRenderers.delete(id);
      else if (chart.dirty && !chart.host.closest("[hidden],details:not([open]),.day-masked")) {
        chart.dirty = false;
        chart.render();
      }
    }
  });
}

function invalidateRangedCharts() {
  for (const chart of rangedChartRenderers.values()) chart.dirty = true;
  scheduleRangedCharts();
}

window.addEventListener("dashboard:navigation", scheduleRangedCharts);
window.addEventListener("dashboard:lab-panel", scheduleRangedCharts);
window.addEventListener("dashboard:content-updated", scheduleRangedCharts);
document.addEventListener("toggle", scheduleRangedCharts, true);

const shortDateFormat = new Intl.DateTimeFormat("hr-HR", { day: "2-digit", month: "2-digit" });
const contextDateFormat = new Intl.DateTimeFormat("hr-HR", { day: "2-digit", month: "2-digit", year: "numeric" });
const fullDateFormat = new Intl.DateTimeFormat("hr-HR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const tooltipBase = {
  className: "dashboard-chart-tooltip",
  triggerOn: window.matchMedia("(pointer: coarse)").matches ? "click" : "mousemove|click",
  confine: true,
  backgroundColor: "#14242e",
  borderColor: "#48616f",
  borderWidth: 1,
  textStyle: { color: "var(--ui-ink)", fontSize: 12 },
  extraCssText: "border-radius:10px;box-shadow:0 4px 16px rgba(3,12,20,.20)",
};

function shortDate(value: unknown): string {
  if (value == null) return "—";
  const text = String(value).slice(0, 10);
  const date = new Date(`${text}T12:00:00`);
  return Number.isNaN(date.valueOf())
    ? text
    : shortDateFormat.format(date);
}

function contextDate(value: unknown): string {
  if (value == null) return "—";
  const text = String(value).slice(0, 10);
  const date = new Date(`${text}T12:00:00`);
  return Number.isNaN(date.valueOf())
    ? text
    : contextDateFormat.format(date);
}

function fullDate(value: unknown): string {
  if (value == null) return "Datum nije dostupan";
  const text = String(value).slice(0, 10);
  const date = new Date(`${text}T12:00:00`);
  return Number.isNaN(date.valueOf())
    ? text
    : fullDateFormat.format(date);
}

function setChartContext(target: HTMLElement, labels: string[]): void {
  const previous = target.previousElementSibling;
  const context = previous instanceof HTMLElement
    && previous.classList.contains("chart-context")
    && previous.dataset.chartContextFor === target.id
    ? previous
    : document.createElement("div");
  context.className = "chart-context";
  context.dataset.chartContextFor = target.id;
  context.replaceChildren(...labels.filter(Boolean).map((label) => {
    const item = document.createElement("span");
    item.textContent = label;
    return item;
  }));
  if (context.parentElement !== target.parentElement) target.insertAdjacentElement("beforebegin", context);
}

function registerRangedChart(id: string, render: () => void): void {
  const host = targetFor(id);
  if (host) rangedChartRenderers.set(id, { host, render, dirty: false });
}

export function setChartAnnotations(annotations: ChartAnnotation[]): void {
  const valid = annotations.filter((item) => /^\d{4}-\d{2}-\d{2}$/.test(item.date));
  const signature = JSON.stringify(valid);
  if (annotationSignature === signature) return;
  annotationSignature = signature;
  activeChartAnnotations = valid;
  invalidateRangedCharts();
}

function annotationsForPoint(point: Point, dateKey: string, endDateKey?: string): ChartAnnotation[] {
  const start = String(point[dateKey] ?? "").slice(0, 10);
  const end = String((endDateKey && point[endDateKey]) ?? point[dateKey] ?? "").slice(0, 10);
  return activeChartAnnotations.filter((item) => item.date >= start && item.date <= end);
}

function annotationLines(points: Point[], dateKey: string, endDateKey?: string): Array<Record<string, unknown>> {
  const positions = new Map<string, ChartAnnotation[]>();
  points.forEach((point) => {
    const axisDate = String(point[dateKey] ?? "").slice(0, 10);
    if (!axisDate) return;
    const annotations = annotationsForPoint(point, dateKey, endDateKey);
    for (const item of annotations) {
      const key = `${axisDate}|${item.kind}`;
      const grouped = positions.get(key) ?? [];
      grouped.push(item);
      positions.set(key, grouped);
    }
  });
  return Array.from(positions.entries(), ([key, items]) => {
    const [axisDate, kind] = key.split("|");
    return {
      xAxis: axisDate,
      name: kind,
      annotationIds: items.map((item) => item.id),
      lineStyle: { color: annotationColor(kind), type: "dashed", opacity: 0.74, width: 1.25 },
    };
  });
}

function annotationColor(kind: string): string {
  return kind === "activity" ? "var(--ui-blue)" : kind === "record" ? "var(--ui-violet)" : chartReferenceColor;
}

function escapeTooltip(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character] ?? character);
}

function annotationSummary(point: Point, dateKey: string, endDateKey?: string): string {
  const items = annotationsForPoint(point, dateKey, endDateKey);
  return Array.from(new Map(items.map((item) => [item.id, item])).values())
    .map((item) => `${item.title}${item.detail ? ` · ${item.detail}` : ""}`)
    .join("; ") || "—";
}

function renderInspectorTable(details: HTMLDetailsElement): void {
  const data = chartInspectorData.get(details);
  const table = details.querySelector<HTMLTableElement>(".chart-data-table");
  if (!data || !table) return;
  const header = document.createElement("thead");
  const headerRow = document.createElement("tr");
  const headers = ["Datum", ...data.columns.map((column) => column.label), "Kontekst"];
  headers.forEach((label) => {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = label;
    headerRow.append(cell);
  });
  header.append(headerRow);
  const body = document.createElement("tbody");
  data.points.forEach((point) => {
    const row = document.createElement("tr");
    const start = String(point[data.dateKey] ?? "").slice(0, 10);
    const end = String((data.endDateKey && point[data.endDateKey]) ?? point[data.dateKey] ?? "").slice(0, 10);
    const dateCell = document.createElement("td");
    dateCell.textContent = start ? (end && end !== start ? `${start} – ${end}` : start) : "—";
    row.append(dateCell);
    data.columns.forEach((column) => {
      const cell = document.createElement("td");
      cell.textContent = column.value(point);
      row.append(cell);
    });
    const contextCell = document.createElement("td");
    contextCell.textContent = annotationSummary(point, data.dateKey, data.endDateKey);
    if (contextCell.textContent === '—') contextCell.classList.add('empty-context');
    row.append(contextCell);
    body.append(row);
  });
  table.replaceChildren(header, body);
}

function downloadInspectorCsv(details: HTMLDetailsElement): void {
  const data = chartInspectorData.get(details);
  if (!data) return;
  const cell = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const headers = ["Datum", ...data.columns.map((column) => column.label), "Kontekst"];
  const rows = data.points.map((point) => {
    const start = String(point[data.dateKey] ?? "").slice(0, 10);
    const end = String((data.endDateKey && point[data.endDateKey]) ?? point[data.dateKey] ?? "").slice(0, 10);
    return [
      end && end !== start ? `${start} – ${end}` : start,
      ...data.columns.map((column) => column.exportValue?.(point) ?? column.value(point)),
      annotationSummary(point, data.dateKey, data.endDateKey),
    ];
  });
  const csv = `\ufeff${[headers, ...rows].map((row) => row.map(cell).join(";")).join("\r\n")}`;
  const blobUrl = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  const safeName = details.dataset.chartInspectorFor?.replace(/[^a-z0-9_-]/gi, "-") || "garmin-graf";
  anchor.href = blobUrl;
  anchor.download = `${safeName}.csv`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

function setChartInspector(
  target: HTMLElement,
  title: string,
  points: Point[],
  dateKey: string,
  columns: InspectorColumn[],
  endDateKey?: string,
  summaryLabel?: string,
): void {
  const existing = target.nextElementSibling;
  let details = existing instanceof HTMLDetailsElement
    && existing.classList.contains("chart-data-inspector")
    && existing.dataset.chartInspectorFor === target.id
    ? existing
    : null;
  if (!details) {
    details = document.createElement("details");
    details.className = "chart-data-inspector";
    details.dataset.chartInspectorFor = target.id;
    const summary = document.createElement("summary");
    const toolbar = document.createElement("div");
    toolbar.className = "chart-data-toolbar";
    const note = document.createElement("span");
    note.textContent = "Izvoz uključuje samo trenutno prikazane zapise.";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chart-data-export";
    button.textContent = "Preuzmi CSV";
    button.addEventListener("click", () => downloadInspectorCsv(details!));
    toolbar.append(note, button);
    const wrap = document.createElement("div");
    wrap.className = "chart-data-table-wrap";
    const table = document.createElement("table");
    table.className = "chart-data-table";
    wrap.append(table);
    details.append(summary, toolbar, wrap);
    details.addEventListener("toggle", () => { if (details?.open) renderInspectorTable(details); });
    target.insertAdjacentElement("afterend", details);
  }
  const summary = details.querySelector("summary");
  if (summary) summary.textContent = `${title} · ${summaryLabel ?? `${points.length.toLocaleString("hr-HR")} zapisa`}`;
  chartInspectorData.set(details, { points, dateKey, endDateKey, columns });
  if (details.open) renderInspectorTable(details);
}

function annotationTooltip(point: Point, dateKey: string, endDateKey?: string): string {
  const items = annotationsForPoint(point, dateKey, endDateKey);
  if (!items.length) return "";
  const unique = Array.from(new Map(items.map((item) => [item.id, item])).values());
  return `<br/><br/><b>Kontekst</b><br/>${unique.map((item) => `<span style="color:${annotationColor(item.kind)}">●</span> ${escapeTooltip(item.title)}${item.detail ? `<br/><small>${escapeTooltip(item.detail)}</small>` : ""}`).join("<br/>")}`;
}

function emitDateSelection(target: HTMLElement, points: Point[], dateKey: string, index: number, endDateKey?: string): void {
  const point = points[index];
  const date = String(point?.[dateKey] ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const context = annotationsForPoint(point, dateKey, endDateKey);
  const activities = Array.from(new Set(context.flatMap((item) => item.kind === "activity" ? item.activityIds ?? [] : [])));
  target.dispatchEvent(new CustomEvent("dashboard-chart-date-select", {
    bubbles: true,
    detail: {
      date: String((endDateKey && point[endDateKey]) ?? "").slice(0, 10) || date,
      bucketStart: endDateKey ? date : null,
      activityId: activities.length === 1 ? activities[0] : null,
    },
  }));
}

function bindTimeSeriesInteractions(
  chart: EChartsType,
  target: HTMLElement,
  points: Point[],
  dateKey: string,
  endDateKey?: string,
  describePoint: (point: Point) => string = () => "",
  timeAxis = false,
  picker?: MeasuredPointPicker,
): void {
  const gestures=picker ? new AbortController() : undefined;
  let down: {id:number; x:number; y:number; valid:boolean}|null=null;
  if(gestures){
    const settings={capture:true,passive:true,signal:gestures.signal};
    target.addEventListener("pointerdown",event=>{
      if(down){down.valid=false;return;}
      if(!event.isPrimary||event.button!==0)return;
      down={id:event.pointerId,x:event.clientX,y:event.clientY,valid:true};
    },settings);
    target.addEventListener("pointermove",event=>{
      if(down?.id===event.pointerId&&Math.hypot(event.clientX-down.x,event.clientY-down.y)>8)down.valid=false;
    },settings);
    target.addEventListener("pointerup",event=>{
      if(down?.id!==event.pointerId)return;
      const isTap=down.valid&&Math.hypot(event.clientX-down.x,event.clientY-down.y)<=8;
      down=null;
      if(isTap)pickAt(event.clientX,event.clientY);
    },settings);
    target.addEventListener("pointercancel",()=>{down=null;},settings);
    target.addEventListener("pointerleave",()=>{down=null;},settings);
    document.addEventListener("scroll",()=>{if(down)down.valid=false;},settings);
  }
  const isMeasured=(point:Point|undefined)=>Boolean(point&&picker?.keys.some(key=>valueOf(point,key)!=null));
  let selectedIndex = -1;
  const initialLabel = target.getAttribute("aria-label") ?? "Graf vremenske serije";
  target.setAttribute("aria-description", "Fokusiraj graf. Strelice lijevo i desno mijenjaju datum, Home i End vode na prvi ili zadnji zapis, Enter otvara odabrani datum, a Escape zatvara pregled.");
  target.setAttribute("aria-keyshortcuts", "ArrowLeft ArrowRight Home End Enter Escape");
  if(picker)target.setAttribute("aria-description",
    "Strelicama pregledaj datume. Enter prikazuje dostupna trčanja za odabrano mjerenje. Escape zatvara pregled.");
  const pickAt=(clientX:number,clientY:number)=>{
    const rect = target.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const inside = chart.containPixel({ gridIndex: 0 }, [x, y]);
    // Rounding a measured endpoint on the grid boundary can put the native
    // pointer just outside. Only a unique exact pixel match may recover it.
    if (!inside && (timeAxis || picker?.localCursor?.quantizedMeasuredMarker !== "endurance")) return;
    const axisValue = chart.convertFromPixel({ xAxisIndex: 0 }, x);
    if (axisValue == null) return;
    if (timeAxis) {
      let closest = -1;
      let distance = Infinity;
      points.forEach((point, index) => {
        const difference = Math.abs(Date.parse(String(point[dateKey])) - Number(axisValue));
        if (difference < distance) { closest = index; distance = difference; }
      });
      if (closest >= 0) emitDateSelection(target, points, dateKey, closest, endDateKey);
      return;
    }
    const exactDate = String(axisValue).slice(0, 10);
    const index = /^\d{4}-\d{2}-\d{2}$/.test(exactDate)
      ? points.findIndex((point) => String(point[dateKey] ?? "").slice(0, 10) === exactDate)
      : Number.isFinite(Number(axisValue)) ? Math.round(Number(axisValue)) : -1;
    if(index<0||index>=points.length)return;
    if(!picker){emitDateSelection(target,points,dateKey,index,endDateKey);return;}
    const point=points[index];
    // A native plot tap is a local calendar selection, not a series gesture.
    // Axis resolution keeps the exact date even when line symbols overlap, a
    // series is missing or its stroke is drawn below the other one.
    if(picker.localCursor){
      let chosen=index, exactMarker=false;
      // On very dense annual charts an axis day may have no representable integer
      // pointer coordinate. Recover only the measured symbol in this exact pixel
      // cell; outside its vertical centre, the existing calendar selection wins.
      if(picker.localCursor.quantizedMeasuredMarker &&
          Number.isInteger(clientX) && Number.isInteger(clientY) && points.length>1){
        const adjacent=index===0?1:index-1;
        const axisX=(i:number)=>Number(chart.convertToPixel({xAxisIndex:0},String(points[i][dateKey])));
        const step=Math.abs(axisX(index)-axisX(adjacent));
        if(step>0 && step<1){
          const extent=Math.min(points.length,Math.ceil(1/step)+1);
          const hits=new Set<number>(), floorHits=new Set<number>();
          let displayed:{legend?:{selected?:Record<string,boolean>}[];series?:{name?:string;showSymbol?:boolean}[]}|undefined;
          for(let i=Math.max(0,index-extent);i<=Math.min(points.length-1,index+extent);i++){
            if(!isMeasured(points[i]))continue;
            for(let seriesIndex=0;seriesIndex<picker.keys.length;seriesIndex++){
              const v=valueOf(points[i],picker.keys[seriesIndex]);if(v==null)continue;
              const p=chart.convertToPixel({seriesIndex},[String(points[i][dateKey]),v]);
              if(!Array.isArray(p))continue;
                const px=rect.left+p[0], py=rect.top+p[1];
                const floorHit=Math.floor(px)===clientX && Math.abs(py-clientY)<1;
                // The physically nearest whole CSS pixel can be on the other side
                // of a visible symbol. This is not a general hit radius.
                const centerHit=Math.round(px)===clientX && Math.round(py)===clientY;
                // A sparse Endurance trace also has selectable measured vertices
                // when ECharts hides the symbols. Do not widen its hit radius.
                if(floorHit || centerHit){
                displayed??=chart.getOption() as NonNullable<typeof displayed>;
                const series=displayed.series?.[seriesIndex],name=series?.name;
                  if(name && !displayed.legend?.some(l=>l.selected?.[name]===false)
                      && (floorHit || series?.showSymbol===true || picker.localCursor.quantizedMeasuredMarker==='endurance')){
                    hits.add(i);
                    if(floorHit)floorHits.add(i);
                  }
              }
            }
          }
          if(hits.size===1){
              const marker=[...hits][0];
              if(marker!==index){
                // If this integer column belongs to another measured day, preserve
                // its calendar selection unless the unique vertical marker has no
                // integer column of its own. Tied marks remain ambiguous.
                const center=rect.left+axisX(marker);
                const ownsInteger=[Math.floor(center),Math.ceil(center)].some(px=>{
                  const raw=chart.convertFromPixel({xAxisIndex:0},px-rect.left);
                  return typeof raw==='number' ? Math.round(raw)===marker
                    : String(raw).slice(0,10)===String(points[marker][dateKey]).slice(0,10);
                });
                if(!ownsInteger || (!isMeasured(point) && floorHits.has(marker)))chosen=marker;
              }
              exactMarker=chosen===marker;
            }
        }
      }
      if(inside || exactMarker)chooseIndex(chosen,true);
      return;
    }

    if(!isMeasured(point)){
      if(picker.inspectUnmeasured){selectPoint(index);picker.inspect?.(point);picker.select(null);}
      return; // exact date; never snap to a neighbouring reading
    }
    const hit=picker.keys.some((key,seriesIndex)=>{
      const value=valueOf(point,key);
      if(value==null)return false;
      const pixel=chart.convertToPixel({seriesIndex},[String(point[dateKey]),value]);
      return Array.isArray(pixel)&&pixel.length===2&&Number.isFinite(pixel[0])&&Number.isFinite(pixel[1])
        &&Math.hypot(x-pixel[0],y-pixel[1])<=13;
    });
    if(!hit)return;
    selectPoint(index);
    picker.select(point);
  };
  const click=(event:MouseEvent)=>{
    // The local tolerance picker uses a real stationary pointer-up. Ignore the
    // synthetic click Chrome or the chart may also emit after a touch gesture.
    if(!picker)pickAt(event.clientX,event.clientY);
  };
  const selectPoint = (index: number) => {
    if (index < 0 || index >= points.length) return;
    selectedIndex = index;
    const point = points[index];
    const start = String(point[dateKey] ?? "").slice(0, 10);
    const end = String((endDateKey && point[endDateKey]) ?? point[dateKey] ?? "").slice(0, 10);
    const dateLabel = end && end !== start ? `${fullDate(start)} – ${fullDate(end)}` : fullDate(start);
    const description = describePoint(point).trim();
    const context = picker?.annotations===false?"-":annotationSummary(point, dateKey, endDateKey);
    target.setAttribute("aria-label", `${initialLabel}. Odabrano: ${dateLabel}. ${description}${context !== "—" ? `. Kontekst: ${context}` : ""}`);
    const seriesIndex=picker ? Math.max(0,picker.keys.findIndex(key=>valueOf(point,key)!=null)) : 0;
    chart.dispatchAction({ type: "showTip", seriesIndex, dataIndex: index });
  };
  const chooseIndex=(index:number,withActivities:boolean)=>{
    if(index<0||index>=points.length)return;
    const point=points[index];
    selectPoint(index);
    picker?.inspect?.(point);
    if(withActivities)picker?.select(isMeasured(point)?point:null);
  };
  const keydown = (event: KeyboardEvent) => {
    let index = selectedIndex;
    if (event.key === "ArrowLeft") index = selectedIndex < 0 ? points.length - 1 : Math.max(0, selectedIndex - 1);
    else if (event.key === "ArrowRight") index = selectedIndex < 0 ? 0 : Math.min(points.length - 1, selectedIndex + 1);
    else if (event.key === "Home") index = 0;
    else if (event.key === "End") index = points.length - 1;
    else if (event.key === "Enter" && selectedIndex >= 0) {
      event.preventDefault();
      if(picker)picker.select(isMeasured(points[selectedIndex])?points[selectedIndex]:null);
      else emitDateSelection(target, points, dateKey, selectedIndex, endDateKey);
      return;
    } else if (event.key === "Escape") {
      event.preventDefault();
      selectedIndex = -1;
      picker?.select(null);
      target.setAttribute("aria-label", initialLabel);
      chart.dispatchAction({ type: "hideTip" });
      return;
    } else return;
    event.preventDefault();
    chooseIndex(index,false);
  };
  const blur = () => chart.dispatchAction({ type: "hideTip" });
  timeSeriesBindings.set(target, { click, keydown, blur, gestures });
  target.addEventListener("click", click);
  target.addEventListener("keydown", keydown);
  target.addEventListener("blur", blur);
  if(picker?.localCursor){
    const find=(date:string|null)=>points.findIndex(point=>String(point[dateKey]).slice(0,10)===date);
    const previousIndex=find(picker.localCursor.current());
    if(previousIndex>=0)chooseIndex(previousIndex,false);
    picker.localCursor.bind(date=>{
      if(!chart.isDisposed()&&timeSeriesBindings.get(target)?.click===click)chooseIndex(find(date),true);
    });
  }
}

function formatDateRange(points: Point[], dateKey: string, endDateKey?: string): string {
  const starts = points
    .map((point) => String(point[dateKey] ?? "").slice(0, 10))
    .filter(Boolean)
    .sort();
  if (!starts.length) return "Razdoblje nije dostupno";
  const ends = endDateKey
    ? points.map((point) => String(point[endDateKey] ?? point[dateKey] ?? "").slice(0, 10)).filter(Boolean).sort()
    : starts;
  const first = starts[0];
  const last = ends[ends.length - 1];
  return first === last
    ? `Datum ${contextDate(first)}`
    : `${contextDate(first)} – ${contextDate(last)}`;
}

function setTimeSeriesContext(
  target: HTMLElement,
  points: Point[],
  seriesKeys: string[],
  options: ChartContextOptions = {},
): void {
  const dateKey = options.dateKey ?? "date";
  const valueCount = points.reduce(
    (count, point) => count + seriesKeys.filter((key) => valueOf(point, key) != null).length,
    0,
  );
  const expectedCount = points.length * seriesKeys.length;
  const actualPeriod = formatDateRange(points, dateKey, options.endDateKey);
  if(options.localRange){
    // Native panels report actual measured days separately; padded X-axis dates are not records.
    setChartContext(target,[`Razdoblje ${actualPeriod}`,options.unit?`Jedinica ${options.unit.trim()}`:'']);
    return;
  }
  const labels = [
    options.periodLabel ?? `Podaci ${actualPeriod}`,
    expectedCount ? `${valueCount} od ${expectedCount} točaka s podatkom` : "Nema zapisa u odgovoru izvora",
    options.unit ? `Jedinica ${options.unit.trim()}` : "",
    options.sourceLabel ?? "",
    options.referenceLabel ?? "",
  ];
  setChartContext(target, labels);
}

function insufficientDataMessage(valueCount: number): string {
  return valueCount === 0
    ? "Nema mjerenja s vrijednošću za ovaj prikaz."
    : "Nema dovoljno vrijednosti za trend; potrebne su barem dvije po seriji.";
}

function valueOf(point: Point, key: string): number | null {
  const value = point[key];
  if (value == null || value === "") return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function exportNumber(point: Point, key: string): string {
  const value = valueOf(point, key);
  return value == null ? "" : numberFormat(6).format(value);
}

function targetFor(id: string): HTMLElement | null {
  return document.getElementById(id);
}

function clearInteractions(target: HTMLElement): void {
  const timeSeries = timeSeriesBindings.get(target);
  if (timeSeries) {
    target.removeEventListener("click", timeSeries.click);
    target.removeEventListener("keydown", timeSeries.keydown);
    target.removeEventListener("blur", timeSeries.blur);
    timeSeries.gestures?.abort();
    timeSeriesBindings.delete(target);
  }
  target.removeAttribute("aria-keyshortcuts");
  target.removeAttribute("aria-description");
  target.removeAttribute("aria-describedby");
}

function disposeTarget(target: HTMLElement): void {
  clearInteractions(target);
  const binding = bindings.get(target);
  binding?.observer?.disconnect();
  (binding?.chart || echarts.getInstanceByDom(target))?.dispose();
  bindings.delete(target);
  target.style.height = "";
  target.removeAttribute("role");
  target.removeAttribute("aria-label");
  target.removeAttribute("aria-live");
  target.removeAttribute("tabindex");
}

export function disposeChartsInside(container: HTMLElement): void {
  const disposedIds = new Set([container.id, ...Array.from(container.querySelectorAll<HTMLElement>("[id]"), (element) => element.id)].filter(Boolean));
  disposedIds.forEach((id) => rangedChartRenderers.delete(id));
  const targets = [
    ...(container.matches(".echarts-host") ? [container] : []),
    ...container.querySelectorAll<HTMLElement>(".echarts-host"),
  ];
  targets.forEach((target) => {
    disposeTarget(target);
    const inspector = target.nextElementSibling;
    if (inspector instanceof HTMLDetailsElement && inspector.classList.contains("chart-data-inspector") && inspector.dataset.chartInspectorFor === target.id) {
      inspector.remove();
    }
    const previous = target.previousElementSibling;
    if (previous instanceof HTMLElement && previous.classList.contains("chart-context") && previous.dataset.chartContextFor === target.id) {
      previous.remove();
    }
  });
}

function prepareTarget(id: string, points: Point[], ariaLabel: string, height: number, valueCount = points.length, minimumValues = 2): HTMLElement | null {
  const target = targetFor(id);
  if (!target) return null;
  const focused = document.activeElement === target;
  if (valueCount < minimumValues) {
    disposeTarget(target);
    target.innerHTML = `<div class="empty-chart">${insufficientDataMessage(valueCount)}</div>`;
    return null;
  }

  // Keep the canvas and its observer. Each complete option replaces the previous
  // model, including axes, annotations and series that disappeared in this range.
  const existing = bindings.get(target)?.chart;
  const reuse = existing && !existing.isDisposed() && target.querySelector("canvas");
  if (reuse) {
    clearInteractions(target);
    existing.off("legendselectchanged");
    existing.dispatchAction({ type: "hideTip" });
  } else disposeTarget(target);

  target.classList.add("echarts-host");
  target.setAttribute("role", "img");
  target.setAttribute("aria-label", ariaLabel);
  target.setAttribute("aria-live", "polite");
  target.tabIndex = 0;
  if (focused && document.activeElement !== target) target.focus({preventScroll:true});
  target.style.height = `${height}px`;
  if (reuse) return target;
  target.replaceChildren();
  // ECharts 6.1.0 can leave line-series pixels corrupted while an axis tooltip
  // moves if dirty-rectangle rendering is enabled. The dashboard uses axis
  // pointers on its trend charts, so use a full canvas repaint for reliable hover.
  const chart = echarts.init(target, undefined, { renderer: "canvas", useDirtyRect: false });
  const binding: ResizeBinding = { chart };
  binding.observer = new ResizeObserver(([entry]) => {
    const {width, height} = entry.contentRect;
    if (!chart.isDisposed() && width > 0 && height > 0 && (Math.abs(chart.getWidth()-width) >= 1 || Math.abs(chart.getHeight()-height) >= 1)) chart.resize();
  });
  binding.observer.observe(target);
  bindings.set(target, binding);
  return target;
}

function makeLineOption(
  points: Point[],
  key: string,
  options: LineChartOptions,
  name: string,
): EChartsOption {
  const formatValue = options.formatValue ?? numberFormat(1).format;
  const dateKey = options.dateKey ?? "date";
  const labels = points.map((point) => String(point[dateKey] ?? ""));
  const annotationData = options.annotations===false?[]:annotationLines(points, dateKey, options.endDateKey);
  const markerData = [
    ...(options.referenceLine ? [{
      yAxis: options.referenceLine.value,
      name: options.referenceLine.label ?? "Osobna baza",
      lineStyle: { color: options.referenceLine.color ?? chartReferenceColor, type: "dashed", width: 1.35, opacity: 0.9 },
      label: options.referenceLine.label ? {
        show: true,
        formatter: options.referenceLine.label,
        position: "insideEndTop",
        color: options.referenceLine.color ?? chartReferenceColor,
        fontSize: axisFont,
        backgroundColor: "rgba(12,20,25,.82)",
        padding: [2, 4],
        borderRadius: 3,
      } : { show: false },
    }] : []),
    ...annotationData,
  ];
  const interval = Math.max(0, Math.ceil(points.length / 6) - 1);
  return {
    animation: false,
    // With a native date cursor the host already supplies a more precise
    // accessible label. The lazy library repaint must not overwrite it.
    aria: { enabled: !options.localCursor, label: { description: options.ariaLabel } },
    grid: { top: 12, right: 9, bottom: options.zoom ? 35 : 24, left: 44, containLabel: false },
    tooltip: {
      ...tooltipBase,
      trigger: "axis",
      axisPointer: { type: "line", lineStyle: { color: options.color, opacity: 0.55 } },
      formatter: (raw: unknown) => {
        const params = Array.isArray(raw) ? raw[0] : raw;
        if (typeof params !== "object" || params === null) return "";
        const dataIndex = Number((params as { dataIndex?: unknown }).dataIndex);
        const point = points[dataIndex];
        if (!point) return "";
        const value = valueOf(point, key);
        const reference = options.referenceLine?.label
          ? `<br/><span style="color:${options.referenceLine.color ?? chartReferenceColor}">┄</span> ${escapeTooltip(options.referenceLine.label)}`
          : "";
        return `${fullDate(point[dateKey])}<br/><span style="color:${options.color}">●</span> ${name}: <b>${value == null ? (options.visualBridge ? "Bez zapisa" : "—") : `${formatValue(value)}${options.unit ?? ""}`}</b>${reference}${options.annotations===false?"":annotationTooltip(point, dateKey, options.endDateKey)}`;
      },
    },
    xAxis: {
      type: "category",
      data: labels,
      boundaryGap: false,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: gridColor } },
      axisLabel: {
        color: textColor,
        fontSize: axisFont,
        hideOverlap: true,
        interval,
        formatter: (value: string) => shortDate(value),
      },
    },
    yAxis: {
      type: "value",
      scale: true,
      splitNumber: 3,
      axisTick: { show: false },
      axisLine: { show: false },
      splitLine: { lineStyle: { color: gridColor, width: 1 } },
      axisLabel: {
        color: textColor,
        fontSize: axisFont,
        formatter: (raw: number) => `${formatValue(Number(raw))}${options.unit ?? ""}`,
      },
    },
    dataZoom: options.zoom
      ? [{ type: "inside", xAxisIndex: 0, zoomOnMouseWheel: false, moveOnMouseWheel: false, moveOnMouseMove: true },
        { type: "slider", xAxisIndex: 0, height: 12, bottom: 1, borderColor: "transparent", backgroundColor: "#1b2a30", fillerColor: "var(--ui-wash)", handleStyle: { color: options.color }, textStyle: { color: textColor, fontSize: axisFont }, dataBackground: { lineStyle: { color: "var(--ui-stroke)" }, areaStyle: { color: "var(--ui-edge)" } } }]
      : undefined,
    series: [{
      name,
      type: "line",
      data: points.map((point) => valueOf(point, key)),
      connectNulls: options.visualBridge || options.connectNulls || false,
      smooth: options.visualBridge ? false : 0.18,
      showSymbol: points.length <= 24 || (options.localRange === true && points.filter(point => valueOf(point, key) != null).length === 1),
      symbolSize: 5,
      lineStyle: { color: options.color, width: 2.5, cap: "round" },
      itemStyle: { color: options.color, borderColor: "var(--ui-inset)", borderWidth: 2 },
      areaStyle: { color: options.color, opacity: 0.06 },
      emphasis: { focus: "series", scale: 1.25, lineStyle: { width: 3.5 } },
      ...(markerData.length ? {
        markLine: {
          silent: true,
          symbol: "none",
          lineStyle: { color: "var(--ui-soft)", type: "dashed", width: 1, opacity: 0.75 },
          label: { show: false },
          data: markerData,
        },
      } : {}),
    }],
  };
}

export function renderLineChart(
  id: string,
  points: Point[],
  key: string,
  options: LineChartOptions,
  name = options.ariaLabel,
): void {
  const originalPoints = points;
  registerRangedChart(id, () => renderLineChart(id, originalPoints, key, options, name));
  const displayPoints = originalPoints;
  const valueCount = displayPoints.filter((point) => valueOf(point, key) != null).length;
  const target = targetFor(id);
  if (!target) return;
  setTimeSeriesContext(target, displayPoints, [key], {
    dateKey: options.dateKey,
    endDateKey: options.endDateKey,
    sourceLabel: options.sourceLabel,
    unit: options.unit,
    localRange: options.localRange,
    referenceLabel: options.referenceLine?.label
      ? `Crta · ${options.referenceLine.context ?? options.referenceLine.label}`
      : "",
  });
  const formatValue = options.formatValue ?? numberFormat(1).format;
  setChartInspector(target, name, displayPoints, options.dateKey ?? "date", [{
    label: `${name}${options.unit ? ` (${options.unit.trim()})` : ""}`,
    value: (point) => {
      const value = valueOf(point, key);
      return value == null ? "—" : `${formatValue(value)}${options.unit ?? ""}`;
    },
    exportValue: (point) => exportNumber(point, key),
  }], options.endDateKey, options.localRange ? "Dnevni podaci i CSV" : undefined);
  const chartTarget = prepareTarget(id, displayPoints, options.ariaLabel, options.height ?? 150, valueCount, options.localRange ? 1 : 2);
  if (!chartTarget) return;
  const chart = echarts.getInstanceByDom(chartTarget);
  draw(chart, makeLineOption(displayPoints, key, options, name), { notMerge: true, lazyUpdate: true });
  if (chart) {
    bindTimeSeriesInteractions(
      chart,
      chartTarget,
      displayPoints,
      options.dateKey ?? "date",
      options.endDateKey,
      (point) => {
        const value = valueOf(point, key);
        return `${name}: ${value == null ? "nema podatka" : `${formatValue(value)}${options.unit ?? ""}`}`;
      },
      false,
      options.onMeasuredPointSelected?{keys:[key],select:options.onMeasuredPointSelected,
        inspect:options.onPointInspected,localCursor:options.localCursor,inspectUnmeasured:options.visualBridge,annotations:options.annotations!==false}:undefined
    );
  }
}

export function renderEcgWaveform(
  id: string,
  samples: Array<number | null>,
  sampleRate: number,
  sampleStride: number,
  durationSeconds: number | null,
  ariaLabel: string,
  sampleIndices?: number[],
): void {
  const points = samples.map((value, index) => {
    const sourceIndex = sampleIndices?.[index] ?? index * sampleStride;
    return { value, seconds: sampleRate > 0 ? sourceIndex / sampleRate : sourceIndex };
  });
  const measured = points.filter(point => point.value != null).length;
  const timeDigits = Math.max(1, Math.min(6, Math.ceil(Math.log10(Math.max(1, sampleRate)))));
  const secondsLabel = (time: number) => time.toLocaleString("hr-HR", { maximumFractionDigits: timeDigits });
  const target = targetFor(id);
  if (!target) return;
  setChartContext(target, [
    durationSeconds == null ? "ECG signal" : `Trajanje ${durationSeconds.toLocaleString("hr-HR", { maximumFractionDigits: 1 })} s`,
    `${measured.toLocaleString("hr-HR")} prikazanih uzoraka`,
    "Garmin Connect",
  ]);
  const chartTarget = prepareTarget(id, points, ariaLabel, 175, measured);
  if (!chartTarget) return;
  const chart = echarts.getInstanceByDom(chartTarget);
  draw(chart, {
    animation: false,
    aria: { enabled: true, label: { description: ariaLabel } },
    grid: { top: 10, right: 9, bottom: 25, left: 36, containLabel: false },
    tooltip: {
      ...tooltipBase,
      trigger: "axis",
      axisPointer: { type: "line", lineStyle: { color: "var(--ui-blue)", opacity: 0.55 } },
      formatter: (raw: unknown) => {
        const params = Array.isArray(raw) ? raw[0] : raw;
        if (typeof params !== "object" || params === null) return "";
        const index = Number((params as { dataIndex?: unknown }).dataIndex);
        const point = points[index];
        if (!point) return "";
        const stamp = secondsLabel(point.seconds);
        return point.value == null ? `${stamp} s · nema uzorka` : `${stamp} s · uzorak <b>${String(point.value).replace(".", ",")}</b>`;
      },
    },
    xAxis: {
      type: "value",
      min: points[0]?.seconds,
      max: points.reduce((last, point) => point.value != null ? point.seconds : last, points[0]?.seconds),
      splitNumber: 5,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: gridColor } },
      axisLabel: { color: textColor, fontSize: axisFont, formatter: (value: number) => `${secondsLabel(value)} s` },
    },
    yAxis: {
      type: "value",
      scale: true,
      splitNumber: 3,
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: { show: false },
      splitLine: { lineStyle: { color: gridColor, width: 1 } },
    },
    series: [{
      name: "Garmin ECG uzorci",
      type: "line",
      data: points.map(point => [point.seconds, point.value]),
      connectNulls: false,
      showSymbol: true,
      showAllSymbol: true,
      symbolSize: (_value: unknown, params: { dataIndex: number }) => {
        const i = params.dataIndex;
        return samples[i] != null && samples[i - 1] == null && samples[i + 1] == null ? 3 : 0;
      },
      smooth: false,
      lineStyle: { color: "var(--ui-blue)", width: 1.35 },
      emphasis: { disabled: true },
    }],
  }, { notMerge: true, lazyUpdate: true });
  if (durationSeconds != null) chartTarget.setAttribute("aria-label", `${ariaLabel}; ${durationSeconds} sekundi`);
}

export function renderIntradayLineChart(
  id: string,
  points: Point[],
  key: string,
  options: IntradayLineChartOptions,
  name = options.ariaLabel,
): void {
  const valueCount = points.filter((point) => valueOf(point, key) != null).length;
  const target = targetFor(id);
  if (!target) return;
  const times = points.map((point) => String(point.time ?? "")).filter(Boolean);
  setChartContext(target, [
    times.length ? `Tijek ${times[0]} – ${times[times.length - 1]}` : "Tijek dana",
    `${valueCount} od ${points.length} uzoraka s podatkom`,
    options.unit ? `Jedinica ${options.unit.trim()}` : "",
    options.sourceLabel ?? "",
  ]);
  const chartTarget = prepareTarget(id, points, options.ariaLabel, options.height ?? 155, valueCount);
  if (!chartTarget) return;
  const chart = echarts.getInstanceByDom(chartTarget);
  const formatValue = options.formatValue ?? ((value: number) => value.toLocaleString("hr-HR", { maximumFractionDigits: 0 }));
  const labels = points.map((point) => String(point.time ?? ""));
  const interval = Math.max(0, Math.ceil(points.length / 6) - 1);
  draw(chart, {
    animation: false,
    aria: { enabled: true, label: { description: options.ariaLabel } },
    grid: { top: 12, right: 10, bottom: 24, left: 34, containLabel: false },
    tooltip: {
      ...tooltipBase,
      trigger: "axis",
      axisPointer: { type: "line", lineStyle: { color: options.color, opacity: 0.55 } },
      formatter: (raw: unknown) => {
        const params = Array.isArray(raw) ? raw[0] : raw;
        if (typeof params !== "object" || params === null) return "";
        const dataIndex = Number((params as { dataIndex?: unknown }).dataIndex);
        const point = points[dataIndex];
        if (!point) return "";
        const value = valueOf(point, key);
        return `${String(point.time ?? "—")} · <span style="color:${options.color}">●</span> ${name}: <b>${value == null ? "—" : `${formatValue(value)}${options.unit ?? ""}`}</b>`;
      },
    },
    xAxis: {
      type: "category",
      data: labels,
      boundaryGap: false,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: gridColor } },
      axisLabel: { color: textColor, fontSize: axisFont, hideOverlap: true, interval },
    },
    yAxis: {
      type: "value",
      min: 0,
      max: 100,
      interval: 25,
      axisTick: { show: false },
      axisLine: { show: false },
      splitLine: { lineStyle: { color: gridColor, width: 1 } },
      axisLabel: { color: textColor, fontSize: axisFont },
    },
    series: [{
      name,
      type: "line",
      data: points.map((point) => valueOf(point, key)),
      connectNulls: false,
      smooth: 0.12,
      showSymbol: points.length <= 24,
      symbolSize: 5,
      lineStyle: { color: options.color, width: 2.5, cap: "round" },
      itemStyle: { color: options.color, borderColor: "var(--ui-inset)", borderWidth: 2 },
      areaStyle: { color: options.color, opacity: 0.08 },
      emphasis: { focus: "series", scale: 1.25, lineStyle: { width: 3.5 } },
    }],
  } as EChartsOption, { notMerge: true, lazyUpdate: true });
}

export function renderActivityMetric(
  id: string,
  points: Point[],
  key: string,
  color: string,
  unit: string,
  formatValue: ValueFormatter,
  ariaLabel: string,
  axis?: {duration:number; selection:[number,number] | null} | null,
): void {
  const series = activityTraceSeries(points,key);
  const target = targetFor(id);
  if (!target) return;
  setChartContext(target, [
    "Tijekom odabrane aktivnosti",
    `${series.count.toLocaleString("hr-HR")} uzoraka`,
    `Jedinica ${unit}`,
    "Garmin aktivnost",
  ]);
  const chartTarget = prepareTarget(id, points, ariaLabel, 200, series.count);
  if (!chartTarget) return;
  chartTarget.setAttribute("aria-description", `Vodoravna os prikazuje proteklo vrijeme, okomita os prikazuje ${unit}. Točke su dostupne samo ako ih Garmin zabilježi.`);
  if(axis?.selection)chartTarget.setAttribute("aria-description",chartTarget.getAttribute("aria-description")+" Odabrani raspon: "+axis.selection.join("–")+" s od početka.");
  chartTarget.removeAttribute("aria-keyshortcuts");
  const chart = echarts.getInstanceByDom(chartTarget);

  draw(chart, {
    animation: false,
    aria: { enabled: true, label: { description: ariaLabel } },
    grid: { top: 12, right: 10, bottom: 30, left: 46 },
    tooltip: {
      ...tooltipBase,
      trigger: "axis",
      axisPointer: { type: "line", lineStyle: { color, opacity: 0.55 } },
      formatter: (raw: unknown) => {
        const item = Array.isArray(raw) ? raw[0] : raw;
        if (typeof item !== "object" || item === null) return "";
        const value = item as { value?: unknown };
        const pair = Array.isArray(value.value) ? value.value : [];
        const seconds = Number(pair[0]);
        const metricValue = pair[1]==null ? NaN : Number(pair[1]);
        const elapsed = Number.isFinite(seconds) ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}` : "—";
        return `${elapsed} · ${Number.isFinite(metricValue) ? `${formatValue(metricValue)} ${unit}` : "nema uzorka"}`;
      },
    },
    xAxis: {
      type: "value",
      ...(axis ? {min:0} : {}),
      max:series.lastElapsed??undefined,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: gridColor } },
      axisLabel: { color: textColor, fontSize: axisFont, hideOverlap: true, formatter: (rawSeconds: number) => { const seconds=Math.max(0,Math.round(Number(rawSeconds)));return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,"0")}`; } },
      splitLine: { show: false },
    },
    yAxis: {
      type: "value",
      name: unit,
      nameTextStyle: { color: textColor, fontSize: axisFont },
      scale: true,
      splitNumber: 4,
      axisTick: { show: false },
      axisLine: { show: false },
      splitLine: { lineStyle: { color: gridColor } },
      axisLabel: { color: textColor, fontSize: axisFont, formatter: (value: number) => `${formatValue(Number(value))}` },
    },
    series: [{
      name: ariaLabel,
      type: "line",
      data: series.data,
      markArea: axis?.selection ? {silent:true,itemStyle:{color:'rgba(166,187,198,0.2)'},data:[[{xAxis:axis.selection[0]},{xAxis:axis.selection[1]}]]} : undefined,
      showSymbol: series.showSymbol,
      symbolSize: series.symbolSize,
      connectNulls: false,
      smooth: false,
      lineStyle: { color, width: 2.4, cap: "round" },
      itemStyle: { color, borderColor: "var(--ui-inset)", borderWidth: 2 },
      areaStyle: { color, opacity: 0.08 },
      emphasis: { focus: "series", scale: 1.2, lineStyle: { width: 3.4 } },
    }],
  } as EChartsOption, { notMerge: true, lazyUpdate: true });
}

export function renderPairLineChart(
  id: string,
  points: Point[],
  keyA: string,
  keyB: string,
  colorA: string,
  colorB: string,
  labelA: string,
  labelB: string,
  ariaLabel: string,
  context: PairChartOptions = {},
): void {
  const originalPoints = points;
  registerRangedChart(id, () => renderPairLineChart(id, originalPoints, keyA, keyB, colorA, colorB, labelA, labelB, ariaLabel, context));
  const displayPoints = originalPoints;
  const valueCountA = displayPoints.filter((point) => valueOf(point, keyA) != null).length;
  const valueCountB = displayPoints.filter((point) => valueOf(point, keyB) != null).length;
  const target = targetFor(id);
  if (!target) return;
  setTimeSeriesContext(target, displayPoints, [keyA, keyB], context);
  const formatInspectorValue = (value: number | null) => value == null
    ? "—"
    : `${numberFormat(1).format(value)}${context.unit ? ` ${context.unit}` : ""}`;
  setChartInspector(target, ariaLabel, displayPoints, context.dateKey ?? "date", [
    { label: labelA, value: (point) => formatInspectorValue(valueOf(point, keyA)), exportValue: (point) => exportNumber(point,keyA) },
    { label: labelB, value: (point) => formatInspectorValue(valueOf(point, keyB)), exportValue: (point) => exportNumber(point,keyB) },
  ], context.endDateKey, context.localRange ? "Dnevni podaci i CSV" : undefined);
  const chartTarget = prepareTarget(id, displayPoints, ariaLabel, 150, Math.max(valueCountA, valueCountB), context.localRange ? 1 : 2);
  if (!chartTarget) return;
  const chart = echarts.getInstanceByDom(chartTarget);
  const base = makeLineOption(displayPoints, keyA, { color: colorA, ariaLabel, height: 150, dateKey: context.dateKey, endDateKey: context.endDateKey, localRange: context.localRange, annotations: context.annotations, visualBridge:context.visualBridge, localCursor:context.localCursor }, labelA);
  const baseSeries = Array.isArray(base.series) ? base.series[0] : undefined;
  draw(chart, {
    animation: false,
    ...base,
    legend: {
      show: true,
      bottom: 0,
      left: "center",
      itemWidth: 8,
      itemHeight: 8,
      textStyle: { color: textColor, fontSize: axisFont },
      data: [labelA, labelB],
    },
    grid: { top: 12, right: 8, bottom: 38, left: 42 },
    tooltip: {
      ...tooltipBase,
      trigger: "axis",
      axisPointer: { type: "line" },
      formatter: (raw: unknown) => {
        const first = Array.isArray(raw) ? raw[0] : raw;
        if (typeof first !== "object" || first === null) return "";
        const index = Number((first as { dataIndex?: unknown }).dataIndex);
        const point = displayPoints[index];
        if (!point) return "";
        const fmt = (value: number | null) => value == null ? (context.visualBridge ? "Bez zapisa" : "—") : numberFormat(1).format(value);
        return `${fullDate(point[context.dateKey ?? "date"])}<br/><span style="color:${colorA}">●</span> ${labelA}: <b>${fmt(valueOf(point, keyA))}</b><br/><span style="color:${colorB}">●</span> ${labelB}: <b>${fmt(valueOf(point, keyB))}</b>${context.annotations===false?"":annotationTooltip(point, context.dateKey ?? "date", context.endDateKey)}`;
      },
    },
    series: [
      { ...baseSeries, name: labelA, type: "line", data: displayPoints.map((point) => valueOf(point, keyA)), itemStyle: { color: colorA }, lineStyle: { color: colorA, width: 2.4 }, areaStyle: { color: colorA, opacity: 0.05 }, blur: { lineStyle: { opacity: 0.14 }, itemStyle: { opacity: 0.14 }, areaStyle: { opacity: 0.01 } }, emphasis: { focus: "series", lineStyle: { width: 3.6 } } },
      { ...baseSeries, name: labelB, type: "line", data: displayPoints.map((point) => valueOf(point, keyB)), ...(context.localRange?{showSymbol:displayPoints.length<=24||valueCountB===1}:{}), itemStyle: { color: colorB }, lineStyle: { color: colorB, width: 2.4 }, areaStyle: { color: colorB, opacity: 0.04 }, blur: { lineStyle: { opacity: 0.14 }, itemStyle: { opacity: 0.14 }, areaStyle: { opacity: 0.01 } }, emphasis: { focus: "series", lineStyle: { width: 3.6 } } },
    ],
  } as EChartsOption, { notMerge: true, lazyUpdate: true });
  if (chart) {
    bindTimeSeriesInteractions(
      chart,
      chartTarget,
      displayPoints,
      context.dateKey ?? "date",
      context.endDateKey,
      (point) => [keyA,keyB].map((k,i)=>`${i?labelB:labelA}: ${context.visualBridge&&valueOf(point,k)==null?"bez zapisa":formatInspectorValue(valueOf(point,k))}`).join("; "),
      false,
      context.onMeasuredPointSelected?{keys:[keyA,keyB],select:context.onMeasuredPointSelected,inspect:context.onPointInspected,localCursor:context.localCursor,inspectUnmeasured:context.visualBridge,annotations:context.annotations!==false}:undefined
    );
  }
}

export function renderTimelineSeriesChart(
  id: string,
  originalPoints: Point[],
  series: TimelineSeries[],
  options: TimelineChartOptions,
  title: string,
): void {
  registerRangedChart(id, () => renderTimelineSeriesChart(id, originalPoints, series, options, title));
  const dateKey = options.dateKey ?? "date";
  const displayPoints = originalPoints;
  const target = targetFor(id);
  if (!target) return;
  const seriesKeys = series.map((item) => item.key);
  setTimeSeriesContext(target, displayPoints, seriesKeys, {
    dateKey,
    endDateKey: options.endDateKey,
    sourceLabel: options.sourceLabel,
    unit: options.unit,
    localRange: options.localRange,
  });
  const valueCount = Math.max(0, ...series.map((item) => displayPoints.filter((point) => valueOf(point, item.key) != null).length));
  const formatValue = (item: TimelineSeries, value: number | null): string => {
    if (value == null) return "—";
    const formatted = (item.formatValue ?? numberFormat(1).format)(value);
    return `${formatted}${options.unit ? ` ${options.unit}` : ""}`;
  };
  setChartInspector(target, title, displayPoints, dateKey, series.map((item) => ({
    label: `${item.label}${options.unit ? ` (${options.unit})` : ""}`,
    value: (point) => formatValue(item, valueOf(point, item.key)),
    exportValue: (point) => exportNumber(point,item.key),
  })), options.endDateKey);
  const primary = series[0];
  if (!primary) {
    target.innerHTML = '<div class="empty-chart">Nema serija za prikaz.</div>';
    return;
  }
  const chartTarget = prepareTarget(id, displayPoints, options.ariaLabel, options.height ?? 230, valueCount, options.localRange ? 1 : 2);
  if (!chartTarget) {
    if(options.dateNavigation){options.dateNavigation.host.hidden=true;target.removeAttribute("aria-describedby");}
    return;
  }
  const chart = echarts.getInstanceByDom(chartTarget);
  const base = makeLineOption(displayPoints, primary.key, {
    color: primary.color,
    height: options.height ?? 230,
    dateKey,
    endDateKey: options.endDateKey,
    ariaLabel: options.ariaLabel,
    zoom: options.zoom ?? true,
    sourceLabel: options.sourceLabel,
    unit: options.unit ? ` ${options.unit}` : "",
    formatValue: primary.formatValue,
  }, primary.label);
  // On the load chart a four-item legend wraps on phones; keep it above the plot, away from dates and zoom.
  let selectedSeries=new Set(series.filter(item=>item.initiallySelected!==false).map(item=>item.label));
  const areaLegend=series.length>1 && series.some(item=>item.areaOpacity);
  draw(chart, {
    animation: false,
    ...base,
    legend: series.length > 1 ? {
      show: true,
      type: "plain",
      ...(areaLegend ? {top:0} : {bottom:0}),
      left: "center",
      itemWidth: 9,
      itemHeight: 9,
      itemGap: 8,
      textStyle: { color: textColor, fontSize: axisFont },
      data: series.map((item) => item.label),
      selected: Object.fromEntries(series.map((item) => [item.label, item.initiallySelected !== false])),
    } : undefined,
    grid: { top: areaLegend ? 45 : 12, right: 10, bottom: options.zoom === false ? 25 : 48, left: 48, containLabel: false },
    tooltip: {
      ...tooltipBase,
      trigger: "axis",
      axisPointer: { type: "line" },
      formatter: (raw: unknown) => {
        const params = Array.isArray(raw) ? raw : [raw];
        const first = params.find((item) => typeof item === "object" && item !== null) as { dataIndex?: unknown } | undefined;
        const index = Number(first?.dataIndex);
        const point = displayPoints[index];
        if (!point) return "";
        const start = String(point[dateKey] ?? "").slice(0, 10);
        const end = String((options.endDateKey && point[options.endDateKey]) ?? point[dateKey] ?? "").slice(0, 10);
        const dateLabel = end && end !== start ? `${fullDate(start)} – ${fullDate(end)}` : fullDate(start);
        const values = series.filter(item=>selectedSeries.has(item.label)).map((item) => `<br/><span style="color:${item.color}">●</span> ${escapeTooltip(item.label)}: <b>${escapeTooltip(formatValue(item, valueOf(point, item.key)))}</b>`).join("");
        return `${dateLabel}${values}${annotationTooltip(point, dateKey, options.endDateKey)}`;
      },
    },
    series: series.map((item) => ({
      name: item.label,
      type: "line",
      data: displayPoints.map((point) => valueOf(point, item.key)),
      connectNulls: item.joinMeasured === true,
      ...(item.areaOpacity ? {areaStyle:{color:item.color,opacity:item.areaOpacity}} : {}),
      smooth: 0.12,
      showSymbol: displayPoints.length <= 24,
      symbolSize: 4,
      lineStyle: { color: item.color, width: 2.2, cap: "round" },
      itemStyle: { color: item.color, borderColor: "var(--ui-inset)", borderWidth: 2 },
      blur: { lineStyle: { opacity: 0.14 }, itemStyle: { opacity: 0.14 } },
      emphasis: { focus: "series", scale: 1.2, lineStyle: { width: 3.6 } },
    })),
  } as EChartsOption, { notMerge: true, lazyUpdate: true });
  if (!chart) return;
  if (!options.dateNavigation) {
    chart.on("legendselectchanged",event=>{
      if(typeof event==="object" && event!==null && "selected" in event && event.selected && typeof event.selected==="object")
        selectedSeries=new Set(Object.entries(event.selected).filter(([,selected])=>selected===true).map(([name])=>name));
    });
    bindTimeSeriesInteractions(
      chart,chartTarget,displayPoints,dateKey,options.endDateKey,
      (point)=>series.map((item)=>`${item.label}: ${formatValue(item,valueOf(point,item.key))}`).join("; "),
    );
    return;
  }
  const {host,anchor}=options.dateNavigation;
  const previous=host.querySelector<HTMLButtonElement>('[data-timeline-step="-1"]');
  const next=host.querySelector<HTMLButtonElement>('[data-timeline-step="1"]');
  const firstDay=host.querySelector<HTMLTimeElement>('[data-timeline-start]');
  const lastDay=host.querySelector<HTMLTimeElement>('[data-timeline-end]');
  const separator=host.querySelector<HTMLElement>('[data-timeline-separator]');
  const valueReadout=host.querySelector<HTMLElement>('[data-timeline-value]');
  if(!previous||!next||!firstDay||!lastDay||!separator||!valueReadout){host.hidden=true;return;}
  const startOf=(point:Point)=>String(point[dateKey]??"").slice(0,10);
  const endOf=(point:Point)=>String((options.endDateKey&&point[options.endDateKey])??point[dateKey]??"").slice(0,10);
  const oldDay=host.dataset.anchor===anchor?host.dataset.endDay:null;
  const saved=oldDay?displayPoints.findIndex(point=>startOf(point)<=oldDay&&endOf(point)>=oldDay):-1;
  let index=saved>=0?saved:displayPoints.length-1;
  const controls=new AbortController();
  const update=(position:number,tip=false)=>{
    if(controls.signal.aborted||position<0||position>=displayPoints.length)return;
    const point=displayPoints[index=position];
    const start=startOf(point),end=endOf(point);
    const visible=series.filter(item=>selectedSeries.has(item.label));
    const haveValue=visible.some(item=>valueOf(point,item.key)!=null);
    const preview=haveValue?(series.length===1?formatValue(visible[0],valueOf(point,visible[0].key)):
      visible.map(item=>`${item.label}: ${formatValue(item,valueOf(point,item.key))}`).join(" · ")):
      (visible.length?"Bez zapisa":"Nijedna serija nije uključena");
    host.dataset.anchor=anchor;
    host.dataset.startDay=start;
    host.dataset.endDay=end;
    if(firstDay.dateTime!==start){firstDay.dateTime=start;firstDay.textContent=contextDate(start);}
    if(lastDay.dateTime!==end){lastDay.dateTime=end;lastDay.textContent=contextDate(end);}
    lastDay.hidden=separator.hidden=!end||end===start;
    if(valueReadout.textContent!==preview)valueReadout.textContent=preview;
    previous.setAttribute("aria-disabled",String(index===0));
    next.setAttribute("aria-disabled",String(index===displayPoints.length-1));
    host.hidden=false;
    // Keep the graph's keyboard description exact even if the chosen bucket has no measurements.
    const activeValues=visible.map(item=>`${item.label}: ${formatValue(item,valueOf(point,item.key))}`).join("; ");
    const longDate=end&&end!==start?`${fullDate(start)} – ${fullDate(end)}`:fullDate(start);
    chartTarget.setAttribute("aria-label",`${options.ariaLabel}. Odabrano: ${longDate}. ${activeValues || preview}`);
    if(tip){
      const seriesIndex=series.findIndex(item=>selectedSeries.has(item.label)&&valueOf(point,item.key)!=null);
      if(seriesIndex>=0) chart.dispatchAction({type:"showTip",seriesIndex,dataIndex:index});
      else chart.dispatchAction({type:"hideTip"});
    }
  };
  const blur=()=>chart.dispatchAction({type:"hideTip"});
  const keydown=(event:KeyboardEvent)=>{
    const targets:Record<string,number>={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:displayPoints.length-1};
    if(event.key==="Escape"){event.preventDefault();blur();return;}
    if(!Object.hasOwn(targets,event.key))return;
    event.preventDefault();
    update(targets[event.key],true);
  };
  // Only a stationary pointer click commits a local date; dragging/zooming never changes it.
  let down:{id:number;x:number;y:number}|null=null;
  const settings={capture:true,passive:true,signal:controls.signal};
  chartTarget.addEventListener("pointerdown",event=>{
    if(!event.isPrimary||event.button!==0){down=null;return;}
    down={id:event.pointerId,x:event.clientX,y:event.clientY};
  },settings);
  chartTarget.addEventListener("pointermove",event=>{
    if(down?.id===event.pointerId&&Math.hypot(event.clientX-down.x,event.clientY-down.y)>8)down=null;
  },settings);
  chartTarget.addEventListener("pointercancel",()=>{down=null;},settings);
  chartTarget.addEventListener("pointerleave",()=>{down=null;},settings);
  chartTarget.addEventListener("pointerup",event=>{
    const tracked=down;down=null;
    if(tracked?.id!==event.pointerId||Math.hypot(event.clientX-tracked.x,event.clientY-tracked.y)>8)return;
    const rect=chartTarget.getBoundingClientRect();
    const x=event.clientX-rect.left,y=event.clientY-rect.top;
    if(!chart.containPixel({gridIndex:0},[x,y]))return;
    const raw=chart.convertFromPixel({xAxisIndex:0},x);
    if(raw==null)return;
    const date=String(raw).slice(0,10);
    const targetIndex=/^\d{4}-\d{2}-\d{2}$/.test(date)?displayPoints.findIndex(point=>startOf(point)===date):Math.round(Number(raw));
    if(Number.isFinite(targetIndex))update(targetIndex,true);
  },settings);
  previous.addEventListener("click",()=>update(index-1,true),{signal:controls.signal});
  next.addEventListener("click",()=>update(index+1,true),{signal:controls.signal});
  chart.on("legendselectchanged",event=>{
    if(typeof event!=="object"||event===null||!("selected" in event)||typeof event.selected!=="object"||event.selected===null)return;
    selectedSeries=new Set(Object.entries(event.selected).filter(([,selected])=>selected===true).map(([name])=>name));
    update(index);
  });
  chartTarget.setAttribute("aria-description","Strelice pregledavaju dan ili tjedan u ovom grafu. Home i End vode na početak ili kraj. Escape zatvara prikaz vrijednosti.");
  chartTarget.setAttribute("aria-keyshortcuts","ArrowLeft ArrowRight Home End Escape");
  chartTarget.setAttribute("aria-describedby",host.id);
  chartTarget.removeAttribute("aria-live");
  // Reuse the chart's disposal path for local button, keyboard and pointer listeners.
  timeSeriesBindings.set(chartTarget,{click:()=>{},keydown,blur,gestures:controls});
  chartTarget.addEventListener("keydown",keydown);
  chartTarget.addEventListener("blur",blur);
  update(index);
}

export function renderCorrelationScatter(
  id: string,
  points: CorrelationPoint[],
  options: CorrelationChartOptions,
): void {
  const target = targetFor(id);
  if (!target) return;
  setChartContext(target, [
    options.observationUnit === "activity" ? `Aktivnosti s oba mjerenja: ${points.length.toLocaleString("hr-HR")}` : `${points.length.toLocaleString("hr-HR")} zajedničkih dana`,
    `X · ${options.xLabel}${options.xUnit ? ` (${options.xUnit})` : ""}`,
    `Y · ${options.yLabel}${options.yUnit ? ` (${options.yUnit})` : ""}`,
    options.sourceLabel ?? "",
  ]);
  setChartInspector(target, `${options.yLabel} prema ${options.xLabel}`, points, "date", [
    { label: `${options.xLabel}${options.xUnit ? ` (${options.xUnit})` : ""}`, value: (point) => `${options.xFormat(Number(point.x))}${options.xUnit ? ` ${options.xUnit}` : ""}`, exportValue: (point) => Number(point.x).toLocaleString("hr-HR", { maximumFractionDigits: 6 }) },
    { label: `${options.yLabel}${options.yUnit ? ` (${options.yUnit})` : ""}`, value: (point) => `${options.yFormat(Number(point.y))}${options.yUnit ? ` ${options.yUnit}` : ""}`, exportValue: (point) => Number(point.y).toLocaleString("hr-HR", { maximumFractionDigits: 6 }) },
  ]);
  const chartTarget = prepareTarget(id, points, `${options.yLabel} prema ${options.xLabel}`, 300, points.length);
  if (!chartTarget) return;
  chartTarget.setAttribute("aria-description", options.observationUnit === "activity" ? "Svaka točka označava jednu aktivnost s obje zabilježene mjere. Za pojedinačne zapise i CSV otvori tablicu." : "Svaka točka označava jedan datum sa zapisom za obje metrike. Zumiraj graf ili otvori tablicu za datume i CSV izvoz.");
  chartTarget.removeAttribute("aria-keyshortcuts");
  const chart = echarts.getInstanceByDom(chartTarget);
  const xs = points.map((point) => point.x);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const regressionData = options.regression && minX !== maxX
    ? [[minX, options.regression.slope * minX + options.regression.intercept], [maxX, options.regression.slope * maxX + options.regression.intercept]]
    : [];
  draw(chart, {
    animation: false,
    aria: { enabled: true, label: { description: `${options.yLabel} u odnosu na ${options.xLabel}, ${options.observationUnit === "activity" ? "po aktivnostima" : "po zajedničkim datumima"}` } },
    grid: { top: 18, right: 12, bottom: 48, left: 52, containLabel: true },
    tooltip: {
      ...tooltipBase,
      trigger: "item",
      formatter: (raw: unknown) => {
        if (typeof raw !== "object" || raw === null) return "";
        const index = Number((raw as { dataIndex?: unknown }).dataIndex);
        const point = points[index];
        if (!point) return "";
        return `${fullDate(point.date)}<br/><span style="color:${options.xColor}">●</span> ${escapeTooltip(options.xLabel)}: <b>${escapeTooltip(options.xFormat(point.x))}${options.xUnit ? ` ${escapeTooltip(options.xUnit)}` : ""}</b><br/><span style="color:${options.yColor}">●</span> ${escapeTooltip(options.yLabel)}: <b>${escapeTooltip(options.yFormat(point.y))}${options.yUnit ? ` ${escapeTooltip(options.yUnit)}` : ""}</b>${annotationTooltip(point, "date")}`;
      },
    },
    xAxis: {
      type: "value",
      name: `${options.xLabel}${options.xUnit ? ` · ${options.xUnit}` : ""}`,
      nameLocation: "middle",
      nameGap: 28,
      nameTextStyle: { color: textColor, fontSize: axisFont },
      scale: true,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: gridColor } },
      axisLabel: { color: textColor, fontSize: axisFont, formatter: (value: number) => options.xFormat(Number(value)), hideOverlap: true },
      splitLine: { show: false },
    },
    yAxis: {
      type: "value",
      name: `${options.yLabel}${options.yUnit ? ` · ${options.yUnit}` : ""}`,
      nameTextStyle: { color: textColor, fontSize: axisFont },
      scale: true,
      splitNumber: 4,
      axisTick: { show: false },
      axisLine: { show: false },
      splitLine: { lineStyle: { color: gridColor } },
      axisLabel: { color: textColor, fontSize: axisFont, formatter: (value: number) => options.yFormat(Number(value)), hideOverlap: true },
    },
    dataZoom: [{ type: "inside", xAxisIndex: 0, yAxisIndex: 0, zoomOnMouseWheel: false, moveOnMouseWheel: false }],
    series: [
      {
        name: options.observationUnit === "activity" ? "Aktivnosti" : "Zajednički datumi",
        type: "scatter",
        data: points.map((point) => ({ value: [point.x, point.y], date: point.date })),
        symbolSize: window.matchMedia("(pointer: coarse)").matches ? 12 : 9,
        itemStyle: { color: options.xColor, borderColor: "var(--ui-ink)", borderWidth: 1.2, opacity: 0.88 },
        blur: { itemStyle: { opacity: 0.16 } },
        emphasis: { focus: "self", scale: 1.45, itemStyle: { color: options.yColor, borderColor: "#ffffff", borderWidth: 2 } },
      },
      ...(regressionData.length ? [{
        name: "Linearna crta trenda",
        type: "line" as const,
        data: regressionData,
        showSymbol: false,
        silent: true,
        lineStyle: { color: options.yColor, width: 1.5, type: "dashed", opacity: 0.72 },
        tooltip: { show: false },
      }] : []),
    ],
  } as EChartsOption, { notMerge: true, lazyUpdate: true });
}

export function renderWeeklyVolume(id: string, points: Point[], sportLabel = "Trčanje"): void {
  const ariaLabel = `Tjedna udaljenost za ${sportLabel} u kilometrima`;
  const originalPoints = points;
  registerRangedChart(id, () => renderWeeklyVolume(id, originalPoints, sportLabel));
  const displayPoints = originalPoints;
  const values = displayPoints.map((point) => valueOf(point, "distanceKm"));
  const target = targetFor(id);
  if (!target) return;
  const firstWeek = displayPoints[0];
  const lastWeek = displayPoints.at(-1);
  const periodLabel = firstWeek?.start && (lastWeek?.end || lastWeek?.start)
    ? `${contextDate(firstWeek.start)} – ${contextDate(lastWeek.end ?? lastWeek.start)}`
    : undefined;
  setTimeSeriesContext(target, displayPoints, ["distanceKm"], { dateKey: "start", endDateKey: "end", periodLabel, sourceLabel: `Garmin aktivnosti · ${sportLabel}`, unit: "km" });
  setChartInspector(target, `Tjedna udaljenost · ${sportLabel}`, displayPoints, "start", [
    { label: "Udaljenost (km)", value: (point) => {
      const value = valueOf(point, "distanceKm");
      return value == null ? "—" : `${numberFormat(1).format(value)} km`;
    }, exportValue: (point) => exportNumber(point,"distanceKm") },
    { label: `${sportLabel} · aktivnosti`, value: (point) => point.count == null ? "—" : Number(point.count).toLocaleString("hr-HR"), exportValue: (point) => point.count == null ? "" : Number(point.count).toLocaleString("hr-HR") },
    { label: "Udaljenost · pokrivenost", value: (point) => point.distanceCoverage == null || point.activityCount == null ? "—" : `${Number(point.distanceCoverage).toLocaleString("hr-HR")}/${Number(point.activityCount).toLocaleString("hr-HR")} aktivnosti`, exportValue: (point) => point.distanceCoverage == null || point.activityCount == null ? "" : `${Number(point.distanceCoverage).toLocaleString("hr-HR")}/${Number(point.activityCount).toLocaleString("hr-HR")}` },
  ], "end");
  const chartTarget = prepareTarget(id, displayPoints, ariaLabel, 150, values.filter((value) => value != null).length);
  if (!chartTarget) return;
  const chart = echarts.getInstanceByDom(chartTarget);
  const labels = displayPoints.map((point) => String(point.start ?? ""));
  const chartValues = values;
  draw(chart, {
    animation: false,
    aria: { enabled: true, label: { description: ariaLabel } },
    grid: { top: 12, right: 8, bottom: 25, left: 42 },
    tooltip: {
      ...tooltipBase,
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (raw: unknown) => {
        const first = Array.isArray(raw) ? raw[0] : raw;
        if (typeof first !== "object" || first === null) return "";
        const index = Number((first as { dataIndex?: unknown }).dataIndex);
        const point = displayPoints[index];
        if (!point) return "";
        const distance = chartValues[index];
        const count = point.count == null ? "—" : Number(point.count).toLocaleString("hr-HR");
        const coverage=point.distanceCoverage==null||point.activityCount==null?"":`<br/>Udaljenost dostupna za ${Number(point.distanceCoverage).toLocaleString("hr-HR")}/${Number(point.activityCount).toLocaleString("hr-HR")} aktivnosti`;
        return `${fullDate(point.start)}<br/><b>${distance == null ? "—" : `${distance.toLocaleString("hr-HR", { maximumFractionDigits: 1 })} km`}</b> · ${count} aktivnosti · ${escapeTooltip(sportLabel)}${coverage}${annotationTooltip(point, "start", "end")}`;
      },
    },
    xAxis: {
      type: "category",
      data: labels,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: gridColor } },
      axisLabel: { color: textColor, fontSize: axisFont, hideOverlap: true, interval: Math.max(0, Math.ceil(displayPoints.length / 8) - 1), formatter: (value: string) => shortDate(value) },
    },
    yAxis: {
      type: "value",
      min: 0,
      splitNumber: 3,
      axisTick: { show: false },
      axisLine: { show: false },
      splitLine: { lineStyle: { color: gridColor } },
      axisLabel: { color: textColor, fontSize: axisFont, formatter: (value: number) => `${Math.round(value)} km` },
    },
    series: [{
      type: "bar",
      data: chartValues.map((value, index) => value == null ? null : ({ value, itemStyle: { color: index === chartValues.length - 1 ? "var(--ui-blue)" : "var(--ui-teal)", opacity: index === chartValues.length - 1 ? 1 : 0.78, borderRadius: [4, 4, 0, 0] } })),
      ...(annotationLines(displayPoints, "start", "end").length ? {
        markLine: { silent: true, symbol: "none", label: { show: false }, data: annotationLines(displayPoints, "start", "end") },
      } : {}),
      barMaxWidth: 24,
      emphasis: { focus: "series", itemStyle: { color: "var(--ui-teal)" } },
    }],
  } as EChartsOption, { notMerge: true, lazyUpdate: true });
  if (chart) bindTimeSeriesInteractions(chart, chartTarget, displayPoints, "start", "end", (point) => {
    const distance = valueOf(point, "distanceKm");
    const count = point.count == null ? null : Number(point.count);
    const coverage=point.distanceCoverage==null||point.activityCount==null?"":`; udaljenost dostupna za ${Number(point.distanceCoverage).toLocaleString("hr-HR")}/${Number(point.activityCount).toLocaleString("hr-HR")} aktivnosti`;
    return `Udaljenost · ${sportLabel}: ${distance == null ? "nema podatka" : `${distance.toLocaleString("hr-HR", { maximumFractionDigits: 1 })} km`}; aktivnosti: ${count == null || !Number.isFinite(count) ? "nema podatka" : count.toLocaleString("hr-HR")}${coverage}`;
  });
}

export function renderHeartRateZoneComparison(
  id: string,
  recent: Array<{ zone: number; seconds: number | null; percentage: number | null }>,
  previous: Array<{ zone: number; seconds: number | null; percentage: number | null }>,
): void {
  const periods = [previous, recent];
  const names = ["Z1 · oporavak", "Z2 · lagano", "Z3 · aerobno", "Z4 · prag", "Z5 · visoki intenzitet"];
  const legendNames = ["Z1", "Z2", "Z3", "Z4", "Z5"];
  const colors = ["#5bb6d0", "var(--ui-blue)", "#78bce8", "var(--ui-violet)", "#c79be8"];
  const target = prepareTarget(id, periods.flat(), "Usporedba vremena trčanja u pet Garminovih zona pulsa tijekom dva četverotjedna razdoblja", 205);
  if (!target) return;
  const chart = echarts.getInstanceByDom(target);
  const secondsText = (value: number | null) => value == null ? "—" : `${(value / 60).toLocaleString("hr-HR", { maximumFractionDigits: 0 })} min`;
  draw(chart, {
    animation: false,
    aria: { enabled: true, label: { description: "Usporedba raspodjele vremena trčanja u Garminovim zonama pulsa, posljednja četiri tjedna prema prethodna četiri" } },
    color: colors,
    grid: { top: 22, right: 12, bottom: 43, left: 38, containLabel: false },
    legend: { bottom: 0, left: "center", itemWidth: 9, itemHeight: 8, itemGap: 12, textStyle: { color: textColor, fontSize: axisFont }, data: legendNames },
    tooltip: {
      ...tooltipBase,
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (raw: unknown) => {
        const params = Array.isArray(raw) ? raw : [raw];
        const first = params[0];
        if (typeof first !== "object" || first === null) return "";
        const index = Number((first as { dataIndex?: unknown }).dataIndex);
        const period = periods[index];
        if (!period) return "";
        const total = period.reduce((sum, zone) => sum + (Number(zone.seconds) || 0), 0);
        const rows = period.map((zone) => {
          const name = names[Math.max(0, Math.min(names.length - 1, Number(zone.zone) - 1))];
          const pct = zone.percentage == null ? "—" : `${Number(zone.percentage).toLocaleString("hr-HR", { maximumFractionDigits: 1 })}%`;
          return `${name}: <b>${secondsText(zone.seconds)}</b> · ${pct}`;
        });
        const label = index === 1 ? "Posljednja 4 tjedna" : "Prethodna 4 tjedna";
        return `<b>${label}</b><br/>Ukupno ${secondsText(total || null)}<br/>${rows.join("<br/>")}`;
      },
    },
    xAxis: {
      type: "category",
      data: ["Prethodna 4 tjedna", "Posljednja 4 tjedna"],
      axisTick: { show: false },
      axisLine: { lineStyle: { color: gridColor } },
      axisLabel: { color: textColor, fontSize: axisFont, interval: 0, hideOverlap: true, lineHeight: 15 },
    },
    yAxis: {
      type: "value",
      min: 0,
      max: 100,
      splitNumber: 4,
      axisTick: { show: false },
      axisLine: { show: false },
      splitLine: { lineStyle: { color: gridColor } },
      axisLabel: { color: textColor, fontSize: axisFont, formatter: (value: number) => `${Math.round(value)}%` },
    },
    series: names.map((_, index) => ({
      name: legendNames[index],
      type: "bar",
      stack: "zone-share",
      barWidth: 44,
      emphasis: { focus: "series" },
      itemStyle: { borderColor: "rgba(8,15,19,.45)", borderWidth: 1, borderRadius: index === names.length - 1 ? [4, 4, 0, 0] : 0 },
      data: periods.map((period) => period[index]?.percentage ?? null),
    })),
  } as EChartsOption, { notMerge: true, lazyUpdate: true });
}
