import { createDocument, getCurrentDocument, setCurrentDocument, updateDocumentContent, updateDocumentTitle } from './document.js';
import { saveProject, exportProject, openProject, clearCurrentPath, listLibraryDocuments, loadLibraryDocument, deleteLibraryDocument, saveToLibrary } from './filesystem.js';
import { createFontPicker } from './font-picker.js';
import { portraitForRecord, newPortraitSeed } from './character-visuals.js';
import { isSyncConfigured, getUser, signUp, signIn, signOut, requestPasswordReset, resendConfirmation, updateEmail, updatePassword, syncNow, uploadManuscript } from './sync.js';
import { checkForUpdate, downloadAndInstall } from './updater.js';
import { getSiteUrl, setSiteUrl, getSiteToken, setSiteToken, listSiteBooks, getSiteBook, createSiteBook, pushSiteChapters, siteChaptersToLocal } from './site-sync.js';

const CATEGORY_KEY = 'scriptsmith-categories-v1';
const SETTINGS_KEY = 'scriptsmith-settings-v2';
const UNIVERSE_KEY = 'scriptsmith-universes-v1';

// Global universes: top-level worldbuilding, visible on the library home screen
// and linkable from any manuscript. Stored at app level, not per-manuscript.
function readUniverses(){try{const u=JSON.parse(localStorage.getItem(UNIVERSE_KEY)||'[]');return Array.isArray(u)?u:[];}catch{return [];}}
function writeUniverses(list){localStorage.setItem(UNIVERSE_KEY,JSON.stringify(list));}
function newUniverseId(){return 'u'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);}
function addUniverse(name){const list=readUniverses();const u={id:newUniverseId(),name:String(name||'Untitled Universe').trim()||'Untitled Universe',description:'',summary:'',history:'',culture:'',geography:'',createdAt:now(),updatedAt:now()};list.push(u);writeUniverses(list);return u;}
function getUniverse(id){return readUniverses().find(u=>u.id===id)||null;}
function saveUniverse(u){const list=readUniverses();const i=list.findIndex(x=>x.id===u.id);u.updatedAt=now();if(i>=0)list[i]=u;else list.push(u);writeUniverses(list);}
function deleteUniverse(id){writeUniverses(readUniverses().filter(u=>u.id!==id));}
const BUILTIN_CATEGORIES = ['Novels','Novellas','Short Stories','Poetry','Screenplays','Essays','Other'];
const FONT_SIZES = Array.from({length: 73}, (_, i) => i + 8);
const ESC = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const countWords = text => String(text || '').trim() ? String(text).trim().split(/\s+/).length : 0;
const countCharacters = text => String(text || '').length;
const formatDate = value => { try { return new Intl.DateTimeFormat(undefined,{dateStyle:'medium'}).format(new Date(value)); } catch { return ''; } };
function readSettings(){try{return {autosave:true,autosaveInterval:10,spellcheck:true,showPageNumbers:true,showUniverses:true,...JSON.parse(localStorage.getItem(SETTINGS_KEY)||'{}')};}catch{return {autosave:true,autosaveInterval:10,spellcheck:true,showPageNumbers:true,showUniverses:true};}}
function writeSettings(settings){try{const existing=JSON.parse(localStorage.getItem(SETTINGS_KEY)||'{}');localStorage.setItem(SETTINGS_KEY,JSON.stringify({...existing,...settings}));}catch{try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(settings));}catch{}}}
function readCategories(){try{const custom=JSON.parse(localStorage.getItem(CATEGORY_KEY)||'[]');return [...BUILTIN_CATEGORIES,...(Array.isArray(custom)?custom:[])];}catch{return [...BUILTIN_CATEGORIES];}}
function addCategory(name){const clean=String(name||'').trim();if(!clean)return false;if(readCategories().some(x=>x.toLowerCase()===clean.toLowerCase()))return false;const custom=readCategories().filter(x=>!BUILTIN_CATEGORIES.includes(x));custom.push(clean);localStorage.setItem(CATEGORY_KEY,JSON.stringify(custom));return true;}
function removeCategory(name){if(BUILTIN_CATEGORIES.includes(name))return false;localStorage.setItem(CATEGORY_KEY,JSON.stringify(readCategories().filter(x=>!BUILTIN_CATEGORIES.includes(x)&&x!==name)));return true;}

