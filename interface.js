'use strict';
const workspace=document.getElementById('workspace');
const propsButton=document.getElementById('toggleProps');
const pageButton=document.getElementById('togglePages');
const activeName=document.getElementById('activeName');
const activeHint=document.getElementById('activeHint');
const help={select:'Seleccioná y arrastrá una marca. Usá copiar, cortar y pegar entre páginas.',text:'Hacé clic en el punto donde querés escribir la nota.',pen:'Mantené presionado y dibujá sobre la hoja.',highlight:'Arrastrá para definir la zona a resaltar.',stamp:'Elegí un sello y hacé clic sobre el documento.',line:'Trazá una línea entre dos puntos.',arrow:'Arrastrá desde el inicio hasta la punta de la flecha.',rect:'Arrastrá para definir el rectángulo.',ellipse:'Arrastrá para definir la elipse.',calibrate:'Trazá una distancia conocida e ingresá su longitud real en metros.',distance:'Con la escala calibrada, trazá la distancia a medir.',area:'Con la escala calibrada, arrastrá un rectángulo.',poly:'Con la escala calibrada, hacé clic en cada vértice. Cerrá con doble clic, Enter o sobre el primer punto. Esc cancela.',count:'Hacé clic en cada elemento para agregar una marca numerada.'};
function setProps(open){workspace.classList.toggle('props-open',open);propsButton.classList.toggle('is-open',open);propsButton.setAttribute('aria-expanded',String(open));if(S.fit&&page())requestAnimationFrame(()=>render())}
function setPages(open){workspace.classList.toggle('pages-closed',!open);pageButton.setAttribute('aria-expanded',String(open));if(S.fit&&page())requestAnimationFrame(()=>render())}
propsButton.onclick=()=>setProps(!workspace.classList.contains('props-open'));document.getElementById('closeProps').onclick=()=>setProps(false);pageButton.onclick=()=>setPages(workspace.classList.contains('pages-closed'));
document.querySelectorAll('.tab').forEach(b=>b.addEventListener('click',()=>setPages(true)));
document.querySelectorAll('[data-tool]').forEach(b=>b.addEventListener('click',()=>{activeName.textContent=b.dataset.tip;activeHint.textContent=help[b.dataset.tool];if(b.dataset.tool==='stamp')setProps(true);}));
const tips=document.createElement('div');tips.className='tooltip';tips.hidden=true;document.body.append(tips);
document.querySelectorAll('[data-tip]').forEach(b=>{const show=()=>{const r=b.getBoundingClientRect();tips.textContent=b.dataset.tip;tips.style.left=(r.left-10)+'px';tips.style.top=(r.top+r.height/2)+'px';tips.hidden=false};const hide=()=>tips.hidden=true;b.addEventListener('pointerenter',show);b.addEventListener('pointerleave',hide);b.addEventListener('focus',show);b.addEventListener('blur',hide);b.addEventListener('click',hide)});
if(window.innerWidth<640)setPages(false);
const mode=new MutationObserver(()=>{const b=document.querySelector('[data-tool].selected');if(b){activeName.textContent=b.dataset.tip;activeHint.textContent=help[b.dataset.tool]}});
mode.observe(document.getElementById('modeLabel'),{childList:true,subtree:true,characterData:true});

const menu=document.createElement('div');menu.className='context-menu';menu.hidden=true;menu.setAttribute('role','menu');
const actions=[['copyMark','Copiar','Ctrl+C'],['cutMark','Cortar','Ctrl+X'],['pasteMark','Pegar','Ctrl+V'],['pasteSame','Pegar misma posición','Ctrl+Shift+V'],['deleteMark','Eliminar','Supr']];
for(const [id,label,shortcut] of actions){const b=document.createElement('button');b.innerText=label;const k=document.createElement('kbd');k.textContent=shortcut;b.append(k);b.dataset.action=id;b.onclick=()=>{document.getElementById(id).click();menu.hidden=true};menu.append(b)}
document.body.append(menu);
overlay.addEventListener('contextmenu',e=>{e.preventDefault();if(!page())return;const hit=pick(pos(e));if(hit!==null){S.selected=hit;S.tool='select';update();redraw()}else{S.selected=null;update();redraw()}for(const b of menu.children)b.disabled=document.getElementById(b.dataset.action).disabled;menu.hidden=false;menu.style.left=Math.max(4,Math.min(e.clientX,innerWidth-menu.offsetWidth-4))+'px';menu.style.top=Math.max(4,Math.min(e.clientY,innerHeight-menu.offsetHeight-4))+'px'});
document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))menu.hidden=true});window.addEventListener('keydown',e=>{if(e.key==='Escape')menu.hidden=true});
overlay.style.cursor='default';
// Integrated user manual.
const helpDialog=document.getElementById('helpDialog');
const helpSearch=document.getElementById('helpSearch');
const helpNav=document.getElementById('helpNav');
const helpContent=document.getElementById('helpContent');
const helpSections=[...helpContent.querySelectorAll('section[data-title]')];
const helpButtons=new Map();
function selectHelpSection(section){for(const [s,b] of helpButtons)b.classList.toggle('active',s===section)}
for(const section of helpSections){const b=document.createElement('button');b.textContent=section.dataset.title;b.type='button';b.onclick=()=>{section.scrollIntoView({block:'start',behavior:'smooth'});selectHelpSection(section)};helpButtons.set(section,b);helpNav.append(b)}
function filterHelp(){const q=helpSearch.value.trim().toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'');let first=null;for(const s of helpSections){const content=(s.dataset.title+' '+s.textContent).toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'');const match=!q||content.includes(q);s.hidden=!match;helpButtons.get(s).hidden=!match;if(match&&!first)first=s}document.getElementById('helpNoResults').hidden=!!first;if(first){selectHelpSection(first);helpContent.scrollTop=0}}
function openHelp(){if(helpDialog.open||document.getElementById('dialog').open)return;helpSearch.value='';filterHelp();helpDialog.showModal();helpContent.scrollTop=0;helpSearch.focus()}
function closeHelp(){if(helpDialog.open)helpDialog.close()}
document.getElementById('helpOpen').onclick=openHelp;
document.getElementById('helpClose').onclick=closeHelp;
document.getElementById('helpDone').onclick=closeHelp;
document.getElementById('helpPrint').onclick=()=>window.print();
helpSearch.addEventListener('input',filterHelp);
helpDialog.addEventListener('click',e=>{if(e.target===helpDialog){const r=helpDialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeHelp()}});
helpDialog.addEventListener('close',()=>document.getElementById('helpOpen').focus());
window.addEventListener('keydown',e=>{if(e.key==='F1'){e.preventDefault();openHelp()}});
helpContent.addEventListener('scroll',()=>{if(!helpDialog.open)return;const top=helpContent.getBoundingClientRect().top+30;let current=helpSections.find(s=>!s.hidden);for(const s of helpSections){if(!s.hidden&&s.getBoundingClientRect().top<=top)current=s}if(current)selectHelpSection(current)},{passive:true});
document.getElementById('legalOpen').onclick=()=>{openHelp();const legal=document.getElementById('m-terms');requestAnimationFrame(()=>{legal.scrollIntoView({block:'start',behavior:'instant'});selectHelpSection(legal)})};
