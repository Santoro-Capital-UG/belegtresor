/* Read-only check of the BEDI references used by the BelegTresor export.
 * Never extract archive contents to disk. Read the directory and the two
 * small metadata files only. A matching name is not proof of invoice content.
 */
import {crc32,DATEV_EXTF_COLUMNS} from './core.js';

const MiB=1024*1024;
const NS='http://xml.datev.de/bedi/tps/document/v06.0';
const XSI='http://www.w3.org/2001/XMLSchema-instance';
const guid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const idPattern=new RegExp('^'+guid+'$','i');
const bediPattern=new RegExp('^BEDI\\s+"('+guid+')"\\s*$','i');
const utf=new TextDecoder('utf-8',{fatal:true});
const badZip='Das ZIP lässt sich nicht eindeutig lesen. Wählen Sie stattdessen die entpackte CSV und document.xml zusammen aus.';
const badCSV='Die CSV enthält einen unvollständigen oder unerwarteten Textbegrenzer.';
const badXML='Bitte wählen Sie eine lesbare document.xml der Version 6.0 mit Dokument-IDs aus.';
const wrongBundle='Bitte wählen Sie genau eine EXTF-CSV und eine document.xml oder ein einziges Belegpaket als ZIP aus.';
const check=(condition,message=badZip)=>{if(!condition)throw Error(message)};
function decode(bytes,what) {
  check(bytes.length>0,what+' ist leer.');
  try{return utf.decode(bytes)}catch{
    if(what==='CSV')return new TextDecoder('windows-1252').decode(bytes);
    throw Error(badXML);
  }
}
function referenceFiles(items){
  const csv=items.filter(entry=>/\.csv$/i.test(entry.name));
  const xml=items.filter(entry=>entry.name.toLowerCase()==='document.xml');
  check(csv.length===1 && xml.length===1,wrongBundle);
  check(csv[0].size<=4*MiB && xml[0].size<=2*MiB,'Für diese Prüfung darf die CSV höchstens 4 MiB und document.xml höchstens 2 MiB groß sein.');
  return [csv[0],xml[0]];
}

