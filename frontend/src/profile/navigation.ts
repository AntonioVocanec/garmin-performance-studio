// A navigation intent only; never stores personal data or nutrition settings.
let pending=false;
export function requestNutritionSettings(){pending=true;location.hash='#nutrition-overview';window.dispatchEvent(new Event('studio:nutrition-settings'));}
export function takeNutritionSettings(){const wanted=pending;pending=false;return wanted;}
export function cancelNutritionSettings(){pending=false;}
