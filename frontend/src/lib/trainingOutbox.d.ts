export type TrainingPatch = {intent?:string; feeling?:string; reportedAt?:string|null};
declare global {
  interface Window {
    trainingOutbox: {
      tag:string;
      pending(day:string):Promise<TrainingPatch>;
      save(day:string,patch:TrainingPatch):Promise<boolean>;
      wake():Promise<void>;
    };
  }
}
