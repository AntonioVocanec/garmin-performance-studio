<script lang="ts">
 import {perPiece,perHundred} from '../lib/declarationBasis';
 let {base,mass,label,change,required=false,invalid=false}:{base:string;mass:string;label:string;change:(v:string)=>void;required?:boolean;invalid?:boolean}=$props();
 let editing=$state(false),draft=$state('');
 const shown=$derived(editing?draft:perPiece(base,mass));
 function update(input:HTMLInputElement){
  editing=true; draft=input.value;
  const n=perHundred(draft,mass);
  input.setCustomValidity(n===null?'Unesi valjan nenegativan broj koji se može spremiti na 100 g.':'');
  if(n!==null)change(n);
 }
</script>
<input aria-label={label} aria-invalid={invalid || editing && perHundred(draft,mass)===null}
 inputmode="decimal" {required} value={shown} oninput={e=>update(e.currentTarget)}
 onblur={e=>{if(e.currentTarget.validity.valid)editing=false}} placeholder="-"/>
