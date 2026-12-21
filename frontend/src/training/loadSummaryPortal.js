import {icon} from './ui.js'
import {mountSummaryGoals} from './summaryGoals.js'

const storageKey='performance-studio.training.summary.v1'
const tabs={
  indicators:['Pokazatelji',[
    ['week','Tjedni pokazatelji'],['energy','Dnevna potrošnja'],['goals','Ciljevi'],['status','Trenutačni Training Status'],['focus','Load Focus'],
    ['tolerance','Running Tolerance'],['endurance','Endurance Score'],['vo2','VO₂ Max']
  ]],
  presentation:['Prikaz',[]],
  sections:['Odjeljci',[
    ['zones','Vrijeme u HR zonama'],['volume','Napredak'],['ratios','Omjeri trčanja'],
    ['context','Runna i aktivnosti']
  ]]
}
const toolIcons={focus:'chart',tolerance:'activity',endurance:'gauge',vo2:'target'}
const known=new Set(Object.values(tabs).flatMap(([,choices])=>choices.map(([key])=>key)))
const defaults=()=>({version:1,expanded:false,hidden:[]})
function read(){
  try{
    const p=JSON.parse(localStorage.getItem(storageKey)||'null')
    if(p?.version===1){
      const updated={
        ...defaults(),expanded:p.expanded===true,
        hidden:[...new Set(Array.isArray(p.hidden)?p.hidden.filter(key=>known.has(key)&&key!=='energy'):[])],
        ...(p.energyVisible===true?{energyVisible:true}:{})
      }
      // Drop the former Sažetak trend setting; the independent Trendovi entry is always available.
      if(Array.isArray(p.hidden)&&p.hidden.includes('trend')){
        try{localStorage.setItem(storageKey,JSON.stringify(updated))}catch{ /* session-only */ }
      }
      return updated
    }
  }catch{ /* The portal remains usable when storage is disabled. */ }
  return defaults()
}
let state,root,analysis,form,empty,expand,customize,settings,tabbar,options,forced='',activeTab='indicators'
const scrollRepaint=()=>requestAnimationFrame(()=>window.dispatchEvent(new Event('resize')))
function persist(){
  try{localStorage.setItem(storageKey,JSON.stringify(state))}catch{ /* session-only */ }
}
function applyVisibility(){
  for(const node of root.querySelectorAll('[data-load-visibility]')){
    const section=node.dataset.loadVisibility
    node.hidden=section==='energy'?section!==forced&&state.energyVisible!==true:section!==forced&&state.hidden.includes(section)
  }
  form.hidden=![...form.querySelectorAll('[data-load-visibility]')].some(node=>!node.hidden)
  analysis.hidden=![...analysis.querySelectorAll('[data-load-visibility]')].some(node=>!node.hidden)
  expand.disabled=analysis.hidden
  empty.hidden=[...root.querySelectorAll('[data-load-visibility]')].some(node=>!node.hidden)
  scrollRepaint()
}
function applyExpansion(){
  for(const details of root.querySelectorAll('[data-load-expandable]'))details.open=state.expanded
  expand.setAttribute('aria-expanded',String(state.expanded))
  expand.innerHTML=icon('chevron',16)+(state.expanded?'Sažmi':'Proširi')
}
function setExpanded(open){
  state.expanded=open
  persist()
  applyExpansion()
}
function control({type,key,label,checked}) {
  const field=document.createElement('label')
  const input=document.createElement('input')
  input.type=type
  input.name=type==='radio'?'training-load-density':key
  input.value=key
  input.checked=checked
  field.append(label,input)
  return field
}
function showTab(key,focus=false){
  if(!(key in tabs))return
  activeTab=key
  for(const button of tabbar.querySelectorAll('[role=tab]')){
    const active=key===button.dataset.settingTab
    button.setAttribute('aria-selected',String(active))
    button.tabIndex=active?0:-1
    if(active&&focus)button.focus()
  }
  options.setAttribute('aria-labelledby','training-load-settings-tab-'+key)
  const controls=key==='presentation'?
    [['compact','Sažeti raspored'],['expanded','Prošireni raspored']].map(([value,label])=>
      control({type:'radio',key:value,label,checked:state.expanded===(value==='expanded')})):
    tabs[key][1].map(([value,label])=>control({type:'checkbox',key:value,label,checked:value==='energy'?state.energyVisible===true:!state.hidden.includes(value)}))
  options.replaceChildren(...controls)
}
function toggleSettings(open,focus=false){
  settings.hidden=!open
  customize.setAttribute('aria-expanded',String(open))
  if(open)showTab(activeTab,focus)
  else if(focus)customize.focus()
}
export const loadSummaryPortal={
  mount(){
    if(root)return
    root=document.getElementById('ps-summary')
    analysis=document.getElementById('training-load-analysis')
    form=document.getElementById('training-load-form')
    empty=document.getElementById('training-load-empty')
    expand=document.getElementById('training-load-expand')
    customize=document.getElementById('training-load-customize')
    settings=document.getElementById('training-load-settings')
    tabbar=settings.querySelector('[role=tablist]')
    options=document.getElementById('training-load-options')
    state=read()
    mountSummaryGoals()
    customize.innerHTML=icon('settings',16)+'Prilagodi'
    for(const node of root.querySelectorAll('[data-load-tool-icon]'))node.innerHTML=icon(toolIcons[node.dataset.loadToolIcon],18)
    for(const [key,[label]] of Object.entries(tabs)){
      const button=document.createElement('button')
      button.type='button'
      button.setAttribute('role','tab')
      button.setAttribute('aria-controls',options.id)
      button.id='training-load-settings-tab-'+key
      button.dataset.settingTab=key
      button.textContent=label
      tabbar.append(button)
    }
    options.setAttribute('role','tabpanel')
    expand.onclick=()=>setExpanded(!state.expanded)
    customize.onclick=()=>toggleSettings(settings.hidden,true)
    tabbar.onclick=e=>{const key=e.target.closest('button')?.dataset.settingTab;if(key)showTab(key)}
    tabbar.onkeydown=e=>{
      const names=Object.keys(tabs)
      const index=names.indexOf(activeTab)
      const next=e.key==='Home'?0:e.key==='End'?names.length-1:e.key==='ArrowRight'?(index+1)%names.length:
        e.key==='ArrowLeft'?(index+names.length-1)%names.length:-1
      if(next>=0){e.preventDefault();showTab(names[next],true)}
    }
    options.onchange=e=>{
      const field=e.target
      if(!(field instanceof HTMLInputElement))return
      if(field.type==='radio')setExpanded(field.value==='expanded')
      else if(known.has(field.value)){
        // A temporary direct-link override must not defeat the user's choice.
        forced=''
        if(field.value==='energy'){
          if(field.checked)state.energyVisible=true
          else delete state.energyVisible
        }else{
          state.hidden=state.hidden.filter(key=>key!==field.value)
          if(!field.checked)state.hidden.push(field.value)
        }
        persist()
        applyVisibility()
      }
    }
    settings.querySelector('[data-load-pref-done]').onclick=()=>toggleSettings(false,true)
    settings.querySelector('[data-load-pref-reset]').onclick=()=>{
      forced=''
      state=defaults()
      persist()
      applyVisibility()
      applyExpansion()
      showTab(activeTab)
    }
    settings.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();toggleSettings(false,true)}})
    root.addEventListener('toggle',event=>{
      if(event.target instanceof HTMLDetailsElement&&event.target.open)scrollRepaint()
    },true)
    showTab(activeTab)
    applyVisibility()
    applyExpansion()
  },
  revealFragment(id){
    if(!root)return
    const node=document.getElementById(id)
    const group=node?.closest('[data-load-visibility]')
    // Bookmarks stay useful even if the viewer normally hides that section.
    forced=group&&root.contains(group)?group.dataset.loadVisibility:''
    applyVisibility()
    const disclosure=node?.closest('details[data-load-expandable]')
    if(disclosure&&root.contains(disclosure))disclosure.open=true
  }
}

