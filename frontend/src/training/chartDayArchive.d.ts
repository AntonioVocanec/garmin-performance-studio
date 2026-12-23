export function rememberChartArchive(day:string,log:unknown):unknown;
export function peekChartArchive(day:string):unknown;
export function readChartArchive(day:string, options?:{refresh?:boolean;includeOlder?:boolean}):Promise<unknown>;