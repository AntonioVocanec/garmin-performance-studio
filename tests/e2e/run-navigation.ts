import {expect, type Locator} from '@playwright/test';

export async function runTab(panel:Locator,name:'Pregled'|'Dionice'|'Pokazatelji'|'Usporedba'){
  const tab=panel.getByRole('tab',{name,exact:true});
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected','true');
}

export async function compareRuns(panel:Locator,mode:'similar'|'journey'|'interval'|'questions'|'expected'|'direct'){
  await runTab(panel,'Usporedba');
  const picker=panel.getByLabel('Način usporedbe',{exact:true});
  await picker.selectOption(mode);
  await expect(picker).toHaveValue(mode);
}

export async function runMetrics(panel:Locator,group:'uvjeti'|'recovery'|'puls'){
  await runTab(panel,'Pokazatelji');
  const picker=panel.getByLabel('Skupina pokazatelja',{exact:true});
  await picker.selectOption(group);
  await expect(picker).toHaveValue(group);
}
