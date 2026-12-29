'use strict';
/* ---------- Datos: copia local + cola de cambios pendientes ---------- */
const K='biblioteca.';
const cargar=(k,d)=>{try{return JSON.parse(localStorage.getItem(K+k))??d}catch{return d}};
const guardar=(k,v)=>localStorage.setItem(K+k,JSON.stringify(v));
let cfg=cargar('cfg',{url:'',clave:''});
let db=cargar('db',{libros:[],ejemplares:[]});
let cola=cargar('cola',{libros:{},ejemplares:{},borrarLibros:[],borrarEjemplares:[]});
db.control??=[];cola.control??={};
let ultima=cargar('ultima',''),sincronizando=false,errorSync='';
const ESTADOS={pendiente:'Pendiente',leyendo:'Leyendo',pausa:'En pausa',leido:'Leído',abandonado:'Abandonado',no_empezado:'Sin empezar',no_terminado:'Sin terminar',coleccion:'Solo colección',sin_dato:'Sin dato'};
const FORMATOS={'':'Sin indicar',blanda:'Tapa blanda',dura:'Tapa dura',digital:'Digital',audio:'Audiolibro'};
const PRECISION={exacta:'Fecha exacta',antes_de:'Antes de esta fecha',aproximada:'Aproximada',desconocida:'Desconocida'};
const VIAS={'':'Sin indicar',comprado:'Comprado',regalado:'Regalado',sorteo:'Sorteo',editorial:'Editorial',agenciado:'Agenciado'};
const SITUACION={casa:'En casa',donado:'Donado',perdido:'Perdido'};
const $=s=>document.querySelector(s), vista=$('#vista');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const hoy=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)};
const nuevoId=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const MES='ene feb mar abr may jun jul ago sep oct nov dic'.split(' ');
const fmt=f=>{const[y,m,d]=(f||'').split('-');return d?`${d}/${m}/${y}`:m?`${MES[m-1]||m} ${y}`:y};
const libro=id=>db.libros.find(l=>l.id===id);
const ejs=id=>db.ejemplares.filter(e=>e.libro_id===id);
const esLeido=l=>l.estado==='leido'||+l.veces_leido>0;
const mios=l=>ejs(l.id).filter(e=>e.situacion==='casa'&&e.coleccion==='biblioteca');
function indice(){const m=new Map(db.libros.map(l=>[l.id,{l,e:[]}]));for(const e of db.ejemplares)m.get(e.libro_id)?.e.push(e);return[...m.values()].map(x=>({...x,casa:x.e.filter(e=>e.situacion==='casa'&&e.coleccion==='biblioteca')}))}
function aviso(t){const a=$('#aviso');a.textContent=t;a.classList.add('on');clearTimeout(aviso.t);aviso.t=setTimeout(()=>a.classList.remove('on'),3500)}
function poner(tipo,o){o.actualizado=new Date().toISOString();const a=db[tipo],i=a.findIndex(x=>x.id===o.id);i<0?a.push(o):a[i]=o;cola[tipo][o.id]=o;persistir()}
function quitar(tipo,id){db[tipo]=db[tipo].filter(x=>x.id!==id);delete cola[tipo][id];cola[tipo==='libros'?'borrarLibros':'borrarEjemplares'].push(id);persistir()}
function persistir(){guardar('db',db);guardar('cola',cola)}
const nPend=()=>Object.keys(cola.libros).length+Object.keys(cola.ejemplares).length+Object.keys(cola.control).length+cola.borrarLibros.length+cola.borrarEjemplares.length;
async function api(d){
  // text/plain evita la petición previa que Apps Script no admite
  const r=await fetch(cfg.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({clave:cfg.clave,...d})});
  if(!r.ok)throw Error('La hoja respondió '+r.status);
  let j;try{j=await r.json()}catch{throw Error('La dirección no responde como la app. Revisa la implementación del script.')}
  if(!j.ok)throw Error(j.error==='clave'?'La clave no es correcta':'Error en la hoja: '+j.error);
  return j;
}
async function sincronizar(manual){
  if(!cfg.url||sincronizando)return;
  sincronizando=true;errorSync='';
  try{
    if(nPend()){
      const f=JSON.parse(JSON.stringify(cola));
      const g=await api({accion:'guardar',control:Object.values(f.control),libros:Object.values(f.libros),ejemplares:Object.values(f.ejemplares),borrarLibros:f.borrarLibros,borrarEjemplares:f.borrarEjemplares});
      for(const t of['libros','ejemplares',...(g.control?['control']:[])])for(const id in f[t])if(cola[t][id]?.actualizado===f[t][id].actualizado)delete cola[t][id];
      for(const t of['borrarLibros','borrarEjemplares'])cola[t]=cola[t].filter(x=>!f[t].includes(x));
      persistir();
    }
    const r=await api({accion:'leer'});
    // Lo que se haya cambiado mientras tanto prevalece sobre lo recibido
    const mezcla=(a,t,b)=>{const m=new Map(a.map(x=>[x.id,x]));for(const x of Object.values(cola[t]))m.set(x.id,x);for(const id of cola[b]||[])m.delete(id);return[...m.values()]};
    db={libros:mezcla(r.libros,'libros','borrarLibros'),ejemplares:mezcla(r.ejemplares,'ejemplares','borrarEjemplares'),control:r.control?mezcla(r.control,'control','nada'):db.control};
    ultima=new Date().toISOString();guardar('ultima',ultima);persistir();
    if(manual)aviso('Sincronizado');
  }catch(e){errorSync=e instanceof TypeError?'Sin conexión con la hoja':e.message;if(manual)aviso(errorSync)}
  sincronizando=false;
  if(PRINCIPALES.includes(ruta()[0])&&!vista.contains(document.activeElement?.closest?.('input,select,textarea')))pintar();
}
const cambio=()=>sincronizar();

