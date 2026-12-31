// Patch the requested Office part so other worksheets, drawings, and document formatting survive.
function scoutEditableOfficeFile(file){
  return file && !file.trash && !file.sharedDocument && !file.responseSourceForm &&
    ['Doc','Sheet','Slide','Drawing'].includes(file.type) && (!file.officeExtension || file.officeExtension===officeDefaults[file.type]);
}

async function scoutWorkbookExcerpt(blob,inCall=false){
  const lib=await chartLibrary('workbook'),book=lib.read(await blob.arrayBuffer(),{type:'array',dense:true,sheetRows:inCall?500:120,sheetStubs:inCall});
  const names=inCall?book.SheetNames.filter((_,i)=>!book.Workbook?.Sheets?.[i]?.Hidden):book.SheetNames;
  const excerpts=['Worksheets: '+names.join(', ')];
  const budget=Math.floor(11000/Math.max(1,Math.min(names.length,12)));
  for(const name of names.slice(0,12)){
    const sheet=book.Sheets[name],range=lib.utils.decode_range(sheet['!ref'] || 'A1');
    if(inCall){
      scoutCallCalculate(sheet,lib);
      range.e.r=Math.min(range.e.r,119);
    }
    range.e.c=Math.min(range.e.c,range.s.c+39);
    const rows=lib.utils.sheet_to_json(sheet,{header:1,raw:false,range,blankrows:false});
    excerpts.push(name+'\n'+rows.map(row=>row.join('\t')).join('\n').slice(0,budget));
  }
  return excerpts.join('\n\n');
}

function scoutPatchDocument(pkg,edit){
  const path='word/document.xml',doc=pkg.doc(path),ns=doc.documentElement.namespaceURI;
  if(pkg.parts['word/settings.xml'] && pkg.nodes(pkg.doc('word/settings.xml'),'documentProtection').some(node=>
    ['1','true','on'].includes(node.getAttributeNS(ns,'enforcement'))))throw Error('The document is protected.');
  const body=doc.getElementsByTagNameNS(ns,'body')[0];
  if(!body || (edit.text!==undefined && (typeof edit.text!=='string' || edit.text.length>12000)))throw Error('Invalid document edit.');
  const make=tag=>doc.createElementNS(ns,'w:'+tag);
  const textNode=value=>{
    const node=make('t');node.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
    node.textContent=value;return node;
  };
  const inline=value=>value.split(/(\r\n|[\r\n\t])/).filter(Boolean).map(part=>
    part==='\t'?make('tab'):/^[\r\n]/.test(part)?make('br'):textNode(part));
  if(['insert_table','insert_paragraph','format_paragraph'].includes(edit.operation)){
    scoutParagraphEdit(body,edit,make,inline,ns);
  }else if(edit.operation==='append_text' && edit.text?.trim()){
    const end=Array.from(body.children).find(n=>n.localName==='sectPr') || null;
    for(const line of edit.text.split(/\r\n|[\r\n]/)){
      const p=make('p'),r=make('r');
      r.append(...inline(line));p.append(r);body.insertBefore(p,end);
    }
  }else if(edit.operation==='replace_text' && typeof edit.text==='string' && typeof edit.find==='string' && edit.find.length){
    const matches=[];
    for(const p of body.getElementsByTagNameNS(ns,'p')){
      const nodes=Array.from(p.getElementsByTagNameNS(ns,'t')).filter(n=>n.closest('p')===p || n.parentNode.parentNode===p);
      const text=nodes.map(n=>n.textContent).join(''),start=text.indexOf(edit.find);
      if(start<0)continue;
      if(text.indexOf(edit.find,start+1)>=0 || matches.length)throw Error('That text occurs more than once. Give Scout a longer passage.');
      matches.push({nodes,start,end:start+edit.find.length});
    }
    if(!matches.length)throw Error('That passage is no longer in the document.');
    const {nodes,start,end}=matches[0];
    let offset=0;
    for(const node of nodes){
      const text=node.textContent,next=offset+text.length;
      if(offset<end && next>start){
        const first=offset<=start;
        node.replaceWith(...inline((first?text.slice(0,start-offset)+edit.text:'')+text.slice(Math.max(0,end-offset))));
      }
      offset=next;
    }
  }else throw Error('Choose a document text edit.');
  pkg.saveXml(path,doc);
}

