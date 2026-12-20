export interface ChartDateStepValue {day:string;previous:boolean;next:boolean;detail?:string;active?:boolean}
export function createChartDateSteps(host:HTMLElement,options:{onStep:(direction:-1|1)=>void;label?:string}):{
  set(value:ChartDateStepValue):void;hide():void;destroy():void;
};