/* ---------- Portadas ---------- */
const PORTADA=/^(https:\/\/[^\s"'<>]+|data:image\/jpeg;base64,[A-Za-z0-9+/=]+)$/;
let hallada=cargar('portadas',{}); // id de libro -> dirección que funcionó, o fecha en que no se encontró
const isbn10=i=>{if(!/^978\d{10}$/.test(i))return'';const s=i.slice(3,12),r=(11-[...s].reduce((a,c,k)=>a+(10-k)*c,0)%11)%11;return s+(r===10?'X':r)};
function fuentes(l,E){
  if(l.portada)return PORTADA.test(l.portada)?[l.portada]:[]; // «ninguna» evita buscarla por ISBN
  const h=hallada[l.id];if(typeof h==='string')return[h];
  if(h>Date.now()-6048e5)return[];
  const I=[...new Set([...E].sort((a,b)=>(b.situacion==='casa')-(a.situacion==='casa')).map(e=>e.isbn).filter(i=>/^97[89]\d{10}$/.test(i)))].slice(0,3);
  return I.flatMap(i=>[isbn10(i)&&`https://m.media-amazon.com/images/P/${isbn10(i)}.01._SCLZZZZZZZ_.jpg`,`https://covers.openlibrary.org/b/isbn/${i}-L.jpg?default=false`].filter(Boolean));
}
const tono=s=>[...s].reduce((a,c)=>(a*31+c.charCodeAt(0))%6,7);
function portada(l,E=ejs(l.id),extra=''){
  const f=fuentes(l,E);
  return`<span class="cub c${tono(l.autor||l.titulo)} ${extra}"><span class="gen" aria-hidden="true"><b>${esc(l.titulo)}</b><i>${esc(l.autor)}</i></span>${f.length?`<img alt="" loading="lazy" decoding="async" data-l="${esc(l.id)}" data-f="${esc(JSON.stringify(f.slice(1)))}" src="${esc(f[0])}">`:''}</span>`;
}
function siguiente(i){
  const r=JSON.parse(i.dataset.f||'[]'),id=i.dataset.l,l=libro(id);
  if(r.length){i.dataset.f=JSON.stringify(r.slice(1));i.src=r[0];return}
  i.remove();if(navigator.onLine&&l){hallada[id]=Date.now();recordar()}
}
const recordar=()=>{clearTimeout(recordar.t);recordar.t=setTimeout(()=>guardar('portadas',hallada),500)};
document.addEventListener('error',e=>{if(e.target.dataset?.l)siguiente(e.target)},true);
document.addEventListener('load',e=>{const i=e.target;if(!i.dataset?.l)return;
  if(i.naturalWidth<20)return siguiente(i); // Amazon devuelve una imagen de 1 píxel si no la tiene
  i.classList.add('ok');const l=libro(i.dataset.l);if(l?.portada&&hallada[l.id]){delete hallada[l.id];recordar()}if(l&&!l.portada&&hallada[l.id]!==i.src){hallada[l.id]=i.src;recordar()}},true);

/* ---------- Vistas ---------- */
const ruta=()=>(location.hash.replace(/^#\//,'')||'inicio').split('/');
const PRINCIPALES=['inicio','libros','estanteria','datos','ajustes','control'];
let parar=()=>{};
function pintar(){
  parar();parar=()=>{};
  const[r,a,b]=ruta().map(decodeURIComponent);
  document.querySelectorAll('#nav a').forEach(x=>x.hash==='#/'+(({estanteria:'inicio',control:'datos'})[r]||r)?x.setAttribute('aria-current','page'):x.removeAttribute('aria-current'));
  ({inicio,libros,anadir,estanteria,datos,ajustes,control:pantallaControl,portadas,libro:ficha}[r]||inicio)(a,b);
}
addEventListener('hashchange',()=>{scrollTo(0,0);pintar()});
const li=(l,et)=>`<li><a href="#/libro/${esc(l.id)}">${portada(l,undefined,'mini')}<span class="t"><strong>${esc(l.titulo)}</strong><span class="sec">${esc(l.autor)}</span></span><span class="et">${et}</span></a></li>`;
const carta=(l,E,pie='',cl='')=>`<a class="carta ${cl}" href="#/libro/${esc(l.id)}" aria-label="${esc(l.titulo+', '+l.autor+(pie?'. '+pie:''))}">${portada(l,E)}${pie?`<span class="pie">${esc(pie)}</span>`:''}</a>`;
const balda=(t,X,h)=>X.length?`<section><div class="cabeza"><h2>${t}</h2>${h?`<a href="${h}">Ver todos</a>`:''}</div><div class="balda">${X.join('')}</div></section>`:'';
const vacio=()=>!db.libros.length&&!cfg.url?'<p>Aún no hay libros. Conecta tu hoja en <a href="#/ajustes">Ajustes</a> o añade el primero.</p>':'';
const esPend=x=>x.casa.length&&!esLeido(x.l); // incluye los empezados y en pausa, igual que el control
const esperando=x=>esPend(x)&&x.l.estado==='pendiente';

function inicio(){
  const I=indice(),c=I.filter(x=>x.casa.length),le=c.filter(x=>esLeido(x.l)).length,pe=c.filter(esPend).length;
  const por=new Map(I.map(x=>[x.l.id,x.e])),L=c.filter(x=>x.l.estado==='leyendo'),A=antiguos(true).filter(x=>x.f);
  const N=c.map(x=>({...x,f:x.casa.filter(e=>e.precision_entrada!=='antes_de').map(e=>e.fecha_entrada).sort().at(-1)||''})).filter(x=>x.f).sort((a,b)=>b.f.localeCompare(a.f)).slice(0,15);
  const Z=c.filter(x=>x.l.fecha_lectura&&esLeido(x.l)).sort((a,b)=>b.l.fecha_lectura.localeCompare(a.l.fecha_lectura)).slice(0,15);
  vista.innerHTML=`<h1 class="oculto">Mi biblioteca</h1>${vacio()}
  <div class="cifras"><a href="#/libros/pendientes"><b>${pe}</b> pendientes</a><a href="#/libros/leidos"><b>${le}</b> leídos</a><a href="#/libros/casa"><b>${c.length}</b> en casa</a></div>
  ${resumenControl()}
  ${balda('Leyendo ahora',L.map(x=>carta(x.l,x.e)))}
  ${balda('Llevan más tiempo esperando',A.slice(0,15).map(x=>carta(x.l,por.get(x.l.id),textoEntrada(x.e))),'#/estanteria')}
  ${balda('Últimos en llegar',N.map(x=>carta(x.l,x.e,fmt(x.f))))}
  ${balda('Últimos leídos',Z.map(x=>carta(x.l,x.e,fmt(x.l.fecha_lectura))),'#/libros/leidos')}
  ${(n=>n?`<p><a class="bt" href="#/portadas">Completar ${n} ${n===1?'portada':'portadas'}</a></p>`:'')(db.libros.length?sinPortada().length:0)}
  ${nPend()||errorSync?`<p class="sec">${nPend()?nPend()+' cambios sin enviar a la hoja. ':''}<span class="av">${esc(errorSync)}</span></p>`:''}`;
}
const textoEntrada=e=>!e.fecha_entrada||e.precision_entrada==='desconocida'?'Sin fecha':({antes_de:'antes de ',aproximada:'aprox. '}[e.precision_entrada]||'')+fmt(e.fecha_entrada);
function antiguos(soloPend){
  return indice().filter(x=>soloPend?esperando(x):x.casa.length).map(x=>{
    const con=x.casa.filter(e=>e.fecha_entrada&&e.precision_entrada!=='desconocida').sort((a,b)=>a.fecha_entrada.localeCompare(b.fecha_entrada));
    return{l:x.l,E:x.e,e:con[0]||x.casa[0],f:con[0]?.fecha_entrada||''}}).sort((a,b)=>(a.f||'9').localeCompare(b.f||'9')||a.l.titulo.localeCompare(b.l.titulo,'es'));
}
let soloPend=true;
function estanteria(){
  const A=antiguos(soloPend),G=new Map();for(const x of A){const y=x.f.slice(0,4)||'Sin fecha';(G.get(y)||G.set(y,[]).get(y)).push(x)}
  vista.innerHTML=`<h1>Más tiempo en la estantería</h1><label class="ck"><input type="checkbox" id="sp" ${soloPend?'checked':''}>Solo los que no has empezado</label>
  ${[...G].map(([y,X])=>`<div class="cabeza"><h2>${y}</h2><span class="sec">${X.length}</span></div><div class="rejilla">${X.map(x=>carta(x.l,x.E,x.e.precision_entrada==='antes_de'?'o antes':'')).join('')}</div>`).join('')}`;
  $('#sp').onchange=e=>{soloPend=e.target.checked;estanteria()};
}
const FILTROS={casa:['En casa',x=>x.casa.length],pendientes:['Pendientes',esPend],leidos:['Leídos',x=>x.casa.length&&esLeido(x.l)],medias:['A medias o en pausa',x=>x.casa.length&&!esLeido(x.l)&&x.l.estado!=='pendiente'],
  donados:['Donados',x=>x.e.some(e=>e.situacion==='donado')],sinterminar:['Donados sin terminar',x=>x.e.some(e=>e.sin_terminar==='si')],otros:['Otros en casa',x=>x.e.some(e=>e.coleccion==='otros'&&e.situacion==='casa')],
  varias:['Varias ediciones',x=>x.e.length>1],perdidos:['Perdidos',x=>x.e.some(e=>e.situacion==='perdido')],fecha:['Fecha por completar',x=>x.casa.some(e=>e.precision_entrada!=='exacta')],origen:['Sin tienda ni persona',x=>x.casa.some(e=>e.via&&!e.procedencia)],donfecha:['Donados sin fecha',x=>x.e.some(e=>e.situacion==='donado'&&!e.fecha_salida)],todos:['Todo el histórico',()=>true]};
let buscar='';
function libros(f,extra){
  if(!FILTROS[f])f='casa';
  // extra: «adq-2025», «leido-2025» o «via-regalado», al llegar desde las estadísticas
  if(extra)buscar='';
  const[k,v]=(extra||'').split('-'),ex={adq:x=>x.e.some(e=>e.fecha_entrada.startsWith(v)&&e.precision_entrada==='exacta'),leido:x=>x.l.fecha_lectura.startsWith(v)&&esLeido(x.l),via:x=>x.e.some(e=>e.via===v),sin:x=>x.e.some(e=>e.sin_terminar==='si'&&(e.fecha_salida.slice(0,4)||'Sin fecha')===v)}[k]||(()=>true);
  const I=indice().filter(ex).sort((a,b)=>a.l.titulo.localeCompare(b.l.titulo,'es'));
  const et={adq:'Adquiridos en '+v,leido:'Leídos en '+v,via:VIAS[v],sin:'Donados sin terminar en '+v}[k];
  vista.innerHTML=`<h1>Libros</h1>${vacio()}<input id="q" type="search" autocomplete="off" aria-label="Buscar" placeholder="Título, autor, serie o ISBN" value="${esc(buscar)}">
  ${et?`<p><a class="bt" href="#/libros">${esc(et)} ✕</a></p>`:`<div class="chips" role="group" aria-label="Mostrar">${Object.entries(FILTROS).map(([k,v])=>{const c=I.filter(v[1]).length;return c||k===f?`<a href="#/libros/${k}" ${k===f?'aria-current="true"':''}>${v[0]} <span>${c}</span></a>`:''}).join('')}</div>`}<p class="sec" id="n" role="status"></p><div class="rejilla" id="ls"></div>`;
  const ch=$('.chips [aria-current]');ch&&(ch.parentElement.scrollLeft=ch.offsetLeft-16);
  const ver=()=>{
    const q=norm(buscar),R=I.filter(FILTROS[f][1]).filter(x=>!q||norm([x.l.titulo,x.l.autor,x.l.serie,x.l.etiquetas,...x.e.flatMap(e=>[e.isbn,e.procedencia])].join(' ')).includes(q));
    $('#n').textContent=R.length+(R.length===1?' libro':' libros');
    $('#ls').innerHTML=R.map(x=>{const fuera=!x.e.some(e=>e.situacion==='casa'),d=x.e.find(e=>e.situacion==='donado');
      return carta(x.l,x.e,f==='donados'||f==='sinterminar'?(d?.fecha_salida?fmt(d.fecha_salida):'Sin fecha'):fuera?SITUACION[x.e[0]?.situacion]||'':esLeido(x.l)?(f!=='leidos'?'Leído':''):x.l.estado!=='pendiente'?ESTADOS[x.l.estado]||'':'',fuera&&!f.startsWith('don')&&f!=='sinterminar'?'fuera':'')}).join('');
  };
  $('#q').oninput=e=>{buscar=e.target.value;ver()};ver();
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

function ficha(id){
  const l=libro(id);if(!l){vista.innerHTML='<h1>No encontrado</h1><a href="#/libros">Volver a los libros</a>';return}
  const E=ejs(id),f=fuentes(l,E)[0],enCasa=E.some(e=>e.situacion==='casa');
  vista.innerHTML=`<div class="hero">${f&&(PORTADA.test(l.portada)||typeof hallada[id]==='string')?`<img class="fondo" src="${esc(f)}" alt="">`:''}${portada(l,E,'gran')}<h1>${esc(l.titulo)}</h1><p>${esc(l.autor)}</p>${l.serie?`<p class="sec">${esc(l.serie)}${l.serie_num?', n.º '+esc(l.serie_num):''}</p>`:''}
  <p class="estado">${esc(ESTADOS[l.estado]||'')}${esLeido(l)&&l.fecha_lectura?' · '+esc(fmt(l.fecha_lectura)):''}${l.valoracion?' · Tu nota: '+esc(l.valoracion.replace('.0','').replace('.',','))+' de 5':''}</p></div>
  ${enCasa&&!esLeido(l)?`<div class="fila centro">${l.estado!=='leyendo'?'<button id="emp">Empezar a leer</button>':''}<button class="pri" id="fin">Lo he terminado</button></div>`:''}
  <h2>${E.length===1?'Tu ejemplar':'Tus '+E.length+' ejemplares'}</h2>
  ${E.map(e=>`<div class="ej" data-id="${esc(e.id)}"><strong>${SITUACION[e.situacion]||''}${e.edicion?' · '+esc(e.edicion):''}${e.coleccion==='otros'?' · Otros en casa':''}</strong>
   <p>${[e.via?VIAS[e.via]+(e.procedencia?(e.via==='regalado'?' por ':' en ')+e.procedencia:''):e.procedencia,textoEntrada(e),e.precio&&euros(+e.precio)].filter(Boolean).map(esc).join(' · ')}</p>
   ${e.situacion!=='casa'?`<p>${SITUACION[e.situacion]}: ${e.precision_salida==='aproximada'?'aprox. ':''}${esc(fmt(e.fecha_salida)||'sin fecha')}${e.sin_terminar==='si'?' · sin terminar':''}</p>`:''}
   <p class="sec">${[e.formato&&FORMATOS[e.formato],e.editorial,e.isbn&&'ISBN '+e.isbn].filter(Boolean).map(esc).join(' · ')}</p>${e.notas?`<p class="sec">${esc(e.notas)}</p>`:''}
   <div class="fila">${e.situacion==='casa'?'<button data-a="donado">Donar</button><button data-a="perdido">Perdido</button>':'<button data-a="salida">Cambiar salida</button><button data-a="casa">Vuelve a casa</button>'}<button data-a="editar">Editar</button></div><div class="z"></div></div>`).join('')}
  <div class="fila"><a class="bt" href="#/anadir/${esc(id)}">Añadir otra edición</a><button id="cp">Cambiar portada</button></div><div id="pz"></div>
  <details><summary>Lectura, título y notas</summary><form id="fl"><div class="dos"><div><label>Estado<select name="estado">${opc(ESTADOS,l.estado)}</select></label></div><div>${inFecha('fecha_lectura',l.fecha_lectura,'Última lectura')}</div>
  <div><label>Veces leído<input name="veces_leido" inputmode="numeric" value="${esc(l.veces_leido||0)}"></label></div><div><label>Valoración (0 a 5)<input name="valoracion" inputmode="decimal" value="${esc(l.valoracion)}"></label></div></div>
  <label>Título<input name="titulo" required value="${esc(l.titulo)}"></label><label>Autor<input name="autor" value="${esc(l.autor)}"></label>
  <div class="dos"><div><label>Serie<input name="serie" value="${esc(l.serie)}"></label></div><div><label>Número<input name="serie_num" value="${esc(l.serie_num)}"></label></div></div>
  <label>Etiquetas<input name="etiquetas" value="${esc(l.etiquetas)}"></label><label>Notas<textarea name="notas" rows="3">${esc(l.notas)}</textarea></label><div class="fila"><button class="pri">Guardar</button></div></form></details>`;
  const cambia=o=>{poner('libros',{...libro(id),...o});aviso('Guardado');pintar();cambio()};
  if($('#emp'))$('#emp').onclick=()=>cambia({estado:'leyendo'});
  if($('#fin'))$('#fin').onclick=()=>cambia({estado:'leido',fecha_lectura:hoy(),veces_leido:String((+l.veces_leido||0)+1)});
  $('#cp').onclick=()=>elegirPortada(l,E,cambia);
  $('#fl').onsubmit=ev=>{ev.preventDefault();const d=leerForm(ev.target),x=leerFecha(d.fecha_lectura);if(x===null)return aviso('La fecha de lectura no es válida');d.fecha_lectura=x;
    d.valoracion=d.valoracion.replace(',','.');
    if(d.estado==='leido'&&!(+d.veces_leido>0))d.veces_leido='1';
    if(d.estado!=='leido'&&d.estado!=='leyendo'&&l.estado==='leido')d.veces_leido='0';
    cambia(d)};
  vista.querySelectorAll('.ej').forEach(n=>n.onclick=ev=>{
    const a=ev.target.dataset?.a,e=db.ejemplares.find(x=>x.id===n.dataset.id),z=n.querySelector('.z');if(!a||!e)return;
    const fin=o=>{poner('ejemplares',{...e,...o});aviso('Guardado');pintar();cambio()};
    if(a==='casa'){if(!esLeido(l)&&['abandonado','no_empezado','no_terminado'].includes(l.estado))poner('libros',{...l,estado:'pendiente'});return fin({situacion:'casa',fecha_salida:'',precision_salida:'',sin_terminar:''})}
    if(a==='editar'){
      z.innerHTML=`<form>${camposEj(e)}<div class="fila"><button class="pri">Guardar</button><button type="button" class="pel" data-b>Eliminar ejemplar</button></div></form>`;
      const f=z.firstChild;f.onsubmit=x=>{x.preventDefault();const d=normEj(leerForm(f));if(!d)return;if(d.fecha_entrada!==e.fecha_entrada)d.origen_fecha='app';fin(d)};
      f.fecha_entrada.onchange=()=>f.precision_entrada.value=f.fecha_entrada.value?'exacta':'desconocida';
      const b=f.querySelector('[data-b]');b.onclick=()=>{
        if(!b.dataset.ok){b.dataset.ok=1;b.textContent='Pulsa otra vez para eliminar del histórico';return}
        quitar('ejemplares',e.id);if(!ejs(id).length){quitar('libros',id);location.hash='#/libros'}else pintar();aviso('Eliminado');cambio()};
      return}
    const s=a==='salida'?e.situacion:a,don=s==='donado',fin0=e.sin_terminar==='si'?(['abandonado','no_empezado'].includes(l.estado)?l.estado:'no_terminado'):esLeido(l)?'leido':['leyendo','pausa','abandonado'].includes(l.estado)?'abandonado':'no_empezado';
    z.innerHTML=`<form>${inFecha('f',a==='salida'?e.fecha_salida:hoy(),don?'Fecha de donación':'Fecha en que se perdió')}<p class="sec">Déjala vacía si no la sabes.</p>${don?`<label>¿Lo leíste?<select name="t">${opc({leido:'Sí, lo terminé',abandonado:'Lo dejé a medias',no_empezado:'No lo empecé',...(fin0==='no_terminado'?{no_terminado:'Sin terminar, no sé si lo empecé'}:{})},fin0)}</select></label>`:''}<div class="fila"><button class="pri">${a==='salida'?'Guardar':don?'Marcar como donado':'Marcar como perdido'}</button></div></form>`;
    z.firstChild.onsubmit=x=>{x.preventDefault();const f=leerFecha(x.target.f.value);if(f===null)return aviso('La fecha no es válida');const t=x.target.t?.value;
      if(don&&!ejs(id).some(y=>y.id!==e.id&&y.situacion==='casa')&&t!==l.estado){
        if(t!=='leido')poner('libros',{...l,estado:t,veces_leido:'0'});else if(!esLeido(l))poner('libros',{...l,estado:'leido',veces_leido:'1'})}
      fin({situacion:s,fecha_salida:f,precision_salida:f?'exacta':'desconocida',sin_terminar:don&&t!=='leido'?'si':''})}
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
async function selector(z,l,elige){
  z.innerHTML=`<div id="pr"><p class="sec">Buscando portadas…</p></div><div class="fila"><button id="pf">Hacer foto</button><button id="pp">Pegar imagen</button><a class="bt" target="_blank" rel="noopener" href="https://www.google.com/search?udm=2&q=${encodeURIComponent('portada libro '+l.titulo+' '+l.autor)}">Buscar en Google</a></div><input id="pa" type="file" accept="image/*" hidden>
  <p class="sec">En Google, mantén pulsada la imagen, elige Copiar y vuelve aquí para pegarla.</p>`;
  const usar=async f=>{try{const u=await reducir(f);u?elige(u):aviso('La imagen pesa demasiado. Recórtala antes')}catch{aviso('No he podido leer la imagen')}};
  $('#pf').onclick=()=>$('#pa').click();$('#pa').onchange=e=>e.target.files[0]&&usar(e.target.files[0]);
  $('#pp').onclick=async()=>{try{
    for(const i of await navigator.clipboard.read()){const k=i.types.find(x=>x.startsWith('image/'));if(k)return usar(await i.getType(k));
      if(i.types.includes('text/plain')){const u=(await(await i.getType('text/plain')).text()).trim();if(/^https:/.test(u)&&PORTADA.test(u))return elige(u)}}
    aviso('No hay ninguna imagen copiada')}catch{aviso('No he podido pegar. Permite el acceso al portapapeles')}};
  const r=z.querySelector('#pr'),U=await propuestas(l);if(!r.isConnected)return;
  r.innerHTML=U.length?`<p class="sec">Toca la tuya.</p><div class="rejilla">${U.map((u,i)=>`<button class="op" data-i="${i}" aria-label="Portada ${i+1}"><img src="${esc(u)}" alt=""></button>`).join('')}</div>`:'<p class="sec">No he encontrado propuestas para este libro.</p>';
  r.querySelectorAll('img').forEach(i=>{const fuera=()=>{i.parentElement.remove();if(!r.querySelector('.op'))r.innerHTML='<p class="sec">No he encontrado propuestas para este libro.</p>'};i.onerror=fuera;i.onload=()=>i.naturalWidth<20&&fuera()});
  r.onclick=e=>{const b=e.target.closest('[data-i]');if(b)elige(U[b.dataset.i])};
}
function elegirPortada(l,E,cambia){
  const z=$('#pz');z.innerHTML='<div class="ej"><div id="ps"></div><button id="pq">Quitar la portada actual</button></div>';
  $('#pq').onclick=()=>{delete hallada[l.id];recordar();cambia({portada:l.portada?'':'ninguna'})};
  selector($('#ps'),l,u=>cambia({portada:u}));
}
const sinPortada=()=>indice().filter(({l,e})=>e.length&&(l.portada?!PORTADA.test(l.portada)||typeof hallada[l.id]==='number':typeof hallada[l.id]!=='string'&&!fuentes(l,e).length))
  .sort((a,b)=>b.casa.length-a.casa.length||a.l.titulo.localeCompare(b.l.titulo,'es'));
let saltados=new Set();
function portadas(){
  const X=sinPortada(),C=X.filter(x=>!saltados.has(x.l.id)),x=C[0];
  if(!x){vista.innerHTML=`<h1>Completar portadas</h1><p>${X.length?`Has saltado ${X.length}.`:'Todos tus libros tienen portada.'}</p>${X.length?'<button id="otra">Volver a verlos</button>':'<a class="bt" href="#/inicio">Ir a Inicio</a>'}`;if($('#otra'))$('#otra').onclick=()=>{saltados.clear();portadas()};return}
  vista.innerHTML=`<h1>Completar portadas</h1><p class="sec" role="status">${C.length===1?'Queda 1 libro':`Quedan ${C.length} libros`}</p><div class="ahora">${portada(x.l,x.e,'mini')}<div><strong>${esc(x.l.titulo)}</strong><div class="sec">${esc(x.l.autor)}${x.casa.length?'':' · Ya no está en casa'}</div></div><button id="sal">Saltar</button></div><div id="ps"></div>`;
  $('#sal').onclick=()=>{saltados.add(x.l.id);portadas()};
  selector($('#ps'),x.l,u=>{delete hallada[x.l.id];recordar();poner('libros',{...libro(x.l.id),portada:u});aviso('Portada guardada');scrollTo(0,0);portadas();cambio()});
}

/* ---------- Control de pendientes por años ---------- */
const MESES='Enero Febrero Marzo Abril Mayo Junio Julio Agosto Septiembre Octubre Noviembre Diciembre'.split(' ');
// Un libro entra al llegar sin leer (no cuenta otra edición de uno que ya está en casa) y sale al leerlo, donarlo o perderlo
function movimientos(){
  const M=[];
  for(const{l,e}of indice()){
    const B=e.filter(x=>x.coleccion==='biblioteca');if(!B.length)continue;
    const le=esLeido(l),fl=le?l.fecha_lectura:'',m=f=>f.slice(0,7),ent=x=>x.precision_entrada==='exacta'?x.fecha_entrada:'';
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
const sinLeer=()=>indice().filter(x=>x.casa.length&&!esLeido(x.l)).length;
function control(){
  const Y=new Date().getFullYear(),M=movimientos(),R={},neto=y=>{const X=M.filter(x=>x.f.startsWith(y+''));return X.reduce((s,x)=>s+(x.t==='adq'?1:-1),0)};
  const man=Object.fromEntries((db.control||[]).filter(c=>/^\d+$/.test(c.inicio)).map(c=>[c.id.slice(1),+c.inicio]));
  const base=Object.keys(man).map(Number).filter(y=>y<=Y).sort().at(-1);
  // Sin ninguna cifra anotada, se parte de los que hay hoy sin leer
  let a=base??Y,v=base?man[base]:sinLeer()-neto(Y);const pon=(y,i,c)=>R[y]={y,ini:i,calc:c,fin:i+neto(y),M:M.filter(x=>x.f.startsWith(y+''))};
  pon(a,v,!base);
  for(let y=a+1;y<=Y;y++)pon(y,man[y]??R[y-1].fin,man[y]==null);
  for(let y=a-1;y>=2020;y--)pon(y,man[y]??R[y+1].ini-neto(y),man[y]==null);
  return R;
}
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
  return`<a class="tbr" href="#/control/${Y}"><span><b>${r.ini}</b>empecé ${Y}</span><span><b>${r.fin}</b>ahora</span><span><b>${signo(r.fin-r.ini)}</b>${r.fin<=r.ini?'vas bajando':'va subiendo'}</span></a>`;
}
function pantallaControl(y){
  const R=control(),Y=new Date().getFullYear(),r=R[y]||R[Y],F=meses(r),s=q=>r.M.filter(x=>x.t===q).length,cur=r.y===Y;
  vista.innerHTML=`<h1>Control de pendientes</h1><div class="chips" role="group" aria-label="Año">${Object.keys(R).sort((a,b)=>b-a).map(k=>`<a href="#/control/${k}" ${+k===r.y?'aria-current="true"':''}>${k}</a>`).join('')}</div>
  <div class="cifras"><div><b>${r.ini}</b> empecé con</div><div><b>${r.fin}</b> ${cur?'tengo ahora':'terminé con'}</div><div><b>${signo(r.fin-r.ini)}</b> diferencia</div></div>
  ${r.calc?`<p class="sec">El inicio está calculado con las fechas guardadas. Si no coincide con tu libreta, cámbialo abajo.</p>`:''}${linea(r,F)}
  <table class="ctl"><thead><tr><th scope="col">Mes</th><th scope="col">Leídos</th><th scope="col">Donados</th><th scope="col">Adquiridos</th><th scope="col">Total</th></tr></thead><tbody>
  ${F.map((f,i)=>{const h=f.lei.length+f.don.length+f.adq.length;return`<tr><th scope="row">${h?`<button data-i="${i}" aria-expanded="false">${f.k}</button>`:f.k}</th><td>${f.lei.length||'–'}</td><td>${f.don.length||'–'}</td><td>${f.adq.length||'–'}</td><td><b>${f.tot}</b></td></tr>`}).join('')}
  </tbody><tfoot><tr><th scope="row">Año</th><td>${s('lei')}</td><td>${s('don')}</td><td>${s('adq')}</td><td><b>${r.fin}</b></td></tr></tfoot></table>
  <p class="sec">Toca un mes para ver sus libros. No cuentan las ediciones nuevas de libros que ya tienes. Los perdidos sin leer se suman a los donados.</p>
  ${cur&&sinLeer()!==r.fin?`<p class="sec">En la app hay ${sinLeer()} libros en casa sin terminar, ${Math.abs(sinLeer()-r.fin)} ${sinLeer()>r.fin?'más':'menos'} que en este control.</p>`:''}
  <form id="ci"><label>Empecé ${r.y} con<input name="inicio" inputmode="numeric" value="${r.calc?'':r.ini}" placeholder="${r.ini} (calculado)"></label><div class="fila"><button class="pri">Guardar</button></div></form>`;
  $('#ci').onsubmit=e=>{e.preventDefault();const v=e.target.inicio.value.trim();if(v&&!/^\d{1,5}$/.test(v))return aviso('Escribe solo un número');poner('control',{id:'A'+r.y,inicio:v});aviso('Guardado');pintar();cambio()};
  $('.ctl').onclick=e=>{const b=e.target.closest('[data-i]');if(!b)return;const tr=b.closest('tr'),ab=b.getAttribute('aria-expanded')==='true';b.setAttribute('aria-expanded',String(!ab));if(ab)return tr.nextElementSibling.remove();
    const f=F[b.dataset.i];tr.insertAdjacentHTML('afterend',`<tr class="det"><td colspan="5">${[['Leídos','lei'],['Donados','don'],['Adquiridos','adq']].filter(([,q])=>f[q].length).map(([t,q])=>`<p class="sec">${t}</p><div class="rejilla">${f[q].map(x=>carta(x.l)).join('')}</div>`).join('')}</td></tr>`)};
}

/* ---------- Estadísticas ---------- */
const euros=n=>n.toLocaleString('es-ES',{style:'currency',currency:'EUR'});
function barras(F,fmtN=String,href){
  const m=Math.max(...F.map(x=>x[1]),1);
  return`<ul class="barras">${F.map(([k,n,id])=>{const c=`<span class="k">${esc(k)}</span><span class="v"><i style="width:${n/m*100}%"></i></span><span class="nn">${fmtN(n)}</span>`;return`<li>${href?`<a href="${esc(href(id??k))}">${c}</a>`:`<div>${c}</div>`}</li>`}).join('')}</ul>`;
}
function datos(){
  const cu=(X,f,s=()=>1)=>{const o={};for(const x of X){const k=f(x);if(k)o[k]=(o[k]||0)+s(x)}return o},an=o=>Object.entries(o).sort((a,b)=>b[0].localeCompare(a[0]));
  const E=db.ejemplares,l=new Map(db.libros.map(x=>[x.id,x]));
  const adq=E.filter(e=>e.precision_entrada==='exacta'),ga=E.filter(e=>+e.precio),st=E.filter(e=>e.sin_terminar==='si'),don=E.filter(e=>e.situacion==='donado');
  const via=cu(E,e=>e.via),es=cu(st,e=>({abandonado:'A medias',no_empezado:'Sin empezar'}[l.get(e.libro_id)?.estado]||'No consta'));
  const pr=cu(E.filter(e=>e.procedencia),e=>e.procedencia),tot=ga.reduce((s,e)=>s+ +e.precio,0);
  const leAd=(()=>{const s=E.filter(e=>e.coleccion==='biblioteca'&&e.via),n=s.filter(e=>l.get(e.libro_id)&&esLeido(l.get(e.libro_id))).length;return s.length?Math.round(n/s.length*100):0})();
  vista.innerHTML=`<h1>Estadísticas</h1>${vacio()}
  ${db.libros.length?`<div class="cabeza"><h2>Control de pendientes</h2><a href="#/control">Ver por meses</a></div>${resumenControl()}`:''}
  <h2>Libros que han llegado cada año</h2>${barras(an(cu(adq,e=>e.fecha_entrada.slice(0,4))),String,y=>'#/libros/todos/adq-'+y)}
  <h2>Leídos cada año</h2><p class="sec">Última lectura de los libros que son o han sido tuyos.</p>${barras(an(cu(db.libros.filter(esLeido),x=>x.fecha_lectura.slice(0,4))),String,y=>'#/libros/todos/leido-'+y)}
  <h2>Cómo llegaron</h2>${barras(Object.entries(via).sort((a,b)=>b[1]-a[1]).map(([k,n])=>[VIAS[k]||k,n,k]),String,k=>'#/libros/todos/via-'+k)}<p class="sec">Has leído el ${leAd} % de lo que anotaste en tus libretas y en la app.</p>
  <h2>Donados sin terminar</h2><p>${st.length} de ${don.length} donados se fueron sin que los terminaras.</p>${barras(an(cu(st,e=>e.fecha_salida.slice(0,4)||'Sin fecha')),String,y=>'#/libros/todos/sin-'+y)}
  ${barras(Object.entries(es).sort((a,b)=>b[1]-a[1]))}
  <h2>Gastado cada año</h2><p>${euros(tot)} en ${ga.length} libros con precio anotado.</p>${barras(an(cu(ga,e=>e.fecha_entrada.slice(0,4)||'Sin fecha',e=>+e.precio)),n=>euros(n))}
  ${Object.keys(pr).length?`<h2>Tiendas y personas</h2>${barras(Object.entries(pr).sort((a,b)=>b[1]-a[1]).slice(0,12))}`:''}`;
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
    else if(x.coleccion==='biblioteca'&&l.estado==='coleccion')poner('libros',{...l,estado:'pendiente'});
    poner('ejemplares',{id:nuevoId('E'),libro_id:l.id,isbn:x.isbn,formato:x.formato,editorial:x.editorial,paginas:x.paginas,anio:d.anio||'',coleccion:x.coleccion,situacion:'casa',fecha_entrada:x.fecha_entrada,precision_entrada:x.precision_entrada,origen_fecha:'app',via:x.via,procedencia:x.procedencia,precio:x.precio,edicion:x.edicion,sin_terminar:'',fecha_salida:'',precision_salida:'',notas:x.notas});
    aviso('Añadido');location.hash='#/libro/'+l.id;cambio()};
}
const rotulo=l=>l.titulo+(l.autor?' — '+l.autor:'');

/* ---------- Ajustes ---------- */
function ajustes(){
  vista.innerHTML=`<h1>Ajustes</h1><h2>Conexión con tu hoja</h2><form id="fc"><label>Dirección de la aplicación web<input name="url" type="url" autocapitalize="off" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(cfg.url)}"></label><label>Clave<input name="clave" type="password" autocomplete="off" value="${esc(cfg.clave)}"></label><div class="fila"><button class="pri">Guardar y sincronizar</button></div></form>
  <p class="sec">${ultima?'Última sincronización: '+new Date(ultima).toLocaleString('es-ES'):'Todavía no se ha sincronizado.'} ${nPend()?nPend()+' cambios sin enviar.':''}</p><p class="av">${esc(errorSync)}</p>
  <h2>Copia de seguridad</h2><p class="sec">Descarga todos los datos en un archivo CSV.</p><div class="fila"><button id="cs">Exportar copia</button></div>`;
  $('#fc').onsubmit=e=>{e.preventDefault();const d=leerForm(e.target);if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(d.url))return aviso('La dirección debe ser de script.google.com y terminar en /exec');cfg=d;guardar('cfg',cfg);document.activeElement.blur();aviso('Sincronizando…');sincronizar(true)};
  $('#cs').onclick=exportar;
}
async function exportar(){
  const H=['titulo','autor','serie','serie_num','estado','fecha_lectura','veces_leido','valoracion','etiquetas'],J=['isbn','formato','edicion','editorial','paginas','anio','coleccion','situacion','fecha_entrada','precision_entrada','via','procedencia','precio','fecha_salida','sin_terminar','notas'];
  const q=v=>{v=String(v??'');if(/^[=+@-]/.test(v))v="'"+v;return'"'+v.replace(/"/g,'""')+'"'},t='\ufeff'+[[...H,...J],...db.ejemplares.map(e=>{const l=libro(e.libro_id)||{};return[...H.map(k=>l[k]),...J.map(k=>e[k])]})].map(r=>r.map(q).join(';')).join('\r\n');
  const f=new File([t],`biblioteca-${hoy()}.csv`,{type:'text/csv'});
  if(navigator.canShare?.({files:[f]}))try{await navigator.share({files:[f]});return}catch(e){if(e.name==='AbortError')return}
  const a=document.createElement('a');a.href=URL.createObjectURL(f);a.download=f.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
addEventListener('online',()=>sincronizar());
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')sincronizar()});
pintar();sincronizar();