// A worksheet table references cells in place. Never regenerate their values
// from a model's preview (which may be truncated or contain calculated values).
function scoutTableAnswer(text,target,question){
  if(!target || question?.target!==target || question.edit?.operation!=='create_table')return;
  const answer=text.trim().replace(/^(?:please )?(?:use |on |in )?/i,'').replace(/[.!?]$/,'');
  if(question.worksheets){
    const name=answer.replace(/^(?:worksheet|tab) /i,'').replace(/^["“]|["”]$/g,'');
    const worksheet=question.worksheets.find(w=>w.toLowerCase()===name.toLowerCase());
    if(worksheet)return {...question.edit,worksheet};
  }else if(/^[a-z]{1,3}[1-9]\d{0,6}:[a-z]{1,3}[1-9]\d{0,6}$/i.test(answer)){
    return {...question.edit,range:answer};
  }
}

async function scoutSheetTable(pkg,edit){
  const main='xl/workbook.xml',book=pkg.doc(main),tabs=pkg.nodes(book,'sheet');
  function ask(message,worksheets){
    throw Object.assign(Error(message),{tableQuestion:{edit,worksheets}});
  }
  const tab=edit.worksheet?tabs.find(t=>t.getAttribute('name').toLowerCase()===edit.worksheet.toLowerCase()):tabs.length===1 && tabs[0];
  if(!tab){
    const names=tabs.map(t=>t.getAttribute('name'));
    ask('Which worksheet should I use? '+names.join(', ')+'.',names);
  }
  const path=pkg.linked(main,tab),sheet=pkg.doc(path),data=pkg.nodes(sheet,'sheetData')[0];
  if(!data || pkg.nodes(sheet,'sheetProtection').length)throw Error('The worksheet is unavailable or protected.');
  const {utils}=await chartLibrary('workbook');
  const cells=new Map(),columns=new Set(),rows=new Set();
  let top=Infinity,left=Infinity,bottom=-1,right=-1;
  for(const c of pkg.nodes(data,'c')){
    if(!Array.from(c.children).some(n=>n.localName==='f' || n.textContent.trim()))continue;
    const address=c.getAttribute('r');
    if(!address)throw Error('This worksheet has cells without addresses.');
    const at=utils.decode_cell(address);
    cells.set(address,c);columns.add(at.c);rows.add(at.r);
    top=Math.min(top,at.r);left=Math.min(left,at.c);bottom=Math.max(bottom,at.r);right=Math.max(right,at.c);
  }
  if(edit.range){
    if(!/^[A-Z]{1,3}[1-9]\d{0,6}:[A-Z]{1,3}[1-9]\d{0,6}$/i.test(edit.range))throw Error('Which range should I use, for example A1:D20?');
    const {s,e}=utils.decode_range(edit.range.toUpperCase());
    top=s.r;left=s.c;bottom=e.r;right=e.c;
  }else if(!cells.size){
    // A new, empty worksheet gets editable headers and an empty data row.
    await scoutPatchSheet(pkg,{operation:'set_cells',worksheet:edit.worksheet,startCell:'A1',rows:[['Column1','Column2','Column3'],['','','']]});
    return scoutSheetTable(pkg,{...edit,range:'A1:C2'});
  }else if(rows.size!==bottom-top+1 || columns.size!==right-left+1){
    ask('I found separate blocks of data. Which range should become a table? Include the header row, for example A1:D20.');
  }
  if(top<0 || left<0 || bottom<top || right<left || bottom>=1048576 || right>=16384 || right-left>=512)
    throw Error('Choose a worksheet range with up to 512 columns.');
  const ref=utils.encode_range({s:{r:top,c:left},e:{r:bottom,c:right}});
  const overlaps=node=>{
    const {s,e}=utils.decode_range(node.getAttribute('ref'));
    return s.r<=bottom && e.r>=top && s.c<=right && e.c>=left;
  };
  for(const part of pkg.nodes(sheet,'tablePart')){
    const existing=pkg.doc(pkg.linked(path,part)).documentElement;
    if(existing.getAttribute('ref')===ref)throw Error(ref+' is already a table. I left it unchanged.');
    if(overlaps(existing))ask('That range overlaps another table. Which separate range should I use?');
  }
  if(['mergeCell','autoFilter','pivotTableParts'].some(tag=>pkg.nodes(sheet,tag).some(n=>!n.hasAttribute('ref') || overlaps(n))) ||
     pkg.nodes(sheet,'f').some(n=>n.hasAttribute('ref') && overlaps(n)))
    ask('The range contains merged cells, a filter, a pivot table or a grouped formula. Which other range should I use?');
  const strings=pkg.parts['xl/sharedStrings.xml']?pkg.nodes(pkg.doc('xl/sharedStrings.xml'),'si'):[];
  const headers=[],names=new Set();
  for(let c=left;c<=right;c++){
    const address=utils.encode_cell({r:top,c}),cell=cells.get(address);
    const value=cell?.getAttribute('t')==='s'?strings[Number(cell.textContent)]?.textContent:cell?.textContent;
    if(!value?.trim() || value.length>255 || names.has(value.trim().toLowerCase()) || pkg.nodes(cell,'f').length ||
       !['s','inlineStr','str'].includes(cell.getAttribute('t')))
      ask('I need unique text headers. Check '+address+' or tell me the range that starts with your header row.');
    names.add(value.trim().toLowerCase());headers.push(value);
  }
  const used=new Set(pkg.nodes(book,'definedName').map(n=>n.getAttribute('name')?.toLowerCase()));
  let id=1;
  for(const key of Object.keys(pkg.parts).filter(k=>/^xl\/tables\/[^/]+\.xml$/.test(k))){
    const table=pkg.doc(key).documentElement;
    id=Math.max(id,Number(table.getAttribute('id'))+1);
    used.add(table.getAttribute('displayName')?.toLowerCase());
  }
  while(used.has('table'+id) || pkg.parts['xl/tables/table'+id+'.xml'])id++;
  const tablePath='xl/tables/table'+id+'.xml',ns=data.namespaceURI;
  const create=(parent,tag,attrs={})=>{
    const node=parent.ownerDocument.createElementNS(parent.namespaceURI,tag);
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
    parent.append(node);return node;
  };
  const table=document.implementation.createDocument(ns,'table').documentElement;
  table.setAttribute('id',id);table.setAttribute('name','Table'+id);table.setAttribute('displayName','Table'+id);
  table.setAttribute('ref',ref);table.setAttribute('totalsRowShown','0');
  create(table,'autoFilter',{ref});
  const cols=create(table,'tableColumns',{count:headers.length});
  headers.forEach((name,i)=>create(cols,'tableColumn',{id:i+1,name}));
  create(table,'tableStyleInfo',{name:'TableStyleMedium2',showRowStripes:1,showColumnStripes:0});
  pkg.saveXml(tablePath,table);
  const relsPath=pkg.relPath(path),rels=pkg.parts[relsPath]?pkg.doc(relsPath):document.implementation.createDocument(packageBase+'/relationships','Relationships');
  let rid='rIdTable'+id;
  while(pkg.nodes(rels,'Relationship').some(r=>r.getAttribute('Id')===rid))rid+='x';
  create(rels.documentElement,'Relationship',{Id:rid,Type:officeRelationships+'/table',Target:'/'+tablePath});
  pkg.saveXml(relsPath,rels);
  const types=pkg.doc('[Content_Types].xml');
  create(types.documentElement,'Override',{PartName:'/'+tablePath,ContentType:officeMime+'spreadsheetml.table+xml'});
  pkg.saveXml('[Content_Types].xml',types);
  let parts=pkg.nodes(sheet,'tableParts')[0];
  if(!parts){
    parts=sheet.createElementNS(ns,'tableParts');
    sheet.documentElement.insertBefore(parts,Array.from(sheet.documentElement.children).find(n=>n.localName==='extLst') || null);
  }
  create(parts,'tablePart').setAttributeNS(officeRelationships,'r:id',rid);
  parts.setAttribute('count',parts.children.length);
  pkg.saveXml(path,sheet);
  return ref;
}

