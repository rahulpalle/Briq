// Patch the requested Office part so other worksheets, drawings, and document formatting survive.
function scoutEditableOfficeFile(file){
  return file && !file.trash && !file.sharedDocument && !file.responseSourceForm &&
    ['Doc','Sheet','Slide','Drawing'].includes(file.type) && (!file.officeExtension || file.officeExtension===officeDefaults[file.type]);
}

async function scoutWorkbookExcerpt(blob){
  const lib=await chartLibrary('workbook'),book=lib.read(await blob.arrayBuffer(),{type:'array',dense:true,sheetRows:120});
  const excerpts=['Worksheets: '+book.SheetNames.join(', ')];
  const budget=Math.floor(11000/Math.max(1,Math.min(book.SheetNames.length,12)));
  for(const name of book.SheetNames.slice(0,12)){
    const sheet=book.Sheets[name],range=lib.utils.decode_range(sheet['!ref'] || 'A1');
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

async function scoutPatchSheet(pkg,edit){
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
  else if(file.type==='Sheet')await scoutPatchSheet(pkg,edit);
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
