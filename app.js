'use strict';
/* ---------- Datos: copia local + cola de cambios pendientes ---------- */
const K='biblioteca.';
const cargar=(k,d)=>{try{return JSON.parse(localStorage.getItem(K+k))??d}catch{return d}};
const guardar=(k,v)=>localStorage.setItem(K+k,JSON.stringify(v));
let cfg=cargar('cfg',{url:'',clave:''});
let db=cargar('db',{libros:[],ejemplares:[]});
let cola=cargar('cola',{libros:{},ejemplares:{},borrarLibros:[],borrarEjemplares:[]});
db.control??=[];cola.control??={};db.revisiones??=[];cola.revisiones??={};
let conRevision=cargar('conRevision',false); // la hoja ya tiene las columnas de revisión y préstamos
let guionViejo=cargar('guionViejo',false);
let conVenta=cargar('conVenta',false); // la hoja ya tiene la columna precio_venta
let conTomos=cargar('conTomos',false); // la hoja ya tiene las columnas lecturas y reune
let ultima=cargar('ultima',''),sincronizando=false,errorSync='';
const ESTADOS={pendiente:'Pendiente',leido:'Leído',abandonado:'Abandonado',no_empezado:'Sin empezar',no_terminado:'Sin terminar',coleccion:'Solo colección',sin_dato:'Sin dato'};
const FORMATOS={'':'Sin indicar',blanda:'Tapa blanda',dura:'Tapa dura',digital:'Digital',audio:'Audiolibro'};
const PRECISION={exacta:'Fecha exacta',antes_de:'Antes de esta fecha',aproximada:'Aproximada',desconocida:'Desconocida'};
const VIAS={'':'Sin indicar',comprado:'Comprado',regalado:'Regalado',sorteo:'Sorteo',editorial:'Editorial',agenciado:'Agenciado'};
// En venta: ya no es para leer, pero sigue en casa hasta que se vende
const SITUACION={casa:'En casa',donado:'Donado',en_venta:'Para vender',vendido:'Vendido',perdido:'Perdido'};
const $=s=>document.querySelector(s), vista=$('#vista');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const hoy=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)};
const nuevoId=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const MES='ene feb mar abr may jun jul ago sep oct nov dic'.split(' ');
const fmt=f=>{const[y,m,d]=(f||'').split('-');return d?`${d}/${m}/${y}`:m?`${MES[m-1]||m} ${y}`:y};
const libro=id=>db.libros.find(l=>l.id===id);
const ejs=id=>db.ejemplares.filter(e=>e.libro_id===id);
const propio=l=>l.estado==='leido'||+l.veces_leido>0;
// Un tomo que reúne varios libros es otra edición de ellos: leído el tomo, leídos los libros, y al revés
const reune=l=>(l.reune||'').split(',').map(libro).filter(Boolean);
const tomosDe=l=>db.libros.filter(t=>(t.reune||'').split(',').includes(l.id));
let _her=null;
function heredadas(){
  if(_her)return _her;const m=new Map();
  for(const t of db.libros){if(!t.reune)continue;const P=reune(t);if(!P.length)continue;
    if(propio(t))P.filter(x=>!propio(x)).forEach(x=>m.set(x.id,{f:t.fecha_lectura,de:[t]}));
    else if(P.every(propio))m.set(t.id,{f:P.map(x=>x.fecha_lectura).sort().at(-1),de:P})}
  return _her=m;
}
const esLeido=l=>propio(l)||heredadas().has(l.id),fLeido=l=>(propio(l)?l.fecha_lectura:heredadas().get(l.id)?.f)||'';
// Tomo del que ya hay en casa alguno de sus libros: no cuenta como un libro más
const repetido=l=>!!l.reune&&reune(l).some(x=>mios(x).length);
// Todas las fechas de lectura, de la más antigua a la última. «lecturas» solo se rellena si hay más de una
const lecturas=l=>!propio(l)||!l.fecha_lectura?[]:[...new Set([...(l.lecturas||'').split(',').filter(f=>/^\d{4}(-\d\d){0,2}$/.test(f)),l.fecha_lectura])].sort();
const conLecturas=(L,veces)=>{L=[...L].sort();return{estado:'leido',fecha_lectura:L.at(-1)||'',lecturas:L.length>1?L.join():'',veces_leido:String(Math.max(1,L.length,veces))}};
const mios=l=>ejs(l.id).filter(e=>e.situacion==='casa'&&e.coleccion==='biblioteca');
// Próximas lecturas: una fila de Control con «id*lecturas que tenía al añadirlo», en orden. Al leerlo otra vez sale solo de la lista
const PROX='Aproximas',vecesLeido=l=>esLeido(l)?Math.max(1,+l.veces_leido||0,lecturas(l).length):0;
const proximas=()=>(db.control.find(c=>c.id===PROX)?.inicio||'').split(',').map(t=>{const[id,n]=t.split('*');return{t,n:+n,l:libro(id)}}).filter(x=>x.l&&vecesLeido(x.l)<=x.n&&aMano(x.l));
const aMano=l=>[l,...tomosDe(l)].some(x=>ejs(x.id).some(e=>e.situacion==='casa'));
function ponProxima(l,si){const L=proximas().filter(x=>x.l.id!==l.id).map(x=>x.t);if(si)L.push(l.id+'*'+vecesLeido(l));poner('control',{id:PROX,inicio:L.join()})}
function indice(){const m=new Map(db.libros.map(l=>[l.id,{l,e:[]}]));for(const e of db.ejemplares)m.get(e.libro_id)?.e.push(e);return[...m.values()].map(x=>({...x,casa:x.e.filter(e=>e.situacion==='casa'&&e.coleccion==='biblioteca')}))}
function aviso(t){const a=$('#aviso');a.textContent=t;a.classList.add('on');clearTimeout(aviso.t);aviso.t=setTimeout(()=>a.classList.remove('on'),3500)}
function poner(tipo,o){o.actualizado=new Date().toISOString();const a=db[tipo],i=a.findIndex(x=>x.id===o.id);i<0?a.push(o):a[i]=o;cola[tipo][o.id]=o;persistir()}
function quitar(tipo,id){db[tipo]=db[tipo].filter(x=>x.id!==id);delete cola[tipo][id];cola[tipo==='libros'?'borrarLibros':'borrarEjemplares'].push(id);persistir()}
function persistir(){_her=null;guardar('db',db);guardar('cola',cola)}
const nPend=()=>Object.keys(cola.libros).length+Object.keys(cola.ejemplares).length+Object.keys(cola.control).length+Object.keys(cola.revisiones).length+cola.borrarLibros.length+cola.borrarEjemplares.length;
async function api(d){
  // text/plain evita la petición previa que Apps Script no admite
  const r=await fetch(cfg.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({clave:cfg.clave,...d})});
  if(!r.ok)throw Error('La hoja respondió '+r.status);
  let j;try{j=await r.json()}catch{throw Error('La dirección no responde como la app. Revisa la implementación del script.')}
  if(!j.ok)throw Error(j.error==='clave'?'La clave no es correcta':'Error en la hoja: '+j.error);
  return j;
}
let repetir=false; // hubo cambios mientras se sincronizaba
async function sincronizar(manual){
  if(!cfg.url)return;if(sincronizando){repetir=true;return}
  sincronizando=true;repetir=false;errorSync='';
  try{
    if(nPend()){
      const f=JSON.parse(JSON.stringify(cola));
      const g=await api({accion:'guardar',control:Object.values(f.control),revisiones:Object.values(f.revisiones),libros:Object.values(f.libros),ejemplares:Object.values(f.ejemplares),borrarLibros:f.borrarLibros,borrarEjemplares:f.borrarEjemplares});
      for(const t of['libros','ejemplares',...(g.control?['control']:[]),...(g.revisiones?['revisiones']:[])])for(const id in f[t])if(cola[t][id]?.actualizado===f[t][id].actualizado)delete cola[t][id];
      for(const t of['borrarLibros','borrarEjemplares'])cola[t]=cola[t].filter(x=>!f[t].includes(x));
      persistir();
    }
    const r=await api({accion:'leer'});
    // Lo que se haya cambiado mientras tanto prevalece sobre lo recibido
    const mezcla=(a,t,b)=>{const m=new Map(a.map(x=>[x.id,x]));for(const x of Object.values(cola[t]))m.set(x.id,x);for(const id of cola[b]||[])m.delete(id);return[...m.values()]};
    const loc=new Map(db.ejemplares.filter(e=>e.portada).map(e=>[e.id,e.portada]));
    if(r.ejemplares.length)guardar('guionViejo',guionViejo=!('portada'in r.ejemplares[0]));
    db={libros:mezcla(r.libros,'libros','borrarLibros'),ejemplares:mezcla(r.ejemplares,'ejemplares','borrarEjemplares'),control:r.control?mezcla(r.control,'control','nada'):db.control,revisiones:r.revisiones?mezcla(r.revisiones,'revisiones','nada'):db.revisiones};
    guardar('conRevision',conRevision=!!r.revisiones);if(r.libros.length)guardar('conTomos',conTomos='reune'in r.libros[0]);if(r.ejemplares.length)guardar('conVenta',conVenta='precio_venta'in r.ejemplares[0]);
    ultima=new Date().toISOString();guardar('ultima',ultima);
    // Portadas de ediciones elegidas antes de que la hoja tuviera esa columna
    if(guionViejo)db.ejemplares.forEach(e=>{if(!e.portada&&loc.has(e.id))e.portada=loc.get(e.id)});
    persistir();let otra=quitarEnCurso();
    if(!guionViejo&&cargar('portadasLocales',false)){db.ejemplares.filter(e=>!e.portada&&loc.has(e.id)).forEach(e=>{poner('ejemplares',{...e,portada:loc.get(e.id)});otra=1});guardar('portadasLocales',false)}
    if(otra)setTimeout(sincronizar);
    if(manual)aviso('Sincronizado');
  }catch(e){errorSync=e instanceof TypeError?'Sin conexión con la hoja':e.message;if(manual)aviso(errorSync)}
  sincronizando=false;if(repetir&&!errorSync)setTimeout(sincronizar);
  if(refrescarRev&&!$('#tar')?.firstChild&&!vista.contains(document.activeElement?.closest?.('input')))refrescarRev();
  if(PRINCIPALES.includes(ruta()[0])&&!$('dialog[open]')&&!vista.contains(document.activeElement?.closest?.('input,select,textarea')))pintar();
}
const cambio=()=>sincronizar();
// La app no registra lecturas en curso: los que venían así de StoryGraph pasan a pendientes, o a leídos si era una relectura
function quitarEnCurso(){const X=db.libros.filter(l=>['leyendo','pausa'].includes(l.estado));X.forEach(l=>poner('libros',{...l,estado:+l.veces_leido>0?'leido':'pendiente'}));return X.length}