async function scoutPatchSheet(pkg,edit){
  if(edit.operation==='create_table')return scoutSheetTable(pkg,edit);
  const append=edit.operation==='append_rows',formula=edit.operation==='set_formula',format=edit.operation==='format_cells';
  let rows=edit.rows,styles;
  if(format){
    if(![edit.height,edit.width].every(v=>Number.isInteger(v) && v>0) || edit.height>500 || edit.width>64)throw Error('Choose up to 500 rows by 64 columns.');
    rows=Array.from({length:edit.height},()=>Array(edit.width).fill(''));
    styles=await scoutSheetStyle(pkg,edit.style);
  }
  if(formula)rows=[[scoutFormula(edit.text)]];
  if((!append && !format && !formula && edit.operation!=='set_cells') || !Array.isArray(rows) || !rows.length || rows.length>500 ||
      !rows.every(row=>Array.isArray(row) && row.length>0 && row.length<=64 && (append || row.length===rows[0].length) &&
        row.every(value=>Number.isFinite(value) || typeof value==='string' && value.length<=12000)))
    throw Error('Supply worksheet rows of text or numbers.');
  const main='xl/workbook.xml',book=pkg.doc(main),tabs=pkg.nodes(book,'sheet');
  const tab=edit.worksheet?tabs.find(s=>s.getAttribute('name').toLowerCase()===edit.worksheet.toLowerCase()):tabs.length===1 && tabs[0];
  if(!tab)throw Error('Choose a worksheet by name: '+tabs.map(s=>s.getAttribute('name')).join(', ')+'.');
  const path=pkg.linked(main,tab),doc=pkg.doc(path),data=pkg.nodes(doc,'sheetData')[0];
  if(!data || pkg.nodes(doc,'sheetProtection').length)throw Error('The worksheet is unavailable or protected.');
  const {utils}=await chartLibrary('workbook');
  const make=tag=>doc.createElementNS(data.namespaceURI,tag);
  const existing=new Map();
  let nextRow=0;
  for(const row of data.children){
    const index=row.hasAttribute('r')?Number(row.getAttribute('r'))-1:nextRow;
    existing.set(index,row);nextRow=index+1;
  }
  let start;
  if(append){
    let last=-1;
    for(const [index,row] of existing)if(Array.from(row.children).some(c=>c.localName==='c' && c.children.length))last=Math.max(last,index);
    start={r:last+1,c:0};
  }else{
    if(typeof edit.startCell!=='string' || !/^[A-Z]{1,3}[1-9]\d{0,6}$/i.test(edit.startCell))throw Error('Choose a valid starting cell.');
    start=utils.decode_cell(edit.startCell.toUpperCase());
  }
  const end={r:start.r+rows.length-1,c:start.c+Math.max(...rows.map(row=>row.length))-1};
  if(end.r>=1048576 || end.c>=16384)throw Error('The edit extends past the edge of the worksheet.');
  const regions=[...pkg.nodes(doc,'mergeCell'),...pkg.nodes(doc,'f').filter(f=>f.hasAttribute('ref'))];
  for(const region of regions){
    const range=utils.decode_range(region.getAttribute('ref'));
    if(range.s.r<=end.r && range.e.r>=start.r && range.s.c<=end.c && range.e.c>=start.c)
      throw Error('Choose cells outside merged cells or grouped formulas.');
  }
  rows.forEach((values,i)=>{
    const r=start.r+i;
    let row=existing.get(r);
    if(!row){
      row=make('row');row.setAttribute('r',String(r+1));
      data.insertBefore(row,Array.from(data.children).find(n=>Number(n.getAttribute('r'))>r+1) || null);
    }
    row.removeAttribute('spans');
    values.forEach((value,j)=>{
      const c=start.c+j,ref=utils.encode_cell({r,c});
      const cells=Array.from(row.children).filter(n=>n.localName==='c');
      let cell=cells.find(n=>n.getAttribute('r')===ref);
      if(!cell){
        cell=make('c');cell.setAttribute('r',ref);
        row.insertBefore(cell,cells.find(n=>utils.decode_cell(n.getAttribute('r')).c>c) || Array.from(row.children).find(n=>n.localName==='extLst') || null);
      }
      if(format){styles.formatCell(cell);return;}
      if(pkg.nodes(cell,'f').some(f=>f.getAttribute('t')==='shared'))throw Error('Choose cells outside a shared formula.');
      for(const child of Array.from(cell.children))if(['v','is','f'].includes(child.localName))child.remove();
      let content;
      if(formula){
        cell.removeAttribute('t');content=make('f');content.textContent=value;
      }else if(typeof value==='number'){
        cell.setAttribute('t','n');content=make('v');content.textContent=String(value);
      }else{
        cell.setAttribute('t','inlineStr');content=make('is');const t=make('t');
        t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');t.textContent=value;content.append(t);
      }
      cell.prepend(content);
    });
  });
  styles?.save();
  const dimension=pkg.nodes(doc,'dimension')[0];
  if(dimension){
    const range=utils.decode_range(dimension.getAttribute('ref'));
    dimension.setAttribute('ref',utils.encode_range({s:{r:Math.min(range.s.r,start.r),c:Math.min(range.s.c,start.c)},
      e:{r:Math.max(range.e.r,end.r),c:Math.max(range.e.c,end.c)}}));
  }
  pkg.saveXml(path,doc);
  const calc=pkg.nodes(book,'calcPr')[0] || book.documentElement.appendChild(book.createElementNS(book.documentElement.namespaceURI,'calcPr'));
  calc.setAttribute('fullCalcOnLoad','1');calc.setAttribute('forceFullCalc','1');
  pkg.saveXml(main,book);
  return utils.encode_range({s:start,e:end});
}