async function unpack(file){
  check(file.size<=32*MiB,'Das ZIP ist größer als 32 MiB. Sie können CSV und document.xml auch ohne die Belegdateien öffnen.');
  check(file.size>=22);
  const bytes=async (offset,length)=>{
    check(offset>=0 && length>0 && offset+length<=file.size);
    const data=new Uint8Array(await file.slice(offset,offset+length).arrayBuffer());
    check(data.length===length);
    return data;
  };
  const end=new DataView((await bytes(file.size-22,22)).buffer);
  check(end.getUint32(0,true)===0x06054b50 && !end.getUint32(4,true) && !end.getUint16(20,true));
  const count=end.getUint16(10,true),dirSize=end.getUint32(12,true),offset=end.getUint32(16,true);
  check(count>=2 && count<=2048 && end.getUint16(8,true)===count && dirSize<=2*MiB && offset+dirSize+22===file.size);
  const raw=await bytes(offset,dirSize),view=new DataView(raw.buffer),entries=[],names=new Set();
  for(let i=0,pos=0;i<count;i++){
    check(pos+46<=dirSize && view.getUint32(pos,true)===0x02014b50);
    const word=k=>view.getUint16(pos+k,true),num=k=>view.getUint32(pos+k,true);
    const flags=word(8),method=word(10),crc=num(16),packed=num(20),size=num(24),n=word(28),local=num(42);
    const next=pos+46+n+word(30)+word(32);
    check(next<=dirSize && n>0 && n<=512 && word(34)===0 && local+30+packed<=offset && !(flags&1));
    let name;
    try{name=utf.decode(raw.subarray(pos+46,pos+46+n))}catch{throw Error(badZip)}
    check(!/[\\/\x00-\x1f]/.test(name) && !names.has(name.toLowerCase()) && name!=='.' && name!=='..',
        'Das ZIP benötigt eindeutige Dateinamen ohne Unterordner. Alternativ CSV und document.xml separat öffnen.');
    names.add(name.toLowerCase());
    entries.push({name,flags,method,crc,packed,size,local,n});
    pos=next;
    if(i===count-1)check(pos===dirSize);
  }
  const [csv,xml]=referenceFiles(entries);
  const ordered=[...entries].sort((a,b)=>a.local-b.local);
  for(let i=0;i<ordered.length;i++){
    const entry=ordered[i],{local,n,flags,method,packed,name}=entry;
    const h=new DataView((await bytes(local,30+n)).buffer);
    check(h.getUint32(0,true)===0x04034b50 && h.getUint16(6,true)===flags && h.getUint16(8,true)===method && h.getUint16(26,true)===n);
    check(utf.decode(new Uint8Array(h.buffer,30,n))===name);
    entry.at=local+30+n+h.getUint16(28,true);
    check(entry.at+packed<=(ordered[i+1]?.local??offset));
  }
  async function extract(entry){
    const {size,packed,method,crc,at}=entry;
    check(size>0 && packed>0 && packed<=5*MiB && (method===0||method===8));
    let data=await bytes(at,packed);
    if(method===8){
      const inflated=new Uint8Array(size);
      let used=0,reader;
      try{
        reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
        while(true){
          const {value,done}=await reader.read();
          if(done)break;
          if(used+value.length>size){await reader.cancel();throw Error(badZip)}
          inflated.set(value,used);used+=value.length;
        }
      }catch{throw Error(badZip)}
      check(used===size);
      data=inflated;
    }
    check(data.length===size && crc32(data)===crc);
    return data;
  }
  return {csv:await extract(csv),xml:await extract(xml),docs:new Set(entries.filter(e=>e!==xml && e!==csv && e.size>0 && e.packed>0).map(e=>e.name))};
}

// Quoted semicolons, escaped quotes, CRLF and line breaks inside a value.
function* csvRecords(text){
  let row=[],value='',quoted=false,closed=false,line=1,start=1;
  for(let i=0;i<=text.length;i++){
    const c=i===text.length?'\n':text[i];
    if(quoted){
      if(c==='"' && text[i+1]==='"'){value+='"';i++}
      else if(c==='"'){closed=true;quoted=false}
      else {if(c==='\n')line++;value+=c}
    }else if(c===';'||c==='\n'||c==='\r'){
      row.push(value);value='';closed=false;
      check(row.length<=256,'Unerwartet viele Felder. Bitte das CSV-Format prüfen.');
      if(c!==';'){
        if(row.length>1||row[0].trim())yield {line:start,row};
        if(c==='\r'&&text[i+1]==='\n')i++;
        row=[];line++;start=line;
      }
    }else if(c==='"'){
      check(!closed && value==='',badCSV);
      quoted=true;
    }else{
      check(!closed,badCSV);
      value+=c;
    }
    check(value.length<=32768,'Ein CSV-Feld ist für diese Prüfung zu lang.');
  }
  check(!quoted,badCSV);
}

function documents(xml){
  check(!/<!DOCTYPE|<!ENTITY/i.test(xml),badXML);
  const parsed=new DOMParser().parseFromString(xml,'application/xml');
  const root=parsed.documentElement;
  check(!parsed.querySelector('parsererror') && root.localName==='archive' && root.namespaceURI===NS && root.getAttribute('version')==='6.0',badXML);
  const children=(item,name)=>[...item.children].filter(x=>x.namespaceURI===NS && x.localName===name);
  const sections=children(root,'content');
  check(sections.length===1,badXML);
  const rows=children(sections[0],'document');
  check(rows.length>0&&rows.length<=10000,badXML);
  const docs=new Map();
  for(const node of rows){
    const id=(node.getAttribute('guid')||'').trim().toLowerCase();
    check(idPattern.test(id),'Mindestens eine Dokument-ID in document.xml fehlt oder hat ein anderes Format.');
    check(!docs.has(id),'Eine Dokument-ID kommt in document.xml mehrfach vor. Der Verweis ist mehrdeutig.');
    const names=children(node,'extension')
      .filter(x=>/^(?:[\w-]+:)?File$/.test(x.getAttributeNS(XSI,'type')||''))
      .map(x=>x.getAttribute('name')||'');
    docs.set(id,names);
  }
  return docs;
}

