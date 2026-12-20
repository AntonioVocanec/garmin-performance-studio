export type ChartDaySelection={anchor:string;day:string;measured:boolean;evidenceIds?:(string|number)[]};
export interface ChartDayPicker {select(selection:ChartDaySelection):Promise<void>;reset():void;destroy():void;}
export function createChartDayActivities(host:HTMLElement,options:{mode:'running'|'hill-run'|'load'}):ChartDayPicker;