async function scoutEditOfficeFile(file,edit,request,readRoot){
  if(!scoutEditableOfficeFile(file))throw Error('Select an editable workspace document or spreadsheet.');
  const shared=existingSharedId(file);
  if(shared){
    const remote=await roleRequest('file-open',shared);
    if(!['owner','editor'].includes(remote.role))throw Error('This shared file is view only.');
    const user=remote.user,link=workingLink(file,user);
    if(!link || link.version!==remote.contentVersion)throw Error('Open the latest shared version before editing.');
    attachSharedSession(file,user,remote);
  }
  const pkg=await editableOfficePackage(file.officeBlob?await savedOfficeBlob(file):nativeExport[file.type][3](file));
  if(file.type==='Doc')scoutPatchDocument(pkg,edit);
  else if(file.type==='Sheet')request.tableRange=await scoutPatchSheet(pkg,edit);
  else scoutPatchCanvas(pkg,file.type,edit);
  const blob=pkg.blob(),preview=await officeContext(blob,file.type);
  const checkBeforeSave=()=>{
    request.signal.throwIfAborted();
    if(!assistantActionsEnabled())throw Error('Workspace actions are turned off.');
    if(readRoot){
      const root=files.find(f=>f.id===readRoot && !f.trash);
      if(!root || !fileTree(root).some(f=>f.id===file.id && !f.trash))throw Error('The file moved outside the selected folder.');
    }
  };
  checkBeforeSave();
  return commitOfficeBlob({...file,...preview,officeExtension:officeDefaults[file.type]},file,blob,{background:true,scoutEdit:true,checkBeforeSave});
}