export function initApp(){
  const root=document.querySelector('#app');setCurrentDocument(createDocument());clearCurrentPath();
  let currentView='library',currentRecord=null,activeChapterId=null,saveTimer=null,portalWorldFilter='all',hasOpenManuscript=false;
  const doc=()=>getCurrentDocument();
  const metadata=()=>{const d=doc();d.metadata=d.metadata||{};return d.metadata;};
  const chapters=()=>{const m=metadata();m.chapters=Array.isArray(m.chapters)?m.chapters:[];return m.chapters;};
  const records=key=>{const m=metadata();m[key]=Array.isArray(m[key])?m[key]:[];return m[key];};
  const oneLine=text=>{const s=String(text||'').split('\n')[0].trim();return s.length>110?s.slice(0,110)+'…':s;};
  function statusColor(status){const s=String(status||'').toLowerCase().trim();if(/^(alive|living|active)$/.test(s))return '#2e7d32';if(/^(dead|deceased|died)$/.test(s))return '#7a1f1f';if(/^draft/.test(s))return '#9e9e9e';if(/missing|unknown/.test(s))return '#ef6c00';if(!s)return '#bdbdbd';let h=0;for(const ch of s)h=(h*31+ch.charCodeAt(0))>>>0;return `hsl(${h%360},45%,45%)`;}
  const modalRoot=()=>document.querySelector('#ss-modal-root');const workspaceEl=()=>document.querySelector('#ss-workspace');const libraryEl=()=>document.querySelector('#ss-library');
  const toast=message=>{const n=document.createElement('div');n.className='ss-toast';n.textContent=message;document.body.appendChild(n);setTimeout(()=>n.remove(),2200);};
  root.innerHTML='<div id="ss-library" class="ss-app"></div><div id="ss-workspace" class="ss-app" hidden></div><div id="ss-modal-root"></div>';

  function showLibrary(){currentView='library';currentRecord=null;activeChapterId=null;workspaceEl().hidden=true;libraryEl().hidden=false;const showU=readSettings().showUniverses!==false;const uSec=showU?`<section class="ss-universe-section"><div class="ss-section-head"><div><h2>My Universes</h2><p>Your worlds, front and center — bigger than any single manuscript.</p></div><button class="ss-button" data-action="universe-add">+ New Universe</button></div><div id="ss-universe-grid" class="ss-category-grid"></div></section>`:``;libraryEl().innerHTML=`<header class="ss-library-header"><div class="ss-brand"><span class="ss-mark">S</span><span><strong>ScriptSmith</strong><small>Writer's Studio</small></span></div><button class="ss-button" data-action="settings">Settings</button></header><main class="ss-library-main"><section class="ss-library-intro"><div><p class="ss-eyebrow">YOUR LIBRARY</p><h1>What will you write?</h1><p>Choose a category to open its dedicated library.</p></div><div class="ss-library-actions"><button class="ss-primary" data-action="new">+ New Manuscript</button><button class="ss-button" data-action="open">Open from computer</button></div></section><section class="ss-category-section"><div class="ss-section-head"><div><h2>Projects</h2><p>Each manuscript opens in its own workspace.</p></div><button class="ss-button" data-action="category-add">+ New Category</button></div><div id="ss-category-grid" class="ss-category-grid"></div></section>${uSec}<section class="ss-project-section"><div class="ss-section-head"><div><h2 id="ss-project-heading">All Manuscripts</h2><p id="ss-project-subheading">Saved projects</p></div><button class="ss-button" data-action="refresh">Refresh</button></div><div id="ss-project-grid" class="ss-project-grid"></div></section></main>`;renderCategories();if(showU)renderUniverses();renderProjects();setActiveTab('library');libraryEl().onclick=async e=>{const a=e.target.closest('[data-action]');if(!a)return;const action=a.dataset.action;if(action==='new')newManuscript();if(action==='open'){const d=await openProject();if(d)openManuscript(d);}if(action==='refresh'){try{if(await getUser())await syncNow();}catch(_){}renderProjects();}if(action==='category-add'){if(addCategory(prompt('New category name:')))renderCategories();}if(action==='universe-add'){const u=addUniverse(prompt('New universe name:'));if(u)renderUniverses();}if(action==='settings')showSettings();};}
  function renderCategories(selected=null){const grid=document.querySelector('#ss-category-grid');if(!grid)return;grid.innerHTML=readCategories().map(c=>`<button class="ss-category-card ${selected===c?'selected':''}" data-category="${ESC(c)}"><strong>${ESC(c)}</strong><span>${BUILTIN_CATEGORIES.includes(c)?'Built-in category':'Custom category'}</span>${BUILTIN_CATEGORIES.includes(c)?'':`<i title="Delete category" data-delete-category="${ESC(c)}">×</i>`}</button>`).join('');grid.querySelectorAll('[data-category]').forEach(b=>b.onclick=e=>{if(e.target.closest('[data-delete-category]'))return;renderProjects(b.dataset.category);grid.querySelectorAll('.ss-category-card').forEach(x=>x.classList.toggle('selected',x===b));});grid.querySelectorAll('[data-delete-category]').forEach(x=>x.onclick=e=>{e.stopPropagation();const name=x.dataset.deleteCategory;if(confirm(`Delete category "${name}"? Manuscripts already saved in it will not be deleted.`)){removeCategory(name);renderCategories();renderProjects();}});}
  function renderUniverses(){const grid=document.querySelector('#ss-universe-grid');if(!grid)return;const list=readUniverses();grid.innerHTML=list.length?list.map(u=>`<button class="ss-category-card" data-universe="${ESC(u.id)}"><strong>${ESC(u.name||'Untitled Universe')}</strong><span>${ESC(u.summary?oneLine(u.summary):'Universe')}</span><i title="Delete universe" data-delete-universe="${ESC(u.id)}">×</i></button>`).join(''):'<div class="ss-empty"><strong>No universes yet.</strong><span>Create one to start building a world bigger than any single manuscript.</span></div>';grid.querySelectorAll('[data-universe]').forEach(b=>b.onclick=e=>{if(e.target.closest('[data-delete-universe]'))return;showUniverseDetail(b.dataset.universe);});grid.querySelectorAll('[data-delete-universe]').forEach(x=>x.onclick=e=>{e.stopPropagation();const id=x.dataset.deleteUniverse;const u=getUniverse(id);if(confirm(`Delete universe "${u&&u.name?u.name:'this universe'}"? This cannot be undone.`)){deleteUniverse(id);renderUniverses();}});}
  function showUniverseDetail(id){const u=getUniverse(id);if(!u)return;const grid=document.querySelector('#ss-universe-grid');if(!grid)return;const fields=[['summary','Summary'],['description','Description'],['history','History'],['culture','Culture'],['geography','Geography']];const body=fields.map(([k,l])=>u[k]?`<div class="ss-record-field"><h3>${l}</h3><p>${ESC(u[k])}</p></div>`:'').join('');grid.innerHTML=`<div class="ss-panel"><div class="ss-panel-head"><div><button class="ss-button" id="ss-universe-back">‹ Back</button> <button class="ss-button" id="ss-universe-library">‹ Library</button> <button class="ss-primary" id="ss-universe-edit">Edit</button><p class="ss-eyebrow">UNIVERSE</p><h1>${ESC(u.name||'Untitled Universe')}</h1></div></div>${body||'<p>No details yet.</p>'}</div>`;const back=document.querySelector('#ss-universe-back');if(back)back.onclick=()=>renderUniverses();const lib=document.querySelector('#ss-universe-library');if(lib)lib.onclick=()=>showLibrary();const editBtn=document.querySelector('#ss-universe-edit');if(editBtn)editBtn.onclick=()=>showUniverseEdit(id);}
function showUniverseEdit(id){const u=getUniverse(id);if(!u)return;const grid=document.querySelector('#ss-universe-grid');if(!grid)return;const fields=[['name','Name'],['summary','Summary'],['description','Description'],['history','History'],['culture','Culture'],['geography','Geography']];const inputs=fields.map(([k,l])=>{const val=u[k]||'';const input=k==='name'?`<input id="ss-ue-${k}" value="${ESC(val)}" style="width:100%;padding:8px;margin:4px 0">`:`<textarea id="ss-ue-${k}" rows="4" style="width:100%;padding:8px;margin:4px 0">${ESC(val)}</textarea>`;return `<div style="margin-bottom:12px"><label><strong>${l}</strong>${input}</label></div>`;}).join('');grid.innerHTML=`<div class="ss-panel"><div class="ss-panel-head"><div><button class="ss-button" id="ss-ue-cancel">‹ Cancel</button> <button class="ss-primary" id="ss-ue-save">Save</button><p class="ss-eyebrow">EDIT UNIVERSE</p><h1>${ESC(u.name||'Untitled Universe')}</h1></div></div>${inputs}</div>`;document.querySelector('#ss-ue-cancel').onclick=()=>showUniverseDetail(id);document.querySelector('#ss-ue-save').onclick=()=>{const updated=getUniverse(id);fields.forEach(([k])=>{const el=document.querySelector('#ss-ue-'+k);if(el)updated[k]=el.value;});saveUniverse(updated);showUniverseDetail(id);toast('Universe saved.');};}
  async function renderProjects(category=null){const grid=document.querySelector('#ss-project-grid');if(!grid)return;const heading=document.querySelector('#ss-project-heading'),sub=document.querySelector('#ss-project-subheading');if(heading)heading.textContent=category||'All Manuscripts';if(sub)sub.textContent=category?`Projects in ${category}`:'Saved projects';const docs=await listLibraryDocuments(),filtered=category?docs.filter(d=>(d.metadata?.libraryCategory||'Other')===category):docs;grid.innerHTML=filtered.length?filtered.map(d=>`<article class="ss-project-card"><button class="ss-project-open" data-id="${ESC(d.libraryId||d.id)}"><span class="ss-project-icon">S</span><span><strong>${ESC(d.title||'Untitled Manuscript')}</strong><small>${ESC(d.metadata?.libraryCategory||'Other')} · ${formatDate(d.libraryUpdatedAt||d.updatedAt)}</small></span></button><button class="ss-project-delete" title="Delete manuscript" data-delete-id="${ESC(d.libraryId||d.id)}">Delete</button></article>`).join(''):'<div class="ss-empty"><strong>No manuscripts here yet.</strong><span>Create a new manuscript or open one from your computer.</span></div>';grid.querySelectorAll('[data-id]').forEach(b=>b.onclick=async()=>{const found=filtered.find(d=>(d.libraryId||d.id)===b.dataset.id);if(found)openManuscript(await loadLibraryDocument(found));});grid.querySelectorAll('[data-delete-id]').forEach(b=>b.onclick=async()=>{if(confirm('Delete this manuscript from the ScriptSmith library?')){await deleteLibraryDocument(b.dataset.deleteId);renderProjects(category);}});}
  function newManuscript(type='document',category=null){hasOpenManuscript=true;const d=createDocument();d.type=type;d.title='Untitled Manuscript';d.metadata.libraryCategory=category;d.metadata.chapters=[];setCurrentDocument(d);currentRecord=null;activeChapterId=null;renderWorkspace();}
  function openManuscript(d){hasOpenManuscript=true;setCurrentDocument(d);currentRecord=null;activeChapterId=null;renderWorkspace();}
  function renderWorkspace(){setActiveTab('write');libraryEl().hidden=true;workspaceEl().hidden=false;currentView='writing';const d=doc();workspaceEl().innerHTML=`<header class="ss-work-header"><div class="ss-work-brand"><button class="ss-back" data-action="back">‹ Library</button><span class="ss-mark">S</span><span><strong>ScriptSmith</strong><small>${ESC(d.metadata?.libraryCategory||'Manuscript')}</small></span></div><div class="ss-title-wrap"><input id="ss-title" value="${ESC(d.title)}" aria-label="Manuscript title"></div><div class="ss-work-actions"><span id="ss-save-status">Ready</span><button class="ss-button" data-action="new">New</button><button class="ss-button" data-action="open">Open</button><button class="ss-primary" data-action="save">Save</button><button class="ss-button" data-action="save-as">Save As</button><button class="ss-button" data-action="export">Export</button><button class="ss-button" data-action="site-pull">Pull from website</button><button class="ss-button" data-action="site-push">Push to website</button></div></header><nav class="ss-manuscript-tabs" aria-label="Manuscript workspace"><button class="active" data-view="writing">Writing</button><button data-view="manuscript">Manuscript</button><button data-view="prologue">Prologue</button><button data-view="epilogue">Epilogue</button><button data-view="characters">Characters</button><button data-view="worlds">Worlds</button><button data-view="portal">World Portal</button><button data-view="timeline">Timeline</button><button data-view="notes">Notes</button></nav><nav class="ss-mobile-tabs" aria-label="Editor sections"><button class="active" data-mtab="write">Write</button><button data-mtab="story">Story</button><button data-mtab="world">World</button><button data-mtab="notes">Notes</button></nav><div class="ss-mobile-subbar" id="ss-mobile-subbar"></div><main class="ss-workspace-body"><section id="ss-view" class="ss-view"></section></main>`;document.querySelector('#ss-title').oninput=e=>{updateDocumentTitle(e.target.value);markDirty();};workspaceEl().onclick=handleWorkspaceClick;workspaceEl().querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>switchView(b.dataset.view));if(typeof initMobileTabs==='function')initMobileTabs();switchView('writing');}
  async function handleWorkspaceClick(e){const a=e.target.closest('[data-action]');if(!a)return;const action=a.dataset.action;if(action==='back'){syncWriting();showLibrary();return;}if(action==='new'){if(confirm('Start a new manuscript? Unsaved changes will remain unsaved.'))newManuscript();return;}if(action==='open'){syncWriting();const d=await openProject();if(d)openManuscript(d);return;}if(action==='save'){syncWriting();await saveCurrent();return;}if(action==='save-as'){syncWriting();const newTitle=prompt('Save a copy as:',doc().title+' (copy)');if(newTitle&&newTitle.trim()){const copy=structuredClone(doc());copy.id=crypto.randomUUID();copy.title=newTitle.trim();copy.createdAt=new Date().toISOString();copy.updatedAt=new Date().toISOString();try{await saveToLibrary(copy);try{if(await getUser())await uploadManuscript(copy);}catch(_){}toast('Saved a copy to your library.');}catch(e){toast('Save As failed.');}}return;}if(action==='export'){syncWriting();if(await exportProject(doc()))toast('Export complete.');return;}if(action==='site-pull'){await pullFromWebsite();return;}if(action==='site-push'){await pushToWebsite();return;}if(action==='delete-record'){deleteRecord(a.dataset.key,a.dataset.id);return;}if(action==='add-record'){addRecord(a.dataset.key);return;}if(action==='add-chapter'){addChapter();return;}if(action==='delete-chapter'){deleteChapter(a.dataset.id);return;}if(action==='move-chapter'){moveChapter(a.dataset.id,Number(a.dataset.direction));return;}if(action==='save-front'){saveFrontMatter(a.dataset.type);return;}if(action==='save-notes'){saveNotes();return;}if(action==='save-timeline'){saveTimeline();return;}}
  function switchView(view){syncWriting();currentView=view;workspaceEl().querySelectorAll('.ss-manuscript-tabs button').forEach(b=>b.classList.toggle('active',b.dataset.view===view));if(typeof syncMobileTabs==='function')syncMobileTabs(view);if(view==='writing'){currentRecord=null;renderWriting();}else{activeChapterId=null;if(view==='manuscript')renderManuscript();else if(view==='prologue'||view==='epilogue')renderFrontMatter(view);else if(view==='characters')renderManager('characters','Characters','Character');else if(view==='worlds')renderManager('locations','Worlds','World');else if(view==='portal')renderPortal();else if(view==='timeline')renderTimeline();else if(view==='notes')renderNotes();}}
    function mobileTabForView(view){if(view==='writing')return 'write';if(view==='manuscript'||view==='prologue'||view==='epilogue')return 'story';if(view==='characters'||view==='worlds'||view==='portal'||view==='timeline')return 'world';if(view==='notes')return 'notes';return 'write';}
  function renderMobileSubbar(mtab){const bar=document.querySelector('#ss-mobile-subbar');if(!bar)return;const vb=(v,l)=>'<button data-mview="'+v+'" class="'+(currentView===v?'active':'')+'">'+l+'</button>';const cb=(c,l,t)=>'<button data-mcmd="'+c+'" title="'+(t||l)+'">'+l+'</button>';const cbv=(c,v,l)=>'<button data-mcmd="'+c+'" data-mval="'+v+'">'+l+'</button>';const grp=l=>'</div><div class="ss-mtools-group"><span class="ss-mtools-grp">'+l+'</span>';if(mtab==='write'){const sizes=FONT_SIZES.map(s=>'<option value="'+s+'">'+s+'</option>').join('');let _mtc=false;try{_mtc=localStorage.getItem('ss-mtools-collapsed')==='1';}catch(_){}bar.innerHTML='<div class="ss-mtools-wrap"><button type="button" class="ss-mtools-toggle" aria-expanded="'+(!_mtc)+'">'+(_mtc?'\u25B2 Show Tools':'\u25BC Hide Tools')+'</button><div class="ss-mtools-scroll"'+(_mtc?' hidden':'')+'><div class="ss-mtools-group"><span class="ss-mtools-grp">Edit</span>'+cb('cut','\u2702','Cut')+cb('copy','\u29C9','Copy')+cb('paste','\uD83D\uDCCB','Paste')+grp('Font')+'<span id="ss-mfont-slot"></span>'+'<select id="ss-msize" aria-label="Font size">'+sizes+'</select>'+cb('bold','B','Bold')+cb('italic','I','Italic')+cb('underline','U','Underline')+cb('strikeThrough','S','Strikethrough')+'<input id="ss-mtextcolor" type="color" value="#000000" title="Text color" aria-label="Text color">'+'<input id="ss-mhighlight" type="color" value="#fff2a8" title="Highlight color" aria-label="Highlight color">'+grp('Paragraph')+cb('justifyLeft','\u2261L','Align left')+cb('justifyCenter','\u2261C','Center')+cb('justifyRight','\u2261R','Align right')+cb('insertUnorderedList','\u2022 List','Bulleted list')+cb('insertOrderedList','1. List','Numbered list')+cb('outdent','\u2190','Decrease indent')+cb('indent','\u2192','Increase indent')+'<select id="ss-mspacing" aria-label="Line spacing"><option value="1">Single</option><option value="1.15">1.15</option><option value="1.5">1.5</option><option value="2">Double</option></select>'+grp('Styles')+'<select id="ss-mstyle" aria-label="Paragraph style"><option value="p">Normal</option><option value="h1">Title</option><option value="h2">Heading 1</option><option value="h3">Heading 2</option><option value="blockquote">Quote</option></select>'+grp('Insert')+cb('pageBreak','Page Break')+cb('sectionBreak','Section Break')+cb('headerFooter','Header/Footer')+cb('pageNumbers','Page #')+cb('table','Table')+cb('find','Find')+cb('replace','Replace')+grp('Layout')+'<select id="ss-mpaper" aria-label="Paper size"><option value="letter">Letter</option><option value="a4">A4</option></select>'+'<select id="ss-morient" aria-label="Orientation"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select>'+'<select id="ss-mcols" aria-label="Columns"><option value="1">1 col</option><option value="2">2 col</option><option value="3">3 col</option></select>'+cb('margins','Margins')+grp('Tools')+cb('toc','TOC')+cb('wordCount','Words')+cb('spellcheck','Spell')+cb('zoomOut','\u2212','Zoom out')+cb('zoomIn','+','Zoom in')+cb('zoomReset','100%','Reset zoom')+'</div></div></div>';const _mtt=bar.querySelector('.ss-mtools-toggle'),_mts=bar.querySelector('.ss-mtools-scroll');if(_mtt&&_mts){_mtt.onclick=()=>{const _wc=!_mts.hidden;_mts.hidden=_wc;_mtt.setAttribute('aria-expanded',String(!_wc));_mtt.innerHTML=_wc?'\u25B2 Tools':'\u25BC Tools';try{localStorage.setItem('ss-mtools-collapsed',_wc?'1':'0');}catch(_){}};}bar.querySelectorAll('[data-mcmd]').forEach(b=>{b.addEventListener('mousedown',e=>e.preventDefault());b.onclick=()=>{try{execTool(b.dataset.mcmd,b.dataset.mval||null)}catch(_){}}});const wire=(id,fn)=>{const el=bar.querySelector(id);if(el)el.onchange=()=>{try{fn(el)}catch(_){}}};wire('#ss-msize',el=>setSelectionFontSize(Number(el.value)));wire('#ss-mspacing',el=>setLineSpacing(Number(el.value)));wire('#ss-mstyle',el=>execCommand('formatBlock',el.value));wire('#ss-mpaper',el=>setPagePref('paper',el.value));wire('#ss-morient',el=>setPagePref('orientation',el.value));wire('#ss-mcols',el=>setPagePref('columns',Number(el.value)));const tc=bar.querySelector('#ss-mtextcolor');if(tc)tc.oninput=()=>{try{execCommand('foreColor',tc.value)}catch(_){}};const hc=bar.querySelector('#ss-mhighlight');if(hc)hc.oninput=()=>{try{execCommand('hiliteColor',hc.value)}catch(_){}};const fs=bar.querySelector('#ss-mfont-slot');if(fs){try{fs.replaceChildren(createFontPicker({current:(function(){try{return (JSON.parse(localStorage.getItem('scriptsmith-settings-v2')||'{}').themeFont)||'Georgia'}catch(_){return 'Georgia'}})(),onPick:applyFont}))}catch(_){}}}else if(mtab==='story'){bar.innerHTML=vb('manuscript','Manuscript')+vb('prologue','Prologue')+vb('epilogue','Epilogue');}else if(mtab==='world'){bar.innerHTML=vb('characters','Characters')+vb('worlds','Worlds')+vb('portal','Portal')+vb('timeline','Timeline');}else if(mtab){renderMobileSubbar('write');return;}
bar.querySelectorAll('[data-mview]').forEach(b=>b.onclick=()=>switchView(b.dataset.mview));}
  function syncMobileTabs(view){const mtab=mobileTabForView(view);const tabs=document.querySelectorAll('.ss-mobile-tabs button');tabs.forEach(b=>b.classList.toggle('active',b.dataset.mtab===mtab));renderMobileSubbar(mtab);}
  function initMobileTabs(){const tabs=document.querySelectorAll('.ss-mobile-tabs button');tabs.forEach(b=>b.onclick=()=>{const mtab=b.dataset.mtab;if(mtab==='write')switchView('writing');else if(mtab==='notes')switchView('notes');else{syncMobileTabs(mtab==='story'?'manuscript':'characters');renderMobileSubbar(mtab);}});}
