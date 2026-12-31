// @ts-nocheck -- isolated archive renderer, preserving the existing typed API boundary.
import {mount} from 'svelte';
import LabFiles from './LabFiles.svelte';
import {analyzeBloodLabPdfs, correctBloodLabResult, deleteBloodLabReport, getBloodLabReports,
  labArchiveRevisionKey, readLabRevision, saveBloodLabReport} from '../lib/api';
import {viewIsActive, whenDashboardView} from '../lib/dashboardViews';

export function startLab(initial, {num, escapeHtml, weekdayDate, fmtIsoDay, fmtDateTime}, settled) {
  const $ = id => document.getElementById(id);
  // An archive can span many years. Show the year unless a single surrounding report already identifies it.
  const bloodHistoryDate=new Intl.DateTimeFormat("hr-HR",{weekday:"short",day:"2-digit",month:"2-digit",year:"numeric",timeZone:"UTC"});
  // Archive operation times use the viewer's local clock; choose their calendar day from the same instant.
  // Source report dates are date-only and continue to use fmtBloodDay.
  const fmtBloodEventDay=v=>{
    if(typeof v!=="string"||!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(v))return fmtIsoDay(String(v||"").slice(0,10));
    const instant=new Date(v);
    return Number.isFinite(instant.valueOf())?weekdayDate.format(instant):fmtIsoDay(String(v||"").slice(0,10));
  };
  const parsedBloodDay=v=>{
    if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return null;
    const d=new Date(v+"T12:00:00Z");
    return Number.isFinite(d.valueOf())&&d.toISOString().slice(0,10)===v?d:null;
  };
  const fmtBloodDay=(v,context=null)=>{
    const date=parsedBloodDay(v);
    if(!date)return "Datum nije o\u010ditan";
    return parsedBloodDay(context)?.getUTCFullYear()===date.getUTCFullYear()?fmtIsoDay(v):bloodHistoryDate.format(date);
  };
  let bloodLabAnalysis=null,bloodLabAiConfigured=false,bloodLabBusy=false,bloodLabSaving=false,bloodLabCheckingSelection=false,bloodLabFiles=[];
  // A new reviewed analysis is a new intent. Retrying the same preview is not.
  let bloodLabSaveOperation="";
  const newBloodLabSaveOperation=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");
  const bloodLabHistory=$("blood-lab-history"),bloodLabReview=$("blood-lab-review"),bloodLabStatus=$("blood-lab-status"),bloodLabAnalyzeButton=$("blood-lab-analyze");
  // Only the most recent user action may publish to the shared Lab notice.
  let bloodNoticeSequence=0,bloodNoticeText=bloodLabStatus.textContent||"",bloodNoticeError=false,bloodDraftDiscarded=false;
  const renderBloodNotice=()=>{
    const warning=bloodDraftDiscarded?"Nespremljeni ispravak više nije otvoren jer je rezultat u međuvremenu izmijenjen ili uklonjen. Provjeri osvježenu arhivu.":"";
    bloodLabStatus.className=bloodNoticeError||bloodDraftDiscarded?"journal-status error":"journal-status";
    bloodLabStatus.textContent=[bloodNoticeText,warning].filter(Boolean).join(" ");
  };
  const beginBloodNotice=()=>{
    const operation=++bloodNoticeSequence;
    if(bloodDraftDiscarded){bloodDraftDiscarded=false;renderBloodNotice()}
    return (message,isError=false)=>{
      if(operation!==bloodNoticeSequence)return;
      bloodNoticeText=message;bloodNoticeError=isError;renderBloodNotice();
    };
  };
  const syncBloodLabControls=()=>{
    const locked=bloodLabBusy||bloodLabSaving||bloodLabCheckingSelection||Boolean(bloodLabAnalysis);
    $("blood-lab-file").disabled=locked;$("blood-lab-consent").disabled=locked;
    selection.update(bloodLabFiles, locked);
    bloodLabAnalyzeButton.disabled=locked||!bloodLabAiConfigured||!bloodLabFiles.length||!$("blood-lab-consent").checked;
  };
  const selection=mount(LabFiles, {target:$("blood-lab-files"), props:{format:num, onremove(file){
    if(bloodLabBusy||bloodLabCheckingSelection||bloodLabAnalysis||!bloodLabFiles.includes(file))return;
    const notice=beginBloodNotice();
    bloodLabFiles=bloodLabFiles.filter(item=>item!==file);
    $("blood-lab-consent").checked=false;
    syncBloodLabControls();
    notice(bloodLabFiles.length?`Odabrano PDF nalaza: ${num(bloodLabFiles.length)}. Potvrdi slanje AI analizi.`:"Dodaj PDF nalaze za zajedničku analizu.");
  }}});
  const parseLabNumeric=value=>{
    const raw=String(value??"").trim();
    // A single punctuation mark between digits is decimal, never an implicit
    // thousands separator. Grouped forms require complete, consistent triplets.
    const sign=/^[+\u2212-]/.test(raw)?raw[0]:"",body=sign?raw.slice(1):raw;
    let digits;
    if(/^\d+(?:[.,]\d+)?$/.test(body))digits=body.replace(",",".");
    else if(/^\d{1,3}([ '\u00a0\u202f\u2019])\d{3}(?:\1\d{3})*(?:[.,]\d+)?$/.test(body))
      digits=body.replace(/[ '\u00a0\u202f\u2019]/g,"").replace(",",".");
    else if(/^\d{1,3}(?:\.\d{3})+,\d+$/.test(body)||/^\d{1,3}(?:\.\d{3}){2,}$/.test(body))
      digits=body.replace(/\./g,"").replace(",",".");
    else if(/^\d{1,3}(?:,\d{3})+\.\d+$/.test(body)||/^\d{1,3}(?:,\d{3}){2,}$/.test(body))
      digits=body.replace(/,/g,"");
    else return null;
    const number=Number((sign==="-"||sign==="\u2212"?"-":"")+digits);
    return Number.isFinite(number)?number:null;
  };
  // Keep the original reading and explanations; use the existing notices for a changed review.
  const bloodEditText=value=>String(value??"").trim();
  const bloodStaleNote=(message,stale,editable)=>stale||editable
    ?`<div class="blood-result-stale"${stale?"":" hidden"}>${escapeHtml(message)}</div>`:"";
  const bloodSourceFlagTone=flag=>{
    // A source flag is free text. Only style an entire recognized affirmative label.
    // Negations, local abbreviations and other ambiguous source wording stay neutral.
    const flagLabel=flag.normalize("NFC").toLocaleLowerCase("hr-HR").replace(/\s+/gu," ").replace(/[.!]$/u,"").trim();
    return /^(?:critical(?: (?:high|low|value|result))?|panic(?: value)?|hitno|kritično|kritična vrijednost|kritičan nalaz)$/u.test(flagLabel)?"alert":
      /^(?:high|low|abnormal|visok[oa]?|nizak|nisk[ao]|povišen[ao]?|snižen[ao]?|iznad|ispod|(?:iznad|ispod) (?:referentnog raspona|granice)|(?:above|below) (?:the )?reference (?:interval|range))$/u.test(flagLabel)?"caution":"";
  };
  const renderBloodLabResult=(item,index,editable=false,documents=[],dateContext=null)=>{
    const confidence={high:"AI procjena · visoka sigurnost",medium:"AI procjena · srednja sigurnost",low:"AI procjena · niska sigurnost"}[item.confidence]||"AI procjena · provjeri zapis";
    const flag=String(item.labFlag||"").trim();
    const tag=flag?'<span class="blood-result-tag" data-tone="'+bloodSourceFlagTone(flag)+'">'+escapeHtml(flag)+'</span>':'<span class="blood-result-tag">Bez oznake na nalazu</span>';
    const name=editable?`<input aria-label="Naziv analize ${index+1}" data-blood-index="${index}" data-blood-field="testName" value="${escapeHtml(item.testName)}">`:`<strong>${escapeHtml(item.testName)}</strong>`;
    const value=editable?`<input aria-label="Vrijednost ${escapeHtml(item.testName)}" data-blood-index="${index}" data-blood-field="valueText" value="${escapeHtml(item.valueText)}">`:`<b>${escapeHtml(item.valueText)}${item.unit?` ${escapeHtml(item.unit)}`:""}</b>`;
    const unit=editable?`<input aria-label="Jedinica ${escapeHtml(item.testName)}" data-blood-index="${index}" data-blood-field="unit" value="${escapeHtml(item.unit||"")}" placeholder="Jedinica">`:"";
    const reference=editable?`<input aria-label="Referentni raspon ${escapeHtml(item.testName)}" data-blood-index="${index}" data-blood-field="referenceRange" value="${escapeHtml(item.referenceRange||"")}" placeholder="Raspon nije očitan">`:`<span>Raspon: ${escapeHtml(item.referenceRange||"nije naveden")}</span>`;
    const source=documents.find(doc=>doc.documentNumber===item.sourceDocument),sourceDate=item.reportDate||source?.reportDate,sourceLab=item.laboratory||source?.laboratory;
    const provenance=item.sourceDocument?`<div class="blood-result-source"><b>Nalaz ${num(item.sourceDocument)}</b><span>${sourceDate?escapeHtml(fmtBloodDay(sourceDate,dateContext)):"Datum nije očitan"}${sourceLab?` · ${escapeHtml(sourceLab)}`:""}</span></div>`:"";
    const staleNote=bloodStaleNote("Vrijednost je ispravljena nakon analize. AI objašnjenje odnosi se na raniji prijepis i treba ga ponovno provjeriti.",item.interpretationStale,editable);
    return `<article class="blood-result" data-confidence="${escapeHtml(item.confidence||"low")}">${provenance}<div class="blood-result-top">${name}${tag}</div><div class="blood-result-value">${value}${unit||reference}</div>${editable?`<label class="blood-result-reference">Referentni raspon${reference}</label>`:""}${staleNote}<p>${escapeHtml(item.interpretation||"Nema dodatnog objašnjenja.")}</p><div class="blood-result-meta"><span>${escapeHtml(confidence)}${item.needsReview?" · traži provjeru":""}</span><span>${item.pageNumber?`str. ${num(item.pageNumber)}`:"stranica nije sigurna"}</span></div></article>`;
  };
  const renderBloodLabAnalysis=(analysis,editable=false)=>{
    const documents=analysis.documents||[],multi=documents.length>1,resultCount=(analysis.results||[]).length;
    const dates=[...new Set([...documents.map(doc=>doc.reportDate),...(analysis.results||[]).map(item=>item.reportDate),analysis.reportDate].filter(v=>parsedBloodDay(v)))].sort();
    const dateContext=dates.length&&dates[0].slice(0,4)===dates.at(-1).slice(0,4)?dates[0]:null;
    const when=dates.length>1?`${fmtBloodDay(dates[0])} – ${fmtBloodDay(dates.at(-1),dates[0])}`:dates.length?fmtBloodDay(dates[0]):"Datum nije očitan",lab=analysis.laboratory||(multi?"Više izvornih nalaza":"Laboratorij nije prepoznat");
    const sources=documents.length?`<div class="blood-lab-sources" aria-label="Izvorni nalazi">${documents.map(doc=>`<div class="blood-lab-source"><b>Nalaz ${num(doc.documentNumber)}</b><span>${doc.reportDate?escapeHtml(fmtBloodDay(doc.reportDate,dateContext)):"Datum nije očitan"} · ${escapeHtml(doc.laboratory||"Laboratorij nije očitan")}</span>${doc.note?`<p>${escapeHtml(doc.note)}</p>`:""}</div>`).join("")}</div>`:"";
    const alerts=analysis.explicitAlerts?.length?`<div class="blood-lab-alerts"><b>Oznake iz samog nalaza</b><br>${analysis.explicitAlerts.map(escapeHtml).join(" · ")}</div>`:"";
    const questions=analysis.questionsForClinician?.length?`<div class="blood-lab-questions"><b>Pitanja za liječnika</b><ul>${analysis.questionsForClinician.map(question=>`<li>${escapeHtml(question)}</li>`).join("")}</ul></div>`:"";
    const editNote=editable?'<div class="blood-lab-footnote">Provjeri vrijednosti i raspon prije spremanja. Polja naziva, rezultata, jedinice i raspona možeš ispraviti. Sigurnost je procjena AI-ja, ne potvrda laboratorija.</div>':"";
    const resultMarkup=resultCount?`<div class="blood-lab-results">${analysis.results.map((item,index)=>renderBloodLabResult(item,index,editable,documents,dateContext)).join("")}</div>`:'<div class="blood-lab-empty">Nije moguće izdvojiti sigurne laboratorijske stavke iz odabranih PDF-ova. Nemoj spremati kao nalaz.</div>';
    const controls=editable?`<div class="blood-lab-actions"><button type="button" class="btn" id="blood-lab-save"${resultCount?"":" disabled"}>Spremi provjerene podatke lokalno</button><button type="button" class="btn secondary" id="blood-lab-discard">Odbaci analizu</button></div>`:"";
    return `<div class="blood-lab-summary"><div class="panel-title"><div><h3>${multi?"Zajednička analiza":escapeHtml(when)}</h3><p class="panel-sub">${multi?`${escapeHtml(when)} · PDF dokumenti: ${num(documents.length)} · `:""}${escapeHtml(lab)} · Stavke: ${num(resultCount)}</p></div><span class="badge">AI procjena</span></div><p class="quiet">Sažetak se temelji na odabranim PDF nalazima.</p><p>${escapeHtml(analysis.overview||"Sažetak nije dostupan.")}</p>${bloodStaleNote("Sažetak je nastao prije korisničkih ispravaka pojedinih rezultata i više se ne mora odnositi na trenutačne vrijednosti.",analysis.overviewStale,editable)}</div>${sources}${alerts}${resultMarkup}${questions}<div class="blood-lab-footnote">${escapeHtml(analysis.limitations||"Očitavanje može pogriješiti. Usporedi ga s izvornim PDF-om i razgovaraj s liječnikom.")}</div>${editNote}${controls}`;
  };
  let bloodLabReports=[];
  let bloodLabComparisonMarkup;
  const bloodLabFilters={query:"",category:"",source:"",status:""};
  // The result row and the timeline must choose the same attributable date.
  const bloodResultDay=(item,analysis)=>{
    const isoDay=raw=>{
      if(typeof raw!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(raw))return "";
      const t=Date.parse(raw+"T12:00:00Z");
      return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===raw?raw:"";
    };
    if(item.reportDate!=null&&item.reportDate!=="")return isoDay(item.reportDate);
    const docs=Array.isArray(analysis.documents)?analysis.documents:[];
    if(item.sourceDocument!=null){
      const matches=docs.filter(doc=>doc.documentNumber===item.sourceDocument);
      if(matches.length!==1)return "";
      const d=matches[0].reportDate;
      if(d!=null&&d!=="")return isoDay(d);
    }
    // A batch-level date cannot identify a particular undated document.
    return docs.length<=1?isoDay(analysis.reportDate):"";
  };
  const bloodResultLaboratory=(item,analysis)=>{
    const own=item.laboratory?.trim();
    if(own)return own;
    const docs=Array.isArray(analysis.documents)?analysis.documents:[];
    if(item.sourceDocument!=null){
      const matches=docs.filter(doc=>doc.documentNumber===item.sourceDocument);
      if(matches.length!==1)return "";
      const source=matches[0].laboratory?.trim();
      if(source)return source;
    }
    // A group-level label cannot identify an unnamed laboratory in a multi-PDF report.
    return docs.length<=1?(analysis.laboratory?.trim()||""): "";
  };
  // PDF transcriptions can encode the same Croatian letter as one code point or base + mark.
  // NFC preserves distinctions such as c vs č; do not strip marks, fold units or alter stored text.
  const bloodTextIdentity=value=>String(value??"").normalize("NFC");
  // Ordinary PDF padding does not create a second archive category. Keep stored text untouched.
  const bloodCategoryKey=value=>bloodTextIdentity(value).trim()||"Ostalo";
  const bloodResultSource=(item,analysis)=>bloodTextIdentity(bloodResultLaboratory(item,analysis))||"Laboratorij nije naveden";
  const bloodNeedsReview=item=>item.userVerified!==true&&Boolean(item.needsReview||item.confidence==="low");
  // Keep the submitted snapshot stable until its PUT and authoritative read settle.
  // A correction and a confirmation each own the same row until their ACK/read settles.
  // Sibling rows, including their unsaved local drafts, remain interactive.
  const pendingBloodRowWrites=new Map();
  const pendingBloodReportDeletes=new Set();
  const bloodRowKey=row=>JSON.stringify([row.dataset.reportId,Number(row.dataset.resultIndex)]);
  const syncBloodCorrection=row=>{
    const operation=pendingBloodRowWrites.get(bloodRowKey(row)),busy=Boolean(operation);
    if(busy)row.setAttribute("aria-busy","true");else row.removeAttribute("aria-busy");
    for(const control of row.querySelectorAll(".blood-result-edit input,.blood-result-edit button,[data-edit-blood-result],[data-confirm-blood-result]")){
      if(busy&&!control.disabled){control.disabled=true;control.dataset.bloodCorrectionLock="1"}
      else if(!busy&&control.dataset.bloodCorrectionLock){control.disabled=false;delete control.dataset.bloodCorrectionLock}
    }
    const save=row.querySelector('.blood-result-edit [type="submit"]');
    if(save)save.textContent=operation==="correct"?"Spremam…":"Spremi ispravak";
    const confirm=row.querySelector("[data-confirm-blood-result]");
    if(confirm){
      const editing=Boolean(row.querySelector(".blood-result-edit:not([hidden])"));
      confirm.disabled=busy||editing;
      confirm.textContent=operation==="confirm"?"Spremam potvrdu…":editing?"Prvo zavrsi ispravak":"Usporedio/la s originalom";
      if(editing)confirm.title="Spremi ispravak ili odaberi Odustani prije potvrde izvornika.";
      else confirm.removeAttribute("title");
    }
  };
  const finishBloodRowWrite=key=>{
    pendingBloodRowWrites.delete(key);
    if(remoteLabPending)queueMicrotask(resumeRemoteLab);
    // A filter or independent archive refresh may have remounted this row during the request.
    for(const shown of bloodLabHistory.querySelectorAll(".saved-blood-result"))
      if(bloodRowKey(shown)===key)syncBloodCorrection(shown);
  };
  const renderSavedBloodLabResult=(report,item,index)=>{
    const analysis=report.analysis||{},lab=bloodResultSource(item,analysis),when=bloodResultDay(item,analysis);
    const flag=String(item.labFlag||"").trim(),verified=item.userVerified===true,stale=item.interpretationStale===true;
    const provenance=`<div class="blood-result-source"><b>${item.sourceDocument?`Nalaz ${num(item.sourceDocument)}`:"Izvor"}</b><span>${when?escapeHtml(fmtBloodDay(when,(analysis.documents?.length||0)<=1?analysis.reportDate:null)):"Datum nije očitan"} · ${escapeHtml(lab)}${item.pageNumber?` · str. ${num(item.pageNumber)}`:""}</span></div>`;
    const history=(item.correctionHistory||[]).filter(row=>row?.action==="corrected");
    const historyHtml=history.length?`<details class="blood-correction-history"><summary>Povijest ispravaka · ${num(history.length)}</summary>${history.map(row=>{
      const before=row.before||{},after=row.after||{},keys=[...new Set([...Object.keys(before),...Object.keys(after)])];
      return `<div class="blood-correction-entry"><b>${escapeHtml(fmtBloodEventDay(row.at))} · ${escapeHtml(fmtDateTime(row.at))}</b>${keys.map(key=>`<span>${escapeHtml(key)}: ${escapeHtml(before[key]??"—")} → ${escapeHtml(after[key]??"—")}</span>`).join("")}</div>`;
    }).join("")}</details>`:"";
    const fields=[
      ["testName","Naziv",item.testName||"",false],["category","Kategorija",item.category||"",false],
      ["valueText","Vrijednost",item.valueText||"",false],["unit","Jedinica",item.unit||"",false],
      ["referenceRange","Referentni raspon",item.referenceRange||"",false],["labFlag","Oznaka laboratorija",item.labFlag||"",false],
    ];
    const form=`<form class="blood-result-edit" data-report-id="${escapeHtml(report.id)}" data-result-index="${index}" hidden><div class="blood-result-edit-grid">${fields.map(([key,label,value])=>`<label>${label}<input data-saved-blood-field="${key}" value="${escapeHtml(value)}" maxlength="${key==="testName"?180:key==="category"?80:key==="valueText"?100:key==="unit"?40:key==="referenceRange"?160:80}"></label>`).join("")}</div><p class="blood-lab-footnote">Ispravak se sprema lokalno. Objašnjenje AI-ja i sažetak označit će se zastarjelima; za novu AI procjenu treba ponovno odabrati nalaz i izričito potvrditi slanje.</p><div class="blood-lab-actions"><button type="submit" class="btn">Spremi ispravak</button><button type="button" class="btn secondary" data-cancel-blood-edit>Odustani</button></div></form>`;
    return `<article class="blood-result saved-blood-result" data-report-id="${escapeHtml(report.id)}" data-result-index="${index}">${provenance}<div class="blood-result-top"><strong>${escapeHtml(item.testName||"Nepoznata pretraga")}</strong>${flag?`<span class="blood-result-tag" data-tone="${bloodSourceFlagTone(flag)}">${escapeHtml(flag)}</span>`:'<span class="blood-result-tag">Laboratorij nije stavio oznaku</span>'}</div><div class="blood-result-value"><b>${escapeHtml(item.valueText||"—")}${item.unit?` ${escapeHtml(item.unit)}`:""}</b><span>Raspon na nalazu: ${escapeHtml(item.referenceRange||"nije naveden")}</span></div>${stale?'<div class="blood-result-stale">AI objašnjenje je zastarjelo nakon ispravka. Nemoj ga tumačiti kao objašnjenje trenutačne vrijednosti.</div>':""}<details class="blood-result-explanation"><summary>Što je očitano i objašnjenje</summary><p>${escapeHtml(item.interpretation||"AI nije dao dodatno objašnjenje.")}</p><div class="blood-result-meta"><span>AI procjena · ${escapeHtml(({high:"visoka",medium:"srednja",low:"niska"})[item.confidence]||"nepoznata")} sigurnost${item.needsReview&&!verified?" · traži provjeru":""}</span><span>${item.pageNumber?`str. ${num(item.pageNumber)}`:"stranica nije sigurna"}</span></div></details><div class="blood-result-user-status">${verified?`Uspoređeno s originalom · ${escapeHtml(fmtBloodEventDay(item.userVerifiedAt))} · ${escapeHtml(fmtDateTime(item.userVerifiedAt))}`:"Nije potvrđeno prema izvorniku"}</div><div class="blood-result-actions"><button type="button" class="btn secondary" data-edit-blood-result>Ispravi očitanje</button>${verified?"":`<button type="button" class="btn secondary" data-confirm-blood-result>Usporedio/la s originalom</button>`}</div>${form}${historyHtml}</article>`;
  };
  // Normalize only search comparisons, never source text or units used for grouping.
  const bloodSearchText=value=>bloodTextIdentity(value).trim().replace(/\s+/gu," ").toLocaleLowerCase("hr-HR");
  const bloodResultMatches=(report,item,query)=>{
    const source=(query||bloodLabFilters.source)?bloodResultSource(item,report.analysis||{}):"";
    if(query&&!bloodSearchText([item.testName,item.valueText,item.unit,item.category,item.referenceRange,item.labFlag,item.interpretation,source,item.reportDate].filter(Boolean).join(" ")).includes(query))return false;
    if(bloodLabFilters.category&&bloodCategoryKey(item.category)!==bloodLabFilters.category)return false;
    if(bloodLabFilters.source&&source!==bloodLabFilters.source)return false;
    if(bloodLabFilters.status==="review"&&!bloodNeedsReview(item))return false;
    if(bloodLabFilters.status==="flagged"&&!String(item.labFlag||"").trim())return false;
    if(bloodLabFilters.status==="stale"&&item.interpretationStale!==true)return false;
    if(bloodLabFilters.status==="verified"&&item.userVerified!==true)return false;
    return true;
  };
  // Archive-wide totals, selector options and longitudinal comparisons have no filter dependency.
  const updateBloodArchiveSummary=allResults=>{
    const categories=[...new Set(allResults.map(({item})=>bloodCategoryKey(item.category)))].sort((a,b)=>a.localeCompare(b,"hr"));
    const sources=[...new Set(allResults.map(({report,item})=>bloodResultSource(item,report.analysis||{})))].sort((a,b)=>a.localeCompare(b,"hr"));
    const documentsTotal=bloodLabReports.reduce((sum,report)=>sum+Math.max(1,report.analysis?.documents?.length||0),0);
    const updateOptions=(id,values,placeholder,key)=>{
      const select=$(id),options=values.map(value=>`<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join("");
      select.innerHTML=`<option value="">${placeholder}</option>${options}`;
      if(!values.includes(bloodLabFilters[key]))bloodLabFilters[key]="";
      select.value=bloodLabFilters[key];
    };
    updateOptions("blood-lab-category-filter",categories,"Sve kategorije","category");
    updateOptions("blood-lab-source-filter",sources,"Svi izvori","source");
    $("blood-lab-count").textContent=`${num(bloodLabReports.length)} analiza`;
    const flagged=allResults.filter(({item})=>String(item.labFlag||"").trim()).length;
    const needsReview=allResults.filter(({item})=>bloodNeedsReview(item)).length;
    const stale=allResults.filter(({item})=>item.interpretationStale===true).length;
    const verified=allResults.filter(({item})=>item.userVerified===true).length;
    $("blood-lab-archive-summary").innerHTML=`<div><b>${num(documentsTotal)}</b><span>izvornih dokumenata</span></div><div><b>${num(allResults.length)}</b><span>rezultata</span></div><div><b>${num(flagged)}</b><span>označeno na nalazu</span></div><div><b>${num(needsReview)}</b><span>traži provjeru</span></div><div><b>${num(stale)}</b><span>AI objašnjenja zastarjela</span></div><div><b>${num(verified)}</b><span>uspoređeno s originalom</span></div>`;
    const comparisonGroups=new Map();
    for(const {report,item} of allResults){
      const name=bloodTextIdentity(item.testName).trim().toLocaleLowerCase("hr-HR"),unit=String(item.unit||"").trim(),lab=bloodTextIdentity(bloodResultLaboratory(item,report.analysis||{})).toLocaleLowerCase("hr-HR"),day=bloodResultDay(item,report.analysis||{});
      // null/blank are unknown, not zero; older structured decimal strings remain readable.
      const raw=item.numericValue;
      const value=typeof raw==="number"?raw:typeof raw==="string"&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw.trim())?Number(raw):NaN;
      if(!name||!unit||!lab||!day||!Number.isFinite(value)||parseLabNumeric(item.valueText)!==value)continue;
      // SI prefixes are case-sensitive; compare exact trimmed unit labels, without conversion.
      const key=JSON.stringify([name,unit,lab]);if(!comparisonGroups.has(key))comparisonGroups.set(key,{name:item.testName,unit:item.unit,lab:bloodResultSource(item,report.analysis||{}),rows:[],reportIds:new Set()});
      const group=comparisonGroups.get(key);group.reportIds.add(report.id);group.rows.push({date:day,value:item.valueText,unit:item.unit,reportId:report.id});
    }
    const comparisons=[...comparisonGroups.values()].filter(group=>group.reportIds.size>1).sort((a,b)=>a.name.localeCompare(b.name,"hr"));
    const comparisonMarkup=comparisons.length?`${comparisons.map(group=>`<details class="blood-history-comparison"><summary><strong>${escapeHtml(group.name)} · ${escapeHtml(group.lab)}</strong><span>${escapeHtml(group.unit)} · ${num(group.rows.length)} rezultata</span></summary><div>${[...group.rows].sort((a,b)=>a.date.localeCompare(b.date)).map(row=>`<span><b>${escapeHtml(fmtBloodDay(row.date))}</b> · ${escapeHtml(row.value)} ${escapeHtml(row.unit)} · ${escapeHtml(group.lab)}</span>`).join("")}</div></details>`).join("")}<p class="blood-lab-footnote">Uključeni su samo rezultati s istim nazivom pretrage, jedinicom i laboratorijem te jasnom brojčanom vrijednošću iz najmanje dvije spremljene analize. Metoda i vrsta uzorka nisu uvijek dostupne; ovo je pregled povijesti, ne zaključak o kliničkoj promjeni.</p>`:'<div class="quiet">Za usporedbu su potrebna najmanje dva brojčana rezultata iste pretrage, jedinice i laboratorija.</div>';
    // Filtering the archive does not change comparisons. Keep their native open state and keyboard focus.
    if(comparisonMarkup!==bloodLabComparisonMarkup){
      $("blood-lab-comparison-list").innerHTML=comparisonMarkup;
      bloodLabComparisonMarkup=comparisonMarkup;
    }
  };
  const renderBloodLabHistory=(reports,removedId="",preserveUnchangedEditors=false)=>{
    // Keep open drafts across archive reads only for unchanged source rows. An updated
    // sibling does not update this row; a changed source, revision or filter wins.
    const retainable=new Map(),retainableForms=new Map();
    // Replacing an archive snapshot is not a disclosure action. Remember existing
    // category choices, including explicit closures. A deliberate search/filter
    // render uses the current reports array and keeps its normal matching defaults.
    const groupStates=new Map();
    if(preserveUnchangedEditors && reports!==bloodLabReports){
      for(const report of bloodLabHistory.querySelectorAll(".blood-report")){
        const choices=new Map();
        for(const group of report.querySelectorAll(".blood-result-group")){
          const label=group.querySelector(":scope > summary > strong")?.textContent;
          if(label!=null)choices.set(label,group.open);
        }
        groupStates.set(report.dataset.reportId,choices);
      }
    }
    const editingField=preserveUnchangedEditors && bloodLabHistory.contains(document.activeElement)
      && document.activeElement.matches("[data-saved-blood-field]") ? document.activeElement : null;
    const caret=editingField?[editingField.selectionStart,editingField.selectionEnd,editingField.selectionDirection]:null;
    if(preserveUnchangedEditors){
      const incoming=new Map(reports.map(report=>[report.id,report]));
      const previous=new Map(bloodLabReports.map(report=>[report.id,report]));
      for(const row of bloodLabHistory.querySelectorAll(".blood-report")){
        const id=row.dataset.reportId,old=previous.get(id),next=incoming.get(id);
        if(!old||!next)continue;
        const forms=row.querySelectorAll(".blood-result-edit:not([hidden])");
        if(!forms.length)continue;
        // A changed search can keep a report while hiding only some of its results.
        // Capture visible per-row editors too, even when the report data itself is identical.
        if(JSON.stringify(old)===JSON.stringify(next))retainable.set(id,row);
        const before=old.analysis,after=next.analysis;
        if(!before||!after||before.results?.length!==after.results?.length||
           JSON.stringify([before.reportDate,before.laboratory,before.documents])!==JSON.stringify([after.reportDate,after.laboratory,after.documents]))continue;
        for(const form of forms){
          const index=Number(form.dataset.resultIndex),prior=before.results?.[index],fresh=after.results?.[index];
          if(prior&&fresh&&JSON.stringify(prior)===JSON.stringify(fresh))
            retainableForms.set(JSON.stringify([id,index]),form);
        }
      }
    }
    const priorCategory=bloodLabFilters.category,priorSource=bloodLabFilters.source;
    const archiveChanged=reports!==bloodLabReports;
    bloodLabReports=reports||[];
    const openReports=new Set([...bloodLabHistory.querySelectorAll(".blood-report[open]")].map(node=>node.dataset.reportId));
    const allResults=bloodLabReports.flatMap(report=>(report.analysis?.results||[]).map((item,index)=>({report,item,index})));
    if(archiveChanged)updateBloodArchiveSummary(allResults);
    const matchedByReport=new Map(),query=bloodSearchText(bloodLabFilters.query);
    let matchCount=0;
    for(const {report,item,index} of allResults){
      if(!bloodResultMatches(report,item,query))continue;
      if(!matchedByReport.has(report))matchedByReport.set(report,[]);
      matchedByReport.get(report).push({item,index});
      matchCount++;
    }
    $("blood-lab-filter-count").textContent=`Prikazano ${num(matchCount)} od ${num(allResults.length)} rezultata.`;
    if(!bloodLabReports.length){bloodLabHistory.innerHTML='<div class="blood-lab-empty">Još nema spremljenih nalaza. Dodaj PDF za analizu.</div>';return}
    // A reconciled delete changes only one record. Keep other open editors and their draft values.
    if(removedId && priorCategory===bloodLabFilters.category && priorSource===bloodLabFilters.source){
      for(const row of bloodLabHistory.querySelectorAll(".blood-report"))if(row.dataset.reportId===removedId)row.remove();
      if(bloodLabHistory.querySelector(".blood-report"))return;
    }
    bloodLabHistory.innerHTML=bloodLabReports.map(report=>{
      const analysis=report.analysis||{},documentCount=analysis.documents?.length||1,results=analysis.results||[];
      // A single, explicitly identified PDF can label its archive entry when the aggregate is absent.
      // Do not infer metadata from a result row or project a conflicting value across the report.
      const doc=analysis.documents?.length===1?analysis.documents[0]:null;
      const single=doc&&results.every(item=>item.sourceDocument===doc.documentNumber)?doc:null;
      const sourceDay=single?.reportDate,sourceLab=single?.laboratory?.trim(),labKey=v=>bloodTextIdentity(v).trim().toLocaleLowerCase("hr-HR");
      const headerDay=analysis.reportDate||(parsedBloodDay(sourceDay)&&results.every(item=>!item.reportDate||item.reportDate===sourceDay)?sourceDay:null);
      const headerLab=analysis.laboratory||(sourceLab&&results.every(item=>!item.laboratory?.trim()||labKey(item.laboratory)===labKey(sourceLab))?sourceLab:null);
      const label=documentCount>1?`Zajednička analiza · ${num(documentCount)} PDF`:headerDay?fmtBloodDay(headerDay):"Datum nije naveden",lab=headerLab||(documentCount>1?"Više izvornih nalaza":"Laboratorij nije naveden"),matched=matchedByReport.get(report)||[];
      if(!matched.length)return "";
      const groups=new Map();for(const row of matched){const key=bloodCategoryKey(row.item.category);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row)}
      const sourcesHtml=(analysis.documents||[]).map(doc=>`<div class="blood-lab-source"><b>Nalaz ${num(doc.documentNumber)}</b><span>${doc.reportDate?escapeHtml(fmtBloodDay(doc.reportDate,documentCount<=1?analysis.reportDate:null)):"Datum nije očitan"} · ${escapeHtml(doc.laboratory||"Laboratorij nije očitan")}</span>${doc.note?`<p>${escapeHtml(doc.note)}</p>`:""}</div>`).join("");
      const groupHtml=[...groups].map(([category,rows],groupIndex)=>`<details class="blood-result-group" ${groupIndex===0?"open":""}><summary><strong>${escapeHtml(category)}</strong><span class="badge">${num(rows.length)}</span></summary><div class="blood-result-group-list">${rows.map(({item,index})=>renderSavedBloodLabResult(report,item,index)).join("")}</div></details>`).join("");
      const staleOverview=analysis.overviewStale?'<div class="blood-result-stale">Sažetak je zastario jer su izmijenjeni jedan ili više rezultata. Provjeri ga prema trenutačnim vrijednostima.</div>':"";
      return `<details class="blood-report" data-report-id="${escapeHtml(report.id)}" ${openReports.has(report.id)?"open":""}><summary><span class="blood-report-title"><b>${escapeHtml(label)} · ${escapeHtml(lab)}</b><small>${num(matched.length)} od ${num(results.length)} rezultata · spremljeno ${escapeHtml(fmtBloodEventDay(report.createdAt))} · ${escapeHtml(fmtDateTime(report.createdAt))}${analysis.overviewStale?" · sažetak treba provjeriti":""}</small></span><span class="badge">Otvori</span></summary><div class="blood-report-content"><div class="blood-lab-summary"><div class="panel-title"><div><h3>${escapeHtml(label)}</h3><p class="panel-sub">${escapeHtml(lab)} · ${num(documentCount)} izvornih ${documentCount===1?"nalaz":"nalaza"}</p></div><span class="badge">AI procjena</span></div><p class="quiet">Sažetak se temelji na odabranim PDF nalazima.</p><p>${escapeHtml(analysis.overview||"Sažetak nije dostupan.")}</p>${staleOverview}</div>${sourcesHtml?`<div class="blood-lab-sources" aria-label="Izvorni nalazi">${sourcesHtml}</div>`:""}${analysis.explicitAlerts?.length?`<div class="blood-lab-alerts"><b>Doslovne oznake iz nalaza</b><br>${analysis.explicitAlerts.map(escapeHtml).join(" · ")}</div>`:""}${groupHtml}${analysis.questionsForClinician?.length?`<div class="blood-lab-questions"><b>Pitanja za liječnika</b><ul>${analysis.questionsForClinician.map(value=>`<li>${escapeHtml(value)}</li>`).join("")}</ul></div>`:""}<div class="blood-lab-footnote">${escapeHtml(analysis.limitations||"Provjeri očitanja prema izvornom laboratorijskom nalazu.")}</div><button type="button" class="blood-report-delete" data-delete-blood-report="${escapeHtml(report.id)}" data-blood-report-revision="${escapeHtml(report.revision||"")}">Obriši spremljenu analizu</button></div></details>`;
    }).join("")||'<div class="blood-lab-empty">Nema rezultata. Promijeni filtre.</div>';
    if(retainable.size||retainableForms.size){
      const shown=node=>Array.from(node.querySelectorAll(".saved-blood-result"),row=>row.dataset.resultIndex).join(",");
      for(const row of bloodLabHistory.querySelectorAll(".blood-report")){
        const prior=retainable.get(row.dataset.reportId);
        if(prior && shown(prior)===shown(row)){row.replaceWith(prior);continue}
        for(const form of row.querySelectorAll(".blood-result-edit")){
          const kept=retainableForms.get(JSON.stringify([row.dataset.reportId,Number(form.dataset.resultIndex)]));
          if(kept){
            // Preserve a previously opened category, but do not reopen one the user closed.
            const group=kept.closest(".blood-result-group"),open=group?.open;
            form.closest(".blood-result-group").open=Boolean(open);
            form.replaceWith(kept);
            syncBloodCorrection(kept.closest(".saved-blood-result"));
          }
        }
      }
      if(editingField?.isConnected && caret){
        editingField.focus({preventScroll:true});
        editingField.setSelectionRange(...caret);
      }
    }
    if(groupStates.size){
      for(const report of bloodLabHistory.querySelectorAll(".blood-report")){
        const choices=groupStates.get(report.dataset.reportId);
        if(!choices)continue;
        for(const group of report.querySelectorAll(".blood-result-group")){
          const label=group.querySelector(":scope > summary > strong")?.textContent;
          if(choices.has(label))group.open=choices.get(label);
        }
      }
    }
    // A re-render can replace the original button before its DELETE settles.
    if(pendingBloodReportDeletes.size){
      for(const button of bloodLabHistory.querySelectorAll("[data-delete-blood-report]")){
        if(pendingBloodReportDeletes.has(button.dataset.deleteBloodReport)){button.disabled=true;button.textContent="Brišem…"}
      }
    }
    if(pendingBloodRowWrites.size){
      for(const row of bloodLabHistory.querySelectorAll(".saved-blood-result"))
        if(pendingBloodRowWrites.has(bloodRowKey(row)))syncBloodCorrection(row);
    }
  };
  const bloodLabAvailability=$("blood-lab-availability"),bloodLabRetry=$("blood-lab-retry");
  const pendingArchiveReads=new Set();
  // Order complete archive snapshots independently of the retry/loading UI's request owner.
  let archiveReadGeneration=0,archiveSnapshotSerial=0,appliedArchiveSnapshot=0;
  // The API distinguishes billing limits from temporary throttling. Do not echo raw provider messages.
  const bloodLabQuotaNotice=message=>{
    if(typeof message!=="string")return "";
    if(message.includes("nema raspoloživih API kredita"))return "Za očitanje PDF-a nema raspoloživih API kredita. Prije ponovnog pokušaja potrebno je dopuniti kredite.";
    if(message.includes("limit potrošnje ili kvote"))return "Za očitanje PDF-a dosegnuto je ograničenje potrošnje. Prije ponovnog pokušaja potrebno je provjeriti kvotu.";
    return "";
  };
  const showBloodArchiveAvailability=payload=>{
    bloodLabAiConfigured=payload.aiConfigured;
    bloodLabRetry.hidden=true;
      const state=payload.aiStatus?.state;
      bloodLabAvailability.textContent=!bloodLabAiConfigured || state==="access_error"
        ?"Automatsko očitanje PDF-a trenutačno nije dostupno."
        :state==="checking"?"Očitanje je u tijeku."
        :state==="quota"?(bloodLabQuotaNotice(payload.aiStatus?.message)||"Očitanje je privremeno ograničeno. Pokušaj kasnije.")
        :state==="request_error"||state==="invalid_response"?"Posljednje očitanje nije uspjelo. Možeš pokušati ponovno.":"";
  };
  let remoteLabPending=false;
  const labEditOpen=()=>pendingBloodRowWrites.size || pendingBloodReportDeletes.size ||
    bloodLabHistory.querySelector(".blood-result-edit:not([hidden])");
  function resumeRemoteLab(){
    if(!remoteLabPending || !archiveReadGeneration || !viewIsActive("lab") ||
       document.hidden || !navigator.onLine || pendingArchiveReads.size)return;
    if(labEditOpen()){
      bloodLabAvailability.textContent="Arhiva je izmijenjena u drugoj kartici. Osvjezit ce se nakon ove izmjene.";
      return;
    }
    void loadBloodLabReports(true,"",null,true);
  }
  const loadBloodLabReports=async(preserveUnchangedEditors=true,ownedDelete="",openingRead=null,remote=false)=>{
    remoteLabPending=false;
    const generation=++archiveReadGeneration,ticket=++archiveSnapshotSerial;
    const removedDuringRead=new Set();
    pendingArchiveReads.add(removedDuringRead);
    bloodLabRetry.disabled=true;
    bloodLabAvailability.textContent="Učitavam nalaze…";
    try{
      const payload=await (openingRead ?? getBloodLabReports());
      if(generation!==archiveReadGeneration || ticket<appliedArchiveSnapshot)return;
      // An editor can open while a remote read is in flight. Never replace its draft.
      if(remote && labEditOpen()){remoteLabPending=true;return}
      appliedArchiveSnapshot=ticket;
      // Capture only current unsent edits, once, immediately before accepting this full snapshot.
      // Emitting a warning must neither overwrite newer action feedback nor imply the user's own write failed.
      const dirty=[...bloodLabHistory.querySelectorAll(".blood-result-edit:not([hidden])")].filter(form=>
        form.dataset.reportId!==ownedDelete && !removedDuringRead.has(form.dataset.reportId)
        && !pendingBloodRowWrites.has(bloodRowKey(form))
        && [...form.querySelectorAll("input")].some(input=>input.value!==input.defaultValue));
      renderBloodLabHistory((payload.reports||[]).filter(row=>!removedDuringRead.has(row.id)),"",preserveUnchangedEditors||removedDuringRead.size>0);
      if(dirty.some(form=>!form.isConnected)){bloodDraftDiscarded=true;renderBloodNotice()}
      showBloodArchiveAvailability(payload);
    }catch{
      if(generation!==archiveReadGeneration || ticket<appliedArchiveSnapshot)return;
      bloodLabAiConfigured=false;
      bloodLabAvailability.textContent="Nalaze trenutačno nije moguće učitati.";
      if(!bloodLabReports.length)bloodLabHistory.replaceChildren();
      bloodLabRetry.hidden=false;
      return false; // This specific current full read failed; a superseded read returns no result.
    }finally{
      pendingArchiveReads.delete(removedDuringRead);
      if(generation===archiveReadGeneration){bloodLabRetry.disabled=false;syncBloodLabControls()}
      if(remoteLabPending)queueMicrotask(resumeRemoteLab);
    }
  };
  // WebKit can miss storage notifications until this document first accesses localStorage.
  const revisionAtMount=readLabRevision();
  window.addEventListener("storage",event=>{
    if(event.key!==labArchiveRevisionKey || !event.newValue)return;
    remoteLabPending=true;resumeRemoteLab();
  });
  window.addEventListener("dashboard:navigation",resumeRemoteLab);
  window.addEventListener("online",resumeRemoteLab);
  document.addEventListener("visibilitychange",resumeRemoteLab);
  const reconcileMissingBloodReport=async reportId=>{
    const generation=archiveReadGeneration,ticket=++archiveSnapshotSerial,removedDuringRead=new Set();
    pendingArchiveReads.add(removedDuringRead);
    try{
      const payload=await getBloodLabReports(); // Rejects incomplete, ambiguous or malformed archives.
      if(payload.ok!==true || payload.reports.some(row=>row.id===reportId))return null;
      // A newer accepted full snapshot wins; never reintroduce an older sibling revision.
      if(ticket<appliedArchiveSnapshot)return bloodLabReports.some(row=>row.id===reportId)?null:{warning:""};
      for(const read of pendingArchiveReads)read.add(reportId);
      const drafts=[...bloodLabHistory.querySelectorAll(".blood-result-edit:not([hidden])")].filter(form=>
        form.dataset.reportId!==reportId && [...form.querySelectorAll("input")].some(input=>input.value!==input.defaultValue));
      appliedArchiveSnapshot=ticket;
      renderBloodLabHistory(payload.reports.filter(row=>!removedDuringRead.has(row.id)),"",true);
      if(generation===archiveReadGeneration){showBloodArchiveAvailability(payload);syncBloodLabControls()}
      return {warning:drafts.some(form=>!form.isConnected)
        ?" Otvoreni ispravak drugog rezultata nije spremljen jer je taj rezultat izmijenjen ili uklonjen. Provjeri osvjezenu arhivu.":""};
    }finally{pendingArchiveReads.delete(removedDuringRead)}
  };
  bloodLabRetry.addEventListener("click",()=>void loadBloodLabReports());
  const selectFiles=async()=>{
    if(bloodLabBusy||bloodLabCheckingSelection||bloodLabAnalysis)return;
    const added=[...($("blood-lab-file").files||[])];$("blood-lab-file").value="";
    if(!added.length)return;
    const notice=beginBloodNotice();
    const next=[...bloodLabFiles],bytes=new Map();
    const read=async file=>{
      if(!bytes.has(file))bytes.set(file,new Uint8Array(await file.arrayBuffer()));
      return bytes.get(file);
    };
    bloodLabCheckingSelection=true;syncBloodLabControls();
    try{
      for(const file of added){
        if(!file.size||file.size>15*1024*1024||(!/\.pdf$/i.test(file.name)&&file.type!=="application/pdf")){
          notice("Svaki nalaz mora biti PDF do 15 MB i ne smije biti prazan.",true);return;
        }
        // Different folders may contain distinct PDF reports with identical file metadata.
        // A second download may have a different name. Only equal-size PDFs need a local byte comparison.
        let duplicate=false;
        for(const candidate of next){
          if(candidate.size!==file.size)continue;
          if(candidate===file){duplicate=true;break}
          const a=await read(candidate),b=await read(file);
          if(a.length===b.length&&a.every((byte,i)=>byte===b[i])){duplicate=true;break}
        }
        if(!duplicate)next.push(file);else bytes.delete(file);
        if(next.length>10){notice("Možeš dodati najviše 10 PDF nalaza.",true);return}
        if(next.reduce((sum,item)=>sum+item.size,0)>30*1024*1024){notice("Odabrani nalazi zajedno prelaze dopuštenih 30 MB.",true);return}
      }
      bloodLabFiles=next;$("blood-lab-consent").checked=false;syncBloodLabControls();
      const total=next.reduce((sum,file)=>sum+file.size,0);
      notice(`Odabrano PDF nalaza: ${num(next.length)} · ${num(total/1024/1024,1)} MB ukupno. Potvrdi zajedničku analizu.`);
    }catch{notice("Odabrane PDF nalaze nije moguće pročitati. Ponovno odaberi datoteku.",true)}
    finally{bloodLabCheckingSelection=false;syncBloodLabControls()}
  };
  const input=$("blood-lab-file");
  input.addEventListener("change",selectFiles);
  // A file picker can return while the on-demand Lab code is still loading.
  // Read that local selection exactly once. Consent remains a separate action.
  if(input.files?.length)void selectFiles();
  $("blood-lab-consent").addEventListener("change",syncBloodLabControls);
  $("blood-lab-form").addEventListener("submit",async event=>{
    event.preventDefault();if(!bloodLabFiles.length||!$("blood-lab-consent").checked||bloodLabBusy||bloodLabCheckingSelection||bloodLabAnalysis||!bloodLabAiConfigured)return;
    const notice=beginBloodNotice();
    bloodLabAvailability.textContent="";
    bloodLabBusy=true;syncBloodLabControls();bloodLabAnalyzeButton.textContent="Čitam nalaze…";notice(`Šaljem PDF nalaze (${num(bloodLabFiles.length)}) na zajedničku analizu. Izvorne datoteke se ne spremaju.`);
    try{
      const response=await analyzeBloodLabPdfs(bloodLabFiles),analysis=response.analysis;
      // Do not lock the selected PDFs unless the returned analysis can actually be reviewed.
      if(!Array.isArray(analysis?.results)||!analysis.results.every(item=>item&&typeof item.testName==="string"&&typeof item.valueText==="string"))
        throw new Error("Nepotpun odgovor analize.");
      const markup=renderBloodLabAnalysis(analysis,true),operation=newBloodLabSaveOperation();
      bloodLabReview.innerHTML=markup;bloodLabAnalysis=analysis;bloodLabSaveOperation=operation;bloodLabReview.hidden=false;notice(`Očitanje je spremno. Prije spremanja usporedi vrijednosti s PDF nalazima.`);
    }catch(error){
      notice(error.status===503?"Očitanje PDF-a trenutačno nije dostupno."
        :error.status===413?"Datoteke premašuju dopuštenu veličinu."
        :(error.status===502?bloodLabQuotaNotice(error.message):"")||"Očitanje nije uspjelo. Nalazi su još odabrani pa možeš pokušati ponovno.",true);
    }
    finally{bloodLabBusy=false;bloodLabAnalyzeButton.textContent="Analiziraj nalaze zajedno";syncBloodLabControls()}
  });
  bloodLabReview.addEventListener("input",event=>{
    const input=event.target.closest("[data-blood-field]");if(!input||!bloodLabAnalysis)return;
    const row=input.closest(".blood-result"),source=bloodLabAnalysis.results[Number(input.dataset.bloodIndex)];
    if(!row||!source)return;
    // Use the save path's trimmed value comparison without mutating its captured source.
    const edited=[...row.querySelectorAll("[data-blood-field]")].some(field=>bloodEditText(field.value)!==bloodEditText(source[field.dataset.bloodField]));
    row.toggleAttribute("data-blood-draft-changed",edited);
    row.querySelector(".blood-result-stale").hidden=!edited&&!source.interpretationStale;
    bloodLabReview.querySelector(".blood-lab-summary .blood-result-stale").hidden=
      !bloodLabAnalysis.overviewStale&&!bloodLabReview.querySelector("[data-blood-draft-changed]");
  });
  bloodLabReview.addEventListener("click",async event=>{
    if(bloodLabSaving)return;
    if(event.target.closest("#blood-lab-discard")){const notice=beginBloodNotice();bloodLabAnalysis=null;bloodLabSaveOperation="";bloodLabReview.replaceChildren();bloodLabReview.hidden=true;syncBloodLabControls();notice("Analiza odbačena. PDF nalazi nisu spremljeni.");return}
    if(!event.target.closest("#blood-lab-save")||!bloodLabAnalysis)return;
    const notice=beginBloodNotice();
    // Build each save attempt from the original extraction, not a previously rejected attempt.
    const original=bloodLabAnalysis,draft={...original,results:original.results.map(item=>({...item}))};
    bloodLabReview.querySelectorAll("[data-blood-field]").forEach(input=>{
      const item=draft.results[Number(input.dataset.bloodIndex)];if(!item)return;
      const value=bloodEditText(input.value);
      const field=input.dataset.bloodField;
      if(bloodEditText(item[field])!==value){
        if(field==="valueText")item.numericValue=parseLabNumeric(value);
        item[field]=value;item.interpretationStale=true;item.needsReview=true;draft.overviewStale=true;
      }
    });
    // Do not save an analyzer-supplied number that its visible text does not support.
    // Unknown numeric values stay unknown, even when the displayed text looks numeric.
    for(const item of draft.results){
      if(item.numericValue!=null&&parseLabNumeric(item.valueText)!==item.numericValue){
        item.numericValue=null;item.needsReview=true;
      }
    }
    const button=event.target.closest("#blood-lab-save"),idleLabel=button.textContent;
    const draftControls=[...bloodLabReview.querySelectorAll("input,button")];
    bloodLabSaving=true;
    for(const input of draftControls)input.disabled=true;
    button.textContent="Spremam…";
    notice("Spremam analizu u lokalnu arhivu.");
    try{
      const previousSnapshot=appliedArchiveSnapshot;
      const receipt=await saveBloodLabReport(draft,bloodLabSaveOperation);
      bloodLabSaveOperation="";bloodLabAnalysis=null;bloodLabFiles=[];bloodLabReview.replaceChildren();bloodLabReview.hidden=true;$("blood-lab-form").reset();syncBloodLabControls();
      if(await loadBloodLabReports()===false && previousSnapshot===appliedArchiveSnapshot && !bloodLabReports.some(row=>row.id===receipt.report.id)){
        // The POST is confirmed even if the following archive read is unavailable. Keep its failure notice/retry
        // and existing drafts; a newer successful full snapshot always overrides this single acknowledgement.
        renderBloodLabHistory([receipt.report,...bloodLabReports],"",true);
      }
      notice("Analiza je spremljena bez izvornih PDF-ova.");
    }catch(error){notice(error.message,true)}
    finally{
      bloodLabSaving=false;
      if(bloodLabAnalysis===original){for(const input of draftControls)input.disabled=false;button.textContent=idleLabel}
      syncBloodLabControls();
    }
  });
  const bloodLabFilterControls=[[$("blood-lab-search"),"query"],[$("blood-lab-category-filter"),"category"],[$("blood-lab-source-filter"),"source"],[$("blood-lab-status-filter"),"status"]];
  bloodLabFilterControls.forEach(([control,key])=>control.addEventListener(key==="query"?"input":"change",()=>{bloodLabFilters[key]=control.value;if(appliedArchiveSnapshot>0)renderBloodLabHistory(bloodLabReports,"",true)}));
  const bloodRowConflict=async(error,notice)=>{
    if(error?.status!==409)return false;
    await loadBloodLabReports();
    notice("Rezultat je u međuvremenu izmijenjen. Ništa nije spremljeno. Ponovno provjeri aktualnu vrijednost prije ispravka ili potvrde.",true);
    return true;
  };
  const bloodRowWriteError=async(error,notice,reportId)=>{
    if(await bloodRowConflict(error,notice))return;
    if(error?.status===404){
      // A missing result and a missing report can both be 404. Only the complete,
      // uncached archive can confirm which report actually disappeared.
      try{
        const reconciled=await reconcileMissingBloodReport(reportId);
        if(reconciled){notice("Nalaz je u meduvremenu uklonjen iz arhive. Nista nije spremljeno."+reconciled.warning,true);return}
      }catch{/* Inspection failed. Leave the local draft intact and offer a read-only retry. */}
      bloodLabRetry.hidden=false;
    }
    notice(error.message,true);
  };
  // Apply only the acknowledged row against its same local predecessor before the
  // separate archive refresh. A failed GET must not re-offer a completed action.
  const applyAcknowledgedBloodRow=(id,index,expected,reply)=>{
      const live=bloodLabReports.find(report=>report.id===id);
      const accepted=reply?.report?.id===id?reply.report.analysis?.results?.[index]:null;
      if(live?.analysis?.results?.[index] && (live.analysis.results[index].rowRevision??0)===expected
          && accepted?.rowRevision===expected+1){
        const analysis={...live.analysis,overviewStale:live.analysis.overviewStale||Boolean(reply.report.analysis.overviewStale),
          results:live.analysis.results.map((item,i)=>i===index?accepted:item)};
        // Never attach a whole-report token to a partially acknowledged snapshot.
        const revision=JSON.stringify(analysis)===JSON.stringify(reply.report.analysis)?reply.report.revision:live.revision;
        renderBloodLabHistory(bloodLabReports.map(report=>report===live?{...report,analysis,revision}:report),"",true);
      }
  };
  bloodLabHistory.addEventListener("click",async event=>{
    const edit=event.target.closest("[data-edit-blood-result]"),confirmation=event.target.closest("[data-confirm-blood-result]"),cancel=event.target.closest("[data-cancel-blood-edit]");
    const targetRow=(edit||confirmation||cancel)?.closest(".saved-blood-result");
    if(targetRow&&pendingBloodRowWrites.has(bloodRowKey(targetRow)))return;
    if(edit){const form=edit.closest(".saved-blood-result")?.querySelector(".blood-result-edit");if(form){form.hidden=false;syncBloodCorrection(targetRow);form.querySelector("input")?.focus()}return}
    if(cancel){const form=cancel.closest(".blood-result-edit");if(form){form.reset();form.hidden=true;syncBloodCorrection(targetRow);targetRow.querySelector("[data-edit-blood-result]")?.focus({preventScroll:true})}return}
    if(confirmation){
      // A confirmation applies to the saved value, never an open local correction.
      if(targetRow?.querySelector(".blood-result-edit:not([hidden])"))return;
      const result=confirmation.closest(".saved-blood-result"),reportId=result?.dataset.reportId,index=Number(result?.dataset.resultIndex);if(!reportId||!Number.isInteger(index))return;
      const current=bloodLabReports.find(report=>report.id===reportId)?.analysis?.results?.[index];
      if(!current)return;
      const key=bloodRowKey(result);
      pendingBloodRowWrites.set(key,"confirm");syncBloodCorrection(result);
      const notice=beginBloodNotice();
      try{
        const expected=current.rowRevision??0,reply=await correctBloodLabResult(reportId,index,{confirmAgainstOriginal:true,expectedRevision:expected});
        applyAcknowledgedBloodRow(reportId,index,expected,reply);
        await loadBloodLabReports();notice("Usporedba s izvornikom spremljena je u lokalnom zapisu.")}
      catch(error){await bloodRowWriteError(error,notice,reportId)}
      finally{finishBloodRowWrite(key)}return;
    }
    const button=event.target.closest("[data-delete-blood-report]");if(!button)return;
    const reportId=button.dataset.deleteBloodReport;
    const viewedRevision=button.dataset.bloodReportRevision||undefined;
    if(!reportId||pendingBloodReportDeletes.has(reportId))return;
    pendingBloodReportDeletes.add(reportId);
    const notice=beginBloodNotice();
    button.disabled=true;button.textContent="Brišem…";
    let deleteFailed=false;
    try{
      await deleteBloodLabReport(reportId,viewedRevision);
      notice("Nalaz je uklonjen iz lokalne arhive.");
      for(const read of pendingArchiveReads)read.add(reportId);
      // The server acknowledged this exact deletion. A subsequent archive read
      // can fail or arrive late; neither makes the deleted report editable again.
      // Keep other reports, their open editors and the user's active filters.
      if(bloodLabReports.some(report=>report.id===reportId))
        renderBloodLabHistory(bloodLabReports.filter(report=>report.id!==reportId),reportId,true);
      await loadBloodLabReports(true,reportId);
    }
    catch(error){
      if(error.status===409){
        deleteFailed=true;
        await loadBloodLabReports();
        notice("Nalaz je u međuvremenu izmijenjen i nije obrisan. Provjeri aktualnu arhivu prije ponovnog brisanja.",true);
        return;
      }
      if(error.status===404){
        try{
          const reconciled=await reconcileMissingBloodReport(reportId);
          if(reconciled){notice("Nalaz je vec uklonjen iz arhive."+reconciled.warning,Boolean(reconciled.warning));return}
        }catch{/* Unknown state: keep the row and allow a retry. */}
        if(bloodLabReports.some(report=>report.id===reportId))bloodLabRetry.hidden=false;
      }
      deleteFailed=true;
      notice(error.status===404?"Uklanjanje nije potvrdeno. Osvjezi arhivu i pokusaj ponovno.":error.message,true);
    }finally{
      pendingBloodReportDeletes.delete(reportId);
      if(remoteLabPending)queueMicrotask(resumeRemoteLab);
      for(const current of bloodLabHistory.querySelectorAll("[data-delete-blood-report]")){
        if(current.dataset.deleteBloodReport!==reportId)continue;
        current.disabled=false;current.textContent=deleteFailed?"Brisanje nije uspjelo":"Obriši spremljenu analizu";
      }
    }
  });
  bloodLabHistory.addEventListener("submit",async event=>{
    const form=event.target.closest(".blood-result-edit");if(!form)return;event.preventDefault();
    const row=form.closest(".saved-blood-result"),key=bloodRowKey(form);
    if(!row||pendingBloodRowWrites.has(key))return;
    const notice=beginBloodNotice();
    const report=bloodLabReports.find(row=>row.id===form.dataset.reportId),current=report?.analysis?.results?.[Number(form.dataset.resultIndex)];
    if(!current){notice("Spremljeni rezultat nije pronađen. Osvježi arhivu i pokušaj ponovno.",true);return}
    const changes={};
    for(const input of form.querySelectorAll("[data-saved-blood-field]")){
      const field=input.dataset.savedBloodField,value=bloodEditText(input.value),previous=bloodEditText(current[field]);
      if(value!==previous)changes[field]=["unit","referenceRange","labFlag"].includes(field)&&!value?null:value;
    }
    if(Object.hasOwn(changes,"valueText"))changes.numericValue=parseLabNumeric(changes.valueText);
    if(!Object.keys(changes).length){notice("Nema izmjena za spremanje.");form.hidden=true;syncBloodCorrection(row);row.querySelector("[data-edit-blood-result]")?.focus({preventScroll:true});return}
    pendingBloodRowWrites.set(key,"correct");syncBloodCorrection(row);
    try{
      const index=Number(form.dataset.resultIndex),expected=current.rowRevision??0;
      const reply=await correctBloodLabResult(form.dataset.reportId,index,{...changes,expectedRevision:expected});
      applyAcknowledgedBloodRow(form.dataset.reportId,index,expected,reply);
      notice("Ispravak je spremljen lokalno. AI objašnjenje i sažetak označeni su za ponovnu provjeru.");
      await loadBloodLabReports();
    }catch(error){await bloodRowWriteError(error,notice,form.dataset.reportId)}
    finally{finishBloodRowWrite(key)}
  });
  bloodLabHistory.addEventListener("click",()=>{if(remoteLabPending)queueMicrotask(resumeRemoteLab)});
  // Consume the startup read only during this mount, never on a later visit or retry.
  if(initial.lab && viewIsActive("lab")){
    // A cross-tab change between the startup GET and installing our listener invalidates the response.
    const openingRead=initial.labRevision===revisionAtMount ? initial.lab : null;
    void loadBloodLabReports(true,"",openingRead).finally(()=>{
      // Success and the archive's own retry UI are both usable without a daily response.
      settled();
    });
  }else whenDashboardView("lab", () => {
    const section=$("blood-labs");
    if (typeof IntersectionObserver==="undefined") {
      void loadBloodLabReports();
      return;
    }
    const observer=new IntersectionObserver(entries=>{
      if (!entries.some(entry=>entry.isIntersecting)) return;
      observer.disconnect();
      void loadBloodLabReports();
    }, {root:$("app-content"), rootMargin:"160px 0px"});
    observer.observe(section);
  });
}