// Edit text runs in place to preserve other shapes, slide relationships and styles.
function scoutPatchCanvas(pkg,type,edit){
  const deck=type==='Slide';
  if(deck && ['move_slide','position_shape'].includes(edit.operation))return scoutArrangeSlide(pkg,edit);
  const path='ppt/presentation.xml';
  const pages=deck?pkg.nodes(pkg.doc(path),'sldId').map(node=>pkg.linked(path,node)):['content.xml'];
  if(typeof edit.text!=='string' || edit.text.length>12000)throw Error('Invalid text.');
  if(!deck && edit.operation==='add_shape'){
    const doc=pkg.doc('content.xml'),page=pkg.nodes(doc,'page')[0];
    const {x,y,width,height,shape}=edit;
    if(!page || !['rect','ellipse'].includes(shape) || ![x,y,width,height].every(v=>Number.isFinite(v) && v>=0 && v<=100) || !width || !height)
      throw Error('Choose a rectangle or ellipse and dimensions in centimeters.');
    const ns='urn:oasis:names:tc:opendocument:xmlns:';
    const node=doc.createElementNS(ns+'drawing:1.0','draw:'+shape);
    for(const [key,value] of Object.entries({x,y,width,height}))node.setAttributeNS(ns+'svg-compatible:1.0','svg:'+key,value+'cm');
    const label=doc.createElementNS(ns+'text:1.0','text:p');
    label.textContent=edit.text;node.append(label);page.append(node);
    pkg.saveXml('content.xml',doc);
    return;
  }
  if(edit.operation!=='replace_text' || !edit.find || typeof edit.find!=='string')throw Error('Choose the exact text to replace.');
  let match;
  for(const part of pages){
    const doc=pkg.doc(part);
    for(const p of pkg.nodes(doc,'p')){
      const nodes=[];
      const walker=doc.createTreeWalker(p,NodeFilter.SHOW_TEXT);
      while(walker.nextNode())if(!deck || walker.currentNode.parentNode.localName==='t')nodes.push(walker.currentNode);
      const text=nodes.map(node=>node.data).join('');
      const index=text.indexOf(edit.find);
      if(index<0)continue;
      if(match || text.includes(edit.find,index+1))throw Error('Choose text that occurs only once.');
      match={part,doc,nodes,index};
    }
  }
  if(!match)throw Error('That passage was not found.');
  let offset=0;
  const end=match.index+edit.find.length;
  for(const node of match.nodes){
    const next=offset+node.length;
    if(next>match.index && offset<end)node.data=(offset<=match.index?node.data.slice(0,match.index-offset)+edit.text:'')+node.data.slice(Math.max(0,end-offset));
    offset=next;
  }
  pkg.saveXml(match.part,match.doc);
}
