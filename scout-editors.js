// Edits target existing document parts. Preserve relationships, unknown elements and other pages.
function scoutParagraphEdit(body,edit,make,inline,ns){
  const paragraphs=Array.from(body.children).filter(p=>p.localName==='p');
  const find=edit.find;
  const matches=paragraphs.filter(p=>find && Array.from(p.getElementsByTagNameNS(ns,'t'),t=>t.textContent).join('').includes(find));
  const anchor=matches[0];
  if(find && matches.length!==1)throw Error('Choose text in one unique top-level paragraph.');
  const child=(parent,tag)=>{
    const existing=Array.from(parent.children).find(c=>c.localName===tag);
    if(existing)return existing;
    const node=make(tag);parent.prepend(node);return node;
  };
  const value=(parent,tag,val)=>child(parent,tag).setAttributeNS(ns,'w:val',val);
  function paragraph(text){
    const p=make('p'),r=make('r');
    r.append(...inline(text));p.append(r);return p;
  }
  if(edit.operation==='insert_table'){
    const rows=edit.rows;
    if(!Array.isArray(rows) || !rows.length || rows.length>250 || !rows[0]?.length || rows[0].length>24 ||
       !rows.every(row=>Array.isArray(row) && row.length===rows[0].length && row.every(v=>typeof v==='string'||Number.isFinite(v))))
      throw Error('Use a rectangular table with up to 250 rows and 24 columns.');
    const table=make('tbl'),grid=make('tblGrid'),props=make('tblPr'),borders=make('tblBorders');
    for(const edge of ['top','left','bottom','right','insideH','insideV']){
      const b=make(edge);
      for(const [attr,v] of Object.entries({val:'single',sz:'4',color:'C5CBD3'}))b.setAttributeNS(ns,'w:'+attr,v);
      borders.append(b);
    }
    props.append(borders);table.append(props,grid);
    for(const _ of rows[0]){
      const col=make('gridCol');col.setAttributeNS(ns,'w:w',Math.floor(8600/rows[0].length));grid.append(col);
    }
    for(const row of rows){
      const tr=make('tr');
      for(const v of row){
        const cell=make('tc');cell.append(paragraph(String(v)));tr.append(cell);
      }
      table.append(tr);
    }
    if(anchor)anchor.after(table);
    else body.insertBefore(table,Array.from(body.children).find(n=>n.localName==='sectPr') || null);
    return;
  }
  if(!anchor)throw Error('Choose a paragraph to change.');
  if(edit.operation==='insert_paragraph'){
    if(!edit.text?.trim() || !['before','after'].includes(edit.position))throw Error('Choose before or after and provide text.');
    anchor[edit.position](paragraph(edit.text));return;
  }
  const {style}=edit;
  if(['left','center','right','both'].includes(style))value(child(anchor,'pPr'),'jc',style);
  else if(['heading1','heading2','heading3','normal'].includes(style)){
    const level=Number(style.at(-1));
    const props=child(anchor,'pPr');
    value(props,'pStyle',level?'Heading'+level:'Normal');
    value(props,'outlineLvl',level?level-1:9);
    for(const run of anchor.getElementsByTagNameNS(ns,'r')){
      const format=child(run,'rPr');
      value(format,'b',level?1:0);value(format,'sz',level?[0,36,30,26][level]:22);
    }
  }else if(['bold','italic','underline','regular'].includes(style)){
    for(const run of anchor.getElementsByTagNameNS(ns,'r')){
      const props=child(run,'rPr');
      if(['bold','regular'].includes(style))value(props,'b',style==='bold'?1:0);
      if(['italic','regular'].includes(style))value(props,'i',style==='italic'?1:0);
      if(['underline','regular'].includes(style))value(props,'u',style==='underline'?'single':'none');
    }
  }else throw Error('Unsupported paragraph style.');
}

// Restrict formulas to local arithmetic, cell references and pure workbook functions.
// Literal cell writes, including text starting with "=", never invoke this path.
function scoutFormula(text){
  if(typeof text!=='string' || !text.startsWith('=') || text.length>2048)throw Error('Supply a formula beginning with =.');
  const safe=/^(?:SUM|SUMIF|SUMIFS|AVERAGE|AVERAGEIF|COUNT|COUNTA|COUNTIF|COUNTIFS|MIN|MAX|ROUND|ROUNDUP|ROUNDDOWN|ABS|IF|IFERROR|AND|OR|NOT|INDEX|MATCH|VLOOKUP|HLOOKUP|MEDIAN|STDEV|PRODUCT|SUMPRODUCT|LEN|LEFT|RIGHT|CONCATENATE|DAY|MONTH|YEAR|DATE|TODAY|NPV|IRR|PMT)$/i;
  const formula=text.slice(1).trim();
  let rest=formula,depth=0;
  if(!rest)throw Error('Empty formula.');
  while(rest){
    const token=/^(?:"(?:[^"\r\n]|"")*"|[A-Z]+(?=\s*\()|\$?[A-Z]{1,3}\$?[1-9]\d{0,6}\b|\d+(?:\.\d+)?|[+\-*/^%=<>&,:()\s])/i.exec(rest)?.[0];
    if(!token || /^[a-z]+$/i.test(token) && !safe.test(token))throw Error('Use local cell references and supported functions.');
    if(token==='(')depth++;
    if(token===')' && --depth<0)throw Error('Check formula parentheses.');
    rest=rest.slice(token.length);
  }
  if(depth)throw Error('Check formula parentheses.');
  return formula;
}