function renderWriting(){const prefs=metadata().manuscriptPreferences||{},view=document.querySelector('#ss-view');view.innerHTML=`<section class="ss-writing-shell"><div class="ss-ribbon" id="ss-ribbon"><div class="ss-ribbon-tabs"><button class="active" data-ribbon="home">Home</button><button data-ribbon="styles">Styles</button><button data-ribbon="insert">Insert</button><button data-ribbon="layout">Layout</button><button data-ribbon="references">References</button><button data-ribbon="review">Review</button><button data-ribbon="view">View</button></div><div id="ss-ribbon-content"></div></div><div class="ss-editor-scroll"><div id="ss-pages" class="ss-pages"></div></div><footer class="ss-status"><span id="ss-word-count">0 words · 0 characters</span><span id="ss-page-count">1 page</span><span>100%</span></footer></section>`;buildRibbon('home');buildPages();document.querySelectorAll('[data-ribbon]').forEach(b=>b.onclick=()=>{document.querySelectorAll('[data-ribbon]').forEach(x=>x.classList.toggle('active',x===b));buildRibbon(b.dataset.ribbon);});applyEditorPreferences(prefs);}
  function buildRibbon(tab){const r=document.querySelector('#ss-ribbon-content');if(!r)return;const btn=(cmd,label,title=label)=>`<button class="ss-tool" data-cmd="${cmd}" title="${title}">${label}</button>`;if(tab==='home')r.innerHTML=`<div class="ss-ribbon-group"><b>Clipboard</b><div>${btn('cut','Cut')} ${btn('copy','Copy')} ${btn('paste','Paste')}</div></div><div class="ss-ribbon-group"><b>Font</b><div><span id="ss-font-slot"></span><select id="ss-size">${FONT_SIZES.map(s=>`<option value="${s}">${s}</option>`).join('')}</select>${btn('bold','B','Bold')} ${btn('italic','I','Italic')} ${btn('underline','U','Underline')} ${btn('strikeThrough','S','Strikethrough')}<input id="ss-text-color" type="color" value="#000000" title="Text color"><input id="ss-highlight-color" type="color" value="#fff2a8" title="Highlight color"></div></div><div class="ss-ribbon-group"><b>Paragraph</b><div>${btn('justifyLeft','Left')} ${btn('justifyCenter','Center')} ${btn('justifyRight','Right')} ${btn('insertUnorderedList','• List')} ${btn('insertOrderedList','1. List')} ${btn('outdent','← Indent')} ${btn('indent','Indent →')}<select id="ss-spacing"><option value="1">Single</option><option value="1.15">1.15</option><option value="1.5">1.5</option><option value="2">Double</option></select></div></div><div class="ss-ribbon-group"><b>Styles</b><div><select id="ss-style"><option value="p">Normal</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option><option value="blockquote">Quote</option></select></div></div>`;if(tab==='styles')r.innerHTML=`<div class="ss-ribbon-group"><b>Styles</b><div><button class="ss-tool" data-cmd="formatBlock" data-value="p">Normal</button><button class="ss-tool" data-cmd="formatBlock" data-value="h1">Title</button><button class="ss-tool" data-cmd="formatBlock" data-value="h2">Heading 1</button><button class="ss-tool" data-cmd="formatBlock" data-value="h3">Heading 2</button><button class="ss-tool" data-cmd="formatBlock" data-value="blockquote">Quote</button></div></div>`;if(tab==='insert')r.innerHTML=`<div class="ss-ribbon-group"><b>Pages</b><div>${btn('pageBreak','Page Break')} ${btn('sectionBreak','Section Break')}</div></div><div class="ss-ribbon-group"><b>Header & Footer</b><div>${btn('headerFooter','Header / Footer')} ${btn('pageNumbers','Page Numbers')}</div></div><div class="ss-ribbon-group"><b>Tables</b><div>${btn('table','Insert Table')}</div></div><div class="ss-ribbon-group"><b>Text</b><div>${btn('find','Find')} ${btn('replace','Find / Replace')}</div></div>`;if(tab==='layout')r.innerHTML=`<div class="ss-ribbon-group"><b>Page Setup</b><div><span>Use the Page Layout controls for paper size, orientation, margins and half-sheet booklet pages.</span></div></div>`;if(tab==='references')r.innerHTML=`<div class="ss-ribbon-group"><b>Manuscript</b><div>${btn('toc','Table of Contents')} ${btn('wordCount','Word Count')}</div></div>`;if(tab==='review')r.innerHTML=`<div class="ss-ribbon-group"><b>Proofing</b><div>${btn('spellcheck','Spell Check')} ${btn('find','Find')} ${btn('replace','Find / Replace')}</div></div>`;if(tab==='view')r.innerHTML=`<div class="ss-ribbon-group"><b>View</b><div>${btn('zoomOut','− Zoom')} ${btn('zoomIn','+ Zoom')} ${btn('zoomReset','100%')} ${btn('pageNumbers','Page Numbers')}</div></div>`;bindRibbon();}
  function applyFont(font){const ed=document.querySelector('#ss-pages .ss-page.active [contenteditable]')||document.querySelector('#ss-pages [contenteditable]');if(!ed)return;ed.focus();try{document.execCommand('fontName',false,font);}catch{}ed.dispatchEvent(new Event('input',{bubbles:true}));}
  function bindRibbon(){document.querySelectorAll('#ss-ribbon [data-cmd]').forEach(b=>{b.addEventListener('mousedown',e=>e.preventDefault());b.onclick=()=>execTool(b.dataset.cmd,b.dataset.value||null);});const fontSlot=document.querySelector('#ss-font-slot');if(fontSlot)fontSlot.replaceChildren(createFontPicker({current:(function(){try{return (JSON.parse(localStorage.getItem('scriptsmith-settings-v2')||'{}').themeFont)||'Georgia'}catch(_){return 'Georgia'}})(),onPick:applyFont}));const size=document.querySelector('#ss-size');if(size)size.onchange=()=>setSelectionFontSize(Number(size.value));const spacing=document.querySelector('#ss-spacing');if(spacing)spacing.onchange=()=>setLineSpacing(Number(spacing.value));const style=document.querySelector('#ss-style');if(style)style.onchange=()=>execCommand('formatBlock',style.value);const tc=document.querySelector('#ss-text-color');if(tc)tc.oninput=()=>execCommand('foreColor',tc.value);const hc=document.querySelector('#ss-highlight-color');if(hc)hc.oninput=()=>execCommand('hiliteColor',hc.value);const paper=document.querySelector('#ss-paper');if(paper)paper.onchange=()=>setPagePref('paper',paper.value);const orientation=document.querySelector('#ss-orientation');if(orientation)orientation.onchange=()=>setPagePref('orientation',orientation.value);const columns=document.querySelector('#ss-columns');if(columns)columns.onchange=()=>setPagePref('columns',Number(columns.value));}
  function editor(){return document.querySelector('#ss-pages');}function focusEditor(){const e=editor();if(!e)return null;const p=e.querySelector('.ss-page.active [contenteditable]')||e.querySelector('[contenteditable]');p?.focus();return p;}let savedRange=null;function snapshotSelection(){try{const sel=getSelection();const ed=editor();if(sel&&sel.rangeCount&&ed&&ed.contains(sel.getRangeAt(0).commonAncestorContainer))savedRange=sel.getRangeAt(0).cloneRange();}catch{}}document.addEventListener('mousedown',snapshotSelection,true);document.addEventListener('focusout',snapshotSelection,true);function restoreSelection(){try{const sel=getSelection();const ed=editor();const inside=sel&&sel.rangeCount&&ed&&ed.contains(sel.getRangeAt(0).commonAncestorContainer);if(!inside&&savedRange){sel.removeAllRanges();sel.addRange(savedRange.cloneRange());return true;}if(inside&&savedRange){const r=sel.getRangeAt(0);const same=r.startContainer===savedRange.startContainer&&r.startOffset===savedRange.startOffset&&r.endContainer===savedRange.endContainer&&r.endOffset===savedRange.endOffset;if(!same&&r.collapsed){sel.removeAllRanges();sel.addRange(savedRange.cloneRange());return true;}}}catch{}return false;}function setSelectionFontSize(pt){const wasInEditor=document.activeElement&&editor()&&editor().contains(document.activeElement);focusEditor();if(!wasInEditor)restoreSelection();const sel=getSelection();if(!sel||!sel.rangeCount)return;const range=sel.getRangeAt(0);if(range.collapsed){const node=sel.anchorNode;const el=(node&&node.nodeType===3)?node.parentElement:node;if(el&&el.style)el.style.setProperty('font-size',pt+'pt');onEditorInput();return;}const span=document.createElement('span');span.style.setProperty('font-size',pt+'pt');try{range.surroundContents(span);}catch(_){if(range.endContainer.nodeType===3&&range.endOffset>0&&range.endOffset<range.endContainer.nodeValue.length)range.endContainer.splitText(range.endOffset);if(range.startContainer.nodeType===3&&range.startOffset>0&&range.startOffset<range.startContainer.nodeValue.length){const after=range.startContainer.splitText(range.startOffset);range.setStart(after,0);}const root=range.commonAncestorContainer;const nodes=[];if(root.nodeType===3&&range.intersectsNode(root))nodes.push(root);else{const tw=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode(n){return range.intersectsNode(n)?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_REJECT;}});let n;while((n=tw.nextNode()))nodes.push(n);}nodes.forEach(t=>{if(!t.nodeValue||!t.nodeValue.trim())return;const s=document.createElement('span');s.style.setProperty('font-size',pt+'pt');t.parentNode.insertBefore(s,t);s.appendChild(t);});}onEditorInput();}function execCommand(cmd,value=null){const wasInEditor=document.activeElement&&editor()&&editor().contains(document.activeElement);focusEditor();if(!wasInEditor)restoreSelection();try{document.execCommand(cmd,false,value);onEditorInput();}catch{}}
  function execTool(cmd,value=null){if(['bold','italic','underline','strikeThrough','justifyLeft','justifyCenter','justifyRight','insertUnorderedList','insertOrderedList','outdent','indent','cut','copy','paste'].includes(cmd)){execCommand(cmd);return;}if(cmd==='formatBlock')return execCommand('formatBlock',value||'p');if(cmd==='pageBreak')return insertPageBreak();if(cmd==='sectionBreak')return insertSectionBreak();if(cmd==='headerFooter')return editHeaderFooter();if(cmd==='pageNumbers'){metadata().manuscriptPreferences=metadata().manuscriptPreferences||{};metadata().manuscriptPreferences.pageNumbers=metadata().manuscriptPreferences.pageNumbers===false;applyEditorPreferences(metadata().manuscriptPreferences);markDirty();return;}if(cmd==='table'){insertTable(Math.max(1,Number(prompt('Rows:','2'))||2),Math.max(1,Number(prompt('Columns:','2'))||2));return;}if(cmd==='find')return findText();if(cmd==='replace')return replaceText();if(cmd==='toc'){switchView('manuscript');return;}if(cmd==='wordCount'){toast(`${countWords(allEditorText())} words · ${countCharacters(allEditorText())} characters`);return;}if(cmd==='spellcheck'){const e=focusEditor();if(e)e.spellcheck=!e.spellcheck;return;}if(cmd==='margins')return setMargins();if(cmd==='zoomIn')return changeZoom(.1);if(cmd==='zoomOut')return changeZoom(-.1);if(cmd==='zoomReset')return changeZoom(1,true);}
  function setLineSpacing(n){const e=focusEditor();if(e){e.style.lineHeight=String(n);metadata().manuscriptPreferences=metadata().manuscriptPreferences||{};metadata().manuscriptPreferences.lineSpacing=n;markDirty();}}function setPagePref(key,value){metadata().manuscriptPreferences=metadata().manuscriptPreferences||{};metadata().manuscriptPreferences[key]=value;applyEditorPreferences(metadata().manuscriptPreferences);markDirty();}function setMargins(){const v=Number(prompt('Page margin in inches (0.5–2):','1'));if(v>=.5&&v<=2)setPagePref('margin',v);}function changeZoom(delta,reset=false){const p=editor();if(!p)return;let z=reset?1:Number(p.dataset.zoom||1)+delta;z=Math.max(.6,Math.min(1.6,z));p.dataset.zoom=z;p.style.setProperty('--ss-zoom',z);}

  // The document model is canonical. This only materializes it into page views.
  // Generated pagination boundaries are presentation state; explicit page breaks are preserved.
  function buildPages(){
    const pagesEl=editor();if(!pagesEl)return;
    const source=activeRecordContent()||'';
    pagesEl.innerHTML='';
    const chunks=source.split(/<div class="scriptsmith-page-break"[^>]*>.*?<\/div>/g);
    chunks.forEach((html,i)=>{
      const page=addPage(html,i);
      if(i>0){
        page.dataset.explicitBreak='1';
        // Breaks loaded from a saved document used to be invisible and
        // unremovable: buildPages split them out, and underflow refuses to
        // pull content across an explicit break, so a title page could sit
        // empty forever with no way to close the gap. Render a clickable
        // marker OUTSIDE .ss-page-content so pagination never moves it
        // and syncWriting never serializes it.
        const marker=document.createElement('div');
        marker.className='scriptsmith-page-break';
        marker.contentEditable='false';
        marker.textContent='Page Break — click to remove';
        marker.style.cssText='margin:8px 0;padding:7px;border-top:2px dashed #8a8178;border-bottom:2px dashed #8a8178;text-align:center;font-size:12px;color:#675f58;background:#faf7f2;cursor:pointer;';
        marker.onclick=()=>{
          page.dataset.explicitBreak='';
          marker.remove();
          onEditorInput();
          page.querySelector('.ss-page-content')?.dispatchEvent(new Event('input',{bubbles:true}));
        };
        page.insertBefore(marker,page.querySelector('.ss-page-content'));
      }
    });
    if(!pagesEl.children.length)addPage('',0);
    activatePage(0);
    pagesEl.querySelectorAll('[contenteditable]').forEach(e=>e.addEventListener('focus',()=>activatePage(Number(e.closest('.ss-page').dataset.page)||0)));
    updateEditorStats();
    setTimeout(flowPagination,50);
  }
  function flowPagination(){
    const pagesEl=editor();if(!pagesEl)return;
    const pages=[...pagesEl.querySelectorAll('.ss-page')];
    for(let i=0;i<pages.length;i++){
      const content=pages[i].querySelector('.ss-page-content');
      if(!content)continue;
      let guard=0;
      while(content.scrollHeight>content.clientHeight+2&&guard<100){
        guard++;
        let next=pages[i+1];
        if(!next){
          next=addPage('',pages.length);
          pages.push(next);
          next.querySelector('[contenteditable]').addEventListener('focus',()=>activatePage(Number(next.dataset.page)||0));
        }
        const nextContent=next.querySelector('.ss-page-content');
        const lastChild=content.lastElementChild;
        if(!lastChild)break;
        // If the last child itself overflows, split its text
        if(lastChild.scrollHeight>content.clientHeight){
          const text=lastChild.textContent||'';
          if(text.length>10){
            const mid=Math.floor(text.length/2);
            const keep=document.createElement(lastChild.tagName||'P');
            keep.textContent=text.slice(0,mid);
            const move=document.createElement(lastChild.tagName||'P');
            move.textContent=text.slice(mid);
            lastChild.replaceWith(keep);
            nextContent.prepend(move);
            continue;
          }
        }
        nextContent.prepend(lastChild);
      }
    }
    // Remove trailing empty pages (keep at least one)
    const allPages=[...pagesEl.querySelectorAll('.ss-page')];
    for(let i=allPages.length-1;i>0;i--){
      const c=allPages[i].querySelector('.ss-page-content');
      if(c&&!c.textContent.trim()&&!c.querySelector('img')){
        allPages[i].remove();
      }else break;
    }
    updateEditorStats();
  }
  function addPage(html='',index=null){const pagesEl=editor();if(!pagesEl)return;const page=document.createElement('article');page.className='ss-page';page.dataset.page=index??pagesEl.children.length;page.innerHTML=`<div class="ss-paper-header"></div><div class="ss-page-content" contenteditable="true" spellcheck="${readSettings().spellcheck}">${html}</div><div class="ss-paper-footer"></div>`;pagesEl.appendChild(page);return page;}
  function activatePage(i){editor()?.querySelectorAll('.ss-page').forEach((p,n)=>p.classList.toggle('active',n===i));}
  function allEditorText(){return [...(editor()?.querySelectorAll('.ss-page-content')||[])].map(x=>x.innerText).join('\n');}
  function activeRecordContent(){if(currentRecord)return records(currentRecord.key).find(r=>r.id===currentRecord.id)?.content||'';if(activeChapterId)return chapters().find(c=>c.id===activeChapterId)?.content||'';return doc().content||'';}

  // Never turn automatically generated page boundaries into permanent document page breaks.
  // Only boundaries that originated from an explicit Page Break command are persisted.
  function syncWriting(){
    if(currentView!=='writing')return;
    const e=editor();if(!e)return;
    const html=[...e.querySelectorAll('.ss-page')].map((p,i)=>{
      const content=p.querySelector('.ss-page-content')?.innerHTML||'';
      return i>0&&p.dataset.explicitBreak==='1'
        ? '<div class="scriptsmith-page-break" contenteditable="false">Page Break</div>'+content
        : content;
    }).join('');
    if(currentRecord){const r=records(currentRecord.key).find(x=>x.id===currentRecord.id);if(r)r.content=html;}
    else if(activeChapterId){const c=chapters().find(x=>x.id===activeChapterId);if(c)c.content=html;}
    else updateDocumentContent(html);
  }
  function onEditorInput(){syncWriting();updateEditorStats();markDirty();}
  function updateEditorStats(){const words=countWords(allEditorText()),chars=countCharacters(allEditorText()),pages=editor()?.querySelectorAll('.ss-page').length||1;const w=document.querySelector('#ss-word-count'),p=document.querySelector('#ss-page-count');if(w)w.textContent=`${words} words · ${chars} characters`;if(p)p.textContent=`${pages} ${pages===1?'page':'pages'}`;}
  
  function applyEditorPreferences(p){const pages=editor();if(!pages)return;document.querySelectorAll('.ss-page-content').forEach(e=>{e.style.lineHeight=String(p.lineSpacing||1);e.spellcheck=p.spellcheck!==false;});document.querySelectorAll('.ss-paper-header').forEach(h=>h.textContent=p.header||'');document.querySelectorAll('.ss-paper-footer').forEach(f=>{const n=Number(f.closest('.ss-page').dataset.page)+1;f.textContent=p.footer||((p.pageNumbers!==false)?`Page ${n}`:'');});}
  function insertPageBreak(){const e=focusEditor();if(!e)return;const br=document.createElement('div');br.className='scriptsmith-page-break';br.contentEditable='false';br.textContent='Page Break — click to remove';br.onclick=()=>{br.remove();onEditorInput();};const s=getSelection(),r=s?.rangeCount?s.getRangeAt(0):null;if(r&&e.contains(r.commonAncestorContainer)){r.collapse(false);r.insertNode(br);}else e.appendChild(br);onEditorInput();}
  function insertSectionBreak(){const e=focusEditor();if(!e)return;const br=document.createElement('div');br.className='scriptsmith-section-break';br.contentEditable='false';br.textContent='Section Break';e.appendChild(br);onEditorInput();}
  function insertTable(rows,cols){const e=focusEditor();if(!e)return;const table=document.createElement('table');table.className='ss-editor-table';for(let r=0;r<rows;r++){const tr=table.insertRow();for(let c=0;c<cols;c++)tr.insertCell().innerHTML='&nbsp;';}e.appendChild(table);onEditorInput();}
  function findText(){const q=prompt('Find text:');if(!q)return;if(!window.find?.(q))toast('Text not found.');}
  function replaceText(){const q=prompt('Find:');if(!q)return;const r=prompt('Replace with:');if(r===null)return;editor()?.querySelectorAll('.ss-page-content').forEach(x=>x.innerHTML=x.innerHTML.split(q).join(ESC(r)));onEditorInput();}
  function editHeaderFooter(){const m=metadata();m.manuscriptPreferences=m.manuscriptPreferences||{};const h=prompt('Header text:',m.manuscriptPreferences.header||'');if(h===null)return;const f=prompt('Footer text:',m.manuscriptPreferences.footer||'');if(f===null)return;m.manuscriptPreferences.header=h;m.manuscriptPreferences.footer=f;applyEditorPreferences(m.manuscriptPreferences);markDirty();}

  function renderManuscript(){activeChapterId=null;const view=document.querySelector('#ss-view'),a=chapters(),m=metadata();view.innerHTML=`<section class="ss-panel"><div class="ss-panel-head"><div><p class="ss-eyebrow">MANUSCRIPT</p><h1>Manuscript</h1><p>Organization only. Writing stays in the Writing tab.</p></div><button class="ss-primary" data-action="add-chapter">+ Chapter</button></div><div class="ss-toc-card"><h2>Table of Contents</h2><div class="ss-toc-mode"><label><input type="radio" name="tocmode" value="automatic" ${(m.tableOfContents?.mode||'automatic')==='automatic'?'checked':''}> Automatic from chapters</label><label><input type="radio" name="tocmode" value="manual" ${(m.tableOfContents?.mode||'automatic')==='manual'?'checked':''}> Manual</label></div><div class="ss-toc-list">${a.map((c,i)=>`<div class="ss-toc-row"><span>${i+1}.</span><input value="${ESC(c.title)}" data-chapter-title="${ESC(c.id)}"><div><button class="ss-primary" data-open-chapter="${ESC(c.id)}">Write</button><button class="ss-button" data-action="move-chapter" data-id="${ESC(c.id)}" data-direction="-1">↑</button><button class="ss-button" data-action="move-chapter" data-id="${ESC(c.id)}" data-direction="1">↓</button><button class="ss-button danger" data-action="delete-chapter" data-id="${ESC(c.id)}">Delete</button></div></div>`).join('')||'<div class="ss-empty">No chapters yet.</div>'}</div><div class="ss-front-summary"><span>Prologue</span><strong>${m.prologue?.enabled?'Included':'Not written'}</strong><span>Epilogue</span><strong>${m.epilogue?.enabled?'Included':'Not written'}</strong></div></div></section>`;view.querySelectorAll('[data-open-chapter]').forEach(b=>b.onclick=()=>{activeChapterId=b.dataset.openChapter;currentRecord=null;switchView('writing');});view.querySelectorAll('[data-chapter-title]').forEach(i=>i.oninput=()=>{const c=a.find(x=>x.id===i.dataset.chapterTitle);if(c){c.title=i.value;markDirty();}});view.querySelectorAll('input[name="tocmode"]').forEach(x=>x.onchange=()=>{m.tableOfContents=m.tableOfContents||{};m.tableOfContents.mode=x.value;markDirty();});}
  function addChapter(){const a=chapters();a.push({id:uid(),title:`Chapter ${a.length+1}`,content:''});markDirty();renderManuscript();}
  function deleteChapter(id){const a=chapters();if(a.length<=1){toast('A manuscript must keep at least one chapter.');return;}if(confirm('Delete this chapter and its writing?')){const i=a.findIndex(x=>x.id===id);if(i>=0)a.splice(i,1);markDirty();renderManuscript();}}
  function moveChapter(id,d){const a=chapters(),i=a.findIndex(x=>x.id===id),j=i+d;if(i<0||j<0||j>=a.length)return;[a[i],a[j]]=[a[j],a[i]];markDirty();renderManuscript();}
  function renderFrontMatter(type){const m=metadata();m[type]=m[type]||{enabled:false,title:type==='prologue'?'Prologue':'Epilogue',content:''};const x=m[type];document.querySelector('#ss-view').innerHTML=`<section class="ss-panel ss-frontmatter"><div class="ss-panel-head"><div><p class="ss-eyebrow">${type.toUpperCase()}</p><h1>${type==='prologue'?'Prologue':'Epilogue'}</h1><p>Dedicated editing area. This is not a chapter.</p></div></div><label>Title<input id="ss-fm-title" value="${ESC(x.title)}"></label><label>Content<textarea id="ss-fm-content" rows="22">${ESC(x.content||'')}</textarea></label><div class="ss-form-actions"><button class="ss-primary" data-action="save-front" data-type="${type}">Save ${type}</button></div><details><summary>Writing guidance</summary><p>${type==='prologue'?'Use a prologue to establish context, voice, history, or a hook before Chapter 1.':'Use an epilogue for aftermath, closure, or a glimpse of what comes next after the main story.'}</p></details></section>`;}
  function saveFrontMatter(type){const m=metadata();m[type]=m[type]||{};m[type].title=document.querySelector('#ss-fm-title').value;m[type].content=document.querySelector('#ss-fm-content').value;m[type].enabled=Boolean(m[type].content.trim());markDirty();toast(`${type==='prologue'?'Prologue':'Epilogue'} saved.`);}
  function renderManager(key,title,label){const list=records(key),view=document.querySelector('#ss-view');view.innerHTML=`<section class="ss-panel"><div class="ss-panel-head"><div><p class="ss-eyebrow">${title.toUpperCase()}</p><h1>${title}</h1><p>Manage information belonging to this manuscript.</p></div><button class="ss-primary" data-action="add-record" data-key="${key}">+ Add ${label}</button></div><div class="ss-record-list">${list.length?list.map(r=>{const cvAvatar=key==='characters'?`<span class="ss-record-avatar" aria-hidden="true">${portraitForRecord(r).svg}</span>`:'';return `<article class="ss-record-card"><button class="ss-record-open" data-record-id="${ESC(r.id)}">${cvAvatar}<span class="ss-record-text"><strong>${ESC(r.name||`Untitled ${label}`)}</strong><span>${ESC(r.summary||'Open profile')}</span></span></button><button class="ss-button danger" data-action="delete-record" data-key="${key}" data-id="${ESC(r.id)}">Delete</button></article>`;}).join(''):`<div class="ss-empty"><strong>No ${title.toLowerCase()} yet.</strong><span>Add one to begin building this manuscript.</span></div>`}</div></section>`;view.querySelectorAll('[data-record-id]').forEach(b=>b.onclick=()=>openRecord(key,b.dataset.recordId,label));}
  function addRecord(key){const label=key==='characters'?'Character':'World',r={id:uid(),name:`New ${label}`,summary:'',content:'',createdAt:now(),updatedAt:now()};records(key).push(r);currentRecord={key,id:r.id};markDirty();renderRecordEditor(key,r.id,label);}
  function deleteRecord(key,id){if(!confirm('Delete this item?'))return;const a=records(key),i=a.findIndex(x=>x.id===id);if(i>=0)a.splice(i,1);currentRecord=null;markDirty();renderManager(key,key==='characters'?'Characters':'Worlds',key==='characters'?'Character':'World');}
  function openRecord(key,id,label){currentRecord={key,id};const r=records(key).find(x=>x.id===id);if(r)renderRecordEditor(key,id,label);}
  function portraitEditorHtml(r){const p=portraitForRecord(r);return `<div class="ss-portrait-row" id="ss-portrait-row"><div class="ss-portrait" id="ss-portrait" title="Procedural portrait — drawn offline from your notes, no AI involved">${p.svg}</div><div class="ss-portrait-meta"><button class="ss-button" id="ss-portrait-regen" type="button">🎲 Regenerate portrait</button><p class="ss-portrait-note">${p.monogram?'Add Appearance or Fashion notes, then save, to grow a portrait from this monogram.':'Procedural portrait drawn offline from your Appearance &amp; Fashion notes.'}</p><p class="ss-portrait-seed">Portrait seed <span id="ss-portrait-seed-num">${p.seed}</span></p></div></div>`;}
  function renderRecordEditor(key,id,label){const r=records(key).find(x=>x.id===id);if(!r)return;const character=key==='characters';const fields=character?[['appearance','Appearance'],['personality','Personality / temperament'],['psychology','Psychology / defense mechanisms'],['fears','Fears'],['desires','Core desires / motivations'],['values','Values / beliefs'],['flaws','Flaws / weaknesses'],['strengths','Strengths'],['backstory','Full backstory'],['adventure','Adventure / experiences'],['family','Family / relatives'],['relationships','Relationships'],['favoriteMusic','Favorite music / songs / artists'],['favoriteBooks','Favorite books'],['favoriteShows','Favorite shows / films'],['fashion','Fashion / clothing style'],['hobbies','Hobbies / interests'],['secrets','Secrets'],['characterArc','Character arc / growth']]:[['description','Description'],['history','History'],['culture','Culture'],['geography','Geography'],['people','People'],['politics','Politics'],['religion','Religion'],['technology','Technology'],['importantPlaces','Important places'],['notes','Notes']];document.querySelector('#ss-view').innerHTML=`<section class="ss-panel"><div class="ss-panel-head"><div><button class="ss-button" id="ss-record-back">‹ Back</button><p class="ss-eyebrow">${label.toUpperCase()}</p><h1>${character?'Character Bible':label}</h1></div><button class="ss-button danger" data-action="delete-record" data-key="${key}" data-id="${ESC(id)}">Delete</button></div>${character?portraitEditorHtml(r):''}<label>Name<input id="ss-record-name" value="${ESC(r.name||'')}"></label><label>Summary<textarea id="ss-record-summary" rows="3">${ESC(r.summary||'')}</textarea></label>${character?`<div class="ss-record-meta-row"><label>Role / archetype<input id="ss-record-role" value="${ESC(r.role||'')}"></label><label>Status<input id="ss-record-status" value="${ESC(r.status||'')}"></label></div>`:''}<div class="ss-profile-grid">${fields.map(([k,l])=>`<label>${l}<textarea data-profile-field="${k}" rows="4">${ESC(r[k]||'')}</textarea></label>`).join('')}</div>${character?worldTagHtml(r):worldCharsHtml(id)}<div class="ss-form-actions"><button class="ss-primary" id="ss-record-save">Save ${label}</button></div></section>`;document.querySelector('#ss-record-back').onclick=()=>renderManager(key,character?'Characters':'Worlds',label);document.querySelectorAll('[data-open-char]').forEach(b=>b.onclick=()=>openRecord('characters',b.dataset.openChar,'Character'));function syncRecordFields(){r.name=document.querySelector('#ss-record-name').value;r.summary=document.querySelector('#ss-record-summary').value;document.querySelectorAll('[data-profile-field]').forEach(x=>r[x.dataset.profileField]=x.value);if(character){const role=document.querySelector('#ss-record-role');if(role)r.role=role.value;const st=document.querySelector('#ss-record-status');if(st)r.status=st.value;r.worlds=[...document.querySelectorAll('[data-world-link]:checked')].map(x=>x.dataset.worldLink);}r.updatedAt=now();}document.querySelector('#ss-record-save').onclick=()=>{syncRecordFields();markDirty();paintPortrait(r,syncRecordFields);toast(`${label} saved.`);};bindPortraitRegen(r,syncRecordFields);}
  function paintPortrait(r,sync){const row=document.querySelector('#ss-portrait-row');if(!row)return;row.outerHTML=portraitEditorHtml(r);bindPortraitRegen(r,sync);}
  function bindPortraitRegen(r,sync){const b=document.querySelector('#ss-portrait-regen');if(b)b.onclick=()=>{sync();r.portraitSeed=newPortraitSeed();markDirty();paintPortrait(r,sync);toast('New portrait generated.');};}

  // Universal World Portal helpers (restored): cross-link characters <-> worlds.