export async function inspectBundle(list,exampleMismatch=false){
  const files=Array.from(list);
  let pack;
  if(files.length===1 && /\.zip$/i.test(files[0].name)){
    pack=await unpack(files[0]);
  }else{
    check(files.length===2,wrongBundle);
    const [csv,xml]=referenceFiles(files);
    pack={csv:new Uint8Array(await csv.arrayBuffer()),xml:new Uint8Array(await xml.arrayBuffer()),docs:null};
  }
  const docs=documents(decode(pack.xml,'document.xml'));
  const iterator=csvRecords(decode(pack.csv,'CSV'));
  const header=iterator.next().value?.row;
  check(header && header[0]==='EXTF' && header[1]==='700' && header[2]==='21' && header[3]==='Buchungsstapel' && header[4]==='13',
    'Dieses Werkzeug unterstützt nur EXTF 700, Buchungsstapel Version 13 mit Semikolon. Prüfen Sie die erste Zeile der CSV.');
  const columns=iterator.next().value?.row;
  check(columns && columns.length===125 && columns[19].trim()===DATEV_EXTF_COLUMNS[19],
    'Erwartet werden 125 Spalten mit „Beleglink“ an Position 20. Prüfen Sie die Kopfzeile und das Trennzeichen.');
  const out={rows:0,matched:0,listed:0,ok:0,issues:[],example:null,hasZip:pack.docs!==null};
  function warn(line,detail){
    if(out.issues.length<20)out.issues.push({line,detail});
  }
  for(const {line,row} of iterator){
    check(++out.rows<=10000,'Bitte mit höchstens 10.000 Buchungszeilen prüfen.');
    if(row.length!==125){warn(line,'Die Zeile hat '+row.length+' statt 125 Feldern. Prüfen Sie Trennzeichen und Anführungszeichen.');continue}
    const field=row[19].trim();
    if(!field){warn(line,'Kein Beleglink. Prüfen Sie, ob diese Buchung einen Beleg erhalten soll.');continue}
    const match=bediPattern.exec(field);
    if(!match){warn(line,'Anderer Linktyp oder unlesbare ID. Unterstützt wird BEDI mit einer GUID in Anführungszeichen.');continue}
    const id=exampleMismatch?'11111111-2222-4333-8444-555555555555':match[1].toLowerCase();
    const names=docs.get(id);
    if(!names){warn(line,'Die ID aus dem Beleglink fehlt in document.xml. Gehören beide Dateien zum selben Export?');continue}
    out.matched++;
    if(!names.length||names.some(n=>!n.trim()||/[\\/\x00-\x1f]/.test(n))){warn(line,'Die ID ist vorhanden, aber ein eindeutiger Dateiname im Format File fehlt.');continue}
    if(new Set(names).size!==names.length){warn(line,'Ein Dateiname steht doppelt am selben Dokument. Prüfen Sie die Dateiverweise.');continue}
    out.listed++;
    if(pack.docs&&names.some(name=>!pack.docs.has(name))){warn(line,'Mindestens eine Belegdatei fehlt, ist leer oder hat im ZIP einen abweichenden Namen. Vergleichen Sie auch Groß- und Kleinschreibung.');continue}
    out.ok++;
    if(!out.example)out.example={line,id,name:names[0],count:names.length};
  }
  check(out.rows>0,'Die CSV enthält keine Buchungszeilen.');
  return out;
}