async function scoutSheetStyle(pkg,style){
  const main='xl/workbook.xml',relsPath=pkg.relPath(main),rels=pkg.doc(relsPath);
  const link=pkg.nodes(rels,'Relationship').find(r=>r.getAttribute('Type')?.endsWith('/styles'));
  const path=link?pkg.target(main,link):'xl/styles.xml';
  // Briq omits the optional style sheet on workbooks with no formatting.
  if(!link){
    if(pkg.parts[path])throw Error('The workbook has an unlinked style sheet.');
    const lib=await chartLibrary('workbook'),book=lib.utils.book_new();
    lib.utils.book_append_sheet(book,lib.utils.aoa_to_sheet([['']]),'Sheet1');
    const base=await editableOfficePackage(new Blob([lib.write(book,{type:'array',bookType:'xlsx'})]));
    pkg.parts[path]=base.parts[path];
    const rel=rels.createElementNS(rels.documentElement.namespaceURI,'Relationship');
    rel.setAttribute('Type',officeRelationships+'/styles');
    rel.setAttribute('Target','styles.xml');
    rel.setAttribute('Id','styles-'+crypto.randomUUID());
    rels.documentElement.append(rel);
    pkg.saveXml(relsPath,rels);
    const typesPath='[Content_Types].xml',types=pkg.doc(typesPath);
    const part=types.createElementNS(types.documentElement.namespaceURI,'Override');
    part.setAttribute('ContentType','application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml');
    part.setAttribute('PartName','/'+path);
    types.documentElement.append(part);
    pkg.saveXml(typesPath,types);
  }
  const doc=pkg.doc(path),formats=pkg.nodes(doc,'cellXfs')[0],fonts=pkg.nodes(doc,'fonts')[0];
  const nums={percent:10,number:4,date:14,integer:1,general:0};
  if(!formats || !fonts || !Object.hasOwn(nums,style) && !['bold','regular','left','center','right'].includes(style))
    throw Error('Choose a supported cell format.');
  const cache=new Map();
  const add=(parent,node)=>{
    const original=Array.from(parent.children).findIndex(child=>child.isEqualNode(node));
    if(original>=0)return original;
    if(parent.children.length>=64000)throw Error('Too many styles in the workbook.');
    parent.append(node);parent.setAttribute('count',parent.children.length);return parent.children.length-1;
  };
  const make=tag=>doc.createElementNS(doc.documentElement.namespaceURI,tag);
  const formatCell=cell=>{
    const index=Number(cell.getAttribute('s') || 0);
    if(!cache.has(index)){
      const format=formats.children[index]?.cloneNode(true);
      if(!format)throw Error('Unknown cell style.');
      if(Object.hasOwn(nums,style)){
        format.setAttribute('numFmtId',nums[style]);format.setAttribute('applyNumberFormat','1');
      }else if(['bold','regular'].includes(style)){
        const font=fonts.children[Number(format.getAttribute('fontId') || 0)]?.cloneNode(true);
        if(!font)throw Error('Unknown workbook font.');
        for(const b of pkg.nodes(font,'b'))b.remove();
        if(style==='bold')font.prepend(make('b'));
        format.setAttribute('fontId',add(fonts,font));format.setAttribute('applyFont','1');
      }else{
        const alignment=pkg.nodes(format,'alignment')[0] || format.insertBefore(make('alignment'),format.firstChild);
        alignment.setAttribute('horizontal',style);format.setAttribute('applyAlignment','1');
      }
      cache.set(index,add(formats,format));
    }
    cell.setAttribute('s',cache.get(index));
  };
  return {formatCell,save:()=>pkg.saveXml(path,doc)};
}

function scoutArrangeSlide(pkg,edit){
  const main='ppt/presentation.xml',doc=pkg.doc(main),slides=pkg.nodes(doc,'sldId');
  const slide=slides[edit.page-1];
  if(!Number.isInteger(edit.page) || !slide)throw Error('Choose an existing slide number.');
  if(edit.operation==='move_slide'){
    if(!Number.isInteger(edit.to) || !slides[edit.to-1])throw Error('Choose an existing slide position.');
    if(edit.to!==edit.page)slides[edit.to-1][edit.to>edit.page?'after':'before'](slide);
    pkg.saveXml(main,doc);return;
  }
  const path=pkg.linked(main,slide),page=pkg.doc(path);
  const matches=pkg.nodes(page,'sp').filter(s=>edit.find && pkg.nodes(s,'t').map(t=>t.textContent).join('').includes(edit.find));
  if(matches.length!==1)throw Error('Choose text in one unique shape on this slide.');
  const sp=matches[0],props=pkg.nodes(sp,'spPr')[0],size=pkg.nodes(doc,'sldSz')[0];
  const {x,y,width,height}=edit;
  const cx=v=>Math.round(v*360000);
  if(!props || !size || ![x,y,width,height].every(v=>Number.isFinite(v) && v>=0) || !width || !height ||
    cx(x+width)>Number(size.getAttribute('cx'))+1 || cx(y+height)>Number(size.getAttribute('cy'))+1)
    throw Error('Keep the text box inside the slide.');
  const make=tag=>page.createElementNS('http://schemas.openxmlformats.org/drawingml/2006/main','a:'+tag);
  const transform=pkg.nodes(props,'xfrm')[0] || props.insertBefore(make('xfrm'),props.firstChild);
  for(const [tag,attrs] of [['off',{x,y}],['ext',{cx:width,cy:height}]]){
    const node=pkg.nodes(transform,tag)[0] || transform.appendChild(make(tag));
    for(const [key,v] of Object.entries(attrs))node.setAttribute(key,cx(v));
  }
  pkg.saveXml(path,page);
}