function worldTagHtml(r){const worlds=records('locations');const mine=Array.isArray(r.worlds)?r.worlds:[];return `<fieldset class="ss-world-links"><legend>Worlds</legend><p>Tag the worlds this character belongs to.</p>${worlds.length?`<div class="ss-checkbox-list">${worlds.map(w=>`<label class="ss-check"><input type="checkbox" data-world-link="${ESC(w.id)}" ${mine.includes(w.id)?'checked':''}><span>${ESC(w.name||'Untitled World')}</span></label>`).join('')}</div>`:'<p>No worlds yet — add one from the Worlds tab.</p>'}</fieldset>`;}
function worldCharsHtml(id){const mine=records('characters').filter(c=>Array.isArray(c.worlds)&&c.worlds.includes(id));return `<div class="ss-world-links"><h3>Characters in this world</h3>${mine.length?`<div class="ss-checkbox-list">${mine.map(c=>`<button class="ss-button" data-open-char="${ESC(c.id)}">${ESC(c.name||'Untitled Character')}</button>`).join('')}</div>`:'<p>None yet — tag characters from their profiles.</p>'}</div>`;}
function renderPortal(){const chars=records('characters'),worlds=records('locations'),events=records('timeline'),view=document.querySelector('#ss-view');
  const worldName=id=>worlds.find(w=>w.id===id)?.name||'Unknown world';
  const charsInWorld=wid=>chars.filter(c=>Array.isArray(c.worlds)&&c.worlds.includes(wid));
  const filtered=portalWorldFilter==='all'?chars:portalWorldFilter==='none'?chars.filter(c=>!Array.isArray(c.worlds)||!c.worlds.length):charsInWorld(portalWorldFilter);
  const evText=e=>`${e.title||''} ${e.description||''}`;
  const eventMentions=e=>{const t=evText(e).toLowerCase();const hits=[];chars.forEach(c=>{if(c.name&&t.includes(c.name.toLowerCase()))hits.push(c.name);});worlds.forEach(w=>{if(w.name&&t.includes(w.name.toLowerCase()))hits.push(w.name);});return hits;};
  view.innerHTML=`<section class="ss-panel"><div class="ss-panel-head"><div><p class="ss-eyebrow">WORLD PORTAL</p><h1>World Portal</h1><p class="ss-portal-count">${chars.length} character${chars.length===1?'':'s'} · ${worlds.length} world${worlds.length===1?'':'s'} · ${events.length} timeline event${events.length===1?'':'s'}</p></div></div><div class="ss-portal-section"><h2>Characters</h2><div class="ss-filter-pills"><button class="ss-chip ${portalWorldFilter==='all'?'active':''}" data-portal-filter="all">All</button>${worlds.map(w=>`<button class="ss-chip ${portalWorldFilter===w.id?'active':''}" data-portal-filter="${ESC(w.id)}">${ESC(w.name||'Untitled World')}</button>`).join('')}<button class="ss-chip ${portalWorldFilter==='none'?'active':''}" data-portal-filter="none">No world</button></div><div class="ss-portal-grid">${filtered.length?filtered.map(c=>{const cw=(Array.isArray(c.worlds)?c.worlds:[]).map(worldName);return `<article class="ss-portal-card"><button class="ss-portal-open" data-portal-char="${ESC(c.id)}"><strong><span class="ss-status-dot" style="background:${statusColor(c.status)}" title="${ESC(c.status||'No status set')}"></span>${ESC(c.name||'Untitled Character')}</strong><span class="ss-portal-summary">${ESC(oneLine(c.summary)||'Open profile')}</span></button><div class="ss-portal-meta">${c.role?`<span class="ss-role">${ESC(c.role)}</span>`:''}${cw.map(n=>`<span class="ss-world-tag">${ESC(n)}</span>`).join('')}</div></article>`;}).join(''):'<div class="ss-empty"><strong>No characters here.</strong><span>Tag characters with a world from their profile.</span></div>'}</div></div><div class="ss-portal-section"><h2>Worlds</h2><div class="ss-portal-grid">${worlds.length?worlds.map(w=>{const mine=charsInWorld(w.id);const evs=w.name?events.filter(e=>evText(e).toLowerCase().includes(w.name.toLowerCase())):[];return `<article class="ss-portal-card"><button class="ss-portal-open" data-portal-world="${ESC(w.id)}"><strong>${ESC(w.name||'Untitled World')}</strong><span class="ss-portal-summary">${ESC(oneLine(w.summary)||'Open world')}</span></button><div class="ss-portal-meta"><span class="ss-count-pill">${mine.length} character${mine.length===1?'':'s'}</span><span class="ss-count-pill">${evs.length} timeline event${evs.length===1?'':'s'}</span></div>${mine.length?`<div class="ss-portal-names">${mine.map(c=>`<button class="ss-world-tag" data-portal-char="${ESC(c.id)}">${ESC(c.name||'Untitled Character')}</button>`).join('')}</div>`:''}</article>`;}).join(''):'<div class="ss-empty"><strong>No worlds yet.</strong><span>Add one from the Worlds tab.</span></div>'}</div></div><div class="ss-portal-section"><h2>Timeline</h2><div class="ss-timeline-mini">${events.length?events.map(e=>{const hits=eventMentions(e);return `<div class="ss-timeline-mini-row"><div><strong>${ESC(e.title||'Event')}</strong>${e.date?` <span class="ss-portal-count">${ESC(e.date)}</span>`:''}<p class="ss-portal-summary">${ESC(oneLine(e.description)||'')}</p></div>${hits.length?`<div class="ss-portal-meta">${hits.slice(0,4).map(h=>`<span class="ss-world-tag">${ESC(h)}</span>`).join('')}</div>`:''}</div>`;}).join(''):'<div class="ss-empty"><strong>No timeline events yet.</strong><span>Add events from the Timeline tab.</span></div>'}</div></div></section>`;
  view.querySelectorAll('[data-portal-filter]').forEach(b=>b.onclick=()=>{portalWorldFilter=b.dataset.portalFilter;renderPortal();});
  view.querySelectorAll('[data-portal-char]').forEach(b=>b.onclick=()=>openRecord('characters',b.dataset.portalChar,'Character'));
  view.querySelectorAll('[data-portal-world]').forEach(b=>b.onclick=()=>openRecord('locations',b.dataset.portalWorld,'World'));}
  function renderTimeline(){const list=records('timeline'),view=document.querySelector('#ss-view');view.innerHTML=`<section class="ss-panel"><div class="ss-panel-head"><div><p class="ss-eyebrow">TIMELINE</p><h1>Timeline</h1><p>Build and reorder the manuscript timeline.</p></div><button class="ss-primary" id="ss-add-timeline">+ Add Event</button></div><div id="ss-timeline-list">${list.length?list.map((e,i)=>`<article class="ss-timeline-row"><span class="ss-drag">☷</span><input data-timeline="title" data-index="${i}" value="${ESC(e.title||'Event')}"><input data-timeline="date" data-index="${i}" value="${ESC(e.date||'')}" placeholder="Date / time"><textarea data-timeline="description" data-index="${i}" rows="2" placeholder="Description">${ESC(e.description||'')}</textarea><button class="ss-button danger" data-timeline-delete="${i}">Delete</button></article>`).join(''):'<div class="ss-empty">No timeline events yet.</div>'}</div><div class="ss-form-actions"><button class="ss-primary" data-action="save-timeline">Save Timeline</button></div></section>`;document.querySelector('#ss-add-timeline').onclick=()=>{list.push({id:uid(),title:'New Event',date:'',description:''});markDirty();renderTimeline();};view.querySelectorAll('[data-timeline]').forEach(x=>x.oninput=()=>{list[Number(x.dataset.index)][x.dataset.timeline]=x.value;markDirty();});view.querySelectorAll('[data-timeline-delete]').forEach(x=>x.onclick=()=>{if(confirm('Delete this timeline event?')){list.splice(Number(x.dataset.timelineDelete),1);markDirty();renderTimeline();}});}
  function saveTimeline(){markDirty();toast('Timeline saved.');}
  function renderNotes(){const m=metadata();m.notes=Array.isArray(m.notes)?m.notes:[];const view=document.querySelector('#ss-view');view.innerHTML=`<section class="ss-panel"><div class="ss-panel-head"><div><p class="ss-eyebrow">NOTES</p><h1>Notes</h1><p>Keep notes organized inside this manuscript.</p></div><button class="ss-primary" id="ss-add-note">+ New Note</button></div><div id="ss-notes-list">${m.notes.length?m.notes.map((n,i)=>`<article class="ss-note-box"><div class="ss-note-head"><input data-note="name" data-index="${i}" value="${ESC(n.name||'Note')}"><button class="ss-button danger" data-note-delete="${i}">Delete</button></div><textarea data-note="content" data-index="${i}" rows="8">${ESC(n.content||'')}</textarea></article>`).join(''):'<div class="ss-empty">No notes yet.</div>'}</div><div class="ss-form-actions"><button class="ss-primary" data-action="save-notes">Save Notes</button></div></section>`;document.querySelector('#ss-add-note').onclick=()=>{m.notes.push({id:uid(),name:'New Note',content:''});markDirty();renderNotes();};view.querySelectorAll('[data-note]').forEach(x=>x.oninput=()=>{m.notes[Number(x.dataset.index)][x.dataset.note]=x.value;markDirty();});view.querySelectorAll('[data-note-delete]').forEach(x=>x.onclick=()=>{if(confirm('Delete this note?')){m.notes.splice(Number(x.dataset.noteDelete),1);markDirty();renderNotes();}});}
  function saveNotes(){markDirty();toast('Notes saved.');}
  function pickSiteBook(books){
    return new Promise(resolve=>{
      modalRoot().innerHTML=`<div class="ss-modal-backdrop"><div class="ss-modal"><h2>Pull from website</h2><p>Choose the book to pull into ScriptSmith.</p><div>${books.map(b=>`<button class="ss-button" data-site-book="${ESC(String(b.id))}" style="display:block;width:100%;text-align:left;margin-bottom:8px"><strong>${ESC(b.title||'Untitled')}</strong><br><small>${b.chapter_count||0} chapter${(b.chapter_count||0)===1?'':'s'}</small></button>`).join('')}</div><div class="ss-modal-actions"><button class="ss-button" id="ss-site-pick-cancel">Cancel</button></div></div></div>`;
      modalRoot().querySelectorAll('[data-site-book]').forEach(b=>b.onclick=()=>{const id=Number(b.dataset.siteBook);modalRoot().innerHTML='';resolve(books.find(x=>x.id===id)||null);});
      document.querySelector('#ss-site-pick-cancel').onclick=()=>{modalRoot().innerHTML='';resolve(null);};
    });
  }
  async function pullFromWebsite(){
    try{
      const books=await listSiteBooks();
      if(!books.length){toast('No books on the website yet.');return;}
      const picked=await pickSiteBook(books);
      if(!picked)return;
      const current=doc();
      if(current&&!confirm(`Pull "${picked.title}" from the website? This replaces this manuscript's title and chapters with the website copy. Characters, worlds, timeline, notes, prologue, and epilogue are untouched.`))return;
      if(!current&&!confirm(`Create a new local manuscript from "${picked.title}" on the website?`))return;
      const remote=await getSiteBook(picked.id);
      const incoming=siteChaptersToLocal(remote.chapters||[]);
      const siteTitle=remote.book?.title||picked.title;
      const siteId=remote.book?.id||picked.id;
      if(current){
        syncWriting();
        current.title=siteTitle;
        current.metadata=current.metadata||{};
        current.metadata.chapters=incoming;
        current.metadata.siteBookId=siteId;
        current.updatedAt=new Date().toISOString();
        await saveToLibrary(current);
        openManuscript(current);
      }else{
        const d=createDocument();
        d.title=siteTitle;
        d.metadata.chapters=incoming;
        d.metadata.siteBookId=siteId;
        await saveToLibrary(d);
        openManuscript(d);
      }
      toast(`Pulled "${siteTitle}" from the website.`);
    }catch(e){toast(e.message||'Website pull failed.');}
  }
  async function pushToWebsite(){
    try{
      const d=doc();
      if(!d){toast('Open a manuscript first.');return;}
      syncWriting();
      const list=chapters();
      if(!confirm(`Push "${d.title}" to the website? This replaces the website copy's chapters with this manuscript's ${list.length} chapter${list.length===1?'':'s'}. Prologue and epilogue are not synced.`))return;
      let bookId=d.metadata?.siteBookId;
      if(!bookId){
        const created=await createSiteBook(d.title);
        bookId=created.id;
        d.metadata=d.metadata||{};
        d.metadata.siteBookId=bookId;
        await saveToLibrary(d);
      }
      await pushSiteChapters(bookId,list);
      toast(`Pushed "${d.title}" to the website.`);
    }catch(e){toast(e.message||'Website push failed.');}
  }
  // Automatically import website Manuscript Studio work into the owner's ScriptSmith cloud library.
  // Existing linked manuscripts are refreshed only when the local copy has not changed
  // since its previous website import, protecting newer local edits from being overwritten.
  async function autoImportWebsiteManuscripts(){
    const user=await getUser();
    if(!user||String(user.email||'').trim().toLowerCase()!=='snyderscriptorium@gmail.com')return 0;
    if(!getSiteToken())return 0;
    const siteBooks=await listSiteBooks();
    const localDocs=await listLibraryDocuments();
    const localBySiteId=new Map();
    for(const item of localDocs){
      const siteId=item?.metadata?.siteBookId;
      if(siteId!==undefined&&siteId!==null)localBySiteId.set(String(siteId),item);
    }
    let changed=0;
    for(const book of siteBooks){
      const remote=await getSiteBook(book.id);
      const remoteBook=remote.book||book;
      const remoteChapters=Array.isArray(remote.chapters)?remote.chapters:[];
      const stamps=[remoteBook.updated_at,...remoteChapters.map(ch=>ch.updated_at)]
        .map(value=>Date.parse(value||'')).filter(Number.isFinite);
      const remoteTime=stamps.length?Math.max(...stamps):Date.now();
      const remoteIso=new Date(remoteTime).toISOString();
      let local=localBySiteId.get(String(book.id));
      if(!local){
        local=createDocument();
        local.title=remoteBook.title||book.title||'Untitled Manuscript';
        local.metadata=local.metadata||{};
        local.metadata.libraryCategory='Other';
        local.metadata.chapters=siteChaptersToLocal(remoteChapters);
        local.metadata.siteBookId=String(book.id);
        local.metadata.siteImportedAt=remoteIso;
        local.updatedAt=remoteIso;
        await saveToLibrary(local);
        await uploadManuscript(local);
        localBySiteId.set(String(book.id),local);
        changed++;
        continue;
      }
      const lastImport=Date.parse(local.metadata?.siteImportedAt||'');
      const localUpdated=Date.parse(local.updatedAt||'');
      if(!Number.isFinite(lastImport)||remoteTime<=lastImport||!Number.isFinite(localUpdated)||localUpdated>lastImport)continue;
      if(hasOpenManuscript&&doc()?.metadata?.siteBookId!==undefined&&String(doc().metadata.siteBookId)===String(book.id))continue;
      local.title=remoteBook.title||local.title;
      local.metadata=local.metadata||{};
      local.metadata.chapters=siteChaptersToLocal(remoteChapters);
      local.metadata.siteImportedAt=remoteIso;
      local.updatedAt=remoteIso;
      await saveToLibrary(local);
      await uploadManuscript(local);
      changed++;
    }
    if(changed)toast('Website sync: '+changed+' manuscript'+(changed===1?'':'s')+' imported or updated in your ScriptSmith account.');
    return changed;
  }
  async function saveCurrent(){const d=doc();d.metadata=d.metadata||{};if(!d.metadata.libraryCategory){showSaveCategory();return false;}d.updatedAt=now();try{await saveProject(d);markClean();try{if(await getUser())await uploadManuscript(d);}catch(_){}toast('Manuscript saved.');return true;}catch(err){toast('Save failed.');console.error(err);return false;}}
  function showSaveCategory(){const opts=readCategories().map(c=>`<option value="${ESC(c)}">${ESC(c)}</option>`).join('');modalRoot().innerHTML=`<div class="ss-modal-backdrop"><div class="ss-modal"><h2>Where would you like to save this manuscript?</h2><p>Choose its library category. ScriptSmith will remember this choice for future saves.</p><select id="ss-save-category">${opts}</select><div class="ss-modal-actions"><button class="ss-button" id="ss-save-cancel">Cancel</button><button class="ss-primary" id="ss-save-confirm">Save Manuscript</button></div></div></div>`;document.querySelector('#ss-save-cancel').onclick=()=>modalRoot().innerHTML='';document.querySelector('#ss-save-confirm').onclick=async()=>{doc().metadata.libraryCategory=document.querySelector('#ss-save-category').value;modalRoot().innerHTML='';await saveCurrent();};}
  async function showSettings(){const s=readSettings();let userEmail='';try{const u=await getUser();userEmail=(u&&u.email)||'';}catch(_){}const accountHtml=userEmail?`<div class="ss-settings-section"><h3>Account</h3><p style="font-size:.9em;color:var(--ss-muted)">Signed in as <strong>${userEmail}</strong></p><p id="ss-acct-msg" style="min-height:1.2em;font-size:.9em;color:var(--ss-muted)"></p><div class="ss-settings-field"><label>New email<input id="ss-acct-email" type="email" placeholder="new@example.com" style="width:100%"></label></div><div class="ss-settings-field"><label>New password<input id="ss-acct-pass" type="password" placeholder="New password (min 6 chars)" style="width:100%"></label></div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="ss-button" id="ss-acct-update-email">Update email</button><button class="ss-button" id="ss-acct-update-pass">Update password</button><button class="ss-button" id="ss-acct-signout">Sign out</button></div></div>`:'';modalRoot().innerHTML=`<div class="ss-modal-backdrop"><div class="ss-modal ss-settings"><h2>Settings</h2>${accountHtml}<div class="ss-settings-grid"><label><span>Automatic recovery/autosave</span><input id="ss-set-autosave" type="checkbox" ${s.autosave?'checked':''}></label><label><span>Autosave interval</span><select id="ss-set-interval"><option value="30">30 seconds</option><option value="60">1 minute</option><option value="120">2 minutes</option><option value="300">5 minutes</option><option value="600">10 minutes</option></select></label><label><span>Spellcheck by default</span><input id="ss-set-spellcheck" type="checkbox" ${s.spellcheck?'checked':''}></label><label><span>Show page numbers by default</span><input id="ss-set-pages" type="checkbox" ${s.showPageNumbers?'checked':''}></label><label><span>Show My Universes<br><small style="font-weight:normal">Turn off if you don't build worlds (e.g. non-fiction writers).</small></span><input id="ss-set-universes" type="checkbox" ${s.showUniverses!==false?'checked':''}></label></div><div class="ss-settings-section"><h3>Website sync</h3><p style="font-size:.9em;color:var(--ss-muted)">Sync this manuscript's chapters with your website's Manuscript Studio. Create a token in the website admin (Manuscript Studio → ScriptSmith Website Sync), then paste it here.</p><div class="ss-settings-field"><label>Website URL<input id="ss-site-url" type="text" value="${ESC(getSiteUrl())}" style="width:100%"></label></div><div class="ss-settings-field"><label>Sync token<input id="ss-site-token" type="password" value="${ESC(getSiteToken())}" style="width:100%"></label></div></div><div class="ss-modal-actions" style="justify-content:flex-start;margin-bottom:8px"><button class="ss-button" id="ss-check-update">Check for Updates</button><span id="ss-update-check-msg" style="font-size:.85em;color:var(--ss-muted);align-self:center"></span></div><div class="ss-modal-actions"><button class="ss-button" id="ss-settings-cancel">Cancel</button><button class="ss-primary" id="ss-settings-save">Save Settings</button></div></div></div>`;const intervalSel=document.querySelector('#ss-set-interval');intervalSel.value=['30','60','120','300','600'].includes(String(s.autosaveInterval))?String(s.autosaveInterval):'60';document.querySelector('#ss-settings-cancel').onclick=()=>modalRoot().innerHTML='';if(userEmail){const acctMsg=t=>{const el=document.querySelector('#ss-acct-msg');if(el)el.textContent=t;};document.querySelector('#ss-acct-update-email').onclick=async()=>{const em=document.querySelector('#ss-acct-email').value.trim();if(!em){acctMsg('Enter the new email address first.');return;}acctMsg('Updating email…');try{await updateEmail(em);acctMsg('Confirmation sent to '+em+' — tap the link there to finish.');}catch(e){acctMsg(e.message||'Could not update email.');}};document.querySelector('#ss-acct-update-pass').onclick=async()=>{const pw=document.querySelector('#ss-acct-pass').value;if(pw.length<6){acctMsg('Password must be at least 6 characters.');return;}acctMsg('Updating password…');try{await updatePassword(pw);document.querySelector('#ss-acct-pass').value='';acctMsg('Password updated.');}catch(e){acctMsg(e.message||'Could not update password.');}};document.querySelector('#ss-acct-signout').onclick=async()=>{try{await signOut();}catch(_){}modalRoot().innerHTML='';toast('Signed out.');maybeShowSignInGate();};}document.querySelector('#ss-check-update').onclick=async()=>{const msg=document.querySelector('#ss-update-check-msg');if(msg)msg.textContent='Checking…';try{const u=await checkForUpdate();if(u){if(msg)msg.textContent='';showUpdateModal(u);}else if(msg)msg.textContent='You are up to date.';}catch(_){if(msg)msg.textContent='Check failed. Try again later.';}};
document.querySelector('#ss-settings-save').onclick=()=>{const fresh=readSettings();fresh.autosave=document.querySelector('#ss-set-autosave').checked;fresh.autosaveInterval=Number(document.querySelector('#ss-set-interval').value);fresh.spellcheck=document.querySelector('#ss-set-spellcheck').checked;fresh.showPageNumbers=document.querySelector('#ss-set-pages').checked;fresh.showUniverses=document.querySelector('#ss-set-universes').checked;setSiteUrl(document.querySelector('#ss-site-url').value);setSiteToken(document.querySelector('#ss-site-token').value);writeSettings(fresh);modalRoot().innerHTML='';applyEditorPreferences(metadata().manuscriptPreferences||{});toast('Settings saved.');};}
  function markDirty(){const s=document.querySelector('#ss-save-status');if(s)s.textContent='Unsaved changes';if(saveTimer)clearTimeout(saveTimer);const settings=readSettings();if(settings.autosave){saveTimer=setTimeout(async()=>{syncWriting();try{await saveProject(doc());try{if(await getUser())await uploadManuscript(doc());}catch(_){}if(s)s.textContent='Autosaved';}catch{}},settings.autosaveInterval*1000);}}
  function markClean(){const s=document.querySelector('#ss-save-status');if(s)s.textContent='Saved';}
  function setActiveTab(name){
    document.querySelectorAll('#ss-tabbar .ss-tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===name));
    const fab=document.querySelector('#ss-fab');
    if(fab)fab.classList.toggle('show',name==='library');
  }
  function initTabBar(){
    if(document.querySelector('#ss-tabbar'))return;
    const bar=document.createElement('nav');
    bar.id='ss-tabbar';
    bar.setAttribute('aria-label','Primary navigation');
    bar.innerHTML='<button class="ss-tab active" data-tab="library"><span class="ss-tab-icon">\uD83D\uDCDA</span><span class="ss-tab-label">Library</span></button>'
      +'<button class="ss-tab" data-tab="write"><span class="ss-tab-icon">\u270F\uFE0F</span><span class="ss-tab-label">Write</span></button>'
      +'<button class="ss-tab" data-tab="worlds"><span class="ss-tab-icon">\uD83C\uDF0D</span><span class="ss-tab-label">Worlds</span></button>'
      +'<button class="ss-tab" data-tab="characters"><span class="ss-tab-icon">\uD83D\uDC65</span><span class="ss-tab-label">Characters</span></button>'
      +'<button class="ss-tab" data-tab="more"><span class="ss-tab-icon">\u22EF</span><span class="ss-tab-label">More</span></button>';
    document.body.appendChild(bar);
    const fab=document.createElement('button');
    fab.id='ss-fab';
    fab.className='show';
    fab.setAttribute('aria-label','New manuscript');
    fab.innerHTML='<span>+</span>';
    fab.onclick=()=>newManuscript();
    document.body.appendChild(fab);
    const sheet=document.createElement('div');
    sheet.id='ss-more-sheet';
    sheet.innerHTML='<div class="ss-sheet-backdrop" data-close></div><div class="ss-sheet" role="menu">'
      +'<button data-more="portal"><span>\uD83C\uDF10</span><span>World Portal</span></button>'
      +'<button data-more="timeline"><span>\u23F3</span><span>Timeline</span></button>'
      +'<button data-more="notes"><span>\uD83D\uDCDD</span><span>Notes</span></button>'
      +'<button data-more="manuscript"><span>\uD83D\uDCD6</span><span>Manuscript</span></button>'
      +'<button data-more="settings"><span>\u2699\uFE0F</span><span>Settings</span></button>'
      +'<button data-more="close" class="ss-sheet-cancel">Cancel</button></div>';
    document.body.appendChild(sheet);
    const closeSheet=()=>sheet.classList.remove('open');
    sheet.querySelector('[data-close]').onclick=closeSheet;
    sheet.querySelectorAll('[data-more]').forEach(b=>b.onclick=()=>{
      const m=b.dataset.more;
      closeSheet();
      if(m==='close')return;
      if(m==='settings'){showSettings();setActiveTab('more');return;}
      if(!hasOpenManuscript){toast('Open a manuscript first.');return;}
      if(workspaceEl().hidden)renderWorkspace();
      switchView(m);
      setActiveTab('more');
    });
    bar.querySelectorAll('.ss-tab').forEach(b=>b.onclick=()=>{
      const t=b.dataset.tab;
      if(t==='more'){sheet.classList.add('open');return;}
      closeSheet();
      if(t==='library'){showLibrary();return;}
      if(t==='worlds'){
        showLibrary();
        setActiveTab('worlds');
        setTimeout(()=>{const s=document.querySelector('.ss-universe-section');if(s)s.scrollIntoView({behavior:'smooth',block:'start'});},60);
        return;
      }
      if(!hasOpenManuscript){
        toast(t==='write'?'Open a manuscript to start writing.':'Open a manuscript to view its characters.');
        return;
      }
      if(workspaceEl().hidden)renderWorkspace();
      switchView(t==='write'?'writing':'characters');
      setActiveTab(t);
    });
  }
  // Startup welcome gate: ALWAYS show a neutral welcome screen first, even when
  // already signed in. Nobody lands directly in the library.
  async function maybeShowSignInGate(){
    let configured=false;
    try{configured=isSyncConfigured();}catch(_){}
    if(!configured){showLibrary();return;}
    let user=null;
    try{user=await getUser();}catch(_){user=null;}
    const signedInHtml=user
      ? `<p>Welcome back.</p><div class="ss-modal-actions" style="justify-content:stretch"><button class="ss-primary" id="ss-gate-continue" style="flex:1">Continue as ${user.email||'you'}</button></div><div style="text-align:center;margin-top:12px"><button class="ss-button" id="ss-gate-signout" style="border:0;background:transparent;text-decoration:underline">Sign out</button></div>`
      : `<p>Sign in to sync your manuscripts and settings across devices.</p><p id="ss-gate-msg" style="min-height:1.2em;font-size:.9em;color:var(--ss-muted)"></p><div class="ss-settings-field"><label>Email<input id="ss-gate-email" type="email" inputmode="email" placeholder="you@example.com" style="width:100%" autocomplete="email"></label></div><div class="ss-settings-field"><label>Password<span style="position:relative;display:block"><input id="ss-gate-pass" type="password" placeholder="Password" style="width:100%;padding-right:2.4em" autocomplete="current-password"><button type="button" id="ss-gate-showpass" aria-label="Show password" style="position:absolute;right:.4em;top:50%;transform:translateY(-50%);border:0;background:transparent;font-size:1.1em;cursor:pointer">👁</button></span></label></div><div style="text-align:right;margin-top:-4px"><button class="ss-button" id="ss-gate-forgot" style="border:0;background:transparent;text-decoration:underline;font-size:.85em">Forgot password?</button><button class="ss-button" id="ss-gate-resend" style="border:0;background:transparent;text-decoration:underline;font-size:.85em">Resend confirmation email</button></div><div class="ss-modal-actions" style="justify-content:stretch;flex-wrap:wrap"><button class="ss-button" id="ss-gate-signup" style="flex:1">Sign Up</button><button class="ss-primary" id="ss-gate-signin" style="flex:1">Sign In</button></div><div style="text-align:center;margin-top:10px"><button class="ss-button" id="ss-gate-skip" style="border:0;background:transparent;text-decoration:underline;font-size:.9em">Continue without an account — your writing stays on this device</button></div>`;
    modalRoot().innerHTML=`<div class="ss-modal-backdrop"><div class="ss-modal ss-signin-gate"><h2>ScriptSmith</h2>${signedInHtml}<p style="font-size:.85em;color:var(--ss-muted);text-align:center;margin-top:12px">Your manuscripts stay on your device and work offline —<br>signing in also syncs them across devices.</p></div></div>`;
    const done=async(label)=>{
      modalRoot().innerHTML='';
      showLibrary();
      if(label)toast(label);
      // In-app update check: runs in parallel with sync, retries, never blocks startup.
      (async()=>{for(let i=0;i<3;i++){try{const u=await checkForUpdate();if(u){showUpdateModal(u);break;}}catch(_){}if(i<2)await new Promise(r=>setTimeout(r,3000));}})();
      try{await syncNow();}catch(_){}
      try{await autoImportWebsiteManuscripts();}catch(e){console.warn('Website manuscript import:',e);}
    };
    // Shows once per launch when a newer build is available.
    function showUpdateModal(update){
      if(document.querySelector('#ss-update-modal'))return;
      const wrap=document.createElement('div');
      wrap.id='ss-update-modal';
      wrap.innerHTML=`<div class="ss-modal-backdrop"><div class="ss-modal"><h2>Update available</h2><p>A new version of ScriptSmith is ready to install.</p><p id="ss-update-status" style="min-height:1.2em;font-size:.9em;color:var(--ss-muted)"></p><div class="ss-modal-actions"><button class="ss-button" id="ss-update-later">Later</button><button class="ss-primary" id="ss-update-now">Update now</button></div></div></div>`;
      modalRoot().appendChild(wrap);
      const status=wrap.querySelector('#ss-update-status');
      const say=t=>{if(status)status.textContent=t||'';};
      wrap.querySelector('#ss-update-later').onclick=()=>wrap.remove();
      wrap.querySelector('#ss-update-now').onclick=async()=>{
        const btn=wrap.querySelector('#ss-update-now');
        btn.disabled=true;
        try{
          await downloadAndInstall(update.apk_url,say);
          say('Opening installer…');
        }catch(e){
          say(e.message||'Update failed. Please try again later.');
          btn.disabled=false;
        }
      };
    }
    const cont=document.querySelector('#ss-gate-continue');
    if(cont)cont.onclick=()=>done('Syncing…');
    const so=document.querySelector('#ss-gate-signout');
    if(so)so.onclick=async()=>{try{await signOut();}catch(_){} maybeShowSignInGate();};
    const msg=document.querySelector('#ss-gate-msg');
    const emailIn=document.querySelector('#ss-gate-email');
    const passIn=document.querySelector('#ss-gate-pass');
    const skip=document.querySelector('#ss-gate-skip');
    if(skip)skip.onclick=()=>{modalRoot().innerHTML='';showLibrary();toast('Offline mode — manuscripts stay on this device. Sign in any time from Settings to sync.');};
    if(!emailIn)return;
    const say=t=>{if(msg)msg.textContent=t||'';};
    const showBtn=document.querySelector('#ss-gate-showpass');
    if(showBtn)showBtn.onclick=()=>{
      const showing=passIn.type==='text';
      passIn.type=showing?'password':'text';
      showBtn.textContent=showing?'👁':'🙈';
      showBtn.setAttribute('aria-label',showing?'Show password':'Hide password');
    };
    document.querySelector('#ss-gate-forgot').onclick=async()=>{
      const email=emailIn.value.trim();
      if(!email){say('Enter your email above first, then tap Forgot password.');return;}
      say('Sending reset email…');
      try{
        await requestPasswordReset(email);
        say('Reset email sent — check your inbox for the link.');
      }catch(e){say(e.message||'Could not send reset email.');}
    };
    document.querySelector('#ss-gate-resend').onclick=async()=>{
      const email=emailIn.value.trim();
      if(!email){say('Enter your email above first, then tap Resend confirmation email.');return;}
      say('Resending confirmation email…');
      try{
        await resendConfirmation(email);
        say('Confirmation email sent — check your inbox, then sign in.');
      }catch(e){say(e.message||'Could not resend confirmation email.');}
    };
    document.querySelector('#ss-gate-signup').onclick=async()=>{
      const pw=passIn.value;
      if(!emailIn.value.trim()){say('Enter your email first.');return;}
      if(pw.length<6){say('Password must be at least 6 characters.');return;}
      say('Creating account…');
      try{
        const u=await signUp(emailIn.value.trim(),passIn.value);
        // signUp returns {user, session} — if email confirmation is on, there is no session yet
        const session=u&&u.session;
        if(session){
          passIn.value='';
          await done('Signed in as '+((u.user&&u.user.email)||emailIn.value||'you')+' — syncing…');
        }else{
          say('Account created! Tap the confirmation link in your email, then tap Sign In below — your details are still filled in.');
        }
      }catch(e){say(e.message||'Sign-up failed.');}
    };
    document.querySelector('#ss-gate-signin').onclick=async()=>{
      if(!emailIn.value.trim()){say('Enter your email first.');return;}
      if(!passIn.value){say('Enter your password.');return;}
      say('Signing in…');
      try{
        const u=await signIn(emailIn.value.trim(),passIn.value);
        passIn.value='';
        await done('Signed in as '+((u&&u.email)||emailIn.value||'you')+' — syncing…');
      }catch(e){say(e.message||'Sign-in failed.');}
    };
    passIn.addEventListener('keydown',e=>{if(e.key==='Enter')document.querySelector('#ss-gate-signin').click();});
    setTimeout(()=>{try{emailIn.focus({preventScroll:true});}catch(_){}},300);
  }
  initTabBar();
  maybeShowSignInGate();
  // Offline-first: when the connection comes back, sync automatically.
  // Also retry sync periodically while the app is open (every 5 min) so
  // changes made offline get pushed without the user tapping Sync Now.
  let syncInFlight=false;
  async function autoSync(reason){
    if(syncInFlight)return;
    if(!navigator.onLine)return;
    let user=null;
    try{user=await getUser();}catch(_){return;}
    if(!user)return;
    syncInFlight=true;
    try{await syncNow();}catch(_){}
    try{await autoImportWebsiteManuscripts();}catch(e){console.warn('Website manuscript import:',e);}
    syncInFlight=false;
  }
  window.addEventListener('online',()=>autoSync('reconnect'));
  setInterval(()=>autoSync('interval'),5*60*1000);
}