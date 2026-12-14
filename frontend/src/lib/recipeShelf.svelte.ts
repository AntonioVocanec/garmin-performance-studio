import {nutritionApi,type Recipe} from './nutritionApi';

// One catalogue for the two simulations in a mounted Trends view.
export class RecipeShelf {
  recipes=$state.raw<Recipe[]>([]);
  busy=$state(false);
  failed=$state(false);
  stamp=$state('');
  requested=$state(false);
  private controller?:AbortController;

  request=()=>{ this.requested=true };
  cancel=()=>{ this.controller?.abort() };
  refresh=async()=>{
    this.cancel();
    const ctrl=this.controller=new AbortController();
    this.busy=true;
    this.failed=false;
    try{
      const data=await nutritionApi<Recipe[]>('/recipes','GET',undefined,ctrl.signal);
      if(ctrl.signal.aborted)return;
      this.recipes=data;
      this.stamp=new Date().toLocaleTimeString('hr-HR',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Zagreb'});
    }catch{
      if(!ctrl.signal.aborted){this.failed=true;this.recipes=[]}
    }finally{
      if(!ctrl.signal.aborted)this.busy=false;
    }
  };
}
