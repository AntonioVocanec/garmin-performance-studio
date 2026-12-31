import type {AiRecipeBrief,AiTurn,AiRecipeDraft} from '../lib/nutritionApi';

export function recipeForm(brief?:AiRecipeBrief){
  return {
    portions:brief?.portions??'2',portionMode:brief?.portionMode??'count',
    cookedMass:brief?.cookedMassGrams??'',servingMass:brief?.portionMassGrams??'',
    meal:brief?.category??'lunch',notes:'',preferences:brief?.preferences??[],
    stockOnly:!!brief?.stockOnly,calories:brief?.kcalPerPortion,minutes:brief?.maxMinutes,
    method:brief?.method??'' as const,
  };
}

export interface RecipeChatSession {
  form: ReturnType<typeof recipeForm>;
  threadId?:string;
  turns:AiTurn[];
  undo?:{id:string;recipe:AiRecipeDraft['recipe']};
}

export function newRecipeChat():RecipeChatSession {
  return {form:recipeForm(),turns:[]};
}