/* ---------- Portadas ---------- */
const PORTADA=/^(https:\/\/[^\s"'<>]+|data:image\/jpeg;base64,[A-Za-z0-9+/=]+)$/;
let hallada=cargar('portadas',{}); // id de libro -> dirección que funcionó, o fecha en que no se encontró
const isbn10=i=>{if(!/^978\d{10}$/.test(i))return'';const s=i.slice(3,12),r=(11-[...s].reduce((a,c,k)=>a+(10-k)*c,0)%11)%11;return s+(r===10?'X':r)};
const varias=l=>ejs(l.id).length>1;
const porIsbn=I=>I.filter(i=>/^97[89]\d{10}$/.test(i)).flatMap(i=>[isbn10(i)&&`https://m.media-amazon.com/images/P/${isbn10(i)}.01._SCLZZZZZZZ_.jpg`,`https://covers.openlibrary.org/b/isbn/${i}-L.jpg?default=false`].filter(Boolean));
const esDe=(l,e)=>!!isbn10(e.isbn||'')&&(l.portada||'').includes(isbn10(e.isbn)); // la portada del libro es la de esta edición
const clave=(l,x)=>x&&!Array.isArray(x)&&varias(l)?x.id:l.id;
// x: un ejemplar, o la lista de ejemplares si se quiere la portada general del libro
function fuentes(l,x){
  if(clave(l,x)!==l.id){
    if(x.portada)return PORTADA.test(x.portada)?[x.portada]:[];
    const h=hallada[x.id],p=PORTADA.test(l.portada)?[l.portada]:[];
    return typeof h==='string'?[h]:esDe(l,x)?p:[...(h>Date.now()-6048e5?[]:porIsbn([x.isbn||''])),...p];
  }
  if(l.portada)return PORTADA.test(l.portada)?[l.portada]:[]; // «ninguna» evita buscarla por ISBN
  const h=hallada[l.id];if(typeof h==='string')return[h];
  if(h>Date.now()-6048e5)return[];
  return porIsbn([...new Set([].concat(x).sort((a,b)=>(b.situacion==='casa')-(a.situacion==='casa')).map(e=>e.isbn||''))].slice(0,3));
}
const tono=s=>[...s].reduce((a,c)=>(a*31+c.charCodeAt(0))%6,7);
function portada(l,x=ejs(l.id),extra=''){
  const f=fuentes(l,x);
  return`<span class="cub c${tono(l.autor||l.titulo)} ${extra}"><span class="gen" aria-hidden="true"><b>${esc(l.titulo)}</b><i>${esc(l.autor)}</i></span>${f.length?`<img alt="" loading="lazy" decoding="async" data-l="${esc(clave(l,x))}" data-f="${esc(JSON.stringify(f.slice(1)))}" src="${esc(f[0])}">`:''}</span>`;
}
const deClave=k=>{const e=db.ejemplares.find(x=>x.id===k);return e?{o:e,l:libro(e.libro_id),e}:{o:libro(k),l:libro(k)}};
function siguiente(i){
  const r=JSON.parse(i.dataset.f||'[]'),k=i.dataset.l;
  if(r.length){i.dataset.f=JSON.stringify(r.slice(1));i.src=r[0];return}
  i.remove();if(navigator.onLine&&deClave(k).o){hallada[k]=Date.now();recordar()}
}
const recordar=()=>{clearTimeout(recordar.t);recordar.t=setTimeout(()=>guardar('portadas',hallada),500)};
document.addEventListener('error',e=>{if(e.target.dataset?.l)siguiente(e.target)},true);
document.addEventListener('load',e=>{const i=e.target;if(!i.dataset?.l)return;
  if(i.naturalWidth<20)return siguiente(i); // Amazon devuelve una imagen de 1 píxel si no la tiene
  i.classList.add('ok');const k=i.dataset.l,{o,l,e:ej}=deClave(k),pon=v=>{if(hallada[k]===v)return;v===undefined?delete hallada[k]:hallada[k]=v;recordar()};
  if(!o)return;if(o.portada||(ej&&esDe(l,ej)))return pon(undefined);
  if(ej&&i.src===l.portada){if(typeof hallada[k]!=='number')pon(Date.now());return} // se ve la general: le falta la suya
  pon(i.src)},true);

/* ---------- Vistas ---------- */
const ruta=()=>(location.hash.replace(/^#\//,'')||'inicio').split('/');
const VERSION='2027-01-01 22:05';// se ve en Ajustes, para saber si la app está al día
const PRINCIPALES=['inicio','libros','estanteria','datos','ajustes','control'];
let parar=()=>{};
function pintar(){
  parar();parar=()=>{};vista.onclick=vista.onchange=null;
  const[r,a,b]=ruta().map(decodeURIComponent);
  vista.dataset.r=r;
  document.querySelectorAll('#nav a').forEach(x=>x.hash==='#/'+(({estanteria:'inicio',control:'datos',revision:'inicio',portadas:'inicio'})[r]||r)?x.setAttribute('aria-current','page'):x.removeAttribute('aria-current'));
  ({inicio,libros,anadir,estanteria,datos,ajustes,control:pantallaControl,portadas,revision,libro:ficha}[r]||inicio)(a,b);
}
// Lista desde la que se abre una ficha: sirve para volver al mismo punto y pasar de un libro a otro
let lugar={},pasos=0;
const esFicha=h=>/^#\/libro\//.test(h);
document.addEventListener('click',e=>{const a=e.target.closest?.('a.carta');if(a&&!esFicha(location.hash))lugar={h:location.hash,y:scrollY,ini:a.hash,ult:a.hash,L:[...(a.closest('#ls')||a.closest('.balda,.rejilla')||vista).querySelectorAll('a.carta')].map(x=>x.hash)}},true);
function irA(d){const L=lugar.L||[],i=L.indexOf(location.hash);if(i<0||!L[i+d])return;lugar.ult=L[i+d];lugar.foco=d;location.replace(L[i+d])}
document.addEventListener('keydown',e=>{if(esFicha(location.hash)&&/^Arrow(Left|Right)$/.test(e.key)&&!e.altKey&&!e.metaKey&&!e.ctrlKey&&!e.target.closest('input,select,textarea,dialog'))irA(e.key==='ArrowLeft'?-1:1)});
function barraFicha(){
  const L=lugar.L||[],i=L.indexOf(location.hash),f=(d,t,p)=>`<button data-ir="${d}" aria-label="${t}" ${L[i+d]?'':'disabled'}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="${p}"/></svg></button>`;
  return`<div class="nav-f"><button id="vol"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg>Volver</button>${i>=0&&L.length>1?`<div role="group" aria-label="Libros de la lista">${f(-1,'Libro anterior','M10 3L5 8l5 5')}<span>${i+1} de ${L.length}</span>${f(1,'Libro siguiente','M6 3l5 5-5 5')}</div>`:''}</div>`;
}
addEventListener('hashchange',ev=>{
  pasos++;const de=new URL(ev.oldURL).hash,vuelve=esFicha(de)&&location.hash===lugar.h,fuera=!/^#\/(libro|anadir)\//.test(location.hash);
  if(fuera&&!vuelve)preset='';
  scrollTo(0,0);pintar();
  if(vuelve){scrollTo(0,lugar.y);if(lugar.ult!==lugar.ini)[...vista.querySelectorAll('a.carta')].find(x=>x.hash===lugar.ult)?.scrollIntoView({block:'center',inline:'center'})}
  if(fuera)lugar={};
  if(lugar.foco){$(`[data-ir="${lugar.foco}"]:not(:disabled)`)?.focus({preventScroll:true});lugar.foco=0}});
const li=(l,et)=>`<li><a href="#/libro/${esc(l.id)}">${portada(l,undefined,'mini')}<span class="t"><strong>${esc(l.titulo)}</strong><span class="sec">${esc(l.autor)}</span></span><span class="et">${et}</span></a></li>`;
// Dibujo de cada estado, en una cuadrícula de 16
const DIBUJO={en_venta:'M3.600 3.600h4.600l4.400 4.400-4.600 4.600-4.400-4.400zM6 5.900v.1',vendido:'M11.400 4.900a4 4 0 1 0 0 6.200M3.400 7.200h4.800M3.400 9h4.200',leido:'M4.5 8.4l2.4 2.4 4.8-5.2',pendiente:'M5 3.8h6v8.6l-3-2.3-3 2.3z',donado:'M8 12.2C4.6 9.9 3.7 8.200 3.7 6.700a2.1 2.100 0 0 1 4.300-.6 2.1 2.100 0 0 1 4.300.6c0 1.500-.9 3.200-4.300 5.500z',prestado:'M3.800 6.200h7.600M9.200 4l2.200 2.200M12.200 9.800H4.600M6.800 12L4.600 9.800',perdido:'M6 6.300a2 2 0 1 1 2.900 1.800c-.6.300-.9.700-.9 1.300M8 11.700v.1',otro:'M4.200 4.200v7.600M7.200 4.200v7.600M9.800 4.500l2.200 7.200'};
// Estado de un ejemplar en una palabra: [clase, texto]
const marcaEstado=(l,e)=>e.situacion!=='casa'?[e.situacion,SITUACION[e.situacion]]:prestado(e)?['prestado','Prestado']:esLeido(l)?['leido','Leído']:['pendiente','sin_dato',''].includes(l.estado||'')?['pendiente','Pendiente']:['otro',l.estado==='coleccion'?'Colección':ESTADOS[l.estado]||'Pendiente'];
const etiqueta=est=>`<span class="ste ${est[0]}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="${DIBUJO[est[0]]}"/></svg><span>${esc(est[1])}</span>${est[2]?`<b>★\u2009${num(est[2])}</b>`:''}</span>`;
const carta=(l,E,pie='',cl='',est)=>`<a class="carta ${cl}" href="#/libro/${esc(l.id)}${clave(l,E)!==l.id?'/'+esc(E.id):''}" aria-label="${esc(l.titulo+', '+l.autor+(est?'. '+est[1]:'')+(pie?'. '+pie:''))}">${portada(l,E)}${est?etiqueta(est):''}${pie?`<span class="pie">${esc(pie)}</span>`:''}</a>`;
const balda=(t,X,h)=>X.length?`<section><div class="cabeza"><h2>${t}</h2>${h?`<a href="${h}">Ver todos</a>`:''}</div><div class="balda">${X.join('')}</div></section>`:'';
const vacio=()=>!db.libros.length&&!cfg.url?'<p>Aún no hay libros. Conecta tu hoja en <a href="#/ajustes">Ajustes</a> o añade el primero.</p>':'';
const esPend=x=>x.casa.length&&!esLeido(x.l)&&!repetido(x.l)&&x.l.estado!=='coleccion';// los de colección no son para leer

// Pila de la cabecera: un libro dibujado por cada 20 pendientes, de abajo arriba
const LOMOS=[[0,118,'d98f60'],[8,110,'c97f50'],[20,90,'efb088'],[2,114,'fff3e6'],[16,94,'f0bd9b'],[6,106,'b9754c'],[18,86,'fff3e6'],[10,100,'d98f60']];
const pila=n=>{const L=LOMOS.slice(0,Math.ceil(n/OBJETIVO)),h=L.length*20;return L.length?`<svg class="pila" viewBox="0 0 120 ${h}" aria-hidden="true">${L.map(([x,w,c],i)=>{const y=h-20*(i+1)+1;return`<rect x="${x}" y="${y}" width="${w}" height="18" rx="4" fill="#${c}"/><path d="M${x+10} ${y}v18M${x+w-10} ${y}v18"/>`}).join('')}</svg>`:''};
function inicio(){
  const I=indice(),c=I.filter(x=>x.casa.length),en=c.filter(x=>!repetido(x.l)),le=en.filter(x=>esLeido(x.l)).length,pe=c.filter(esPend).length;
  const A=antiguos(true).filter(x=>x.f);
  const Y=hoy().slice(0,4),N=c.filter(esPend).map(x=>({l:x.l,e:x.casa.find(e=>e.precision_entrada==='exacta'&&e.fecha_entrada.startsWith(Y))})).filter(x=>x.e).sort((a,b)=>b.e.fecha_entrada.localeCompare(a.e.fecha_entrada));
  const Z=c.filter(x=>x.l.fecha_lectura&&propio(x.l)).sort((a,b)=>b.l.fecha_lectura.localeCompare(a.l.fecha_lectura)).slice(0,15);
  vista.innerHTML=`<h1 class="oculto">Mi biblioteca</h1>${vacio()}
  ${db.libros.length?`<div class="ini"><a class="pend" href="#/libros/pendientes"><span><b>${pe}</b><strong>${pe===1?'libro pendiente':'libros pendientes'}</strong><small>${pe>OBJETIVO?(pe-OBJETIVO===1?'Te sobra 1':'Te sobran '+(pe-OBJETIVO)):'Objetivo cumplido'}</small></span>
  ${pila(pe)}</a>
  ${resumenControl()}<a class="peq le" href="#/libros/leidos"><b>${le}</b> leídos</a><a class="peq ca" href="#/libros/casa"><b>${en.length}</b> en casa</a></div>`:''}
  ${enMarcha()?tarjetaRev():''}
  ${balda('Próximas lecturas',proximas().map(x=>carta(x.l,principal(x.l)||{})))}
  ${balda('Llevan más tiempo esperando',A.slice(0,15).map(x=>carta(x.l,x.e,textoEntrada(x.e))),'#/estanteria')}
  ${N.length?`<section><div class="cabeza"><h2>Pendientes de ${Y}</h2><span class="sec">${N.length}</span></div><div class="rejilla tres">${N.map(x=>carta(x.l,x.e,fmt(x.e.fecha_entrada))).join('')}</div></section>`:''}
  ${balda('Prestados',db.ejemplares.filter(e=>prestado(e)&&libro(e.libro_id)).sort((a,b)=>(a.fecha_prestamo||'').localeCompare(b.fecha_prestamo||'')).map(e=>carta(libro(e.libro_id),e,'A '+e.prestado_a+(e.fecha_prestamo?' · '+fmt(e.fecha_prestamo):''))))}
  ${balda('Últimos leídos',Z.map(x=>carta(x.l,x.e,fmt(x.l.fecha_lectura))),'#/libros/leidos')}
  ${enMarcha()?'':tarjetaRev()}
  ${(n=>n?`<p><a class="bt" href="#/portadas">Completar ${n} ${n===1?'portada':'portadas'}</a></p>`:'')(db.libros.length?sinPortada().length:0)}
  ${nPend()||errorSync?`<p class="sec">${nPend()?nPend()+' cambios sin enviar a la hoja. ':''}<span class="av">${esc(errorSync)}</span></p>`:''}`;
}
const textoEntrada=e=>!e.fecha_entrada||e.precision_entrada==='desconocida'?'Sin fecha':({antes_de:'antes de ',aproximada:'aprox. '}[e.precision_entrada]||'')+fmt(e.fecha_entrada);
function antiguos(soloPend){
  return indice().filter(x=>soloPend?esPend(x):x.casa.length).map(x=>{
    const con=x.casa.filter(e=>e.fecha_entrada&&e.precision_entrada!=='desconocida').sort((a,b)=>a.fecha_entrada.localeCompare(b.fecha_entrada));
    return{l:x.l,E:x.e,e:con[0]||x.casa[0],f:con[0]?.fecha_entrada||''}}).sort((a,b)=>(a.f||'9').localeCompare(b.f||'9')||a.l.titulo.localeCompare(b.l.titulo,'es'));
}
// Año de llegada de cada pendiente. Con varias ediciones en casa cuenta la primera que llegó
const anioPend=x=>x.f.slice(0,4)||'Sin fecha';
function pendientesPorAnio(){
  const o=contar(antiguos(true),anioPend),Y=Object.keys(o).filter(y=>/^\d/.test(y)).map(Number),F=[];
  if(Y.length)for(let y=Math.max(...Y,+hoy().slice(0,4));y>=Math.min(...Y);y--)F.push([String(y),o[y]||0]);
  if(o['Sin fecha'])F.push(['Sin fecha',o['Sin fecha']]);return F}
let soloPend=true;
function estanteria(){
  const A=antiguos(soloPend),G=new Map();for(const x of A){const y=x.f.slice(0,4)||'Sin fecha';(G.get(y)||G.set(y,[]).get(y)).push(x)}
  vista.innerHTML=`<h1>Más tiempo en la estantería</h1><label class="ck"><input type="checkbox" id="sp" ${soloPend?'checked':''}>Solo los pendientes de leer</label>
  ${[...G].map(([y,X])=>`<div class="cabeza"><h2>${y}</h2><span class="sec">${X.length}</span></div><div class="rejilla">${X.map(x=>carta(x.l,x.e,x.e.precision_entrada==='antes_de'?'o antes':'')).join('')}</div>`).join('')}`;
  $('#sp').onchange=e=>{soloPend=e.target.checked;estanteria()};
}
const nota=l=>+(l.valoracion||0),num=n=>String(n).replace('.',',');
const estrellas=(n,cl='')=>`<span class="es ${cl}" role="img" aria-label="${num(n)} de 5 estrellas"><span>★★★★★</span><span class="on" style="width:${n*20}%">★★★★★</span></span>`;
const principal=l=>{const E=ejs(l.id);return E.find(e=>e.situacion==='casa'&&e.coleccion==='biblioteca')||E.find(e=>e.situacion==='casa')||E[0]};
const LECTURA={todos:['Todos',()=>true],pendientes:['Pendientes',x=>!esLeido(x.l)&&x.e.situacion==='casa'&&!repetido(x.l)&&x.l.estado!=='coleccion'],leidos:['Leídos',x=>esLeido(x.l)],sinacabar:['Sin acabar',x=>!esLeido(x.l)&&(x.e.sin_terminar==='si'||x.l.estado==='abandonado')],coleccion:['Colección',x=>x.l.estado==='coleccion']};
const DONDE={casa:['En casa',x=>x.e.situacion==='casa'&&x.e.coleccion==='biblioteca'],otros:['Otros',x=>x.e.situacion==='casa'&&x.e.coleccion==='otros'],donados:['Donados',x=>x.e.situacion==='donado'],venta:['Para vender',x=>x.e.situacion==='en_venta'],vendidos:['Vendidos',x=>x.e.situacion==='vendido'],perdidos:['Perdidos',x=>x.e.situacion==='perdido'],todo:['Todo',()=>true]};
const RASGOS={varias:['Varias ediciones',x=>varias(x.l)||!!x.l.reune||tomosDe(x.l).length>0],especial:['Edición especial',x=>!!x.e.edicion],serie:['De una serie',x=>!!x.l.serie],prestado:['Prestado',x=>prestado(x.e)],digital:['Digital',x=>x.e.formato==='digital']};
const FALTA={portada:['Portada',x=>faltaPortada(x.l,x.e)],fecha:['Fecha de llegada',x=>x.e.precision_entrada!=='exacta'],origen:['Tienda o persona',x=>!x.e.procedencia],salida:['Fecha de donación',x=>x.e.situacion==='donado'&&!x.e.fecha_salida],venta:['Precio de venta',x=>x.e.situacion==='vendido'&&!x.e.precio_venta]};
// Cada orden: nombre, valor (vacío = va al final), sentido inicial, textos de los dos sentidos y grupo
const anio=f=>(f||'').slice(0,4),AZ=['De la A a la Z','De la Z a la A'],TIEMPO=['Antiguos primero','Recientes primero'];
const ORDEN={
  llegada:['Año de llegada',x=>x.e.fecha_entrada,-1,TIEMPO,x=>anio(x.e.fecha_entrada)||'Sin fecha de llegada'],
  lectura:['Año de lectura',x=>esLeido(x.l)?fLeido(x.l):'',-1,TIEMPO,x=>esLeido(x.l)?anio(fLeido(x.l))||'Leídos sin fecha':'Sin leer'],
  donacion:['Año de donación',x=>x.e.situacion==='donado'?x.e.fecha_salida:'',-1,TIEMPO,x=>x.e.situacion==='donado'?anio(x.e.fecha_salida)||'Donados sin fecha':'No donados'],
  titulo:['Título',x=>norm(x.l.titulo),1,AZ],
  autor:['Autor',x=>norm(x.l.autor),1,AZ,x=>x.l.autor||'Sin autor','Autores con un solo libro'],
  serie:['Serie',x=>norm(x.l.serie),1,AZ,x=>x.l.serie||'Sin serie','Series con un solo libro'],
  nota:['Nota',x=>nota(x.l)||'',-1,['De menor a mayor','De mayor a menor'],x=>nota(x.l)?(n=>n+(n===1?' estrella':' estrellas'))(Math.floor(nota(x.l))):'Sin nota'],
  via:['Cómo llegó',x=>x.e.via&&VIAS[x.e.via],1,AZ,x=>VIAS[x.e.via]||'Sin indicar'],
  paginas:['Número de páginas',x=>+x.e.paginas||'',1,['Cortos primero','Largos primero'],x=>(n=>!n?'Sin páginas anotadas':n<200?'Menos de 200 páginas':n<350?'De 200 a 349 páginas':n<500?'De 350 a 499 páginas':'500 páginas o más')(+x.e.paginas)]};
function ordenar(X,o,d){
  const v=ORDEN[o][1],c=(a,b)=>typeof a==='number'?a-b:a.localeCompare(b,'es',{numeric:true}),t=(a,b)=>a.l.titulo.localeCompare(b.l.titulo,'es');
  return[...X].sort((a,b)=>{const p=v(a),q=v(b);if(!p||!q)return(p?0:1)-(q?0:1)||t(a,b);return c(p,q)*d||(o==='serie'?(parseFloat(a.l.serie_num)||999)-(parseFloat(b.l.serie_num)||999):0)||t(a,b)});
}
function agrupar(X,o){
  const[,,,,g,uno]=ORDEN[o];if(!g)return[['',X]];
  const G=new Map();for(const x of X){const k=g(x);(G.get(k)||G.set(k,[]).get(k)).push(x)}
  if(!uno)return[...G];
  const A=[],S=[],Z=[];for(const[k,Y]of G)!ORDEN[o][1](Y[0])?Z.push([k,Y]):Y.length>1?A.push([k,Y]):S.push(...Y);
  return[...A,...(S.length?[[A.length?uno:'',S]]:[]),...Z];
}
const sinFiltros=()=>({lec:'todos',don:'casa',via:[],ras:[],falta:[],nota:0,ord:'llegada',dir:-1});
let buscar='',fil=sinFiltros(),preset='',conEstado=cargar('conEstado',true);
function libros(f,extra){
  // f y extra llegan desde Inicio y Estadísticas: «pendientes», «todos/adq-2025», «todos/leido-2025»…
  // Sin nada, se abre con los pendientes
  const h=[f,extra].join('/');f||='pendientes';
  if(preset!==h){preset=h;buscar='';fil={...sinFiltros(),ord:fil.ord,dir:fil.dir,...({pendientes:{lec:f},leidos:{lec:f},todos:{don:'todo'}}[f])}}
  const PA=new Map(extra?.startsWith('pen-')?antiguos(true).map(x=>[x.e.id,anioPend(x)]):[]),[k,v]=(extra||'').split('-'),ex={adq:x=>x.e.fecha_entrada.startsWith(v)&&x.e.precision_entrada==='exacta',leido:x=>lecturas(x.l).some(f=>f.startsWith(v))&&x.e===principal(x.l),via:x=>x.e.via===v,don:x=>x.e.situacion==='donado'&&x.e.fecha_salida.startsWith(v),ven:x=>x.e.situacion==='vendido'&&x.e.fecha_salida.startsWith(v),pen:x=>PA.get(x.e.id)===v,sin:x=>x.e.situacion==='donado'&&x.e.sin_terminar==='si'&&(x.e.fecha_salida.slice(0,4)||'Sin fecha')===v}[k];
  const et={adq:'Adquiridos en '+v,leido:'Leídos en '+v,don:'Donados en '+v,pen:v==='Sin fecha'?'Pendientes sin fecha de llegada':'Pendientes que llegaron en '+v,ven:'Vendidos en '+v,via:'Cómo llegó: '+VIAS[v],sin:'Donados sin terminar: '+v}[k];
  const por=new Map(db.libros.map(l=>[l.id,l])),T=db.ejemplares.map(e=>({l:por.get(e.libro_id),e})).filter(x=>x.l&&(!ex||ex(x)));
  vista.innerHTML=`<h1>Libros</h1>${vacio()}<input id="q" type="search" autocomplete="off" aria-label="Buscar" placeholder="Título, autor, serie, tienda o ISBN" value="${esc(buscar)}"><label class="ck ve"><input type="checkbox" id="ve" ${conEstado?'checked':''}>Mostrar el estado de cada libro</label>
  ${et?`<p class="ex"><strong>${esc(et)}</strong><a href="#/libros/casa">Quitar</a></p>`:''}<div id="fil"></div><dialog id="dlg" aria-label="Filtros"><div class="cabeza"><h2>Filtros</h2><button id="cer" class="enl">Cerrar</button></div><div id="dc"></div><div class="pie-d" id="dp"></div></dialog><p class="sec" id="n" role="status"></p><div id="ls"></div>`;
  const pasa=(x,o)=>LECTURA[o.lec][1](x)&&DONDE[o.don][1](x)&&(!o.via.length||o.via.includes(x.e.via))&&o.ras.every(r=>RASGOS[r][1](x))&&o.falta.every(r=>FALTA[r][1](x))&&nota(x.l)>=o.nota;
  const texto=()=>{const q=norm(buscar);return q?T.filter(x=>norm([x.l.titulo,x.l.autor,x.l.serie,x.l.etiquetas,x.e.isbn,x.e.procedencia,x.e.edicion].join(' ')).includes(q)):T};
  const ver=()=>{
    const B=texto(),cu=o=>B.filter(x=>pasa(x,{...fil,...o})).length,mas=fil.via.length+fil.ras.length+fil.falta.length+(fil.nota?1:0);
    const seg=(g,t,O)=>`<div class="seg" role="group" aria-label="${t}">${Object.entries(O).map(([k,o])=>`<button data-g="${g}" data-k="${k}" aria-pressed="${fil[g]===k}">${o[0]}</button>`).join('')}</div>`;
    const tog=(g,O)=>`<div class="tog">${Object.entries(O).map(([k,o])=>{const on=fil[g].includes(k),c=cu({[g]:on?fil[g]:g==='via'?[k]:[...fil[g],k]});return`<button data-g="${g}" data-k="${k}" aria-pressed="${on}" ${c||on?'':'disabled'}>${o[0]??o}<span>${c}</span></button>`}).join('')}</div>`;
    const act=[fil.lec!=='todos'&&LECTURA[fil.lec][0],DONDE[fil.don][0],...fil.ras.map(k=>RASGOS[k][0]),...fil.via.map(k=>VIAS[k]),fil.nota&&'★ '+fil.nota+(fil.nota<5?' o más':''),...fil.falta.map(k=>'Falta '+FALTA[k][0].toLowerCase())].filter(Boolean),nf=mas+(fil.lec!=='todos')+(fil.don!=='casa');
    $('#fil').innerHTML=`<div class="barra"><button id="mas" aria-haspopup="dialog">Filtros${nf?` (${nf})`:''}</button><span class="sec">${esc(act.join(' · '))}</span></div>
    <div class="barra orden"><label>Ordenar por<select id="ord">${Object.entries(ORDEN).map(([k,o])=>`<option value="${k}" ${k===fil.ord?'selected':''}>${o[0]}</option>`).join('')}</select></label><button id="dir" aria-label="Cambiar sentido: ${ORDEN[fil.ord][3][fil.dir>0?0:1]}">${fil.dir>0?'↑':'↓'} ${ORDEN[fil.ord][3][fil.dir>0?0:1]}</button></div>`;
    const dc=$('#dc'),st=dc.scrollTop;
    dc.innerHTML=`<h2>Lectura</h2>${seg('lec','Lectura',LECTURA)}<h2>Dónde está</h2>${seg('don','Dónde está',DONDE)}<h2>Características</h2>${tog('ras',RASGOS)}<h2>Cómo llegó</h2>${tog('via',Object.fromEntries(Object.entries(VIAS).filter(([k])=>k).map(([k,v])=>[k,[v]])))}
    <h2>Nota mínima</h2><div class="notas" role="group" aria-label="Nota mínima">${[1,2,3,4,5].map(n=>`<button data-g="nota" data-k="${n}" aria-pressed="${fil.nota===n}" aria-label="${n} o más" class="${n<=fil.nota?'on':''}">★</button>`).join('')}<span class="sec">${fil.nota?fil.nota===5?'5':fil.nota+' o más':'Cualquiera'}</span></div>
    <h2>Le falta</h2>${tog('falta',FALTA)}`;dc.scrollTop=st;
    const R=ordenar(B.filter(x=>pasa(x,fil)),fil.ord,fil.dir),Ls=new Map(R.map(x=>[x.l.id,x.l])),nl=[...Ls.values()].filter(l=>!l.reune||!reune(l).some(x=>Ls.has(x.id))).length,to=R.length&&!buscar.trim()?0:cu({lec:'todos',don:'todo'})-R.length;
    const cn=nl+(nl===1?' libro':' libros');$('#n').textContent=cn+(R.length>nl?` en ${R.length} ediciones`:'');
    $('#dp').innerHTML=`<button id="qf" ${nf?'':'disabled'}>Quitar filtros</button><button class="pri" id="vr">Ver ${cn}</button>`;
    $('#ls').innerHTML=R.length?agrupar(R,fil.ord).map(([t,Y])=>`${t?`<div class="cabeza"><h2>${esc(t)}</h2><span class="sec">${Y.length}</span></div>`:''}<div class="rejilla">${Y.map(({l,e})=>{const fuera=e.situacion!=='casa',le=esLeido(l);
      const pie=[fil.ord==='llegada'&&e.precision_entrada==='antes_de'&&'o antes',fil.ord==='serie'&&l.serie&&l.serie_num&&'N.º '+l.serie_num,fil.ord==='paginas'&&e.paginas&&e.paginas+' págs.',varias(l)&&e.edicion,!conEstado&&prestado(e)&&'Prestado',fuera&&(['donados','vendidos'].includes(fil.don)?fmt(e.fecha_salida)||'Sin fecha':!conEstado&&SITUACION[e.situacion]),!conEstado&&le&&(nota(l)?'★ '+num(nota(l)):'Leído')].filter(Boolean).join(' · ');
      return carta(l,e,pie,fuera&&fil.don==='todo'?'fuera':'',conEstado&&[...marcaEstado(l,e),le&&nota(l)])}).join('')}</div>`).join(''):`<div class="nada"><p>No hay libros con estos filtros${fil.don==='casa'?' en casa':''}.</p>${to?`<button data-t>Ver ${to} en todo el histórico</button>`:''}</div>`;
    if(R.length&&to>0)$('#ls').insertAdjacentHTML('beforeend',`<div class="nada"><button data-t>Ver ${to} más en todo el histórico</button></div>`);
  };
  $('#q').oninput=e=>{buscar=e.target.value;ver()};
  vista.onchange=e=>{if(e.target.id==='ve'){guardar('conEstado',conEstado=e.target.checked);ver();return}if(e.target.id==='ord'){fil.ord=e.target.value;fil.dir=ORDEN[fil.ord][2];if(fil.ord==='donacion'&&fil.don!=='todo')fil.don='donados';ver();$('#ord').focus({preventScroll:true})}};
  vista.onclick=e=>{
    if(e.target.id==='dlg')return e.target.close();// toque fuera del cuadro
    const b=e.target.closest('button');if(!b||!$('#fil'))return;const{g,k}=b.dataset;
    if(b.id==='mas'){$('#dlg').showModal();return}if(b.id==='vr'||b.id==='cer'){$('#dlg').close();return}
    if('t'in b.dataset){fil={...fil,lec:'todos',don:'todo'};ver();$('#mas').focus({preventScroll:true});return}
    if(b.id==='dir')fil.dir=-fil.dir;else if(b.id==='qf')fil={...sinFiltros(),ord:fil.ord,dir:fil.dir};
    else if(g==='nota')fil.nota=fil.nota===+k?0:+k;else if(Array.isArray(fil[g]))fil[g]=fil[g].includes(k)?fil[g].filter(x=>x!==k):[...fil[g],k];
    else if(g)fil[g]=k;else return;
    ver();((b.id?$('#'+b.id):vista.querySelector(`#dc [data-g="${g}"][data-k="${k}"]`))||$('#mas'))?.focus({preventScroll:true});
  };
  ver();
}
const opc=(o,v)=>Object.entries(o).map(([k,t])=>`<option value="${k}" ${k===v?'selected':''}>${t}</option>`).join('');
const conocidos=()=>[...new Set(db.ejemplares.map(e=>e.procedencia).filter(Boolean))].sort();
const inFecha=(n,v,t)=>`<label>${t}<input name="${n}" inputmode="numeric" autocomplete="off" placeholder="dd/mm/aaaa, mm/aaaa o aaaa" value="${esc(v?v.split('-').reverse().join('/'):'')}"></label>`;
function leerFecha(t){
  t=t.trim();if(!t)return'';
  const m=t.match(/^(?:(?:(\d{1,2})[\/.-])?(\d{1,2})[\/.-])?(\d{4})$/);if(!m||+m[2]>12||+m[2]===0||+m[1]>31||+m[1]===0)return null;
  return[m[3],m[2]?.padStart(2,'0'),m[1]?.padStart(2,'0')].filter(Boolean).join('-');
}
const camposEj=e=>`<div class="dos"><div><label>Cómo llegó<select name="via">${opc(VIAS,e.via)}</select></label></div><div><label>Tienda o persona<input name="procedencia" list="proc" autocomplete="off" value="${esc(e.procedencia)}"></label></div>
  <div>${inFecha('fecha_entrada',e.fecha_entrada,'Fecha de entrada')}</div><div><label>Precisión<select name="precision_entrada">${opc(PRECISION,e.precision_entrada)}</select></label></div>
  <div><label>Precio (€)<input name="precio" inputmode="decimal" value="${esc(String(e.precio||'').replace('.',','))}"></label></div><div><label>Formato<select name="formato">${opc(FORMATOS,e.formato)}</select></label></div>
  <div><label>Edición<input name="edicion" placeholder="Especial, ilustrada…" value="${esc(e.edicion)}"></label></div><div><label>Editorial<input name="editorial" value="${esc(e.editorial)}"></label></div>
  <div><label>ISBN<input name="isbn" inputmode="numeric" value="${esc(e.isbn)}"></label></div><div><label>Páginas<input name="paginas" inputmode="numeric" value="${esc(e.paginas)}"></label></div>
  <div><label>Grupo<select name="coleccion">${opc({biblioteca:'Mi biblioteca',otros:'Otros en casa'},e.coleccion)}</select></label></div><div><label>Notas<input name="notas" value="${esc(e.notas)}"></label></div></div><datalist id="proc">${conocidos().map(p=>`<option value="${esc(p)}">`).join('')}</datalist>`;
const leerForm=f=>Object.fromEntries([...new FormData(f)].map(([k,v])=>[k,String(v).trim()]));
function normEj(e){
  const f=leerFecha(e.fecha_entrada);if(f===null){aviso('La fecha de entrada no es válida');return null}
  e.fecha_entrada=f;if(!f)e.precision_entrada='desconocida';else if(e.precision_entrada==='desconocida')e.precision_entrada='exacta';
  e.precio=e.precio.replace(/[€\s]/g,'').replace(',','.');if(e.precio&&!/^\d+(\.\d+)?$/.test(e.precio)){aviso('El precio no es válido');return null}
  e.isbn=e.isbn.replace(/[^\dXx]/g,'');return e}

const PASOS='<ol><li>Pega el <a href="https://github.com/sandracalatayud/Biblioteca/blob/main/apps-script/Codigo.gs" target="_blank" rel="noopener">código nuevo</a> en Apps Script y guarda.</li><li>Implementar &gt; Gestionar implementaciones &gt; Editar &gt; Versión nueva.</li></ol>';
function faltaCodigo(z,para,listo=()=>conTomos){
  z.innerHTML=`<div class="ej"><p>Para ${para}, actualiza antes el código de tu hoja:</p>${PASOS}<div class="fila"><button class="pri">Ya lo he hecho</button></div></div>`;
  z.querySelector('button').onclick=async()=>{aviso('Comprobando…');await sincronizar();if(listo()){aviso('Listo, ya puedes seguir');z.innerHTML=''}else aviso(errorSync||'La hoja sigue con el código anterior')};
}
// Marcar un tomo como edición conjunta de otros libros de la lista
function elegirTomo(l,cambia){
  const z=$('#tz');if(cfg.url&&!conTomos){faltaCodigo(z,'unir un tomo con sus libros');return z.scrollIntoView({block:'nearest'})}
  const S=new Set(reune(l).map(x=>x.id)),au=norm(l.autor);
  z.innerHTML=`<form class="ej"><strong>¿Qué libros reúne este tomo?</strong><p class="sec">Contarán como ediciones de lo mismo: si has leído los libros, el tomo sale leído, y al revés.</p><input type="search" autocomplete="off" aria-label="Buscar libro" placeholder="Buscar por título o autor"><div class="tomo"></div><div class="fila"><button class="pri">Guardar</button></div></form>`;
  const f=z.firstChild,q=f.querySelector('input'),ver=()=>{
    const n=norm(q.value),X=db.libros.filter(x=>x.id!==l.id&&!x.reune&&(S.has(x.id)||(n?norm(x.titulo+' '+x.autor+' '+x.serie).includes(n):au&&norm(x.autor)===au)));
    X.sort((a,b)=>S.has(b.id)-S.has(a.id)||a.titulo.localeCompare(b.titulo,'es'));
    f.querySelector('.tomo').innerHTML=X.slice(0,40).map(x=>`<label class="ck op2"><input type="checkbox" value="${esc(x.id)}" ${S.has(x.id)?'checked':''}>${portada(x,undefined,'mini')}<span><strong>${esc(x.titulo)}</strong><span class="sec">${esc(x.autor)}</span></span></label>`).join('')||'<p class="sec">No hay libros con esa búsqueda.</p>'};
  q.oninput=ver;f.onchange=e=>{if(e.target.type==='checkbox')S[e.target.checked?'add':'delete'](e.target.value)};
  f.onsubmit=e=>{e.preventDefault();if(S.size===1)return aviso('Marca al menos dos libros');if(!S.size&&!l.reune)return aviso('Marca los libros que reúne');cambia({reune:[...S].join()})};
  ver();z.scrollIntoView({block:'nearest'});
}

// Tarjeta de un ejemplar: situación, datos y acciones
const TRAZO={...DIBUJO,casa:'M2.800 7.600L8 3.200l5.200 4.400M4.300 6.800v5.700h7.400V6.800M6.900 12.500V9.300h2.200v3.200',revision:'M3 5.500V3h2.500M10.500 3H13v2.500M13 10.500V13h-2.500M5.500 13H3v-2.500M5.800 5.800v4.400M8 5.800v4.400M10.200 5.800v4.400',devuelto:'M4.500 8.400l2.400 2.400 4.800-5.200',prestar:DIBUJO.prestado,salida:'M3.500 4.500h9v8h-9zM3.500 7h9M6 3v2.500M10 3v2.500',editar:'M3.500 12.500l.6-2.600 6.300-6.300 2 2-6.300 6.300z'};
const trazo=k=>`<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${TRAZO[k]}"/></svg>`;
function tarjetaEj(e){
  const pr=prestado(e),fu=e.situacion!=='casa',k=pr?'prestado':e.situacion,
    sub=pr?`A ${e.prestado_a}${e.fecha_prestamo?' desde '+fmt(e.fecha_prestamo):''}`:fu?(e.fecha_salida?(e.situacion==='en_venta'?'Desde ':'')+(e.precision_salida==='aproximada'?'aprox. ':'')+fmt(e.fecha_salida):'Sin fecha')+(e.situacion==='vendido'&&e.precio_venta?' · '+euros(+e.precio_venta):'')+(e.sin_terminar==='si'?' · sin terminar':''):e.coleccion==='otros'?'Otros en casa':'',
    D=[['Llegó',textoEntrada(e)],['Cómo',e.via?VIAS[e.via]+(e.procedencia?(e.via==='regalado'?' por ':' en ')+e.procedencia:''):e.procedencia],['Precio',e.precio&&euros(+e.precio)],['Edición',e.edicion],['Formato',e.formato&&FORMATOS[e.formato]],['Editorial',e.editorial],['ISBN',e.isbn],['Visto en casa',e.visto&&fmt(diaDe(e.visto))]].filter(x=>x[1]),
    ev=e.situacion==='en_venta',A=ev?[['vendido','Vendido'],['donado','Donar'],['casa','Me lo quedo'],['editar','Editar']]:[...(pr?[['devuelto','Devuelto']]:fu?[]:[['prestar','Prestar']]),...(fu?[['salida',e.situacion==='vendido'?'Cambiar venta':'Cambiar salida'],['casa','Vuelve a casa']]:[['donado','Donar'],['en_venta','Vender'],['perdido','Perdido']]),['editar','Editar']];
  return`<div class="ej tuyo ${k}" data-id="${esc(e.id)}"><div class="sit"><i>${trazo(k)}</i><div><strong>${estadoEj(e)}</strong>${sub?`<span>${esc(sub)}</span>`:''}</div></div>
   <dl>${D.map(([t,v])=>`<div><dt>${t}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>${e.notas?`<p class="apunte">${esc(e.notas)}</p>`:''}
   <div class="acc">${A.map(([a,t])=>`<button data-a="${a}" class="${a==='devuelto'||ev&&a==='vendido'?'pri':''}">${trazo(a)}${t}</button>`).join('')}</div><div class="z"></div></div>`;
}
// Estrellas con cuartos. Con «ok» lleva su propio botón de guardar; sin él, devuelve cómo leer la nota elegida
function ponerNota(z,n,ok){
  const ver=()=>{z.innerHTML=`<div class="notas">${[1,2,3,4,5].map(k=>`<button type="button" data-n="${k}" aria-label="${k} ${k===1?'estrella':'estrellas'}" class="${k<=n?'on':''}">★</button>`).join('')}</div><div class="fila centro"><button type="button" data-n="-" aria-label="Un cuarto menos">− ¼</button><b class="nv" role="status">${n?num(n):'Sin nota'}</b><button type="button" data-n="+" aria-label="Un cuarto más">+ ¼</button></div>${ok?'<div class="fila centro"><button class="pri" data-n="ok">Guardar nota</button></div>':''}`};
  z.onclick=ev=>{const k=ev.target.dataset?.n;if(!k)return;if(k==='ok')return ok(n);n=k==='-'?Math.max(0,n-.25):k==='+'?Math.min(5,n+.25):+k;ver();z.querySelector(`[data-n="${k}"]`).focus({preventScroll:true})};
  ver();return()=>n;
}
// Al terminar un libro: nota y destino. La lectura ya está guardada, así que cerrarlo no pierde nada
function alTerminar(id,eid){
  const l=libro(id),e=db.ejemplares.find(x=>x.id===eid),sale=e&&e.situacion==='casa'&&e.coleccion==='biblioteca'&&!prestado(e)&&!digital(e),d=document.createElement('dialog');let q='casa';
  d.className='fin-d';d.setAttribute('aria-labelledby','fdt');
  d.innerHTML=`<div class="cabeza"><h2 id="fdt">Libro terminado</h2><button class="enl" data-x>Ahora no</button></div><div class="cu"><p class="sec">${esc(l.titulo)}</p><h3>¿Qué nota le pones?</h3><div class="nz"></div>${sale?`<h3>¿Qué haces con él?</h3><div class="acc">${[['casa','Me lo quedo'],['donado','Donar'],['en_venta','Vender']].map(([k,t])=>`<button type="button" data-q="${k}" aria-pressed="${k===q}">${trazo(k)}${t}</button>`).join('')}</div>`:''}</div><div class="pie-d"><button class="pri" data-g>Guardar</button></div>`;
  document.body.append(d);const val=ponerNota(d.querySelector('.nz'),nota(l)),cierra=()=>d.close();
  addEventListener('hashchange',cierra);d.onclose=()=>{removeEventListener('hashchange',cierra);d.remove()};
  d.addEventListener('click',ev=>{
    if(ev.target===d||ev.target.closest('[data-x]'))return d.close();
    const b=ev.target.closest('[data-q]');if(b){q=b.dataset.q;d.querySelectorAll('[data-q]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));return}
    if(!ev.target.closest('[data-g]'))return;
    const n=val();if(n!==nota(libro(id)))poner('libros',{...libro(id),valoracion:n?String(n):''});
    const y=db.ejemplares.find(x=>x.id===eid);if(q!=='casa'&&y?.situacion==='casa')sacar(y,q,hoy(),'leido');
    d.close();aviso({casa:'Guardado',donado:'Guardado como donado hoy',en_venta:'Guardado para vender'}[q]);pintar();cambio()});
  d.showModal();
}
function ficha(id,eid){
  const l=libro(id);if(!l){vista.innerHTML='<h1>No encontrado</h1><a href="#/libros">Volver a los libros</a>';return}
  const E=ejs(id),e0=E.find(e=>e.id===eid)||principal(l),mu=E.length>1,f=fuentes(l,e0||[])[0],enCasa=e0?.situacion==='casa',LE=lecturas(l),sf=propio(l)?Math.max(+l.veces_leido||1,1)-LE.length:0,he=propio(l)?null:heredadas().get(id),RE=reune(l),TO=tomosDe(l),ot=E.filter(e=>e!==e0),enProx=proximas().some(x=>x.l.id===id),
    // la lectura, cuando la etiqueta de la portada no la dice entera
    lei=esLeido(l)?'Leído'+(fLeido(l)?' · '+fmt(fLeido(l)):''):enCasa&&!prestado(e0)?'':ESTADOS[l.estado]||'';
  vista.innerHTML=`${barraFicha()}<div class="hero">${f&&(PORTADA.test(l.portada)||PORTADA.test(e0?.portada)||typeof hallada[clave(l,e0)]==='string')?`<img class="fondo" src="${esc(f)}" alt="">`:''}<div class="tapa">${portada(l,e0||[],'gran')}${e0?etiqueta(marcaEstado(l,e0)):''}</div><div class="dat"><h1>${esc(l.titulo)}</h1><p>${esc(l.autor)}</p>${l.serie?`<p class="sec">${esc(l.serie)}${l.serie_num?', n.º\u00a0'+esc(l.serie_num):''}</p>`:''}
  ${lei?`<p class="estado">${esc(lei)}</p>`:''}
  ${esLeido(l)||nota(l)?`<button id="nt" class="nota" aria-label="${nota(l)?`Tu nota: ${num(nota(l))} de 5. Cambiar`:'Poner nota'}">${estrellas(nota(l))}<b>${nota(l)?num(nota(l)):'Poner nota'}</b></button>`:''}
  ${enCasa&&!esLeido(l)?`<button class="pri" id="fin">Lo he terminado</button>`:''}${aMano(l)?`<button id="prx">${enProx?'Quitar de próximas lecturas':'Añadir como próxima lectura'}</button>`:''}</div>${esLeido(l)||nota(l)?'<div id="ne"></div>':''}</div>
  <div class="cabeza"><h2>Lecturas</h2><button class="enl" id="al">${sf&&!LE.length?'Poner fecha':'Añadir lectura'}</button></div>${LE.length?`<ul class="lista lec">${LE.map((f,i)=>`<li><div class="f"><span>${esc(fmt(f))}</span><button class="enl" data-f="${i}" aria-label="Cambiar la lectura de ${esc(fmt(f))}">Cambiar</button></div></li>`).join('')}</ul>`:''}
  ${sf?`<p class="sec">${sf===1?(LE.length?'1 lectura más sin fecha.':'Leído, sin fecha.'):`${sf} lecturas ${LE.length?'más ':''}sin fecha.`}</p>`:!LE.length?`<p class="sec">${he?`Cuenta como leído por ${he.de.map(x=>`<a href="#/libro/${esc(x.id)}">${esc(x.titulo)}</a>`).join(', ')}.`:'Sin lecturas anotadas.'}</p>`:''}
  <div id="lz"></div>
  <h2>${mu?'Esta edición':'Tu ejemplar'}</h2>
  ${e0?tarjetaEj(e0):''}
  ${mu?`<h2>${ot.length===1?'Tu otra edición':'Tus otras ediciones'}</h2><div class="rejilla">${ot.map(e=>carta(l,e,[e.edicion,estadoEj(e)].filter(Boolean).join(' · '),e.situacion==='casa'?'':'fuera')).join('')}</div>`:''}
  ${RE.length?`<div class="cabeza"><h2>Libros que reúne</h2><button class="enl" id="tm">Cambiar</button></div><div class="rejilla">${RE.map(x=>carta(x,principal(x)||{},esLeido(x)?'Leído':'')).join('')}</div>`:''}
  ${TO.length?`<h2>También en este tomo</h2><div class="rejilla">${TO.map(x=>carta(x,principal(x)||{})).join('')}</div>`:''}
  <div class="fila"><a class="bt" href="#/anadir/${esc(id)}">Añadir otra edición</a>${RE.length||TO.length?'':'<button id="tm">Reúne varios libros</button>'}<button id="cp">Cambiar portada</button></div><div id="tz"></div><div id="pz"></div>
  <details><summary>Estado, título y notas</summary><form id="fl"><div class="dos"><div><label>Estado<select name="estado">${opc(ESTADOS,l.estado)}</select></label></div>  <div><label>Veces leído<input name="veces_leido" inputmode="numeric" value="${esc(l.veces_leido||0)}"></label></div></div>
  <label>Título<input name="titulo" required value="${esc(l.titulo)}"></label><label>Autor<input name="autor" value="${esc(l.autor)}"></label>
  <div class="dos"><div><label>Serie<input name="serie" value="${esc(l.serie)}"></label></div><div><label>Número<input name="serie_num" value="${esc(l.serie_num)}"></label></div></div>
  <label>Etiquetas<input name="etiquetas" value="${esc(l.etiquetas)}"></label><label>Notas<textarea name="notas" rows="3">${esc(l.notas)}</textarea></label><div class="fila"><button class="pri">Guardar</button></div></form></details>`;
  const cambia=o=>{poner('libros',{...libro(id),...o});aviso('Guardado');pintar();cambio()};
  $('#vol').onclick=()=>pasos?history.back():location.hash='#/libros';
  $('.nav-f').addEventListener('click',ev=>{const b=ev.target.closest('[data-ir]');if(b)irA(+b.dataset.ir)});
  if($('#prx'))$('#prx').onclick=()=>{ponProxima(l,!enProx);aviso(enProx?'Quitado de próximas lecturas':'Añadido a próximas lecturas');pintar();cambio()};
  if($('#fin'))$('#fin').onclick=()=>{cambia(conLecturas([hoy()],1));alTerminar(id,e0?.id)};
  const editarLectura=i=>{
    const z=$('#lz'),nueva=i<0;
    const campo=(cal,v)=>cal?`<label>¿Cuándo lo terminaste?<input name="f" type="date" max="${hoy()}" value="${esc(v)}"></label><button type="button" class="enl" data-m>Solo sé el mes o el año</button>`:`${inFecha('f',v,'¿Cuándo lo terminaste?')}<button type="button" class="enl" data-m>Elegir en el calendario</button>`;
    z.innerHTML=`<form class="ej" novalidate><div class="cuando"></div><div class="fila"><button class="pri">Guardar</button>${nueva?'<button type="button" data-h>Hoy</button>':'<button type="button" class="pel" data-q>Quitar</button>'}</div></form>`;
    const f=z.firstChild,resto=LE.filter((_,k)=>k!==i),pon=(L,n)=>{if(L.length>1&&cfg.url&&!conTomos)return void faltaCodigo(z,'guardar más de una lectura por libro');cambia(conLecturas(L,n));return true};
    // Calendario del dispositivo, o texto si solo se sabe el mes o el año
    let cal=nueva||LE[i].length===10;
    const abrir=v=>{f.querySelector('.cuando').innerHTML=campo(cal,v);f.f.focus();if(cal)try{f.f.showPicker()}catch{}f.querySelector('[data-m]').onclick=()=>{cal=!cal;abrir('')}};
    abrir(nueva?'':LE[i]);f.onsubmit=ev=>{ev.preventDefault();const v=cal?f.f.value:leerFecha(f.f.value);if(!v||v>hoy())return aviso(v?'Esa fecha todavía no ha llegado':cal?'Elige una fecha':'Escribe una fecha válida');if(resto.includes(v))return aviso('Esa lectura ya está anotada');if(pon([...resto,v],propio(l)?+l.veces_leido:1)&&nueva&&v>=new Date(Date.now()-2592e6).toISOString().slice(0,v.length))alTerminar(id,e0?.id)};
    if(nueva)f.querySelector('[data-h]').onclick=()=>{f.f.value=cal?hoy():hoy().split('-').reverse().join('/')};
    else f.querySelector('[data-q]').onclick=()=>pon(resto,+l.veces_leido-1)};
  $('#al').onclick=()=>editarLectura(-1);
  if($('.lec'))$('.lec').onclick=ev=>{const i=ev.target.dataset?.f;if(i)editarLectura(+i)};
  if($('#tm'))$('#tm').onclick=()=>elegirTomo(l,cambia);
  $('#cp').onclick=()=>elegirPortada(l,e0);
  if($('#nt'))$('#nt').onclick=()=>{const z=$('#ne');if(z.innerHTML)z.innerHTML='';else ponerNota(z,nota(l),n=>cambia({valoracion:n?String(n):''}))};
  $('#fl').onsubmit=ev=>{ev.preventDefault();const d=leerForm(ev.target);
    if(d.estado==='leido')d.veces_leido=String(Math.max(+d.veces_leido||1,LE.length));
    if(d.estado!=='leido'&&l.estado==='leido')d.veces_leido='0';
    cambia(d)};
  vista.querySelectorAll('.ej').forEach(n=>n.onclick=ev=>{
    const a=ev.target.closest('[data-a]')?.dataset.a,e=db.ejemplares.find(x=>x.id===n.dataset.id),z=n.querySelector('.z');if(!a||!e)return;
    const fin=o=>{poner('ejemplares',{...e,...o});aviso('Guardado');pintar();cambio()};
    const hecho=()=>{aviso('Guardado');pintar();cambio()};
    if(a==='casa'){recuperar(e);return hecho()}
    if(a==='devuelto')return fin({prestado_a:'',fecha_prestamo:'',visto:new Date().toISOString()});
    if(a==='prestar'){
      if(cfg.url&&!conRevision)return aviso('Antes, actualiza el código de la hoja. Los pasos están en Inicio > Revisar la biblioteca');
      z.innerHTML=`<form><label>¿A quién?<input name="a" required autocomplete="off" list="pres"></label><datalist id="pres">${[...new Set(db.ejemplares.map(y=>y.prestado_a).filter(Boolean))].map(y=>`<option value="${esc(y)}">`).join('')}</datalist>${inFecha('f',hoy(),'¿Desde cuándo?')}<div class="fila"><button class="pri">Guardar préstamo</button></div></form>`;
      z.querySelector('[name=a]').focus();z.firstChild.onsubmit=y=>{y.preventDefault();const f=leerFecha(y.target.f.value),q=y.target.a.value.trim();if(f===null)return aviso('La fecha no es válida');if(!q)return aviso('Escribe a quién');fin({prestado_a:q,fecha_prestamo:f})};return}
    if(a==='editar'){
      z.innerHTML=`<form>${camposEj(e)}<div class="fila"><button class="pri">Guardar</button><button type="button" class="pel" data-b>Eliminar ejemplar</button></div></form>`;
      const f=z.firstChild;f.onsubmit=x=>{x.preventDefault();const d=normEj(leerForm(f));if(!d)return;if(d.fecha_entrada!==e.fecha_entrada)d.origen_fecha='app';fin(d)};
      f.fecha_entrada.onchange=()=>f.precision_entrada.value=f.fecha_entrada.value?'exacta':'desconocida';
      const b=f.querySelector('[data-b]');b.onclick=()=>{
        if(!b.dataset.ok){b.dataset.ok=1;b.textContent='Pulsa otra vez para eliminar del histórico';return}
        quitar('ejemplares',e.id);if(!ejs(id).length){quitar('libros',id);location.hash='#/libros'}else pintar();aviso('Eliminado');cambio()};
      return}
    const s=a==='salida'?e.situacion:a,ven=s==='vendido',pone=s==='en_venta',lee=['donado','en_venta'].includes(s)||ven&&e.situacion!=='en_venta',fin0=e.sin_terminar==='si'?(['abandonado','no_empezado'].includes(l.estado)?l.estado:'no_terminado'):esLeido(l)?'leido':l.estado==='abandonado'?'abandonado':'no_empezado';
    const [tf,bt]={donado:['Fecha de donación','Marcar como donado'],en_venta:['¿Desde cuándo?','Poner para vender'],vendido:['Fecha de venta','Marcar como vendido'],perdido:['Fecha en que se perdió','Marcar como perdido']}[s];
    z.innerHTML=`<form>${inFecha('f',a==='salida'?e.fecha_salida:hoy(),tf)}<p class="sec">Déjala vacía si no la sabes.</p>${ven?`<label>¿Por cuánto lo has vendido? (€)<input name="p" inputmode="decimal" autocomplete="off" placeholder="Puedes ponerlo después" value="${esc(String(e.precio_venta||'').replace('.',','))}"></label>`:''}${lee?`<label>¿Lo leíste?<select name="t">${opc({leido:'Sí, lo terminé',abandonado:'Lo dejé a medias',no_empezado:'No lo empecé',...(fin0==='no_terminado'?{no_terminado:'Sin terminar, no sé si lo empecé'}:{})},fin0)}</select></label>`:''}${pone?'<p class="sec">Dejará de contar como pendiente y en casa. Cuando lo vendas, podrás poner el precio.</p>':''}<div class="fila"><button class="pri">${a==='salida'?'Guardar':bt}</button></div><div class="fc"></div></form>`;
    if(ven)z.querySelector('[name=p]').focus({preventScroll:true});
    z.firstChild.onsubmit=x=>{x.preventDefault();const F=x.target,f=leerFecha(F.f.value);if(f===null)return aviso('La fecha no es válida');
      const pv=ven?F.p.value.replace(/[€\s]/g,'').replace(',','.'):'';if(pv&&!/^\d+(\.\d+)?$/.test(pv))return aviso('El precio no es válido');
      if(pv&&cfg.url&&!conVenta)return faltaCodigo(F.querySelector('.fc'),'guardar el precio de venta',()=>conVenta);
      sacar(e,s,f,lee?F.t.value:undefined,pv);hecho()}
  });
}
async function reducir(f){
  const b=await createImageBitmap(f),k=Math.min(1,300/b.width),c=document.createElement('canvas');c.width=b.width*k;c.height=b.height*k;c.getContext('2d').drawImage(b,0,0,c.width,c.height);
  let q=.8,u;do{u=c.toDataURL('image/jpeg',q);q-=.1}while(u.length>45000&&q>.2);return u.length>45000?null:u;
}
async function propuestas(l){
  const t=encodeURIComponent(l.titulo.split(/[:([]/)[0].trim()||l.titulo),a=encodeURIComponent(l.autor.split(' ').at(-1)||'');
  const[o,g]=await Promise.all([pide(`https://openlibrary.org/search.json?limit=12&fields=cover_i&title=${t}&author=${a}`),pide(`https://www.googleapis.com/books/v1/volumes?maxResults=12&country=ES&q=intitle:${t}+inauthor:${a}`)]);
  return[...new Set([...(g?.items||[]).map(d=>d.volumeInfo?.imageLinks?.thumbnail?.replace(/^http:/,'https:')).filter(Boolean),...(o?.docs||[]).filter(d=>d.cover_i>0).map(d=>`https://covers.openlibrary.org/b/id/${+d.cover_i}-L.jpg`)])].filter(u=>PORTADA.test(u));
}
// Selector común a la ficha y a «Completar portadas». elige(dirección) guarda la portada.
async function selector(z,l,elige,otras=[]){
  z.innerHTML=`<div id="pr"><p class="sec">Buscando portadas…</p></div><div class="fila"><button id="pf">Hacer foto</button><button id="pp">Pegar imagen</button><a class="bt" target="_blank" rel="noopener" href="https://www.google.com/search?udm=2&q=${encodeURIComponent('portada libro '+l.titulo+' '+l.autor)}">Buscar en Google</a></div><input id="pa" type="file" accept="image/*" hidden>
  <p class="sec">En Google, mantén pulsada la imagen, elige Copiar y vuelve aquí para pegarla.</p>`;
  const usar=async f=>{try{const u=await reducir(f);u?elige(u):aviso('La imagen pesa demasiado. Recórtala antes')}catch{aviso('No he podido leer la imagen')}};
  $('#pf').onclick=()=>$('#pa').click();$('#pa').onchange=e=>e.target.files[0]&&usar(e.target.files[0]);
  $('#pp').onclick=async()=>{try{
    for(const i of await navigator.clipboard.read()){const k=i.types.find(x=>x.startsWith('image/'));if(k)return usar(await i.getType(k));
      if(i.types.includes('text/plain')){const u=(await(await i.getType('text/plain')).text()).trim();if(/^https:/.test(u)&&PORTADA.test(u))return elige(u)}}
    aviso('No hay ninguna imagen copiada')}catch{aviso('No he podido pegar. Permite el acceso al portapapeles')}};
  const r=z.querySelector('#pr'),U=[...new Set([...otras,...await propuestas(l)])];if(!r.isConnected)return;
  r.innerHTML=U.length?`<p class="sec">Toca la tuya.</p><div class="rejilla">${U.map((u,i)=>`<button class="op" data-i="${i}" aria-label="Portada ${i+1}"><img src="${esc(u)}" alt=""></button>`).join('')}</div>`:'<p class="sec">No he encontrado propuestas para este libro.</p>';
  r.querySelectorAll('img').forEach(i=>{const fuera=()=>{i.parentElement.remove();if(!r.querySelector('.op'))r.innerHTML='<p class="sec">No he encontrado propuestas para este libro.</p>'};i.onerror=fuera;i.onload=()=>i.naturalWidth<20&&fuera()});
  r.onclick=e=>{const b=e.target.closest('[data-i]');if(b)elige(U[b.dataset.i])};
}
// Con varias ediciones la portada es de cada ejemplar; con una sola, del libro
function ponerPortada(l,e,u){
  const k=clave(l,e);delete hallada[k];recordar();
  if(k===l.id)poner('libros',{...libro(l.id),portada:u});
  else{poner('ejemplares',{...db.ejemplares.find(x=>x.id===e.id),portada:u});if(guionViejo)guardar('portadasLocales',true)}
  aviso(k!==l.id&&guionViejo?'Guardada solo en este dispositivo hasta que actualices el código de la hoja':'Portada guardada');
}
function elegirPortada(l,e){
  const z=$('#pz'),fin=u=>{ponerPortada(l,e,u);pintar();cambio()},mu=clave(l,e)!==l.id;z.innerHTML='<div class="ej"><div id="ps"></div><button id="pq">Quitar la portada actual</button></div>';
  $('#pq').onclick=()=>fin((mu?e:l).portada?'':'ninguna');
  selector($('#ps'),l,fin,mu&&PORTADA.test(l.portada)?[l.portada]:[]);
}
function faltaPortada(l,e){
  const k=clave(l,e),h=hallada[k],o=k===l.id?l:e;
  if(o.portada)return!PORTADA.test(o.portada)||typeof h==='number';
  if(k===l.id)return typeof h!=='string'&&!fuentes(l,e).length;
  return!esDe(l,e)&&typeof h!=='string'&&(typeof h==='number'||!porIsbn([e.isbn||'']).length);
}
const sinPortada=()=>indice().flatMap(({l,e})=>e.filter((x,i)=>(varias(l)||!i)&&faltaPortada(l,x)).map(x=>({l,e:x,k:clave(l,x)})))
  .sort((a,b)=>(b.e.situacion==='casa')-(a.e.situacion==='casa')||a.l.titulo.localeCompare(b.l.titulo,'es'));
let saltados=new Set();
function portadas(){
  const X=sinPortada(),C=X.filter(x=>!saltados.has(x.k)),x=C[0];
  if(!x){vista.innerHTML=`<h1>Completar portadas</h1><p>${X.length?`Has saltado ${X.length}.`:'Todos tus libros tienen portada.'}</p>${X.length?'<button id="otra">Volver a verlos</button>':'<a class="bt" href="#/inicio">Ir a Inicio</a>'}`;if($('#otra'))$('#otra').onclick=()=>{saltados.clear();portadas()};return}
  vista.innerHTML=`<h1>Completar portadas</h1><p class="sec" role="status">${C.length===1?'Queda 1':`Quedan ${C.length}`}</p><div class="ahora">${portada(x.l,x.e,'mini')}<div><strong>${esc(x.l.titulo)}</strong><div class="sec">${esc(x.l.autor)}${x.k!==x.l.id?' · '+esc(x.e.edicion||(x.e.fecha_entrada?'Edición de '+x.e.fecha_entrada.slice(0,4):'Otra edición')):''}${x.e.situacion==='casa'?'':' · Ya no está en casa'}</div></div><button id="sal">Saltar</button></div><div id="ps"></div>`;
  $('#sal').onclick=()=>{saltados.add(x.k);portadas()};
  selector($('#ps'),x.l,u=>{ponerPortada(x.l,x.e,u);scrollTo(0,0);portadas();cambio()},x.k!==x.l.id&&PORTADA.test(x.l.portada)?[x.l.portada]:[]);
}

/* ---------- Préstamos y revisión de biblioteca ---------- */
const prestado=e=>e.situacion==='casa'&&!!e.prestado_a;
const estadoEj=e=>prestado(e)?'Prestado':SITUACION[e.situacion]||'';
const digital=e=>['digital','audio'].includes(e.formato);
const diaDe=t=>{const d=new Date(t);return isNaN(d)?'':new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)};
const cambiaEj=(id,o)=>poner('ejemplares',{...db.ejemplares.find(e=>e.id===id),...o});
const enMarcha=()=>db.revisiones.find(r=>!r.fin);
// Donar, vender o perder un ejemplar. t: cómo quedó la lectura; pv: precio de venta
function sacar(e,s,f,t,pv=''){
  const l=libro(e.libro_id);
  if(t&&!ejs(l.id).some(y=>y.id!==e.id&&y.situacion==='casa')&&t!==l.estado){
    if(t!=='leido')poner('libros',{...l,estado:t,veces_leido:'0'});else if(!esLeido(l))poner('libros',{...l,estado:'leido',veces_leido:'1'})}
  cambiaEj(e.id,{situacion:s,fecha_salida:f,precision_salida:f?'exacta':'desconocida',sin_terminar:t?(t!=='leido'?'si':''):s==='perdido'?'':e.sin_terminar,precio_venta:pv,prestado_a:'',fecha_prestamo:''});
}
function recuperar(e){
  const l=libro(e.libro_id);
  if(!esLeido(l)&&['abandonado','no_empezado','no_terminado'].includes(l.estado))poner('libros',{...l,estado:'pendiente'});
  cambiaEj(e.id,{situacion:'casa',fecha_salida:'',precision_salida:'',sin_terminar:'',precio_venta:''});
}
// Lista de la revisión: lo que consta en casa y no es digital. Lo prestado va aparte
function listaRev(r){
  const por=new Map(db.libros.map(l=>[l.id,l])),X=db.ejemplares.filter(e=>e.situacion==='casa'&&!digital(e)&&por.has(e.libro_id)).map(e=>({e,l:por.get(e.libro_id),v:!!r&&(e.visto||'')>=r.inicio}));
  X.sort((a,b)=>a.l.autor.localeCompare(b.l.autor,'es')||a.l.titulo.localeCompare(b.l.titulo,'es'));
  return{vistos:X.filter(x=>x.v),faltan:X.filter(x=>!x.v&&!prestado(x.e)),prestados:X.filter(x=>!x.v&&prestado(x.e))};
}
const resumenRev=r=>[`${r.vistos} vistos`,...[['nuevos','añadidos'],['recuperados','recuperados'],['corregidos','corregidos'],['perdidos','perdidos'],['donados','donados'],['prestados','prestados'],['sin_localizar','sin localizar']].filter(([k])=>+r[k]).map(([k,t])=>r[k]+' '+(+r[k]===1&&k!=='sin_localizar'?t.slice(0,-1):t))].join(' · ');
const sumaRev=k=>{const r=enMarcha();r&&poner('revisiones',{...r,[k]:String(+r[k]+1)})};
let luego;const cambioLuego=()=>{clearTimeout(luego);luego=setTimeout(cambio,4000)}; // agrupa los envíos mientras se escanea
let refrescarRev=null;
function tarjetaRev(){
  if(!db.libros.length)return'';const r=enMarcha();if(!r)return'<p><a class="bt" href="#/revision">Revisar la biblioteca</a></p>';
  const x=listaRev(r),v=x.vistos.length,n=x.faltan.length,t=v+n;
  return`<a class="rev" href="#/revision"><i>${trazo('revision')}</i><span><strong>${n?'Seguir con la revisión':'Terminar la revisión'}</strong><progress max="${t||1}" value="${v}" aria-hidden="true"></progress><small>${v} ${v===1?'visto':'vistos'}${n?(n===1?', falta ':', faltan ')+n:''}</small></span><svg class="ch" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.500l4.500 4.500L6 12.500"/></svg></a>`;
}
function revision(sub){
  refrescarRev=null;
  if(cfg.url&&!conRevision){
    vista.innerHTML=`<h1>Revisión de biblioteca</h1><p>Antes de empezar, actualiza el código de tu hoja para que el progreso se guarde en todos tus dispositivos:</p>${PASOS}<div class="fila"><button class="pri" id="com">Ya lo he hecho</button></div>`;
    $('#com').onclick=async()=>{aviso('Comprobando…');await sincronizar();if(ruta()[0]!=='revision')return;conRevision?pintar():aviso(errorSync||'La hoja sigue con el código anterior')};return}
  const r=enMarcha();
  if(!r)return inicioRev();
  if(sub==='fin')return cierreRev(r);
  let ver='faltan',q='',para=null,ocupado=false,ultimo='';
  vista.innerHTML=`<h1>Revisión de biblioteca</h1><p class="sec">Empezada el ${esc(fmt(diaDe(r.inicio)))}. Puedes parar y seguir cuando quieras.</p>
  <div id="pro"></div><div id="cam" hidden><video playsinline muted autoplay></video><div id="rot" role="status"></div></div>
  <div class="fila"><button class="pri" id="on">Escanear</button><a class="bt" href="#/revision/fin">Terminar revisión</a></div><div id="tar" aria-live="polite"></div>
  <form id="fi" class="uno"><label>¿No lee el código? Escribe el ISBN<input name="isbn" inputmode="numeric" autocomplete="off"></label><button>Buscar</button></form>
  <h2>Marcar a mano</h2><p class="sec">Toca la portada de los que tengas delante, por ejemplo los que no tienen código.</p>
  <div class="seg" role="group" aria-label="Mostrar"><button data-v="faltan"></button><button data-v="vistos"></button><button data-v="prestados"></button></div>
  <input id="q" type="search" autocomplete="off" aria-label="Buscar en la lista" placeholder="Título o autor"><div class="rejilla" id="ls"></div>`;
  const cuenta=()=>{const x=listaRev(enMarcha()||r),n=x.vistos.length,t=n+x.faltan.length;
    $('#pro').innerHTML=`<div class="avance"><p><b>${n}</b> de ${t} vistos</p><progress max="${t||1}" value="${n}" aria-label="Avance"></progress></div>`;
    vista.querySelectorAll('[data-v]').forEach(b=>{b.textContent={faltan:'Por ver',vistos:'Vistos',prestados:'Prestados'}[b.dataset.v]+' '+x[b.dataset.v].length;b.setAttribute('aria-pressed',String(ver===b.dataset.v))});return x};
  const lista=()=>{const x=cuenta(),k=norm(q),L=x[ver].filter(y=>!k||norm([y.l.titulo,y.l.autor,y.e.edicion].join(' ')).includes(k));
    $('#ls').innerHTML=L.map(({l,e})=>`<button class="carta marca" data-e="${esc(e.id)}" aria-label="${esc((ver==='vistos'?'Quitar de vistos: ':'Marcar como visto: ')+l.titulo+', '+l.autor)}">${portada(l,e)}<span class="pie">${esc([ver==='prestados'?'A '+e.prestado_a:'',varias(l)?e.edicion:'',e.coleccion==='otros'?'Otros':''].filter(Boolean).join(' · '))}</span></button>`).join('')||`<p class="nada">${k?'Nada con ese texto.':ver==='faltan'?'Los has visto todos.':'Ninguno.'}</p>`};
  refrescarRev=()=>{if(!enMarcha())return pintar();lista()};
  const marcar=(e,o={})=>{cambiaEj(e.id,{visto:new Date().toISOString(),...o});cambioLuego();
    const n=cuenta();if(ver==='vistos'||ver==='prestados')lista();else $('#ls').querySelector(`[data-e="${e.id}"]`)?.remove();return n};
  const rotulo2=(t,c='bien')=>{const b=$('#rot');if(!b)return;b.textContent=t;b.className=c;if($('#cam').hidden)aviso(t)};
  const cerrar=()=>{$('#tar').innerHTML='';ocupado=false};
  // Tarjeta con una pregunta; la cámara sigue abierta pero espera la respuesta
  const tarjeta=(h,A)=>{ocupado=true;$('#tar').innerHTML=`<div class="ej">${h}<div class="fila">${A.map(([t],i)=>`<button data-i="${i}" class="${i?'':'pri'}">${esc(t)}</button>`).join('')}</div></div>`;
    $('#tar').onclick=ev=>{const b=ev.target.closest('[data-i]');if(b&&A[b.dataset.i][1]()!==false)cerrar()};$('#tar').scrollIntoView({block:'nearest'})};
  const cab=(l,e,t)=>`<div class="ahora">${portada(l,e,'mini')}<div><strong>${esc(l.titulo)}</strong><div class="sec">${esc(l.autor)}</div></div></div><p>${t}</p>`;
  const visto=e=>(e.visto||'')>=r.inicio;
  function leido(i){
    const M=db.ejemplares.filter(e=>isbnValido(e.isbn)===i&&libro(e.libro_id)),C=M.filter(e=>e.situacion==='casa'),f=C.find(e=>!visto(e)&&!prestado(e)),T=e=>libro(e.libro_id).titulo;
    const p=C.find(e=>prestado(e)&&!visto(e));
    if(f&&!C.some(visto)){marcar(f);return rotulo2('✓ '+T(f))}
    if(f)return tarjeta(cab(libro(f.libro_id),f,'Ya has visto uno con este código y tienes otro igual sin ver. ¿Es el otro?'),[['Sí, es el otro',()=>{marcar(f);rotulo2('✓ '+T(f))}],['No, es el mismo',()=>{}]]);
    if(p)return tarjeta(cab(libro(p.libro_id),p,`Consta como prestado a ${esc(p.prestado_a)}.`),[['Me lo han devuelto',()=>{marcar(p,{prestado_a:'',fecha_prestamo:''});rotulo2('✓ '+T(p))}],['Dejarlo como está',()=>{}]]);
    if(C.length)return rotulo2('Ya visto: '+T(C[0]),'ya');
    const V=M.find(e=>e.situacion==='en_venta');
    if(V)return tarjeta(cab(libro(V.libro_id),V,'Lo tienes para vender.'),[['Dejarlo así',()=>{}],['Me lo quedo',()=>{recuperar(V);sumaRev('recuperados');marcar(V);rotulo2('✓ '+T(V))}]]);
    if(M.length){const e=M[0];return tarjeta(cab(libro(e.libro_id),e,`Consta como ${SITUACION[e.situacion].toLowerCase()}${e.fecha_salida?' ('+esc(fmt(e.fecha_salida))+')':''}, pero lo tienes delante.`),[['Recuperarlo',()=>{recuperar(e);sumaRev('recuperados');marcar(e);rotulo2('✓ '+T(e))}],['No es mío',()=>{}]])}
    desconocido(i);
  }
  async function desconocido(i){
    tarjeta(`<p>Buscando el ISBN ${esc(i)}…</p>`,[['Cancelar',()=>{}]]);const z=$('#tar').firstChild,d=await datosIsbn(i)||{titulo:'',autor:''};if(!z.isConnected)return;
    const p=parecido(d);
    // Ejemplares en casa sin ver que podrían ser este: primero los del mismo libro
    const X=listaRev(r).faltan;let suyos=p?X.filter(x=>x.l.id===p.id):[];
    const op=x=>`<button class="op2" data-es="${esc(x.e.id)}">${portada(x.l,x.e,'mini')}<span><strong>${esc(x.l.titulo)}</strong><span class="sec">${esc([x.l.autor,x.e.edicion,x.e.isbn?'ISBN '+x.e.isbn:'sin ISBN'].filter(Boolean).join(' · '))}</span></span></button>`;
    $('#tar').innerHTML=`<div class="ej"><strong>${d.titulo?esc(d.titulo):'Este ISBN no está en la app'}</strong><p class="sec">${esc([d.autor,d.editorial,'ISBN '+i].filter(Boolean).join(' · '))}</p>
     <p>${p?`Es otra edición de <strong>${esc(p.titulo)}</strong>, que ya está en la app.`:'No está en la app con este ISBN.'}</p>
     ${suyos.length?`<p class="sec">Si es la que tienes, tócala y corregiré sus datos:</p>${suyos.map(op).join('')}`:''}
     <label>¿Es uno de tu lista con otro ISBN?<input id="bl" type="search" autocomplete="off" placeholder="Busca por título o autor"></label><div id="bs"></div>
     <form id="fa"><h3>Añadirlo ${p?'como edición nueva':'como libro nuevo'}</h3>${p?'':`<label>Título<input name="titulo" value="${esc(d.titulo)}"></label><label>Autor<input name="autor" value="${esc(d.autor)}"></label><label>Lectura<select name="estado"><option value="pendiente">Pendiente</option><option value="leido">Leído</option></select></label>`}
     <label>Grupo<select name="coleccion">${opc({biblioteca:'Mi biblioteca',otros:'Otros en casa'},'biblioteca')}</select></label>${inFecha('fecha','','Fecha de llegada, si la sabes')}<div class="fila"><button class="pri">Añadir</button><button type="button" id="ig">Ignorar</button></div></form></div>`;
    $('#tar').onclick=ev=>{const b=ev.target.closest('[data-es]');if(!b)return;const e=db.ejemplares.find(x=>x.id===b.dataset.es);
      const o={isbn:i};for(const k of['editorial','paginas','anio'])if(d[k])o[k]=d[k];
      // la portada buscada con el ISBN anterior ya no sirve; la elegida a mano se conserva
      const k=clave(libro(e.libro_id),e);if(e.isbn&&typeof hallada[k]==='string'){delete hallada[k];recordar()}
      sumaRev('corregidos');marcar(e,o);rotulo2('✓ '+libro(e.libro_id).titulo);cerrar()};
    $('#bl').oninput=ev=>{const k=norm(ev.target.value);$('#bs').innerHTML=k.length<2?'':X.filter(x=>norm(x.l.titulo+' '+x.l.autor).includes(k)).slice(0,6).map(op).join('')||'<p class="sec">Nada en los que faltan por ver.</p>'};
    $('#ig').onclick=cerrar;
    $('#fa').onsubmit=ev=>{ev.preventDefault();const x=leerForm(ev.target),f=leerFecha(x.fecha);if(f===null)return aviso('La fecha no es válida');let l=p;
      if(!l){if(!x.titulo)return aviso('Falta el título');l={id:nuevoId('L'),titulo:x.titulo,autor:x.autor,serie:'',serie_num:'',estado:x.coleccion==='otros'&&x.estado==='pendiente'?'coleccion':x.estado,fecha_lectura:'',veces_leido:x.estado==='leido'?'1':'0',valoracion:'',etiquetas:'',portada:PORTADA.test(d.portada||'')?d.portada:'',notas:''};poner('libros',l)}
      else if(x.coleccion==='biblioteca'&&['coleccion','abandonado','no_empezado','no_terminado'].includes(l.estado)&&!mios(l).length)poner('libros',{...l,estado:'pendiente'});
      poner('ejemplares',{id:nuevoId('E'),libro_id:l.id,isbn:i,formato:'',edicion:'',editorial:d.editorial||'',paginas:d.paginas||'',anio:d.anio||'',coleccion:x.coleccion,situacion:'casa',fecha_entrada:f,precision_entrada:f?'exacta':'desconocida',origen_fecha:'app',via:'',procedencia:'',precio:'',fecha_salida:'',precision_salida:'',sin_terminar:'',notas:'',portada:'',prestado_a:'',fecha_prestamo:'',visto:new Date().toISOString()});
      sumaRev('nuevos');cambioLuego();cuenta();if(ver!=='faltan')lista();rotulo2('✓ Añadido: '+l.titulo);cerrar()};
  }
  $('#fi').onsubmit=e=>{e.preventDefault();const i=isbnValido(e.target.isbn.value);if(!i)return aviso('Ese ISBN no es válido');e.target.reset();document.activeElement.blur();leido(i)};
  $('#q').oninput=e=>{q=e.target.value;lista()};
  vista.onclick=ev=>{
    const v=ev.target.closest('[data-v]'),b=ev.target.closest('.marca');
    if(v){ver=v.dataset.v;return lista()}
    if(!b)return;const e=db.ejemplares.find(x=>x.id===b.dataset.e);if(!e)return;
    if(ver==='vistos'){cambiaEj(e.id,{visto:''});cambioLuego();lista();return aviso('Vuelve a «Por ver»')}
    if(ver==='prestados'){leidoPrestado(e);return}
    marcar(e);aviso('✓ '+libro(e.libro_id).titulo)};
  const leidoPrestado=e=>tarjeta(cab(libro(e.libro_id),e,`Consta como prestado a ${esc(e.prestado_a)}.`),[['Me lo han devuelto',()=>{marcar(e,{prestado_a:'',fecha_prestamo:''})}],['Dejarlo como está',()=>{}]]);
  $('#on').onclick=()=>{
    if(para){para();para=null;return}
    $('#cam').hidden=false;$('#on').textContent='Parar la cámara';$('#rot').className='';$('#rot').textContent='Centra el código de barras';
    let sin=0;para=camara($('#cam video'),i=>{
      // el mismo libro delante de la cámara solo cuenta una vez
      if(!i){if(++sin>8)ultimo='';return}
      sin=0;if(ocupado||i===ultimo)return;ultimo=i;leido(i)},()=>{para=null;if($('#cam')){$('#cam').hidden=true;$('#on').textContent='Escanear'}});
  };
  parar=()=>{para?.();para=null;refrescarRev=null};
  lista();
}
// Cámara abierta de continuo. Llama a leer con cada ISBN confirmado, o con '' si no hay ninguno a la vista
function camara(v,leer,alCerrar){
  let vivo=true,pista,luz;
  const cierra=()=>{if(!vivo)return;vivo=false;pista?.getTracks().forEach(t=>t.stop());luz?.release().catch(()=>{});document.removeEventListener('visibilitychange',oculta);alCerrar()};
  const oculta=()=>document.hidden&&cierra();document.addEventListener('visibilitychange',oculta);
  (async()=>{try{
    pista=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false});
    if(!vivo)return pista.getTracks().forEach(t=>t.stop());
    navigator.wakeLock?.request('screen').then(x=>vivo?luz=x:x.release()).catch(()=>{});
    v.srcObject=pista;await v.play();const c=document.createElement('canvas'),x=c.getContext('2d',{willReadFrequently:true});let antes='';
    while(vivo){
      if(v.videoWidth){const w=Math.round(v.videoWidth*.9),h=Math.round(v.videoHeight*.7),s=Math.min(1,1280/w);c.width=w*s;c.height=h*s;
        x.drawImage(v,(v.videoWidth-w)/2,(v.videoHeight-h)/2,w,h,0,0,c.width,c.height);const i=await leerImagen(x.getImageData(0,0,c.width,c.height));
        if(vivo){if(!i)leer('');else if(i===antes)leer(i);antes=i}}
      await new Promise(r=>setTimeout(r,120))}
  }catch(e){if(vivo)aviso(e.name==='NotAllowedError'?'Permite la cámara en los ajustes de Safari':'No puedo usar la cámara. Escribe el ISBN o marca a mano');cierra()}})();
  return cierra;
}
function inicioRev(){
  const x=listaRev(null),n=x.faltan.length,H=db.revisiones.filter(r=>r.fin&&r.notas!=='Descartada').sort((a,b)=>b.fin.localeCompare(a.fin));
  vista.innerHTML=`<h1>Revisión de biblioteca</h1><p>Comprueba que los ${n} libros que constan en casa siguen ahí. Los digitales no cuentan${x.prestados.length?`, y ${x.prestados.length===1?'el prestado va':`los ${x.prestados.length} prestados van`} aparte`:''}.</p><p class="sec">Escaneas o marcas los que veas, en las tandas que quieras. Nada cambia en los que falten hasta que tú lo decidas al terminar.</p>
  <div class="fila"><button class="pri" id="nr">Nueva revisión</button></div>${H.length?`<h2>Revisiones anteriores</h2>${H.map(r=>`<div class="ej"><strong>${esc(fmt(diaDe(r.inicio)))}${diaDe(r.fin)!==diaDe(r.inicio)?' a '+esc(fmt(diaDe(r.fin))):''}</strong><p>${esc(resumenRev(r))}</p>${r.notas?`<details><summary>Ver los que faltaban</summary><p class="sec">${esc(r.notas)}</p></details>`:''}</div>`).join('')}`:''}`;
  $('#nr').onclick=()=>{const z={};for(const k of['total','vistos','nuevos','recuperados','corregidos','perdidos','donados','prestados','sin_localizar'])z[k]='0';
    poner('revisiones',{id:nuevoId('R'),inicio:new Date().toISOString(),fin:'',...z,total:String(n),notas:''});pintar();cambio()};
}
function cierreRev(r){
  const x=listaRev(r),F=x.faltan;let D=cargar('decisiones',{});if(D.r!==r.id)D={r:r.id};
  const A={perdido:'Perdido',donado:'Donado',prestado:'Prestado',tengo:'Lo tengo'};
  vista.innerHTML=`<h1>Terminar la revisión</h1><p>Has visto <strong>${x.vistos.length}</strong> libros. ${F.length?`Faltan <strong>${F.length}</strong>. Di qué ha pasado con cada uno; los que dejes sin marcar seguirán en casa como «sin localizar».`:'No falta ninguno.'}</p>
  <p class="sec">Nada se guarda hasta que pulses el botón del final.</p>
  <form id="fr">${F.map(({l,e})=>`<fieldset class="ej" data-e="${esc(e.id)}"><legend class="oculto">${esc(l.titulo)}</legend><div class="ahora">${portada(l,e,'mini')}<div><strong>${esc(l.titulo)}</strong><div class="sec">${esc([l.autor,e.edicion].filter(Boolean).join(' · '))}</div></div></div>
    <div class="seg">${Object.entries(A).map(([k,t])=>`<button type="button" data-k="${k}">${t}</button>`).join('')}</div><div class="z"></div></fieldset>`).join('')}
  <div class="fila"><button class="pri" id="gr"></button><a class="bt" href="#/revision">Seguir escaneando</a></div></form><p><button class="enl" id="de">Descartar esta revisión</button></p>`;
  const n=()=>{const k=F.filter(y=>D[y.e.id]).length;$('#gr').textContent=F.length?`Terminar: ${k} ${k===1?'decidido':'decididos'}, ${F.length-k} sin localizar`:'Terminar revisión'};
  const pon=(fs,foco)=>{const id=fs.dataset.e,d=D[id],e=db.ejemplares.find(y=>y.id===id),l=libro(e.libro_id);fs.querySelectorAll('[data-k]').forEach(b=>b.setAttribute('aria-pressed',String(d?.k===b.dataset.k)));
    fs.querySelector('.z').innerHTML=!d||d.k==='tengo'?'':d.k==='prestado'?`<label>¿A quién?<input name="a" autocomplete="off" value="${esc(d.a||'')}"></label>${inFecha('f','','¿Desde cuándo?')}`:inFecha('f','',d.k==='donado'?'Fecha de donación, si la sabes':'Fecha, si la sabes')+(d.k==='donado'?`<label>¿Lo leíste?<select name="t">${opc({leido:'Sí, lo terminé',abandonado:'Lo dejé a medias',no_empezado:'No lo empecé'},d.t)}</select></label>`:'');
    const f=fs.querySelector('[name=f]');if(f)f.value=d.f||'';if(foco)fs.querySelector('[name=a]')?.focus();n()};
  vista.querySelectorAll('fieldset').forEach(fs=>pon(fs));n();
  $('#fr').onclick=ev=>{const b=ev.target.closest('[data-k]');if(!b)return;const fs=b.closest('fieldset'),id=fs.dataset.e,l=libro(db.ejemplares.find(y=>y.id===id).libro_id);
    if(D[id]?.k===b.dataset.k)delete D[id];else D[id]={k:b.dataset.k,t:esLeido(l)?'leido':l.estado==='abandonado'?'abandonado':'no_empezado',f:b.dataset.k==='perdido'?'':b.dataset.k==='prestado'?hoy().split('-').reverse().join('/'):''};
    guardar('decisiones',D);pon(fs,true)};
  $('#fr').oninput=ev=>{const fs=ev.target.closest('fieldset');if(fs&&D[fs.dataset.e]){D[fs.dataset.e][ev.target.name]=ev.target.value;guardar('decisiones',D)}};
  $('#fr').onsubmit=ev=>{ev.preventDefault();
    for(const y of F){const d=D[y.e.id];if(!d)continue;const mal=leerFecha(d.f||'')===null?'La fecha no es válida':d.k==='prestado'&&!(d.a||'').trim()?'Escribe a quién se lo prestaste':'';
      if(mal){aviso(mal);const c=vista.querySelector(`[data-e="${y.e.id}"] [name=${mal[0]==='L'?'f':'a'}]`);c.scrollIntoView({block:'center'});return c.focus({preventScroll:true})}}
    const c={perdido:[],donado:[],prestado:[],tengo:[],nada:[]};
    for(const{l,e}of F){const d=D[e.id],f=leerFecha(d?.f||'');c[d?.k||'nada'].push(l.titulo);if(!d)continue;
      if(d.k==='tengo')cambiaEj(e.id,{visto:new Date().toISOString()});else if(d.k==='prestado')cambiaEj(e.id,{prestado_a:d.a.trim(),fecha_prestamo:f});else sacar(e,d.k,f,d.k==='donado'?d.t:undefined)}
    const a=enMarcha()||r,v=x.vistos.length+c.tengo.length;
    poner('revisiones',{...a,fin:new Date().toISOString(),total:String(x.vistos.length+F.length),vistos:String(v),perdidos:String(c.perdido.length),donados:String(c.donado.length),prestados:String(c.prestado.length),sin_localizar:String(c.nada.length),
      notas:[['Perdidos',c.perdido],['Donados',c.donado],['Prestados',c.prestado],['Sin localizar',c.nada]].filter(([,t])=>t.length).map(([k,t])=>k+': '+t.join('; ')).join('. ')});
    guardar('decisiones',{});aviso('Revisión terminada');location.hash='#/revision';cambio()};
  $('#de').onclick=ev=>{const b=ev.target;if(!b.dataset.ok){b.dataset.ok=1;b.textContent='Pulsa otra vez para descartarla';return}
    poner('revisiones',{...r,fin:new Date().toISOString(),notas:'Descartada'});guardar('decisiones',{});location.hash='#/revision';cambio()};
}

/* ---------- Control de pendientes por años ---------- */
const MESES='Enero Febrero Marzo Abril Mayo Junio Julio Agosto Septiembre Octubre Noviembre Diciembre'.split(' ');
// Un libro entra al llegar sin leer (no cuenta otra edición de uno que ya está en casa) y sale al leerlo, donarlo o perderlo
function movimientos(){
  const M=[];
  for(const{l,e}of indice()){
    const B=e.filter(x=>x.coleccion==='biblioteca');if(!B.length||repetido(l)||l.estado==='coleccion')continue;
    const le=esLeido(l),fl=le?lecturas(l)[0]||fLeido(l):'',m=f=>f.slice(0,7),ent=x=>x.precision_entrada==='exacta'?x.fecha_entrada:'';
    const antes=(f,g)=>{const n=Math.min(f.length,g.length);return f.slice(0,n)<g.slice(0,n)};
    if(le&&!fl)continue;
    let dentro='';// fecha de entrada del ejemplar que lo mantiene pendiente
    const O=[...B].sort((a,b)=>ent(a).localeCompare(ent(b)));
    O.forEach((x,i)=>{
      const f=ent(x);if(fl&&f&&antes(fl,f))return;
      const otro=O.slice(0,i).some(y=>y.situacion==='casa'||(y.fecha_salida&&f&&!antes(y.fecha_salida,f)));
      if(!otro&&f)M.push({t:'adq',f:m(f),l});
      if(!otro)dentro=x;
    });
    if(!dentro)continue;
    const fuera=B.every(x=>x.situacion!=='casa'),s=B.map(x=>x.fecha_salida).sort().at(-1);
    if(fl&&!(fuera&&s&&antes(s,fl)))M.push({t:'lei',f:m(fl),l});
    else if(fuera&&s)M.push({t:'don',f:m(s),l});
  }
  return M;
}
const sinLeer=()=>indice().filter(esPend).length;
function control(){
  const Y=new Date().getFullYear(),M=movimientos(),R={},neto=y=>{const X=M.filter(x=>x.f.startsWith(y+''));return X.reduce((s,x)=>s+(x.t==='adq'?1:-1),0)};
  const man=Object.fromEntries((db.control||[]).filter(c=>/^\d+$/.test(c.inicio)).map(c=>[c.id.slice(1),+c.inicio]));
  const base=Object.keys(man).map(Number).filter(y=>y<=Y).sort().at(-1);
  // Sin ninguna cifra anotada, se parte de los que hay hoy sin leer
  let a=base??Y,v=base?man[base]:sinLeer()-neto(Y);const pon=(y,i,c)=>R[y]={y,ini:i,calc:c,fin:i+neto(y),M:M.filter(x=>x.f.startsWith(y+''))};
  pon(a,v,!base);
  // El año en curso, si no hay cifra anotada, parte de los pendientes que hay de verdad
  for(let y=a+1;y<=Y;y++)pon(y,man[y]??(y===Y?sinLeer()-neto(Y):R[y-1].fin),man[y]==null);
  const y0=Math.min(2020,...M.filter(x=>x.t==='adq').map(x=>+x.f.slice(0,4)));// año del primer libro con fecha de llegada
  for(let y=a-1;y>=y0;y--)pon(y,man[y]??R[y+1].ini-neto(y),man[y]==null);
  return R;
}
// Objetivo de pendientes en casa, y diferencia con el inicio del año a partir de la cual vas bien o mal
const OBJETIVO=20,MARGEN=5;
const signo=n=>n>0?'+'+n:n<0?'−'+-n:'0';
function meses(r){
  const Y=new Date().getFullYear(),u=r.y===Y?new Date().getMonth()+1:12;let t=r.ini;
  const F=[],sm=r.M.filter(x=>x.f.length<7);
  if(sm.length)F.push(['Sin mes',sm]);
  for(let m=1;m<=u;m++)F.push([MESES[m-1],r.M.filter(x=>x.f===r.y+'-'+String(m).padStart(2,'0'))]);
  return F.map(([k,X])=>{const c=q=>X.filter(x=>x.t===q),o={k,lei:c('lei'),don:c('don'),adq:c('adq')};t+=o.adq.length-o.lei.length-o.don.length;return{...o,tot:t}});
}
function linea(r,F){
  const P=[r.ini,...F.map(f=>f.tot)],a=Math.min(...P),b=Math.max(...P),W=340,H=120,n=F.some(f=>f.k==='Sin mes')?13:12,x=i=>14+i*(W-28)/n,y=v=>24+(b===a?.5:(b-v)/(b-a))*(H-48);
  const q=P.length-1;
  return`<svg class="linea" viewBox="0 0 ${W} ${H}" role="img" aria-label="Pendientes: de ${r.ini} a ${r.fin}"><line x1="14" x2="${W-14}" y1="${y(r.ini)}" y2="${y(r.ini)}" class="ref"/><polyline points="${P.map((v,i)=>x(i).toFixed(1)+','+y(v).toFixed(1)).join(' ')}"/>
  ${P.map((v,i)=>`<g><title>${i?F[i-1].k:'Inicio'}: ${v}</title><circle cx="${x(i)}" cy="${y(v)}" r="12" class="toca"/><circle cx="${x(i)}" cy="${y(v)}" r="${i===0||i===q?5:3}"/></g>`).join('')}
  <text x="${x(0)}" y="${y(P[0])-11}">${P[0]}</text>${q?`<text x="${x(q)}" y="${y(P[q])-11}" text-anchor="${q>n-1?'end':'middle'}">${P[q]}</text>`:''}</svg>`;
}
function resumenControl(){
  const Y=new Date().getFullYear(),r=control()[Y];if(!r||!db.libros.length)return'';
  const n=sinLeer(),d=n-r.ini,k=n<=OBJETIVO||d<=-MARGEN?'bien':d>=MARGEN?'mal':'regular';
  const c=q=>r.M.filter(x=>x.t===q).length,fl={bien:'M8 3v10M4 9l4 4 4-4',regular:'M4 6.300h8M4 9.700h8',mal:'M8 13V3M4 7l4-4 4 4'}[d<0?'bien':d>0?'mal':'regular'];
  return`<a class="va ${k}" href="#/control/${Y}"><span class="cab"><i><svg viewBox="0 0 16 16" aria-hidden="true"><path d="${fl}"/></svg></i><span><strong>Vas ${k}</strong><small>${d?`${Math.abs(d)} ${d<0?'menos':'más'} que al empezar ${Y} (${r.ini})`:`Igual que al empezar ${Y}: ${r.ini}`}</small></span></span>
  <span class="mov"><span><b>${signo(-c('lei'))}</b>leídos</span><span><b>${signo(-c('don'))}</b>han salido</span><span><b>${signo(c('adq'))}</b>han llegado</span></span></a>`;
}
function pantallaControl(y){
  const R=control(),Y=new Date().getFullYear(),r=R[y]||R[Y],F=meses(r),s=q=>r.M.filter(x=>x.t===q).length,cur=r.y===Y;
  vista.innerHTML=`<h1>Control de pendientes</h1><div class="chips" role="group" aria-label="Año">${Object.keys(R).sort((a,b)=>b-a).map(k=>`<a href="#/control/${k}" ${+k===r.y?'aria-current="true"':''}>${k}</a>`).join('')}</div>
  <div class="cifras"><div><b>${r.ini}</b> empecé con</div><div><b>${r.fin}</b> ${cur?'tengo ahora':'terminé con'}</div><div><b>${signo(r.fin-r.ini)}</b> diferencia</div></div>
  ${r.calc?`<p class="sec">El inicio está calculado con las fechas guardadas. ${r.y<2020?'Es aproximado, porque hay libros sin fecha de llegada o de donación.':'Si no coincide con tu libreta, cámbialo abajo.'}</p>`:''}${linea(r,F)}
  <table class="ctl"><thead><tr><th scope="col">Mes</th><th scope="col">Leídos</th><th scope="col">Donados</th><th scope="col">Adquiridos</th><th scope="col">Total</th></tr></thead><tbody>
  ${F.map((f,i)=>{const h=f.lei.length+f.don.length+f.adq.length;return`<tr><th scope="row">${h?`<button data-i="${i}" aria-expanded="false">${f.k}</button>`:f.k}</th><td>${f.lei.length||'–'}</td><td>${f.don.length||'–'}</td><td>${f.adq.length||'–'}</td><td><b>${f.tot}</b></td></tr>`}).join('')}
  </tbody><tfoot><tr><th scope="row">Año</th><td>${s('lei')}</td><td>${s('don')}</td><td>${s('adq')}</td><td><b>${r.fin}</b></td></tr></tfoot></table>
  <p class="sec">Toca un mes para ver sus libros. No cuentan las ediciones nuevas de libros que ya tienes. Los vendidos, los que están para vender y los perdidos sin leer se suman a los donados.</p>
  ${cur&&sinLeer()!==r.fin?`<p class="sec">En la app hay ${sinLeer()} libros en casa sin terminar, ${Math.abs(sinLeer()-r.fin)} ${sinLeer()>r.fin?'más':'menos'} que en este control.</p>`:''}
  <form id="ci"><label>Empecé ${r.y} con<input name="inicio" inputmode="numeric" value="${r.calc?'':r.ini}" placeholder="${r.ini} (calculado)"></label><div class="fila"><button class="pri">Guardar</button></div></form>`;
  $('#ci').onsubmit=e=>{e.preventDefault();const v=e.target.inicio.value.trim();if(v&&!/^\d{1,5}$/.test(v))return aviso('Escribe solo un número');poner('control',{id:'A'+r.y,inicio:v});aviso('Guardado');pintar();cambio()};
  $('.ctl').onclick=e=>{const b=e.target.closest('[data-i]');if(!b)return;const tr=b.closest('tr'),ab=b.getAttribute('aria-expanded')==='true';b.setAttribute('aria-expanded',String(!ab));if(ab)return tr.nextElementSibling.remove();
    const f=F[b.dataset.i];tr.insertAdjacentHTML('afterend',`<tr class="det"><td colspan="5">${[['Leídos','lei'],['Donados','don'],['Adquiridos','adq']].filter(([,q])=>f[q].length).map(([t,q])=>`<p class="sec">${t}</p><div class="rejilla">${f[q].map(x=>carta(x.l)).join('')}</div>`).join('')}</td></tr>`)};
}

/* ---------- Estadísticas ---------- */
const euros=n=>n.toLocaleString('es-ES',{style:'currency',currency:'EUR'});
function barras(F,fmtN=String,href,cl=''){
  const m=Math.max(...F.map(x=>x[1]),1);
  return`<ul class="barras ${cl}">${F.map(([k,n,id])=>{const c=`<span class="k">${esc(k)}</span><span class="v">${n?`<i style="width:${n/m*100}%"></i>`:''}</span><span class="nn">${fmtN(n)}</span>`;return`<li>${href?`<a href="${esc(href(id??k))}">${c}</a>`:`<div>${c}</div>`}</li>`}).join('')}</ul>`;
}
// Doce columnas, una por mes. Encima de cada una, su valor
function columnas(V,fmtN=String,futuro=12){
  const m=Math.max(...V,1);
  return`<ul class="cols">${V.map((n,i)=>`<li title="${MESES[i]}: ${esc(fmtN(n))}" class="${i>=futuro?'fut':''}"><span class="nn">${n?esc(fmtN(n)):''}</span><i style="height:${Math.round(n/m*108)}px"></i><span class="k" aria-label="${MESES[i]}">${MESES[i][0]}</span></li>`).join('')}</ul>`;
}
const contar=(X,f,s=()=>1)=>{const o={};for(const x of X){const k=f(x);if(k)o[k]=(o[k]||0)+s(x)}return o};
const porAnio=o=>Object.entries(o).sort((a,b)=>b[0].localeCompare(a[0])),porTotal=o=>Object.entries(o).sort((a,b)=>b[1]-a[1]);
const gr=(h,c,cl='')=>`<section class="gr ${cl}"><h2>${h}</h2>${c}</section>`;
const cuantos=(n,uno,mas)=>n+' '+(n===1?uno:mas);
const barrasNota=X=>{const V=X.filter(nota),o=contar(V,l=>Math.max(1,Math.floor(nota(l))));return V.length?`<p>Media de ${num(Math.round(V.reduce((s,l)=>s+nota(l),0)/V.length*100)/100)} en ${cuantos(V.length,'libro con nota','libros con nota')}.</p>${barras([5,4,3,2,1].map(n=>['★ '+n,o[n]||0]))}`:''};
const paginas=l=>+(principal(l)?.paginas||ejs(l.id).find(e=>+e.paginas)?.paginas)||0;
const miles=n=>n.toLocaleString('es-ES',{useGrouping:'always'});
// Lo que pasó en un año. Aquí cuenta todo lo anotado: relecturas y «Otros en casa» incluidos
function delAnio(y){
  const en=f=>(f||'').startsWith(y),E=db.ejemplares.filter(e=>libro(e.libro_id));
  const L=db.libros.flatMap(l=>lecturas(l).filter(en).map(f=>({l,f}))).sort((a,b)=>a.f.localeCompare(b.f));
  const A=E.filter(e=>e.precision_entrada==='exacta'&&en(e.fecha_entrada)),D=E.filter(e=>e.situacion==='donado'&&en(e.fecha_salida)),V=E.filter(e=>e.situacion==='vendido'&&en(e.fecha_salida));
  return{L,A,D,V,pag:L.reduce((s,x)=>s+paginas(x.l),0),gas:A.reduce((s,e)=>s+(+e.precio||0),0)};
}
const aniosDatos=()=>{const S=new Set([...db.libros.flatMap(lecturas),...db.ejemplares.filter(e=>e.precision_entrada==='exacta').map(e=>e.fecha_entrada),...db.ejemplares.filter(e=>['donado','vendido'].includes(e.situacion)).map(e=>e.fecha_salida)].map(f=>(f||'').slice(0,4)).filter(Boolean));S.add(hoy().slice(0,4));return[...S].sort().reverse()};
function datos(y){
  const Y=aniosDatos();if(!Y.includes(y))y='';const i=Y.indexOf(y);
  const fl=(k,s,t)=>k?`<a class="bt" href="#/datos/${k}" aria-label="${t}: ${k}">${s}</a>`:`<span class="bt no" aria-hidden="true">${s}</span>`;
  vista.innerHTML=`<div class="ancho"><h1>Estadísticas</h1>${vacio()}
  ${db.libros.length?`<div class="periodo"><div class="seg" role="group" aria-label="Periodo"><button id="glo" aria-pressed="${!y}">Global</button><button id="anu" aria-pressed="${!!y}">Por año</button></div>
  ${y?`<div class="elige">${fl(Y[i+1],'‹','Año anterior')}<select id="ya" aria-label="Año">${Y.map(k=>`<option ${k===y?'selected':''}>${k}</option>`).join('')}</select>${fl(Y[i-1],'›','Año siguiente')}</div>`:''}</div>`:''}</div>${y?datosAnio(y,Y[i+1]):datosGlobal()}`;
  if($('#his')){const z=$('#his');let w=z.clientWidth;pintarHistorico(z);const o=new ResizeObserver(()=>{if(z.clientWidth!==w){w=z.clientWidth;pintarHistorico(z)}});o.observe(z);parar=()=>o.disconnect()}
  const ir=k=>{location.replace('#/datos'+(k?'/'+k:''))};
  if(!db.libros.length)return;
  $('#glo').onclick=()=>ir('');$('#anu').onclick=()=>y||ir(cargar('anioDatos',Y[0]));
  if(y){guardar('anioDatos',y);$('#ya').onchange=e=>ir(e.target.value)}
}
const casilla=(n,t,sub,h)=>`<${h?`a href="${h}"`:'div'}><b>${n}</b> ${t}${sub?`<small>${sub}</small>`:''}</${h?'a':'div'}>`;
function datosAnio(y,ant){
  const{L,A,D,V,pag,gas}=delAnio(y),p=ant&&delAnio(ant),hoyY=hoy().slice(0,4)===y,fut=hoyY?+hoy().slice(5,7):12;
  const mes=(X,f,s=()=>1)=>{const V=Array(12).fill(0);for(const x of X){const m=+f(x).slice(5,7);if(m)V[m-1]+=s(x)}return V};
  const porMes=(t,X,f,h)=>{const n=X.filter(x=>f(x).length<7).length;if(!X.length)return'';return gr(t,X.length>n?columnas(mes(X,f),String,fut)+(n?`<p class="sec">${n} más sin mes anotado.</p>`:''):`<p class="sec">${n===1?'Es 1, sin mes anotado':`Son ${n}, sin mes anotado`}.</p>`)};
  const R=control()[y],antes=k=>p&&(p.L.length||p.A.length)?`${k} en ${ant}`:'';
  const unicos=[...new Map(L.map(x=>[x.l.id,x.l])).values()],sinPag=unicos.filter(l=>!paginas(l)).length,conPag=L.filter(x=>paginas(x.l)).sort((a,b)=>paginas(b.l)-paginas(a.l));
  const mejor=unicos.filter(l=>nota(l)>=4).sort((a,b)=>nota(b)-nota(a)).slice(0,15);
  const lleg=contar(unicos,l=>{const X=ejs(l.id).filter(e=>e.precision_entrada==='exacta').map(e=>e.fecha_entrada.slice(0,4)).sort()[0];return!X?'Sin fecha':X>y?'Más tarde':X});
  const fin=contar(A,e=>{const l=libro(e.libro_id);return esLeido(l)?'Ya leídos':e.situacion!=='casa'?'Se fueron':e.coleccion==='otros'?'Otros en casa':'Por leer'});
  const aut=porTotal(contar(unicos,l=>l.autor)).filter(x=>x[1]>1).slice(0,8),via=porTotal(contar(A,e=>e.via)),tie=porTotal(contar(A,e=>e.procedencia)).slice(0,8);
  const conPre=A.filter(e=>+e.precio),sin=D.filter(e=>e.sin_terminar==='si').length,car=x=>carta(x.l,principal(x.l),[x.f.length>4&&MESES[x.f.slice(5,7)-1],nota(x.l)&&'★ '+num(nota(x.l))].filter(Boolean).join(' · '));
  if(!L.length&&!A.length&&!D.length&&!V.length)return`<p class="ancho">Todavía no hay nada anotado en ${y}.</p>`;
  return`<div class="cifras cuatro ancho">${casilla(L.length,L.length===1?'leído':'leídos',antes(p?.L.length),L.length&&`#/libros/todos/leido-${y}`)}${casilla(A.length,A.length===1?'ha llegado':'han llegado',antes(p?.A.length),A.length&&`#/libros/todos/adq-${y}`)}${casilla(D.length,D.length===1?'donado':'donados',antes(p?.D.length),D.length&&`#/libros/todos/don-${y}`)}${casilla(miles(pag),'páginas leídas',antes(p&&miles(p.pag)))}</div>
  ${L.length?`<section class="ancho"><div class="cabeza"><h2>Lo que leíste</h2><a href="#/libros/todos/leido-${y}">Ver todos</a></div><div class="balda">${[...L].reverse().slice(0,30).map(car).join('')}</div></section>`:''}
  ${R?gr('Pendientes durante el año',`<p>De ${R.ini} a ${R.fin}. <a href="#/control/${y}">Ver por meses</a></p>${linea(R,meses(R))}`):''}
  ${porMes('Leídos cada mes',L,x=>x.f)}${porMes('Llegados cada mes',A,e=>e.fecha_entrada)}${porMes('Donados cada mes',D,e=>e.fecha_salida)}
  ${unicos.some(nota)?gr('Tus notas',barrasNota(unicos)):''}
  ${L.length?gr('De cuándo eran los libros leídos',`<p class="sec">Año en que llegaron a casa.</p>${barras(porAnio(lleg).sort((a,b)=>/^S/.test(a[0])-/^S/.test(b[0])).map(([k,n])=>[k===y?'Ese año':k,n]))}`):''}
  ${A.length?gr('Qué ha sido de los que llegaron',barras(porTotal(fin))):''}
  ${via.length?gr('Cómo llegaron',barras(via.map(([k,n])=>[VIAS[k]||k,n]))):''}
  ${gas?gr('Gastado',`<p>${euros(gas)} en ${cuantos(conPre.length,'libro','libros')} con precio, ${euros(gas/conPre.length)} de media.</p>${conPre.some(e=>e.fecha_entrada.length>4)?columnas(mes(conPre,e=>e.fecha_entrada,e=>+e.precio),n=>Math.round(n)+'€',fut):''}`):''}
  ${tie.length?gr('Tiendas y personas',barras(tie,String,null,'anchas')):''}
  ${aut.length?gr('Autores que repetiste',barras(aut,String,null,'anchas')):''}
  ${conPag.length?gr('Páginas',`<p>${Math.round(pag/conPag.length)} de media por libro.${sinPag?` No constan las de ${cuantos(sinPag,'libro','libros')}.`:''}</p><p>El más largo: <a href="#/libro/${esc(conPag[0].l.id)}">${esc(conPag[0].l.titulo)}</a>, ${paginas(conPag[0].l)}.${conPag.length>1?`<br>El más corto: <a href="#/libro/${esc(conPag.at(-1).l.id)}">${esc(conPag.at(-1).l.titulo)}</a>, ${paginas(conPag.at(-1).l)}.`:''}</p>`):''}
  ${D.length?`<section class="ancho"><div class="cabeza"><h2>Lo que donaste</h2><a href="#/libros/todos/don-${y}">Ver todos</a></div><p>${sin?`${sin} de ${D.length} se ${sin===1?'fue':'fueron'} sin que ${sin===1?'lo':'los'} terminaras.`:'Habías terminado todo lo que donaste.'}</p><div class="balda">${[...D].sort((a,b)=>b.fecha_salida.localeCompare(a.fecha_salida)).map(e=>carta(libro(e.libro_id),e,[e.fecha_salida.length>4&&MESES[e.fecha_salida.slice(5,7)-1],e.sin_terminar==='si'?'sin terminar':esLeido(libro(e.libro_id))&&'leído'].filter(Boolean).join(' · '))).join('')}</div></section>`:''}
  ${V.length?`<section class="ancho"><div class="cabeza"><h2>Lo que vendiste</h2><a href="#/libros/todos/ven-${y}">Ver todos</a></div>${resumenVenta(V)}<div class="balda">${[...V].sort((a,b)=>b.fecha_salida.localeCompare(a.fecha_salida)).map(e=>carta(libro(e.libro_id),e,[e.fecha_salida.length>4&&MESES[e.fecha_salida.slice(5,7)-1],+e.precio_venta&&euros(+e.precio_venta)].filter(Boolean).join(' · '))).join('')}</div></section>`:''}
  ${mejor.length?`<section class="ancho"><h2>Los que más te gustaron</h2><div class="balda">${mejor.map(l=>carta(l,principal(l),'★ '+num(nota(l)))).join('')}</div></section>`:''}
  <p class="sec ancho">Cuenta todo lo anotado con fecha de ${y}, también relecturas y «Otros en casa». Por eso puede no coincidir con el control de pendientes.</p>`;
}
// Llegados y leídos de cada año, uno junto a otro
function comparar(A,L){
  const Y=[...new Set([...Object.keys(A),...Object.keys(L)])].sort().reverse(),m=Math.max(...Y.map(y=>Math.max(A[y]||0,L[y]||0)),1),mas=Y.filter(y=>(L[y]||0)>(A[y]||0)).length;
  const b=(n,c)=>`<span class="b ${c}"><i style="width:calc((100% - 34px)*${(n/m).toFixed(4)})"></i><b>${n}</b></span>`;
  return`<p>En ${mas} de ${cuantos(Y.length,'año','años')} leíste más libros de los que adquiriste.</p><p class="sec">Las relecturas cuentan en su año. Toca un año para verlo en detalle.</p><p class="ley"><span class="a">Adquiridos</span><span class="l">Leídos</span></p>
  <ul class="comp">${Y.map(y=>`<li><a href="#/datos/${y}" aria-label="${y}: ${A[y]||0} adquiridos, ${L[y]||0} leídos"><span class="k">${y}</span><span class="v">${b(A[y]||0,'a')}${b(L[y]||0,'l')}</span></a></li>`).join('')}</ul>`;
}
// Pendientes al cerrar cada año, con lo que los hizo subir o bajar
const SERIES=[['pe','Pendientes'],['adq','Adquiridos'],['lei','Leídos'],['don','Donados']];
const historico=()=>Object.values(control()).sort((a,b)=>a.y-b.y).map(r=>({y:r.y,ini:r.ini,pe:r.fin,...Object.fromEntries(['adq','lei','don'].map(k=>[k,r.M.filter(x=>x.t===k).length]))}));
function pintarHistorico(z){
  const H=historico(),W=Math.max(280,Math.round(z.clientWidth)),A=W<600?270:340,n=H.length,iz=34,de=16,ar=14,ab=26,m=Math.max(...H.flatMap(h=>SERIES.map(([k])=>h[k])),10),ps=[5,10,20,25,50,100,200].find(s=>m/s<=5)||500,to=Math.ceil(m/ps)*ps;
  const x=i=>n>1?iz+12+i*(W-iz-de-24)/(n-1):W/2,y=v=>ar+(1-v/to)*(A-ar-ab),paso=n>1?x(1)-x(0):W,fijo=H.findIndex(h=>h.y===2019);let sel=n-1;// hasta 2019 los pendientes son aproximados
  const ver=()=>{const h=H[sel];z.innerHTML=`<p class="ley4" role="status"><strong>${h.y}</strong>${SERIES.map(([k,t])=>`<span class="${k}">${t} <b>${h[k]}</b></span>`).join('')}</p>
  <svg viewBox="0 0 ${W} ${A}" role="img" aria-label="Pendientes, adquiridos, leídos y donados de ${H[0].y} a ${H.at(-1).y}. Las cifras están en la tabla de abajo.">
  ${Array.from({length:to/ps+1},(_,i)=>i*ps).map(v=>`<line class="ref" x1="${iz}" x2="${W-de}" y1="${y(v)}" y2="${y(v)}"/><text x="${iz-8}" y="${y(v)+4}" text-anchor="end">${v}</text>`).join('')}
  <line class="cur" x1="${x(sel)}" x2="${x(sel)}" y1="${ar}" y2="${A-ab}"/>
  ${H.map((h,i)=>`<text x="${x(i)}" y="${A-6}" text-anchor="middle" class="${i===sel?'on':''}">${paso<36?"’"+String(h.y).slice(2):h.y}</text>`).join('')}
  ${[...SERIES].reverse().map(([k])=>`<g class="${k}">${(k==='pe'&&fijo>0?[[0,fijo+1,'apr'],[fijo,n,'']]:[[0,n,'']]).map(([a,b,c])=>`<polyline class="${c}" points="${H.slice(a,b).map((h,i)=>x(a+i).toFixed(1)+','+y(h[k]).toFixed(1)).join(' ')}"/>`).join('')}${H.map((h,i)=>`<circle cx="${x(i)}" cy="${y(h[k])}" r="${i===sel?5:3.5}"/>`).join('')}</g>`).join('')}
  ${H.map((h,i)=>`<rect data-i="${i}" x="${x(i)-paso/2}" y="0" width="${paso}" height="${A}"/>`).join('')}</svg>`};
  ver();z.onclick=z.onpointermove=e=>{const i=e.target.dataset?.i;if(i!=null&&+i!==sel){sel=+i;ver()}};
}
const tablaHistorico=()=>{const H=historico();return`<details><summary>Ver las cifras</summary><table class="ctl"><thead><tr><th scope="col">Año</th>${['Adquiridos','Leídos','Donados','Pendientes'].map(t=>`<th scope="col">${t}</th>`).join('')}</tr></thead><tbody>${[...H].reverse().map(h=>`<tr><th scope="row"><a href="#/control/${h.y}">${h.y}</a></th><td>${h.adq}</td><td>${h.lei}</td><td>${h.don}</td><td><b>${h.pe}</b></td></tr>`).join('')}</tbody></table></details>`};
const resumenVenta=V=>{const C=V.filter(e=>+e.precio_venta),t=C.reduce((s,e)=>s+ +e.precio_venta,0);return`<p>${cuantos(V.length,'libro vendido','libros vendidos')}${C.length?` por ${euros(t)}`:''}.${V.length>C.length?` ${C.length?`Falta${V.length-C.length>1?'n':''} ${V.length-C.length} sin precio anotado.`:'Sin precio anotado.'}`:''}</p>`};
function datosGlobal(){
  const E=db.ejemplares,l=new Map(db.libros.map(x=>[x.id,x]));if(!db.libros.length)return'';
  const adq=E.filter(e=>e.precision_entrada==='exacta'),ga=E.filter(e=>+e.precio),st=E.filter(e=>e.situacion==='donado'&&e.sin_terminar==='si'),vd=E.filter(e=>e.situacion==='vendido'),don=E.filter(e=>e.situacion==='donado'),le=db.libros.filter(propio);
  const via=contar(E,e=>e.via),es=contar(st,e=>({abandonado:'A medias',no_empezado:'Sin empezar'}[l.get(e.libro_id)?.estado]||'No consta'));
  const pr=contar(E,e=>e.procedencia),tot=ga.reduce((s,e)=>s+ +e.precio,0),pag=le.reduce((s,x)=>s+paginas(x),0);
  const pct=(n,d)=>Math.round(n/(d||1)*100)+' %',obras=db.libros.filter(x=>propio(x)||!x.reune).length;
  const aut=porTotal(contar(le,x=>x.autor)).slice(0,10),xA=contar(adq,e=>e.fecha_entrada.slice(0,4)),xL=contar(db.libros.flatMap(x=>[...new Set(lecturas(x).map(f=>f.slice(0,4)))]),y=>y);
  return`<div class="cifras cuatro ancho">${casilla(le.length,'leídos',`${pct(le.length,obras)} de ${cuantos(obras,'libro','libros')}`)}${casilla(E.length,'ejemplares en total','contando cada edición')}${casilla(don.length,'donados',`${pct(don.length,E.length)} de los ejemplares`)}${casilla(miles(pag),'páginas leídas')}</div>
  ${(H=>gr('Tus pendientes a lo largo de los años',`<p>${(m=>`Tu máximo fue de ${m.pe}, al cerrar ${m.y}. Ahora tienes ${H.at(-1).pe}.`)(H.reduce((a,h)=>h.pe>a.pe?h:a))}${sinLeer()!==H.at(-1).pe?` En Inicio salen ${sinLeer()} porque el control parte de una cifra anotada a mano.`:''}</p><p class="sec">Pendientes al cerrar cada año, y lo que entró y salió de ellos. Toca un año para ver sus cifras.${H[0].y<2019?' Hasta 2019, los pendientes son aproximados (línea discontinua): hay libros sin fecha de llegada o de donación.':''}</p><div id="his"></div>${tablaHistorico()}<p class="sec">Solo cuentan los libros que pasaron por tus pendientes; por eso los leídos pueden ser menos que en otros gráficos. Los vendidos, los que están para vender y los perdidos sin leer van con los donados.</p>`,'ancho'))(historico())}
  <section class="gr"><div class="cabeza"><h2>Control de pendientes</h2><a href="#/control">Ver por meses</a></div>${resumenControl()}</section>
  ${(P=>{if(!P.length)return'';const t=P.reduce((s,x)=>s+x[1],0),m=P.filter(x=>/^\d/.test(x[0])).reduce((a,x)=>x[1]>(a?.[1]||0)?x:a,null);
    return gr('De qué año son tus pendientes',`<p>${cuantos(t,'pendiente','pendientes')} en casa${m?`. El año del que más te quedan es ${m[0]}, con ${m[1]}`:''}.</p><p class="sec">Por el año en que llegaron. Toca un año para ver sus libros.${(n=>n?` De ${n} solo se sabe que llegaron ese año o antes.`:'')(antiguos(true).filter(x=>x.e.precision_entrada==='antes_de').length)}</p>${barras(P,String,y=>'#/libros/pendientes/pen-'+y)}`)})(pendientesPorAnio())}
  ${gr('Adquiridos y leídos cada año',comparar(xA,xL))}
  ${le.some(nota)?gr('Tus notas',barrasNota(le)):''}
  ${gr('Cómo llegaron',barras(porTotal(via).map(([k,n])=>[VIAS[k]||k,n,k]),String,k=>'#/libros/todos/via-'+k))}
  ${gr('Donados sin terminar',`<p>${st.length} de ${don.length} donados se fueron sin que los terminaras.</p>${barras(porAnio(contar(st,e=>e.fecha_salida.slice(0,4)||'Sin fecha')),String,y=>'#/libros/todos/sin-'+y)}${barras(porTotal(es))}`)}
  ${vd.length?gr('Vendidos',resumenVenta(vd)+barras(porAnio(contar(vd,e=>e.fecha_salida.slice(0,4)||'Sin fecha',e=>+e.precio_venta||0)).filter(x=>x[1]),n=>euros(n))):''}
  ${gr('Gastado cada año',`<p>${euros(tot)} en ${ga.length} libros con precio anotado.</p>${barras(porAnio(contar(ga,e=>e.fecha_entrada.slice(0,4)||'Sin fecha',e=>+e.precio)),n=>euros(n))}`)}
  ${aut.length?gr('Autores más leídos',barras(aut,String,null,'anchas')):''}
  ${Object.keys(pr).length?gr('Tiendas y personas',barras(porTotal(pr).slice(0,12),String,null,'anchas')):''}`;
}

/* ---------- Añadir: escáner, búsqueda por ISBN y formulario ---------- */
function isbnValido(t){
  let s=String(t).replace(/[^\dXx]/g,'').toUpperCase();
  if(/^\d{9}[\dX]$/.test(s)){if([...s].reduce((a,c,i)=>a+(10-i)*(c==='X'?10:+c),0)%11)return'';s='978'+s.slice(0,9);return s+(10-[...s].reduce((a,c,i)=>a+c*(i%2?3:1),0)%10)%10}
  return/^97[89]\d{10}$/.test(s)&&[...s].reduce((a,c,i)=>a+c*(i%2?3:1),0)%10===0?s:'';
}
let zx;
function lector(){return zx??=(async()=>{await ZXingWASM.prepareZXingModule({overrides:{locateFile:f=>f.endsWith('.wasm')?new URL('vendor/zxing_reader.wasm',document.baseURI).href:f},fireImmediately:true});return img=>ZXingWASM.readBarcodes(img,{formats:['EAN13'],tryHarder:true,maxNumberOfSymbols:3})})().catch(e=>{zx=null;throw e})}
async function leerImagen(img){for(const r of await(await lector())(img)){const i=isbnValido(r.text);if(i)return i}return''}
function anadir(paraId){
  const para=paraId&&libro(paraId);
  vista.innerHTML=`<h1>${para?'Otra edición':'Añadir libro'}</h1>${para?`<p>De <strong>${esc(para.titulo)}</strong></p>`:''}
  <div id="esc"><div class="fila"><button class="pri" id="on">Escanear código de barras</button><button id="foto">Usar una foto</button><input id="arch" type="file" accept="image/*" hidden></div>
  <form id="fi"><label>O escribe el ISBN<input name="isbn" inputmode="numeric" autocomplete="off"></label><div class="fila"><button>Buscar</button><button type="button" id="man">Rellenar a mano</button></div></form></div><div id="res"></div>`;
  let vivo=true,pista;
  const corta=()=>{vivo=false;pista?.getTracks().forEach(t=>t.stop())};parar=corta;
  const hallado=i=>{corta();$('#esc').hidden=true;resolver(i,para)};
  $('#man').onclick=()=>{corta();$('#esc').hidden=true;formulario({isbn:''},para)};
  $('#fi').onsubmit=e=>{e.preventDefault();const i=isbnValido(e.target.isbn.value);i?hallado(i):aviso('Ese ISBN no es válido')};
  $('#foto').onclick=()=>$('#arch').click();
  $('#arch').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const i=await leerImagen(f);i?hallado(i):aviso('No encuentro un ISBN en la foto')}catch{aviso('No he podido leer la foto')}};
  $('#on').onclick=async()=>{
    try{
      pista=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false});
      if(!vivo)return corta();
      $('#on').parentElement.insertAdjacentHTML('beforebegin','<div id="cam"><video playsinline muted autoplay></video></div><p class="sec">Centra el código de barras de la contraportada.</p>');$('#on').hidden=true;
      const v=$('#cam video');v.srcObject=pista;await v.play();
      const c=document.createElement('canvas'),x=c.getContext('2d',{willReadFrequently:true});let antes='';
      while(vivo){
        if(v.videoWidth){
          const w=Math.round(v.videoWidth*.9),h=Math.round(v.videoHeight*.7),s=Math.min(1,1280/w);c.width=w*s;c.height=h*s;
          x.drawImage(v,(v.videoWidth-w)/2,(v.videoHeight-h)/2,w,h,0,0,c.width,c.height);
          const i=await leerImagen(x.getImageData(0,0,c.width,c.height));
          if(i&&i===antes&&vivo)return hallado(i);antes=i||antes; // dos lecturas iguales evitan errores
        }
        await new Promise(r=>setTimeout(r,120));
      }
    }catch(e){if(!vivo)return;pista?.getTracks().forEach(t=>t.stop());aviso(e.name==='NotAllowedError'?'Permite la cámara en los ajustes de Safari':'No puedo usar la cámara. Prueba con una foto o escribe el ISBN')}
  };
}
async function resolver(isbn,para){
  const ya=db.ejemplares.filter(e=>e.isbn===isbn),R=$('#res');
  if(ya.length&&!para){
    const l=libro(ya[0].libro_id);
    R.innerHTML=`<h2>Ya está en tu histórico</h2><ul class="lista">${ya.map(e=>li(libro(e.libro_id)||{id:'',titulo:'?'},SITUACION[e.situacion])).join('')}</ul><div class="fila"><button class="pri" id="otro">Añadir otro ejemplar</button><a class="bt" href="#/inicio">Terminar</a></div>`;
    $('#otro').onclick=()=>buscarYForm(isbn,l);return;
  }
  buscarYForm(isbn,para);
}
async function buscarYForm(isbn,para){
  const R=$('#res');R.innerHTML='<p>Buscando los datos del libro…</p>';
  const d=await datosIsbn(isbn);if(!R.isConnected)return;
  formulario({isbn,...d},para,d?'':'No he encontrado este ISBN en los catálogos. Rellena los datos a mano.');
}
async function pide(u){const c=new AbortController(),t=setTimeout(()=>c.abort(),8000);try{const r=await fetch(u,{signal:c.signal});return r.ok?await r.json():null}catch{return null}finally{clearTimeout(t)}}
async function datosIsbn(i){
  const[g,o]=await Promise.all([pide('https://www.googleapis.com/books/v1/volumes?country=ES&q=isbn:'+i),pide('https://openlibrary.org/api/books?format=json&jscmd=data&bibkeys=ISBN:'+i)]);
  const v=g?.items?.find(x=>x.volumeInfo.industryIdentifiers?.some(y=>isbnValido(y.identifier)===i))?.volumeInfo,b=o?.['ISBN:'+i];
  if(!v&&!b)return null;
  return{titulo:v?.title||b?.title||'',autor:(v?.authors||b?.authors?.map(a=>a.name)||[]).join(', '),editorial:v?.publisher||b?.publishers?.[0]?.name||'',paginas:String(v?.pageCount||b?.number_of_pages||''),anio:(String(v?.publishedDate||b?.publish_date||'').match(/\d{4}/)||[''])[0],portada:(v?.imageLinks?.thumbnail||b?.cover?.medium||'').replace(/^http:/,'https:')};
}
function parecido(d){
  const t=norm(d.titulo),a=norm(d.autor).split(' ').filter(x=>x.length>2);if(!t)return null;
  return db.libros.find(l=>{const u=norm(l.titulo);return(u===t||(Math.min(u.length,t.length)>5&&(u.startsWith(t)||t.startsWith(u))))&&(!a.length||norm(l.autor).split(' ').some(x=>a.includes(x)))});
}
function formulario(d,para,msg=''){
  const R=$('#res'),p=para||parecido(d);
  R.innerHTML=`${msg?`<p class="av">${msg}</p>`:''}<form id="fn"><label>¿Es otra edición de un libro que ya tienes?<input name="obra" list="obras" autocomplete="off" placeholder="Déjalo vacío si es nuevo" value="${p?esc(rotulo(p)):''}"></label><datalist id="obras">${db.libros.map(l=>`<option value="${esc(rotulo(l))}">`).join('')}</datalist>
  ${p&&!para?'<p class="sec">Se parece a uno de los tuyos. Bórralo si es un libro distinto.</p>':''}
  ${d.portada||d.isbn?`<div class="prev">${portada({id:'nuevo',titulo:d.titulo||'',autor:d.autor||'',portada:d.portada||''},[{isbn:d.isbn,situacion:'casa'}],'gran')}</div>`:''}
  <div id="nv"><label>Título<input name="titulo" value="${esc(d.titulo)}"></label><label>Autor<input name="autor" value="${esc(d.autor)}"></label><label>Estado<select name="estado">${opc(ESTADOS,'pendiente')}</select></label></div>
  ${camposEj({isbn:'',formato:'',editorial:'',paginas:'',via:'',coleccion:'biblioteca',notas:'',precio:'',procedencia:'',edicion:'',...d,fecha_entrada:hoy(),precision_entrada:'exacta'})}
  <div class="fila"><button class="pri">Añadir a la biblioteca</button></div></form>`;
  const f=$('#fn'),busca=()=>db.libros.find(l=>rotulo(l)===f.obra.value.trim()),ver=()=>$('#nv').hidden=!!busca();
  f.obra.oninput=ver;ver();
  f.fecha_entrada.onchange=()=>f.precision_entrada.value=f.fecha_entrada.value?'exacta':'desconocida';
  f.onsubmit=ev=>{ev.preventDefault();const x=normEj(leerForm(f));if(!x)return;let l=busca();
    if(!l&&x.obra)return aviso('Elige el libro de la lista o deja el campo vacío');
    if(!l){if(!x.titulo)return aviso('Falta el título');
      l={id:nuevoId('L'),titulo:x.titulo,autor:x.autor,serie:'',serie_num:'',estado:x.coleccion==='otros'&&x.estado==='pendiente'?'coleccion':x.estado,fecha_lectura:'',veces_leido:x.estado==='leido'?'1':'0',valoracion:'',etiquetas:'',portada:d.portada||'',notas:''};poner('libros',l)}
    else if(x.coleccion==='biblioteca'&&l.estado==='coleccion'&&!mios(l).length)poner('libros',{...l,estado:'pendiente'});
    poner('ejemplares',{id:nuevoId('E'),libro_id:l.id,isbn:x.isbn,formato:x.formato,editorial:x.editorial,paginas:x.paginas,anio:d.anio||'',coleccion:x.coleccion,situacion:'casa',fecha_entrada:x.fecha_entrada,precision_entrada:x.precision_entrada,origen_fecha:'app',via:x.via,procedencia:x.procedencia,precio:x.precio,edicion:x.edicion,sin_terminar:'',fecha_salida:'',precision_salida:'',notas:x.notas,portada:'',prestado_a:'',fecha_prestamo:'',visto:new Date().toISOString()});
    aviso('Añadido');location.hash='#/libro/'+l.id+(varias(l)?'/'+db.ejemplares.at(-1).id:'');cambio()};
}
const rotulo=l=>l.titulo+(l.autor?' — '+l.autor:'');

/* ---------- Ajustes ---------- */
function ajustes(){
  vista.innerHTML=`<h1>Ajustes</h1><h2>Conexión con tu hoja</h2><form id="fc"><label>Dirección de la aplicación web<input name="url" type="url" autocapitalize="off" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(cfg.url)}"></label><label>Clave<input name="clave" type="password" autocomplete="off" value="${esc(cfg.clave)}"></label><div class="fila"><button class="pri">Guardar y sincronizar</button></div></form>
  <p class="sec">${ultima?'Última sincronización: '+new Date(ultima).toLocaleString('es-ES'):'Todavía no se ha sincronizado.'} ${nPend()?nPend()+' cambios sin enviar.':''}</p><p class="av">${esc(errorSync)}</p>
  <h2>Copia de seguridad</h2><p class="sec">Descarga todos los datos en un archivo CSV.</p><div class="fila"><button id="cs">Exportar copia</button></div>
  <h2>Cargar correcciones</h2><p class="sec">Para corregir series o añadir libros que faltan. Verás los cambios antes de aplicarlos.</p><div class="fila"><label class="arch">Elegir archivo<input type="file" id="ic" accept=".json,application/json"></label></div><div id="co"></div><p class="sec">Versión del ${fmt(VERSION.slice(0,10))}, ${VERSION.slice(11)}</p>`;
  $('#ic').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{corregir(JSON.parse(await f.text()))}catch{$('#co').innerHTML='';aviso('Este archivo no es de correcciones')}e.target.value=''};
  $('#fc').onsubmit=e=>{e.preventDefault();const d=leerForm(e.target);if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(d.url))return aviso('La dirección debe ser de script.google.com y terminar en /exec');cfg=d;guardar('cfg',cfg);document.activeElement.blur();aviso('Sincronizando…');sincronizar(true)};
  $('#cs').onclick=exportar;
}
// Correcciones de serie y número: solo se proponen en libros que siguen como cuando se revisaron
function corregir(j){
  if(j.tipo!=='biblioteca-series'||!Array.isArray(j.cambios))throw 0;
  const X=j.cambios.filter(c=>{const l=libro(c.id);return l&&l.titulo===c.titulo&&(l.serie||'')===c.antes[0]&&(l.serie_num||'')===c.antes[1]}),z=$('#co'),no=j.cambios.length-X.length;
  const hay=n=>db.ejemplares.some(e=>n.ejemplar.isbn&&e.isbn===n.ejemplar.isbn)||db.libros.some(l=>norm(l.titulo)===norm(n.libro.titulo)&&norm(l.autor)===norm(n.libro.autor)),N=(j.nuevos||[]).filter(n=>!hay(n)),GN=[['nuevo','Para añadir'],['hueco','Completan series que tienes'],['antes','Leídos antes de tus libretas']];
  if(!X.length&&!N.length){z.innerHTML='<p>No queda nada por corregir.</p>';return}
  const t=(s,n)=>esc(s)+(n?' · n.º\u00a0'+esc(n):''),G=[['falta','Les falta la serie'],['nombre','Serie escrita de varias formas'],['duda','Por confirmar']];
  z.innerHTML=`<form id="fco">${G.map(([g,n])=>{const Y=X.filter(c=>c.grupo===g);return Y.length?`<h3>${n} (${Y.length})</h3>${Y.map(c=>`<label class="ck cor"><input type="checkbox" value="${esc(c.id)}" ${g==='duda'?'':'checked'}><span><strong>${esc(c.titulo)}</strong><span>${c.antes[0]?`<s>${t(...c.antes)}</s> `:''}${t(c.serie,c.num)}</span>${c.nota?`<small>${esc(c.nota)}</small>`:''}</span></label>`).join('')}`:''}).join('')}${GN.map(([g,n])=>{const Y=N.filter(c=>c.grupo===g);return Y.length?`<h3>${n} (${Y.length})</h3>${g==='nuevo'?'':'<p class="sec">Los leíste, pero no consta que fueran tuyos. Marca los que tuviste.</p>'}${Y.map(({id,libro:l})=>`<div class="cor nue"><label class="ck"><input type="checkbox" value="${esc(id)}" ${g==='nuevo'?'checked':''}><span><strong>${esc(l.titulo)}</strong><span>${esc(l.autor)}${l.serie?' · '+t(l.serie,l.serie_num):''}</span></span></label><select data-n="${esc(id)}" aria-label="Situación de ${esc(l.titulo)}"><option value="donado">Donado</option><option value="casa">En casa</option></select></div>`).join('')}`:''}).join('')}${no?`<p class="sec">${no===1?'1 libro no aparece porque ya no está igual':no+' libros no aparecen porque ya no están igual'} que cuando se revisó.</p>`:''}<div class="fila pieco"><button class="pri"></button></div></form>`;
  const f=$('#fco'),b=f.querySelector('button'),n=()=>{const k=f.querySelectorAll('input:checked').length;b.textContent=k===1?'Aplicar 1 cambio':`Aplicar ${k} cambios`;b.disabled=!k};n();f.onchange=n;
  f.onsubmit=e=>{e.preventDefault();const S=new Set([...f.querySelectorAll('input:checked')].map(x=>x.value));
    X.forEach(c=>{if(S.has(c.id))poner('libros',{...libro(c.id),serie:c.serie,serie_num:c.num,...(c.autor?{autor:c.autor}:{})})});
    N.forEach(c=>{if(!S.has(c.id))return;const l={...c.libro,id:nuevoId('L')},si=f.querySelector(`[data-n="${c.id}"]`).value;poner('libros',l);
      poner('ejemplares',{edicion:'',via:'',procedencia:'',precio:'',fecha_salida:'',sin_terminar:'',notas:'',portada:'',prestado_a:'',fecha_prestamo:'',visto:'',...c.ejemplar,id:nuevoId('E'),libro_id:l.id,coleccion:'biblioteca',situacion:si,origen_fecha:'goodreads',precision_salida:si==='donado'?'desconocida':''})});
    z.innerHTML=`<p>${S.size===1?'1 libro guardado':S.size+' libros guardados'}.</p>`;aviso('Guardado');cambio()};
}
async function exportar(){
  const H=['titulo','autor','serie','serie_num','estado','fecha_lectura','lecturas','veces_leido','valoracion','etiquetas','reune'],J=['isbn','formato','edicion','editorial','paginas','anio','coleccion','situacion','fecha_entrada','precision_entrada','via','procedencia','precio','fecha_salida','sin_terminar','precio_venta','prestado_a','fecha_prestamo','visto','notas'];
  const q=v=>{v=String(v??'');if(/^[=+@-]/.test(v))v="'"+v;return'"'+v.replace(/"/g,'""')+'"'},t='\ufeff'+[[...H,...J],...db.ejemplares.map(e=>{const l=libro(e.libro_id)||{};return[...H.map(k=>k==='reune'?reune(l).map(x=>x.titulo).join(' + '):l[k]),...J.map(k=>e[k])]})].map(r=>r.map(q).join(';')).join('\r\n');
  const f=new File([t],`biblioteca-${hoy()}.csv`,{type:'text/csv'});
  if(navigator.canShare?.({files:[f]}))try{await navigator.share({files:[f]});return}catch(e){if(e.name==='AbortError')return}
  const a=document.createElement('a');a.href=URL.createObjectURL(f);a.download=f.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
addEventListener('online',()=>sincronizar());
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')sincronizar()});
quitarEnCurso();pintar();sincronizar();
