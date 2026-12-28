'use strict';
const $=id=>document.getElementById(id), $$=q=>Array.from(document.querySelectorAll(q));
const S={pages:[],index:0,zoom:1,fit:true,tool:'select',selected:null,docs:[],draft:null,busy:false,seq:0};
const labels={select:'Lectura / selección',pen:'Dibujo libre',highlight:'Resaltado',line:'Línea',arrow:'Flecha',rect:'Rectángulo',ellipse:'Elipse',text:'Nota',stamp:'Sello',calibrate:'Calibración',distance:'Distancia',area:'Área rectangular',poly:'Superficie',count:'Conteo'};
const pdfCanvas=$('pdfCanvas'), overlay=$('overlay'), ctx=overlay.getContext('2d');
let libs=false, append=false, drag=null, moveDrag=null, clipboard=null;
const clone=v=>JSON.parse(JSON.stringify(v));
function pageSnapshot(p,marks=p.marks){return {marks:clone(marks),rotation:p.rotation,scale:p.scale}}
function checkpoint(p){checkBefore(p,p.marks)}
function checkBefore(p,marks){touch();(p.history??=[]).push(pageSnapshot(p,marks));p.redo=[];if(p.history.length>100)p.history.shift()}
function stepHistory(redo=false){
 if(S.busy)return;if(!redo&&dropVertex())return;
 const p=page(),from=redo?p?.redo:p?.history;if(!from?.length)return;
 if(redo)(p.history??=[]).push(pageSnapshot(p));else(p.redo??=[]).push(pageSnapshot(p));
 const snap=from.pop();Object.assign(p,snap);cancelDraft();S.selected=null;remeasure(p);touch();refreshThumbs();render();status(redo?'Cambio rehecho':'Cambio deshecho')
}
function markSize(p){return p.pdf.getViewport({scale:1,rotation:rotation(p)})}
function selectedMark(){return page()?.marks[S.selected]||null}
const page=()=>S.pages[S.index], rotation=p=>((p.pdf.rotate+p.rotation)%360+360)%360;
// Medidas: siempre se calculan desde la geometría y la escala de la hoja.
const MEASURES=['distance','area','poly'];
function fmt(n){return n.toLocaleString('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2})}
function parseMeters(t){t=t.replace(/\s|m$/gi,'');if(t.includes(','))t=t.replace(/\./g,'').replace(',','.');return /^\d*\.?\d+$|^\d+\.$/.test(t)?Number(t):NaN}
function polyArea(pts){let s=0;for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length];s+=a.x*b.y-b.x*a.y}return Math.abs(s)/2}
function crosses(pts){const side=(a,b,c)=>Math.sign((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)),n=pts.length;for(let i=0;i<n;i++)for(let j=i+2;j<n;j++){if(i===0&&j===n-1)continue;const a=pts[i],b=pts[i+1],c=pts[j],d=pts[(j+1)%n];if(side(a,b,c)*side(a,b,d)<0&&side(c,d,a)*side(c,d,b)<0)return true}return false}
function measure(p,m){if(!MEASURES.includes(m.type))return;if(!p.scale){m.text='Sin escala';return}const v=markSize(p),pts=m.points.map(q=>({x:q.x*v.width,y:q.y*v.height})),a=pts[0],b=pts.at(-1),k=p.scale;if(m.type==='distance')m.text=fmt(Math.hypot(b.x-a.x,b.y-a.y)*k)+' m';else if(m.type==='area')m.text=fmt(Math.abs((b.x-a.x)*(b.y-a.y))*k*k)+' m²';else m.text=fmt(polyArea(pts)*k*k)+' m²'}
function remeasure(p){let n=0;for(const m of p.marks)if(MEASURES.includes(m.type)){measure(p,m);n++}return n}
function scaleLabel(p){return p?.scale?'Escala calibrada · aprox. 1:'+Math.round(p.scale*72/.0254).toLocaleString('es-AR'):'Sin escala'}
function status(t){$('status').textContent=t}
function fail(e){console.error(e); status('Error: '+(e?.message||e)); alert('No se pudo completar la operación. '+(e?.message||e))}
function ready(){if(!libs){alert(libraryLoading?'El motor PDF se está cargando. Esperá unos segundos y volvé a intentar.':'No se pudieron cargar las bibliotecas PDF. Verificá la conexión a Internet y recargá la página.');return false}return true}
const PDFJS_CDN='https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/';
let pdfjsLib=null,libraryLoading=true;
async function initLibraries(){
  status('Cargando motor PDF actualizado…');
  try{
    if(!window.PDFLib)throw new Error('pdf-lib no disponible');
    const mod=await import(PDFJS_CDN+'build/pdf.min.mjs');
    if(typeof mod.getDocument!=='function'||!mod.GlobalWorkerOptions)throw new Error('Motor PDF incompatible');
    mod.GlobalWorkerOptions.workerSrc=PDFJS_CDN+'build/pdf.worker.min.mjs';
    pdfjsLib=mod;libs=true;status('Listo · ningún archivo cargado');offerDraft();
  }catch(e){console.warn(e);status('Bibliotecas no disponibles · verificá tu conexión y recargá')}finally{libraryLoading=false}
}
initLibraries();
function download(bytes,name,mime){const u=URL.createObjectURL(new Blob([bytes],{type:mime})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),10000)}
function choose(add){append=add;$('file').click()}
$('open').onclick=$('emptyOpen').onclick=()=>choose(false);$('merge').onclick=$('addPage').onclick=()=>choose(true);
$('file').onchange=async e=>{let files=Array.from(e.target.files);e.target.value='';await loadFiles(files,append)};
const scroll=$('scroll');scroll.addEventListener('dragover',e=>{e.preventDefault();scroll.style.outline='2px solid #c14d39'});scroll.addEventListener('dragleave',()=>scroll.style.outline='');scroll.addEventListener('drop',async e=>{e.preventDefault();scroll.style.outline='';await loadFiles(Array.from(e.dataTransfer.files).filter(f=>/\.pdf$/i.test(f.name)),S.pages.length>0)});
async function makeDoc(bytes,name){let pdf=await pdfjsLib.getDocument({data:bytes.slice(),isEvalSupported:false,enableScripting:false,enableXfa:false,cMapUrl:PDFJS_CDN+"cmaps/",cMapPacked:true,standardFontDataUrl:PDFJS_CDN+"standard_fonts/",wasmUrl:PDFJS_CDN+"wasm/"}).promise;let source={bytes,pdf,name};let pages=[];for(let i=1;i<=pdf.numPages;i++){let p=await pdf.getPage(i);pages.push({source,pdf:p,number:i,rotation:0,marks:[],scale:null,thumb:null})}return {source,pages}}
async function loadFiles(files,add){if(!files.length||!ready()||S.busy)return;if(!add&&(hasWork()||S.projectName)&&!confirm('¿Abrir otro documento y descartar el trabajo actual? Exportá antes lo que necesites conservar.'))return;if(!add&&!S.pages.length&&S.pendingDraft&&!confirm('Hay un trabajo anterior sin recuperar. Si seguís, se borra. ¿Abrir otro documento?'))return;S.busy=true;update();status('Abriendo PDF…');try{let newDocs=[],newPages=[];for(let f of files){const d=await makeDoc(new Uint8Array(await f.arrayBuffer()),f.name);newDocs.push(d.source);newPages.push(...d.pages)}if(!add){S.docs=[];S.pages=[];S.index=0;S.projectName=null;clearDraft()}let start=S.pages.length;S.docs.push(...newDocs);S.pages.push(...newPages);touch();S.index=add?start:0;S.selected=null;S.fit=true;refreshThumbs();await render();status('Documento abierto · los archivos permanecen en este dispositivo')}catch(e){fail(e)}finally{S.busy=false;update()}}
$('demo').onclick=async()=>{if(!ready()||S.busy)return;try{const {PDFDocument,StandardFonts,rgb}=PDFLib,d=await PDFDocument.create(),p=d.addPage([595,842]),f=await d.embedFont(StandardFonts.Helvetica),b=await d.embedFont(StandardFonts.HelveticaBold);const black=rgb(.15,.19,.22),grey=rgb(.55,.58,.6);p.drawText('BIMTEKS | PLANO DE PRUEBA',{x:45,y:790,font:b,size:19,color:black});p.drawText('Planta conceptual - 8,00 x 6,00 m',{x:45,y:765,font:f,size:11,color:grey});function line(x1,y1,x2,y2,w=2){p.drawLine({start:{x:x1,y:y1},end:{x:x2,y:y2},thickness:w,color:black})}p.drawRectangle({x:70,y:330,width:400,height:300,borderWidth:5,borderColor:black});line(70,480,470,480,5);line(250,480,250,630,5);line(320,330,320,480,5);p.drawRectangle({x:90,y:500,width:135,height:100,borderWidth:1,borderColor:grey});p.drawRectangle({x:345,y:350,width:100,height:100,borderWidth:1,borderColor:grey});p.drawText('Dormitorio',{x:105,y:555,font:f,size:12,color:black});p.drawText('Estar',{x:345,y:555,font:f,size:12,color:black});p.drawText('Cocina',{x:130,y:395,font:f,size:12,color:black});p.drawText('Bano',{x:365,y:400,font:f,size:12,color:black});line(70,295,470,295,1);line(70,285,70,305,1);line(470,285,470,305,1);p.drawText('8,00 m',{x:250,y:278,font:f,size:12,color:black});p.drawText('Calibrar entre los extremos de la cota inferior.',{x:70,y:235,font:f,size:12,color:grey});p.drawText('Ejemplo de demostracion. No apto para construccion.',{x:70,y:70,font:f,size:11,color:grey});const bytes=await d.save();await loadFiles([new File([bytes],'Plano de ejemplo.pdf',{type:'application/pdf'})],false)}catch(e){fail(e)}};
function update(){let p=page(),n=S.pages.length,has=!!p; $('docTitle').textContent=n?S.docs.length>1?'Documento combinado':S.docs[0].name:'Sin documento';$('docInfo').textContent=n?n+' página'+(n===1?'':'s')+' · '+S.pages.reduce((t,p)=>t+p.marks.length,0)+' marcas':'Espacio de trabajo local';$('pagesCount').textContent=n+' página'+(n===1?'':'s');$('pageCounter').textContent=(has?S.index+1:0)+' / '+n;$('zoomLevel').textContent=Math.round(S.zoom*100)+'%';$('measureStatus').textContent=scaleLabel(p);$('modeLabel').textContent=labels[S.tool].toUpperCase();$('pageSize').textContent=has?Math.round(p.pdf.getViewport({scale:1,rotation:rotation(p)}).width*25.4/72)+' × '+Math.round(p.pdf.getViewport({scale:1,rotation:rotation(p)}).height*25.4/72)+' mm':'—';for(let id of ['save','merge','rotate','extract','minus','plus','fit','undo','find','csv'])$(id).disabled=!has||S.busy;$('remove').disabled=!has||n<2||S.busy;$('up').disabled=!has||S.index===0||S.busy;$('down').disabled=!has||S.index===n-1||S.busy;$('prev').disabled=!has||S.index===0||S.busy;$('next').disabled=!has||S.index===n-1||S.busy;$('deleteMark').disabled=!has||S.selected===null;$('undo').disabled=!(p?.history?.length||S.draft?.type==='poly'); for(let id of ['copyMark','cutMark'])$(id).disabled=!selectedMark()||S.busy; for(let id of ['pasteMark','pasteSame'])$(id).disabled=!p||!clipboard||S.busy;$$('.thumb').forEach((el,i)=>el.classList.toggle('active',i===S.index));$$('[data-tool]').forEach(b=>b.classList.toggle('selected',b.dataset.tool===S.tool));refreshNotes();updateV7()}
async function thumbRender(p,canvas){try{const v=p.pdf.getViewport({scale:1,rotation:rotation(p)}),vp=p.pdf.getViewport({scale:Math.min(150/v.width,140/v.height),rotation:rotation(p)});canvas.width=Math.round(vp.width);canvas.height=Math.round(vp.height);await p.pdf.render({canvas,viewport:vp}).promise;paint(canvas.getContext('2d'),p.marks,canvas.width,canvas.height)}catch(e){console.warn(e)}}
function refreshThumbs(){let el=$('thumbs');el.replaceChildren();S.pages.forEach((p,i)=>{let btn=document.createElement('button');btn.className='thumb';btn.type='button';let c=document.createElement('canvas');btn.append(c);let txt=document.createElement('span');txt.textContent='Página '+(i+1);btn.append(txt);btn.onclick=()=>goto(i);el.append(btn);thumbRender(p,c)});update()}
async function render(anchor=null){const p=page(),seq=++S.seq;update();if(!p){$('empty').hidden=false;$('paper').hidden=true;return}try{const v=p.pdf.getViewport({scale:1,rotation:rotation(p)});if(S.fit)S.zoom=Math.max(.1,Math.min(2,(scroll.clientWidth-62)/v.width,(scroll.clientHeight-62)/v.height));const vp=p.pdf.getViewport({scale:S.zoom,rotation:rotation(p)}),tmp=document.createElement('canvas');tmp.width=Math.ceil(vp.width);tmp.height=Math.ceil(vp.height);await p.pdf.render({canvas:tmp,viewport:vp}).promise;if(seq!==S.seq)return;pdfCanvas.width=overlay.width=tmp.width;pdfCanvas.height=overlay.height=tmp.height;pdfCanvas.getContext('2d').drawImage(tmp,0,0);$('paper').hidden=false;$('empty').hidden=true;redraw();update();if(anchor&&anchor.page===p){const r=$('paper').getBoundingClientRect();scroll.scrollLeft+=r.left+anchor.x*r.width-anchor.clientX;scroll.scrollTop+=r.top+anchor.y*r.height-anchor.clientY}}catch(e){if(seq===S.seq)fail(e)}}
function goto(i){if(S.busy||i<0||i>=S.pages.length)return;S.index=i;S.selected=null;S.draft=null;moveDrag=null;render();status('Página '+(i+1))}
$('prev').onclick=()=>goto(S.index-1);$('next').onclick=()=>goto(S.index+1);$('minus').onclick=()=>{S.fit=false;S.zoom=Math.max(.1,S.zoom/1.2);render()};$('plus').onclick=()=>{S.fit=false;S.zoom=Math.min(4,S.zoom*1.2);render()};$('fit').onclick=()=>{S.fit=true;render()};window.addEventListener('resize',()=>{if(S.fit&&page())render()});
function move(delta){let t=S.index+delta;if(t<0||t>=S.pages.length)return;[S.pages[t],S.pages[S.index]]=[S.pages[S.index],S.pages[t]];S.index=t;cancelDraft();S.reordered=true;touch();refreshThumbs();render()}
$('up').onclick=()=>move(-1);$('down').onclick=()=>move(1);$('remove').onclick=()=>{if(S.pages.length>1&&confirm('¿Eliminar la página '+(S.index+1)+' del documento de trabajo?')){S.pages.splice(S.index,1);cancelDraft();S.reordered=true;touch();S.index=Math.min(S.index,S.pages.length-1);S.selected=null;refreshThumbs();render()}};
$('rotate').onclick=()=>{let p=page();if(!p)return;cancelDraft();checkpoint(p);for(let m of p.marks){m.points=m.points.map(q=>({x:1-q.y,y:q.x}));}p.rotation+=90;S.selected=null;touch();refreshThumbs();render()};
function refreshNotes(){let root=$('notesList');root.replaceChildren();let any=false;S.pages.forEach((p,i)=>p.marks.forEach((m,j)=>{any=true;let card=document.createElement('div');card.className='note'+(i===S.index&&j===S.selected?' active':'');let label=document.createElement('strong');label.textContent=m.text||labels[m.type];let detail=document.createElement('small');detail.textContent='Página '+(i+1)+' · '+labels[m.type];card.append(label,detail);card.onclick=()=>{goto(i);S.selected=j;update();redraw()};root.append(card)}));if(!any){let caption=document.createElement('p');caption.style.padding='12px';caption.style.color='#9da7ad';caption.textContent='Todavía no hay marcas.';root.append(caption)}}
$$('.tab').forEach(b=>b.onclick=()=>{$$('.tab').forEach(x=>x.classList.toggle('active',x===b));$('pagesPanel').hidden=b.dataset.panel!=='pages';$('notesPanel').hidden=b.dataset.panel!=='notes'});
$('csv').onclick=()=>{const quote=s=>'"'+String(s??'').replace(/"/g,'""')+'"';let lines=[['Página','Tipo','Texto','Color'].map(quote).join(';')];S.pages.forEach((p,i)=>p.marks.forEach(m=>lines.push([i+1,labels[m.type],m.text||'',m.color].map(quote).join(';'))));download('\ufeff'+lines.join('\r\n'),'Observaciones_BIMTEKS.csv','text/csv;charset=utf-8')};
$$('[data-tool]').forEach(b=>b.onclick=()=>{S.tool=b.dataset.tool;overlay.style.cursor=S.tool==='select'?'default':'crosshair';S.selected=null;S.draft=null;redraw();update();if(S.tool==='calibrate')status('Trazá una línea entre dos puntos de distancia conocida.');else if(MEASURES.includes(S.tool)&&!page()?.scale)status('Primero calibrá la escala de esta página.');else if(S.tool==='poly')status('Marcá los vértices con clics. Cerrá con doble clic, Enter o sobre el primer punto.');else status(labels[S.tool])});
function ask(title,help,val=''){return new Promise(resolve=>{const d=$('dialog');$('dialogTitle').textContent=title;$('dialogHelp').textContent=help;$('dialogValue').value=val;d.returnValue='cancel';d.showModal();$('dialogValue').focus();d.addEventListener('close',()=>resolve(d.returnValue==='ok'?$('dialogValue').value.trim():null),{once:true})})}
function pos(e){let r=overlay.getBoundingClientRect();return{x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))}}
function box(m){let x=m.points.map(p=>p.x),y=m.points.map(p=>p.y);return [Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)]}
function markBounds(m){let b=box(m);const ux=1/595,uy=(overlay.width/595)/overlay.height;if(m.type==='text'||m.type==='stamp'){b[2]+=Math.max(.015,(m.text||'').length*(m.type==='stamp'?8.5:6.5)*ux*((m.fontSize||12)/12));b[1]-=Math.max(18,m.fontSize||12)*uy;b[3]+=7*uy;}else if(m.type==='count'){b[0]-=9*ux;b[2]+=9*ux;b[1]-=9*uy;b[3]+=9*uy;}return b}
function pick(q){let p=page();for(let i=p.marks.length-1;i>=0;i--){let m=p.marks[i],[x1,y1,x2,y2]=markBounds(m),padX=10/overlay.width,padY=10/overlay.height;if(q.x>=x1-padX&&q.x<=x2+padX&&q.y>=y1-padY&&q.y<=y2+padY)return i}return null}
overlay.onpointerdown=async e=>{if(!page()||S.busy||e.button!==0)return;let q=pos(e),p=page(),t=S.tool;e.preventDefault();if(t==='select'){S.selected=pick(q);if(S.selected!==null){const m=p.marks[S.selected];moveDrag={p,index:S.selected,start:q,original:clone(m.points),before:clone(p.marks),bounds:markBounds(m),changed:false};overlay.setPointerCapture(e.pointerId);overlay.style.cursor='grabbing';status('Arrastrá para mover la marca.')}else{moveDrag=null;overlay.style.cursor='default'}redraw();update();return}if(MEASURES.includes(t)&&!p.scale){status('Calibrá la escala antes de medir.');return}if(t==='poly'){addVertex(q);return}let mark={type:t,points:[q],color:$('color').value,width:Number($('width').value),text:''};if(t==='text'){let v=await ask('Agregar nota','El texto quedará visible en el PDF exportado.');if(v&&page()===p){mark.text=v;pushMark(p,mark)}return}if(t==='stamp'){mark.text=$('stamp').value;pushMark(p,mark);return}if(t==='count'){mark.text=String(p.marks.filter(m=>m.type==='count').length+1);pushMark(p,mark);return}overlay.setPointerCapture(e.pointerId);drag={mark,p};S.draft=mark;S.selected=null;redraw()};
overlay.onpointermove=e=>{if(moveDrag){const d=moveDrag,q=pos(e);let dx=q.x-d.start.x,dy=q.y-d.start.y;const b=d.bounds;dx=Math.max(-b[0],Math.min(1-b[2],dx));dy=Math.max(-b[1],Math.min(1-b[3],dy));if(Math.hypot(dx*overlay.width,dy*overlay.height)>2)d.changed=true;if(d.changed){d.p.marks[d.index].points=d.original.map(x=>({x:x.x+dx,y:x.y+dy}));redraw()}return}if(S.draft?.type==='poly'){S.draft.cursor=pos(e);redraw();return}if(!drag)return;const q=pos(e),m=drag.mark;if(m.type==='pen')m.points.push(q);else m.points[1]=q;redraw()};
overlay.onpointercancel=()=>{if(S.draft?.type==='poly')return;if(moveDrag){moveDrag.p.marks[moveDrag.index].points=moveDrag.original;moveDrag=null;overlay.style.cursor='default'}drag=null;S.draft=null;redraw();update()};
overlay.onpointerup=async e=>{if(moveDrag){const d=moveDrag;moveDrag=null;overlay.style.cursor='default';if(d.changed){checkBefore(d.p,d.before);status('Marca movida · Ctrl+Z para deshacer');refreshThumbs()}redraw();update();return}if(!drag)return;const {mark:m,p}=drag;drag=null;S.draft=null;let q=pos(e);if(m.type==='pen')m.points.push(q);else m.points[1]=q;const v=p.pdf.getViewport({scale:1,rotation:rotation(p)}),a=m.points[0],b=m.points.at(-1),dx=(b.x-a.x)*v.width,dy=(b.y-a.y)*v.height,dist=Math.hypot(dx,dy);if(m.type==='calibrate'){redraw();if(dist<2)return;let val=await ask('Calibrar escala','Ingresá la distancia real en metros (por ejemplo 8,00).');if(val===null)return;let num=parseMeters(val);if(!Number.isFinite(num)||num<=0){status('Distancia inválida: ingresá un número positivo.');return}checkpoint(p);p.scale=num/dist;touch();const n=remeasure(p);S.tool='distance';redraw();refreshThumbs();status('Escala calibrada. '+(n?(n===1?'Se recalculó 1 medida':'Se recalcularon '+n+' medidas')+' de esta hoja.':'Ya podés medir distancias o superficies.'));return}if(dist<1&&m.type!=='pen')return;measure(p,m);pushMark(p,m)};
function pushMark(p,m){checkpoint(p);p.marks.push(m);S.selected=null;redraw();refreshThumbs();status('Marca agregada · '+labels[m.type]+(m.text?' · '+m.text:''))}
// Superficie por polígono: un clic por vértice.
function cancelDraft(){S.draft=null;drag=null}
let polyClosed=0;
function addVertex(q){if(performance.now()-polyClosed<350)return;const d=S.draft;if(d?.type==='poly'){const f=d.points[0],l=d.points.at(-1),px=(a,b)=>Math.hypot((a.x-b.x)*overlay.width,(a.y-b.y)*overlay.height);if(px(q,l)<4)return;if(d.points.length>2&&px(q,f)<10){polyClosed=performance.now();closePoly();return}d.points.push(q);d.cursor=q}else{S.selected=null;S.draft={type:'poly',points:[q],cursor:q,color:$('color').value,width:Number($('width').value),text:''}}redraw();update();status(S.draft.points.length+(S.draft.points.length===1?' vértice':' vértices')+' · cerrá con doble clic, Enter o sobre el primer punto. Esc cancela.')}
function closePoly(){const d=S.draft,p=page();if(d?.type!=='poly')return;if(d.points.length<3){status('Hacen falta al menos 3 vértices.');return}const v=markSize(p);if(crosses(d.points)){status('Los lados se cruzan y la superficie no sería válida. Usá Ctrl+Z para quitar el último vértice.');return}if(polyArea(d.points)*v.width*v.height<1){status('La superficie es demasiado chica.');return}delete d.cursor;S.draft=null;measure(p,d);pushMark(p,d)}
function dropVertex(){const d=S.draft;if(d?.type!=='poly')return false;d.points.pop();if(!d.points.length)S.draft=null;redraw();update();return true}
overlay.addEventListener('dblclick',()=>closePoly());
function paint(c,marks,w,h,selected=null){const unit=Math.max(.5,w/595);for(let i=0;i<marks.length;i++){const m=marks[i],pts=m.points.map(p=>({x:p.x*w,y:p.y*h})),a=pts[0],b=pts.at(-1);c.save();c.strokeStyle=m.color;c.fillStyle=m.color;c.lineWidth=m.width*unit;c.globalAlpha=m.opacity??1;c.lineCap='round';c.lineJoin='round';let x=Math.min(a.x,b.x),y=Math.min(a.y,b.y),rw=Math.abs(b.x-a.x),rh=Math.abs(b.y-a.y);function line(){c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke()}function arrow(at,from){let ang=Math.atan2(at.y-from.y,at.x-from.x),s=10*unit;c.beginPath();c.moveTo(at.x,at.y);c.lineTo(at.x-s*Math.cos(ang-.5),at.y-s*Math.sin(ang-.5));c.moveTo(at.x,at.y);c.lineTo(at.x-s*Math.cos(ang+.5),at.y-s*Math.sin(ang+.5));c.stroke()}function label(txt,px,py){c.font='bold '+((m.fontSize||12)*unit)+'px Arial';const tw=c.measureText(txt).width;c.fillStyle='#fff';c.fillRect(px-3*unit,py-(m.fontSize||12)*unit,tw+6*unit,((m.fontSize||12)+4)*unit);c.fillStyle=m.color;c.fillText(txt,px,py)}
if(m.type==='pen'){c.beginPath();c.moveTo(a.x,a.y);for(let p of pts.slice(1))c.lineTo(p.x,p.y);c.stroke()}else if(m.type==='poly'){const open=m.cursor!==undefined,all=open?[...pts,{x:m.cursor.x*w,y:m.cursor.y*h}]:pts;c.beginPath();all.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));if(!open)c.closePath();c.stroke();c.globalAlpha=.12*(m.opacity??1);c.fill();c.globalAlpha=m.opacity??1;if(open){for(const p of pts){c.beginPath();c.arc(p.x,p.y,3*unit,0,Math.PI*2);c.fill()}}else{const s=labelSpot(pts);c.font='bold '+((m.fontSize||12)*unit)+'px Arial';label(m.text,s.x-c.measureText(m.text).width/2,s.y+4*unit)}}else if(m.type==='highlight'){c.globalAlpha=.28*(m.opacity??1);c.fillRect(x,y,rw,Math.max(rh,10*unit))}else if(m.type==='rect'||m.type==='area'){c.strokeRect(x,y,rw,rh);if(m.type==='area'){c.globalAlpha=.12*(m.opacity??1);c.fillRect(x,y,rw,rh);c.globalAlpha=m.opacity??1;label(m.text||'Área',x+4*unit,y+15*unit)}}else if(m.type==='ellipse'){c.beginPath();c.ellipse(x+rw/2,y+rh/2,Math.max(.1,rw/2),Math.max(.1,rh/2),0,0,Math.PI*2);c.stroke()}else if(['line','arrow','distance','calibrate'].includes(m.type)){line();if(m.type==='arrow'||m.type==='distance')arrow(b,a);if(m.type==='distance') {arrow(a,b);label(m.text||'Distancia',(a.x+b.x)/2+5*unit,(a.y+b.y)/2-5*unit)}}else if(m.type==='text'){label(m.text,a.x,a.y)}else if(m.type==='stamp'){c.font='bold '+((m.fontSize||15)*unit)+'px Arial';let tw=c.measureText(m.text).width;c.strokeRect(a.x,a.y-((m.fontSize||15)+3)*unit,tw+12*unit,((m.fontSize||15)+10)*unit);c.fillText(m.text,a.x+6*unit,a.y)}else if(m.type==='count'){c.beginPath();c.arc(a.x,a.y,9*unit,0,Math.PI*2);c.fill();c.fillStyle='#fff';c.font='bold '+(11*unit)+'px Arial';c.textAlign='center';c.textBaseline='middle';c.fillText(m.text,a.x,a.y)}c.restore();if(i===selected){c.save();c.strokeStyle='#176fd2';c.lineWidth=1.5;c.setLineDash([4,4]);let bounds=markBounds(m);c.strokeRect(bounds[0]*w-7,bounds[1]*h-7,Math.max(14,(bounds[2]-bounds[0])*w+14),Math.max(14,(bounds[3]-bounds[1])*h+14));c.restore()}}}
// Punto interior más ancho de la figura, para que el rótulo no quede afuera en plantas en L.
function labelSpot(pts){const ys=pts.map(p=>p.y),y0=Math.min(...ys),y1=Math.max(...ys);let best={x:pts[0].x,y:pts[0].y,s:-1};for(let i=1;i<20;i++){const y=y0+(y1-y0)*i/20,xs=[];pts.forEach((a,k)=>{const b=pts[(k+1)%pts.length];if((a.y>y)!==(b.y>y))xs.push(a.x+(y-a.y)*(b.x-a.x)/(b.y-a.y))});xs.sort((a,b)=>a-b);for(let k=0;k+1<xs.length;k+=2){const s=(xs[k+1]-xs[k])*(1-Math.abs(i-10)/25);if(s>best.s)best={x:(xs[k]+xs[k+1])/2,y,s}}}return best}
function redraw(){ctx.clearRect(0,0,overlay.width,overlay.height);if(page())paint(ctx,page().marks,overlay.width,overlay.height,S.selected);if(S.draft)paint(ctx,[S.draft],overlay.width,overlay.height)}
function selected(){return page()&&S.selected!==null&&page().marks[S.selected]}
function copySelection(cut=false){
 const p=page(),m=selected();if(!m||S.busy)return;
 const v=markSize(p);clipboard={mark:clone(m),source:p,width:v.width,height:v.height,cut};
 if(cut){checkpoint(p);p.marks.splice(S.selected,1);S.selected=null;redraw();refreshThumbs();status('Marca cortada. Podés pegarla en cualquier página.')}
 else status('Marca copiada. Podés pegarla en cualquier página.');
 update();
}
function pasteSelection(same=false){
 const p=page();if(!p||!clipboard||S.busy)return;
 const v=markSize(p),m=clone(clipboard.mark);
 // The origin is the displayed top-left of each PDF sheet, in PDF points.
 m.points=m.points.map(q=>({x:q.x*clipboard.width/v.width,y:q.y*clipboard.height/v.height}));
 if(m.points.some(q=>q.x<0||q.x>1||q.y<0||q.y>1)){status('La posición original no entra en esta página.');return}
 const b=markBounds(m);
 if(!same&&clipboard.source===p&&!clipboard.cut){
  let dx=Math.min(12/v.width,Math.max(0,1-b[2])),dy=Math.min(12/v.height,Math.max(0,1-b[3]));
  m.points=m.points.map(q=>({x:q.x+dx,y:q.y+dy}));
 }
 if(b[0]<-.02||b[1]<-.02||b[2]>1.02||b[3]>1.02){status('La marca no cabe completamente en la página de destino.');return}
 checkpoint(p);measure(p,m);p.marks.push(m);S.selected=p.marks.length-1;S.tool='select';S.draft=null;overlay.style.cursor='default';
 if(clipboard.cut)clipboard.cut=false;
 redraw();refreshThumbs();update();status(m.text==='Sin escala'?'Medida pegada sin valor: calibrá la escala de esta página.':same?'Marca pegada en la misma posición.':'Marca pegada en la página '+(S.index+1)+'.')
}
$('copyMark').onclick=()=>copySelection(false);
$('cutMark').onclick=()=>copySelection(true);
$('pasteMark').onclick=()=>pasteSelection(false);
$('pasteSame').onclick=()=>pasteSelection(true);
$('undo').onclick=()=>stepHistory(false);$('redo').onclick=()=>stepHistory(true);
$('deleteMark').onclick=()=>{if(selected()){checkpoint(page());page().marks.splice(S.selected,1);S.selected=null;redraw();refreshThumbs();update();status('Marca eliminada')}};
window.addEventListener('keydown',e=>{
 if(['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)||$('dialog').open||$('markDialog').open||$('helpDialog')?.open)return;
 const cmd=e.ctrlKey||e.metaKey,key=e.key.toLowerCase();
 if(cmd&&key==='z'){e.preventDefault();$(e.shiftKey?'redo':'undo').click()}
 if(cmd&&key==='y'){e.preventDefault();$('redo').click()}
 if(cmd&&key==='c'&&selected()){e.preventDefault();copySelection(false)}
 if(cmd&&key==='x'&&selected()){e.preventDefault();copySelection(true)}
 if(cmd&&key==='v'&&clipboard){e.preventDefault();pasteSelection(e.shiftKey)}
 if(e.key==='Delete'&&selected()){e.preventDefault();$('deleteMark').click()}
 if(e.key==='Enter'&&S.draft?.type==='poly'){e.preventDefault();closePoly()}
 if(e.key==='Escape'&&S.draft?.type==='poly'){S.draft=null;redraw();update();status('Superficie cancelada.');return}
 if(e.key==='Escape'){S.tool='select';S.selected=null;overlay.style.cursor='default';redraw();update()}
});
$('find').onclick=async()=>{let q=$('search').value.trim().toLowerCase();if(!q||!page())return;try{status('Buscando…');for(let j=1;j<=S.pages.length;j++){let i=(S.index+j)%S.pages.length,p=S.pages[i];if(!p.searchText){p.searchText=(await p.pdf.getTextContent()).items.map(t=>t.str).join(' ').toLowerCase()}if(p.searchText.includes(q)){goto(i);status('Texto encontrado en página '+(i+1));return}}status('No se encontró el texto. Los escaneos requieren OCR.')}catch(e){fail(e)}};$('search').onkeydown=e=>{if(e.key==='Enter')$('find').click()};
async function exportPdf(pages,name){if(!ready()||S.busy||!pages.length)return;S.busy=true;update();status('Generando PDF…');try{const {PDFDocument,degrees}=PDFLib,out=await PDFDocument.create(),cache=new Map();for(let p of pages){if(!cache.has(p.source))cache.set(p.source,await PDFDocument.load(p.source.bytes));let original=cache.get(p.source),[copied]=await out.copyPages(original,[p.number-1]);out.addPage(copied);copied.setRotation(degrees(rotation(p)));if(p.marks.length){let v=p.pdf.getViewport({scale:1,rotation:rotation(p)}),canvas=document.createElement('canvas'),scale=Math.min(2,4000/Math.max(v.width,v.height));canvas.width=Math.ceil(v.width*scale);canvas.height=Math.ceil(v.height*scale);paint(canvas.getContext('2d'),p.marks,canvas.width,canvas.height);let img=await out.embedPng(canvas.toDataURL('image/png'));let origin=v.convertToPdfPoint(0,v.height),right=v.convertToPdfPoint(v.width,v.height),up=v.convertToPdfPoint(0,0),angle=Math.atan2(right[1]-origin[1],right[0]-origin[0])*180/Math.PI;copied.drawImage(img,{x:origin[0],y:origin[1],width:Math.hypot(right[0]-origin[0],right[1]-origin[1]),height:Math.hypot(up[0]-origin[0],up[1]-origin[1]),rotate:degrees(angle)})}}download(await out.save(),name,'application/pdf');status('PDF exportado · marcas incorporadas')}catch(e){fail(e)}finally{S.busy=false;update()}}
$('save').onclick=()=>exportPdf(S.pages,(S.docs.length===1?S.docs[0].name.replace(/\.pdf$/i,''):'Documento combinado')+'_BIMTEKS.pdf');$('extract').onclick=()=>exportPdf([page()],'Pagina_'+(S.index+1)+'_BIMTEKS.pdf');
update();

// Mouse wheel zoom, preserving the PDF point beneath the pointer.
function zoomAt(anchor,delta,mode=0){const amount=delta*(mode===1?16:mode===2?scroll.clientHeight:1);S.fit=false;S.zoom=Math.max(.1,Math.min(4,S.zoom*Math.exp(-amount*.0015)));return S.zoom}
let wheelTimer=null;
scroll.addEventListener('wheel',e=>{
 if(!page()||$('paper').hidden||S.busy)return;
 if(e.altKey||e.shiftKey){e.preventDefault();const scale=e.deltaMode===1?16:e.deltaMode===2?scroll.clientHeight:1;if(e.shiftKey)scroll.scrollLeft+=(e.deltaX||e.deltaY)*scale;else scroll.scrollTop+=e.deltaY*scale;return}
 e.preventDefault();const r=$('paper').getBoundingClientRect();if(!r.width||!r.height)return;
 const anchor={page:page(),x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height)),clientX:e.clientX,clientY:e.clientY};
 zoomAt(anchor,e.deltaY,e.deltaMode);$('zoomLevel').textContent=Math.round(S.zoom*100)+'%';
 clearTimeout(wheelTimer);wheelTimer=setTimeout(()=>{if(anchor.page===page())render(anchor)},65);
},{passive:false});
// Middle-button pan, without changing the active annotation tool.
let pan=null;
scroll.addEventListener('pointerdown',e=>{if(e.button!==1||!page())return;e.preventDefault();pan={id:e.pointerId,x:e.clientX,y:e.clientY,left:scroll.scrollLeft,top:scroll.scrollTop};scroll.setPointerCapture(e.pointerId);scroll.classList.add('panning')});
scroll.addEventListener('pointermove',e=>{if(!pan||e.pointerId!==pan.id)return;scroll.scrollLeft=pan.left-(e.clientX-pan.x);scroll.scrollTop=pan.top-(e.clientY-pan.y)});
function endPan(e){if(pan&&e.pointerId===pan.id){pan=null;scroll.classList.remove('panning')}}
scroll.addEventListener('pointerup',endPan);scroll.addEventListener('pointercancel',endPan);scroll.addEventListener('auxclick',e=>{if(e.button===1)e.preventDefault()});

