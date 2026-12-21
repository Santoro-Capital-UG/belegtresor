import {inspectBundle} from './beleglink-core.js';

const $=id=>document.getElementById(id);
const input=$('filelist'),result=$('result'),panel=$('pruefer'),drop=$('drop');
const buttons=[...panel.querySelectorAll('[data-demo]')];
const sample=Uint8Array.from(atob(JSON.parse($('sample').textContent)),x=>x.charCodeAt(0));
let current=0;
function add(parent,tag,text,klass){
  const element=document.createElement(tag);
  element.textContent=text;
  if(klass)element.className=klass;
  parent.append(element);
  return element;
}
function reset(){
  input.value='';
  result.replaceChildren();
  $('actions').hidden=true;
  $('mode').textContent='Bereit';
  panel.removeAttribute('aria-busy');
  for(const button of buttons)button.setAttribute('aria-pressed','false');
}
function report(data){
  const {ok,rows,matched,listed,issues,hasZip,example}=data;
  result.dataset.state=ok===rows?(hasZip?'pass':'partial'):'note';
  const unit=rows===1?'Zeile':'Zeilen';
  add(result,'h3',ok===rows?(hasZip?'Verweise passen zusammen':'IDs und Dateiverweise passen zusammen'):'Bitte '+(rows-ok)+' '+(rows-ok===1?'Zeile':'Zeilen')+' prüfen');
  const list=add(result,'dl','');
  for(const [label,value] of [['Buchungszeilen',rows],['Passende IDs',matched],['Dateiverweise',listed],['Im ZIP gefunden',hasZip?ok:'offen']]){
    const part=add(list,'div','');
    add(part,'dt',label);add(part,'dd',value);
  }
  if(issues.length){
    const warnings=add(result,'ul','');
    for(const item of issues)add(warnings,'li','Zeile '+item.line+' · '+item.detail);
    if(rows-ok>issues.length)add(result,'p','Die ersten '+issues.length+' Hinweise werden angezeigt.');
  }
  if(example){
    const more=add(result,'details','');
    add(more,'summary','Zuordnung in Zeile '+example.line+' ansehen');
    add(more,'p','ID · '+example.id);
    add(more,'p','Datei · '+example.name+(example.count>1?' (und '+(example.count-1)+' weitere)':''));
  }
  if(!hasZip)add(result,'p','Ohne ZIP bleibt offen, ob die genannten Dateien vorliegen.');
  add(result,'p',ok+' von '+rows+' '+unit+' zugeordnet. Beleginhalt und DATEV-Import bleiben ungeprüft.','scope');
}
async function inspect(items,demo){
  const run=++current;
  reset();
  panel.setAttribute('aria-busy','true');
  $('mode').textContent=demo?'Muster':'Eigene Auswahl';
  for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.demo===demo));
  try{
    const data=await inspectBundle(items,demo==='problem');
    if(run!==current)return;
    report(data);
  }catch(e){
    if(run!==current)return;
    result.dataset.state='note';
    add(result,'h3','Auswahl prüfen');
    add(result,'p',e instanceof Error && e.constructor===Error?e.message:'Das Paket lässt sich nicht lesen. Bitte CSV und document.xml einzeln aus dem entpackten Ordner auswählen.');
  }finally{
    if(run===current){
      $('actions').hidden=false;
      panel.removeAttribute('aria-busy');
      if(panel.getBoundingClientRect().top<0||result.getBoundingClientRect().bottom>window.innerHeight)panel.scrollIntoView({block:'start'});
    }
  }
}
input.addEventListener('change',()=>{if(input.files.length)inspect([...input.files])});
for(const button of buttons)button.addEventListener('click',()=>inspect([new File([sample],'muster.zip')],button.dataset.demo));
for(const event of ['dragenter','dragover','dragleave','drop'])window.addEventListener(event,ev=>{
  if(!ev.dataTransfer||!Array.from(ev.dataTransfer.types).includes('Files'))return;
  ev.preventDefault();
  const inside=drop.contains(ev.target);
  drop.classList.toggle('over',inside&&(event==='dragenter'||event==='dragover'));
  if(event==='drop' && inside && ev.dataTransfer.files.length)inspect([...ev.dataTransfer.files]);
});
$('clear').addEventListener('click',()=>{current++;reset();input.focus()});
window.addEventListener('pagehide',()=>{current++;reset()});
if(location.hostname==='belegtresor.com'){
  const sampleLink=document.querySelector('a[download][href$="belegtresor-muster.zip"]');
  sampleLink.href='./samples/belegtresor-muster.zip?download=1';
  sampleLink.removeAttribute('download');
  document.querySelector('[data-offer="belegtresor-pro"]').href='/go/belegtresor-pro?from=beleglink';
}
reset();