// Borrador automático: queda en este navegador (IndexedDB), nunca se envía.
const DRAFT_MAX=200*1024*1024;
let draftTimer=null,draftRev=0,draftChain=Promise.resolve(),savedDocs=null;
function hasWork(){return S.reordered||S.docs.length>1||S.pages.some(p=>p.marks.length||p.scale||p.rotation)}
function draftDb(){return new Promise((ok,ko)=>{const r=indexedDB.open('bimteks-pdf-studio',1);r.onupgradeneeded=()=>r.result.createObjectStore('draft');r.onsuccess=()=>ok(r.result);r.onerror=()=>ko(r.error)})}
async function draftTx(mode,work){const db=await draftDb();try{return await new Promise((ok,ko)=>{const t=db.transaction('draft',mode),out=work(t.objectStore('draft'));t.oncomplete=()=>ok(out?.result);t.onerror=t.onabort=()=>ko(t.error)})}finally{db.close()}}
function saveNote(t,bad){const el=$('saveState');el.textContent=t;el.classList.toggle('bad',!!bad)}
function touch(){draftRev++;clearTimeout(draftTimer);draftTimer=setTimeout(saveDraft,700)}
function queue(job){return draftChain=draftChain.then(job).catch(e=>{console.warn(e);saveNote('No se pudo guardar el borrador · exportá tu trabajo',true)})}
function saveDraft(){clearTimeout(draftTimer);draftTimer=null;if(!S.pages.length)return;if(!hasWork()&&!S.projectName){if(savedDocs)clearDraft();return}const rev=draftRev;return queue(async()=>{if(rev!==draftRev||!S.pages.length)return;
 if(S.docs.reduce((t,d)=>t+d.bytes.length,0)>DRAFT_MAX){saveNote('Archivo muy grande: sin borrador automático',true);return}
 const docs=S.docs.slice(),same=savedDocs&&savedDocs.length===docs.length&&docs.every((d,i)=>d===savedDocs[i]);
 const state={when:Date.now(),projectName:S.projectName||null,index:S.index,reordered:!!S.reordered,names:docs.map(d=>d.name),pages:S.pages.map(p=>({doc:docs.indexOf(p.source),number:p.number,rotation:p.rotation,scale:p.scale,marks:clone(p.marks)}))};
 await draftTx('readwrite',s=>{if(!same)s.put(docs.map(d=>({name:d.name,bytes:d.bytes})),'docs');s.put(state,'state')});savedDocs=docs;
 saveNote('Borrador guardado '+new Date(state.when).toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit',hour12:false}))})}
function clearDraft(){clearTimeout(draftTimer);draftTimer=null;draftRev++;savedDocs=null;S.reordered=false;S.pendingDraft=null;$('draftBox').hidden=true;saveNote('');return queue(()=>draftTx('readwrite',s=>{s.clear()}))}
async function offerDraft(){try{const st=await draftTx('readonly',s=>s.get('state'));if(!st||S.pages.length)return;S.pendingDraft=st;const n=st.pages.reduce((t,p)=>t+p.marks.length,0);$('draftInfo').textContent=(st.names.length>1?'Documento combinado':st.names[0])+' · '+n+(n===1?' marca':' marcas')+' · '+new Date(st.when).toLocaleString('es-AR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});$('draftBox').hidden=false}catch(e){console.warn(e)}}
$('draftRestore').onclick=async()=>{if(!ready()||S.busy||!S.pendingDraft)return;S.busy=true;update();status('Recuperando el trabajo anterior…');try{const st=S.pendingDraft,raw=await draftTx('readonly',s=>s.get('docs'));if(!raw)throw new Error('El borrador está incompleto.');const docs=[];for(const d of raw)docs.push(await makeDoc(d.bytes,d.name));S.docs=docs.map(d=>d.source);S.pages=st.pages.map(p=>Object.assign(docs[p.doc].pages[p.number-1],{rotation:p.rotation,scale:p.scale,marks:p.marks}));S.index=Math.min(st.index,S.pages.length-1);S.reordered=st.reordered;S.projectName=st.projectName||null;S.pendingDraft=null;S.fit=true;savedDocs=S.docs.slice();$('draftBox').hidden=true;refreshThumbs();await render();saveNote('Borrador recuperado');status('Trabajo anterior recuperado')}catch(e){fail(e)}finally{S.busy=false;update()}};
$('draftDiscard').onclick=()=>{if(confirm('¿Borrar de este navegador el trabajo anterior?')){clearDraft();status('Borrador eliminado')}};
$('draftDelete').onclick=()=>{if(confirm('¿Borrar el borrador de este navegador? El documento abierto sigue en pantalla; si después lo modificás, se vuelve a guardar.')){const r=S.reordered;clearDraft();S.reordered=r}};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&draftTimer)saveDraft()});
window.addEventListener('beforeunload',e=>{if(draftTimer){saveDraft();e.preventDefault()}});

// V7.0: portable local projects, validated before replacing any current work.
const PROJECT_FORMAT='BIMTEKS-PDF-STUDIO',PROJECT_SCHEMA=1;
const PROJECT_LIMIT=200*1024*1024;
function encodePdf(bytes){let parts=[];for(let i=0;i<bytes.length;i+=32766)parts.push(btoa(String.fromCharCode(...bytes.subarray(i,i+32766))));return parts.join('')}
function decodePdf(s){const binary=atob(s),bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);return bytes}
function projectData(){
 const docs=S.docs.slice();
 if(docs.reduce((n,d)=>n+d.bytes.length,0)>PROJECT_LIMIT)throw Error('El proyecto supera 200 MB de PDF originales.');
 return {format:PROJECT_FORMAT,schema:PROJECT_SCHEMA,appVersion:'7.0 RC',savedAt:new Date().toISOString(),name:S.projectName||docs[0]?.name?.replace(/\.pdf$/i,'')||'Proyecto BIMTEKS',index:S.index,reordered:!!S.reordered,docs:docs.map(d=>({name:d.name,pdf:encodePdf(d.bytes)})),pages:S.pages.map(p=>({doc:docs.indexOf(p.source),number:p.number,rotation:p.rotation,scale:p.scale,marks:clone(p.marks)}))};
}
function validateProject(data){
 const need=(v,msg)=>{if(!v)throw Error('Proyecto inválido: '+msg)};
 need(data&&data.format===PROJECT_FORMAT&&data.schema===PROJECT_SCHEMA,'formato o versión no compatible');
 need(typeof data.name==='string'&&data.name.length<=500,'nombre');
 need(Array.isArray(data.docs)&&data.docs.length>0&&data.docs.length<=1000,'documentos');
 need(Array.isArray(data.pages)&&data.pages.length>0&&data.pages.length<=10000,'páginas');
 let size=0;for(const d of data.docs){need(d&&typeof d.name==='string'&&d.name.length<=500&&typeof d.pdf==='string'&&d.pdf.length>0,'PDF original');size+=Math.ceil(d.pdf.length*3/4)}
 need(size<=PROJECT_LIMIT+3*data.docs.length,'tamaño mayor a 200 MB');
 const kinds=new Set(Object.keys(labels).filter(x=>x!=='select'&&x!=='calibrate'));
 let marks=0;for(const p of data.pages){
  need(p&&Number.isInteger(p.doc)&&p.doc>=0&&p.doc<data.docs.length&&Number.isInteger(p.number)&&p.number>=1,'referencia de página');
  need(Number.isInteger(p.rotation)&&p.rotation%90===0&&Math.abs(p.rotation)<1000000,'rotación');
  need(p.scale===null||(Number.isFinite(p.scale)&&p.scale>0),'escala');
  need(Array.isArray(p.marks),'marcas');marks+=p.marks.length;need(marks<=100000,'demasiadas marcas');
  for(const m of p.marks){
   need(m&&kinds.has(m.type)&&Array.isArray(m.points)&&m.points.length>0&&m.points.length<=100000,'tipo o geometría de marca');
   need(m.points.every(q=>q&&Number.isFinite(q.x)&&Number.isFinite(q.y)&&q.x>=-0.01&&q.x<=1.01&&q.y>=-0.01&&q.y<=1.01),'coordenadas');
   need(/^#[0-9a-f]{6}$/i.test(m.color)&&Number.isFinite(m.width)&&m.width>0&&m.width<=30,'estilo');
   need(typeof m.text==='string'&&m.text.length<=10000,'texto');
   need(m.opacity===undefined||(Number.isFinite(m.opacity)&&m.opacity>=.1&&m.opacity<=1),'opacidad');
   need(m.fontSize===undefined||(Number.isFinite(m.fontSize)&&m.fontSize>=6&&m.fontSize<=72),'tamaño de texto');
  }
 }
 need(Number.isInteger(data.index)&&data.index>=0&&data.index<data.pages.length,'página activa');
 return data;
}
async function saveProject(){
 if(!page()||S.busy)return;
 const name=await ask('Guardar proyecto editable','Contiene los PDF originales y las marcas. Guardalo en una ubicación autorizada.',S.projectName||S.docs[0].name.replace(/\.pdf$/i,''));
 if(name===null||!name.trim())return;
 try{S.projectName=name.trim().slice(0,500);const data=projectData();download(JSON.stringify(data),S.projectName.replace(/[<>:"/\\|?*]/g,'_')+'.bimteks-pdf','application/json');touch();status('Proyecto editable generado · conservá el archivo descargado')}catch(e){fail(e)}
}
async function loadProject(file){
 if(!file||!ready()||S.busy)return;
 if(file.size>Math.ceil(PROJECT_LIMIT*4/3)+50*1024*1024){alert('Proyecto demasiado grande.');return}
 if((hasWork()||S.pendingDraft)&&!confirm('¿Abrir otro proyecto? Guardá primero el proyecto actual si querés conservarlo. El borrador local será reemplazado.'))return;
 S.busy=true;update();status('Validando proyecto editable…');
 let built=[];
 try{
  const data=validateProject(JSON.parse(await file.text()));
  for(const d of data.docs)built.push(await makeDoc(decodePdf(d.pdf),d.name));
  const nextPages=data.pages.map(p=>{
   const base=built[p.doc].pages[p.number-1];if(!base)throw Error('Página fuera del PDF original.');
   return {...base,rotation:p.rotation,scale:p.scale,marks:clone(p.marks),history:[],redo:[],thumb:null}
  });
  nextPages.forEach( remeasure );
  await clearDraft();S.docs=built.map(d=>d.source);S.pages=nextPages;S.index=data.index;S.reordered=data.reordered;S.projectName=data.name;S.selected=null;S.fit=true;cancelDraft();touch();
  refreshThumbs();await render();status('Proyecto editable abierto · '+S.pages.length+' páginas');
 }catch(e){fail(e)}finally{S.busy=false;update()}
}
function updateV7(){
 const m=selectedMark(),has=!!page();
 $('saveProject').disabled=!has||S.busy;$('openProject').disabled=S.busy;
 $('redo').disabled=S.busy||!page()?.redo?.length;
 $('editSelected').hidden=!m;
}
$('saveProject').onclick=saveProject;
$('openProject').onclick=()=>$('projectFile').click();
$('projectFile').onchange=e=>{const f=e.target.files[0];e.target.value='';loadProject(f)};
$('editSelected').onclick=()=>{
 const m=selectedMark();if(!m)return;
 $('editText').value=m.text||'';$('editText').disabled=!['text','stamp','count'].includes(m.type);
 $('editColor').value=m.color;$('editWidth').value=m.width;$('editFont').value=m.fontSize||(m.type==='stamp'?15:12);
 $('editFont').disabled=!['text','stamp','distance','area','poly'].includes(m.type);
 $('editOpacity').value=Math.round((m.opacity??1)*100);
 $('markDialog').showModal();
};
$('markForm').addEventListener('submit',e=>{
 if(e.submitter?.value!=='ok')return;
 e.preventDefault();const p=page(),m=selectedMark();if(!m)return;
 const width=Number($('editWidth').value),font=Number($('editFont').value),opacity=Number($('editOpacity').value)/100;
 if(!Number.isFinite(width)||width<1||width>20||!Number.isFinite(font)||font<6||font>72||!Number.isFinite(opacity)||opacity<.1||opacity>1)return;
 checkpoint(p);m.color=$('editColor').value;m.width=width;m.opacity=opacity;if(!$('editText').disabled)m.text=$('editText').value;if(!$('editFont').disabled)m.fontSize=font;
 $('markDialog').close();redraw();refreshThumbs();status('Propiedades actualizadas');
});
