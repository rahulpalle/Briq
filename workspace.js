function workspaceTopWindow() {
  try { if (window.top && window.top !== window) return window.top; } catch {}
  return window;
}
function assignWorkspaceLocation(url) {
  workspaceTopWindow().location.assign(url);
}
function rememberCloudReturn(value) {
  const encoded = JSON.stringify(value);
  try { sessionStorage.setItem('synchronous.cloudReturn', encoded); } catch {}
  try { workspaceTopWindow().sessionStorage.setItem('synchronous.cloudReturn', encoded); } catch {}
}

function trashFile(file) {
  const removed = new Set(fileTree(file).map(item => item.id));
  const trash = { root: file.id, at: Date.now() };
  if (save(files.map(item => removed.has(item.id) ? { ...item, trash } : item)) && removed.has(folder)) navigate('Home');
}

function restoreFile(file) {
  const parent = files.find(item => item.id === file.parent && !item.trash);
  const restored=save(files.map(item => {
    if (item.trash?.root !== file.id) return item;
    const { trash, ...restored } = item;
    if (item.id === file.id && !parent) restored.parent = null;
    return restored;
  }));
  if(restored){
    const notice=element('div','Restored '+file.name+' to '+driveFolderPath(parent?.id)+'.','drive-operation-status');
    notice.setAttribute('role','status');
    $('workspace-content').querySelector('.drive-operation-status')?.remove();
    $('workspace-content').append(notice);
    setTimeout(()=>notice.remove(),4500);
  }
  return restored;
}

function fileTree(file) {
  const tree = [file];
  const seen = new Set([file.id]);
  for (const parent of tree) {
    for (const child of files.filter(item => !item.trash && item.parent === parent.id)) {
      if (!seen.has(child.id)) {
        tree.push(child);
        seen.add(child.id);
      }
    }
  }
  return tree;
}

function manageFile(file, action, applyChange) {
  const dialog = $('file-action-dialog');
  $('file-action-title').textContent = action + ' ' + file.name;
  const form = element('form');
  $('file-action-body').replaceChildren(form);
  let update;
  if (action === 'Rename') {
    const name = field('Name', 'input', file.name, form);
    name.required = true;
    update = () => name.value.trim() && { name: name.value.trim() };
  } else if (action === 'Move') {
    const excluded = new Set(fileTree(file).map(item => item.id));
    const select = field('Destination', 'select', '', form);
    for (const [id, name] of [['', 'Home'], ...files.filter(item => !item.trash && isContainer(item) && !excluded.has(item.id)).map(item => [item.id, item.name])]) {
      const option = element('option', name);
      option.value = id;
      select.append(option);
    }
    select.value = file.parent ?? '';
    update = () => ({ parent: select.value || null });
  } else {
    form.append(element('p', isContainer(file) ? 'Permanently delete this container and its trashed contents?' : 'Permanently delete this file?'));
  }
  const actions = element('div', '', 'actions');
  actions.append(element('button', action, 'primary'), button('Cancel', () => dialog.close()));
  form.append(actions);
  form.onsubmit = async event => {
    event.preventDefault();
    if (action === 'Delete permanently') {
      const targets=files.filter(item=>item.trash?.root===file.id);
      const submit=actions.querySelector('button');submit.disabled=true;
      try {await revokeDeletedShares(targets);}
      catch(e) {workspaceAlert('The file is still in Trash. Its shared link could not be revoked. '+e.message);return;}
      finally {submit.disabled=false;}
      const keys = new Set(targets.flatMap(officeBlobKeys));
      if (!save(files.filter(item => item.trash?.root !== file.id))) return;
      keys.forEach(key => removeUnusedOfficeBlob(key).catch(console.error));
    } else {
      const change = update();
      if(!change)return;
      if(applyChange)applyChange(files.find(item=>item.id===file.id),change);
      else if(!save(files.map(item => item.id === file.id ? { ...item, ...change } : item)))return;
    }
    dialog.close();
  };
  dialog.showModal();
}

function pickWorkspaceFile(title, excluded, choose) {
  chooseLibraryItem(title,files.filter(f=>!f.trash && !excluded.has(f.id)),choose);
}

function chooseLibraryItem(title, candidates, choose) {
  const dialog=$('file-action-dialog'), area=$('file-action-body');
  $('file-action-title').textContent=title;area.replaceChildren();
  const query=field('Find file','input','',area), list=element('div','','note-file-picker');area.append(list);
  function draw() {
    const matches=candidates.filter(f=>f.name.toLowerCase().includes(query.value.toLowerCase()));
    list.replaceChildren(...matches.map(f=>ribbonTool(f.name,types[f.type][0],()=>{
      dialog.close();choose(f);
    },true)));
    if(!matches.length) list.append(element('p','No matching files.'));
  }
  query.oninput=draw;draw();dialog.showModal();query.focus();
}

function duplicateFile(file) {
  const tree = fileTree(file);
  const ids = new Map(tree.map(item => [item.id, crypto.randomUUID()]));
  const copies = tree.map(item => ({
    ...item,
    id: ids.get(item.id),
    name: item === file ? item.name + ' copy' : item.name,
    parent: ids.get(item.parent) ?? item.parent,
    ...(item.responseSourceForm ? {responseSourceForm:ids.get(item.responseSourceForm) || item.responseSourceForm} : {}),
    source: item.source && { ...item.source, id: ids.get(item.source.id) ?? item.source.id },
    ...(item.type==='Chat' ? {content:item.content.map(m=>typeof m==='string'?m:{...m,links:(m.links || []).map(l=>({...l,id:ids.get(l.id) || l.id}))})} : {}),
    ...(item.type==='Chart' ? {content:remapChartSource(item.content,ids)} : {}),
    ...(item.note?.fileIds ? { note:{...item.note,fileIds:item.note.fileIds.map(id=>ids.get(id) || id)} } : {}),
    ...(item.tasks ? {tasks:item.tasks.map(t=>({...t,fileId:ids.get(t.fileId) || t.fileId}))} : {}),
    starred: false
  }));
  save([...files, ...copies]);
}

function exportRecord(file) {
  if (file.type !== 'Chat' || !Object.hasOwn(file,'chatDraft')) return file;
  const {chatDraft, ...conversation} = file;
  return conversation;
}
function exportFormat(file) {
  if (isContainer(file) && fileTree(file).some(item => item.officeBlob)) return ['ZIP', 'zip', 'application/zip'];
  if (file.type === 'Sheet') {
    const csv = workbookSheets(file.content)[0].rows.map(row => row.map(cell => {
      const value = /^[\s]*[=+\-@]/.test(cell) && !/^-?\d+(\.\d+)?$/.test(cell) ? "'" + cell : cell;
      return '"' + value.replaceAll('"', '""') + '"';
    }).join(',')).join('\r\n');
    return ['CSV', 'csv', 'text/csv', csv];
  }
  if (file.type === 'Doc') {
    return ['HTML', 'html', 'text/html', '<!doctype html><meta charset="utf-8"><body>' + documentContent(file).innerHTML + '</body>'];
  }
  if (file.type === 'Snippet') return ['Markdown','md','text/markdown',file.content];
  if (file.type === 'Note') return ['text', 'txt', 'text/plain', noteText(file)];
  if (file.type === 'Drawing' && file.content) return ['SVG', 'svg', 'image/svg+xml', drawingSvg(file.content).outerHTML];
  return ['JSON', 'json', 'application/json', JSON.stringify(isContainer(file) ? fileTree(file).map(exportRecord) : exportRecord(file), null, 2)];
}

async function exportFile(file, useOriginal = false) {
  if(file.responseSourceForm){
    try{
      const blob=await buildResponseWorkbook(await linkedFormRows(file));
      return downloadFile(file.name+'.xlsx',blob.type,blob);
    }catch(error){return workspaceAlert(error.message);}
  }
  if (file.officeBlob) return downloadSavedOfficeFile(file);
  const format = !useOriginal && nativeExport[file.type];
  if (format) {
    const [, extension, mime, build] = format;
    return downloadFile(file.name + '.' + extension, extension === 'odg' ? mime : officeMime + mime, build(file));
  }
  const [, extension, mime, content] = exportFormat(file);
  if (extension === 'zip') {
    const parts = {};
    const manifest = [];
    try {
      for (const item of fileTree(file)) {
        if (!item.officeBlob) { manifest.push(exportRecord(item)); continue; }
        const { officeBlob, officeVersions, officeOriginal, officeVersionNames, ...record } = item;
        const safeName = (item.name || 'Untitled').replace(/[^\p{L}\p{N} ._-]/gu, '_').slice(0, 120);
        const path = 'documents/' + manifest.length + '/' + safeName + '.' + item.officeExtension;
        parts[path] = new Uint8Array(await (await savedOfficeBlob(item)).arrayBuffer());
        manifest.push({ ...record, path });
      }
      parts['workspace.json'] = new TextEncoder().encode(JSON.stringify(manifest, null, 2));
      downloadFile(file.name + '.zip', mime, zipOffice(parts));
    } catch (error) { workspaceAlert('Could not export the folder. ' + error.message); }
    return;
  }
  downloadFile(file.name + '.' + extension, mime, content);
}

function downloadFile(name, mime, content) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = element('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function documentContent(file) {
  const content = element('div');
  if (typeof file.content === 'string') {
    content.append(...file.content.split('\n').map(line => element('div', line)));
    return content;
  }
  const allowed = new Set(['DIV', 'P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'H1', 'H2', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'H3', 'H4', 'H5', 'H6', 'A', 'TABLE', 'TBODY', 'THEAD', 'TR', 'TH', 'TD', 'HR', 'S', 'STRIKE', 'SPAN', 'SUP', 'SUB']);
  const template = document.createElement('template');
  template.innerHTML = file.content?.html ?? '';
  function copy(nodes, target) {
    for (const node of nodes) {
      if (node.nodeType === Node.TEXT_NODE) target.append(node.textContent);
      else if (allowed.has(node.tagName)) {
        const child = element(node.tagName.toLowerCase());
        if(node.tagName==='OL' && /^[1-9]\d{0,8}$/.test(node.getAttribute('start')))child.start=node.start;
        const href = node.getAttribute('href');
        if (node.tagName === 'A' && documentLink(href)) child.setAttribute('href', href);
        preserveDocumentStyle(node, child);
        copy(node.childNodes, child);
        target.append(child);
      } else if (node.tagName === 'FONT') {
        const child = element('span');
        if (documentFonts.includes(node.getAttribute('face'))) child.style.fontFamily = node.getAttribute('face');
        const size = Number(node.getAttribute('size'));
        if (size >= 1 && size <= documentSizes.length) child.style.fontSize = documentSizes[size - 1] + 'pt';
        const color = node.getAttribute('color');
        if (/^#[0-9a-f]{6}$/i.test(color ?? '')) child.style.color = color;
        copy(node.childNodes, child);
        target.append(child);
      }
    }
  }
  copy(template.content.childNodes, content);
  return content;
}

const documentFonts = officeFontFamilies;
const documentSizes = [8, 10, 12, 14, 18, 24, 36];

function preserveDocumentStyle(node, child) {
  const style = node.style;
  const family = style.fontFamily.replace(/["']/g, '');
  if (documentFonts.includes(family)) child.style.fontFamily = family;
  if (/^\d+(?:\.\d+)?(?:pt|px)$/.test(style.fontSize) && parseFloat(style.fontSize) <= 72) child.style.fontSize = style.fontSize;
  for (const property of ['color', 'backgroundColor']) {
    if (/^(?:#[0-9a-f]{3}|#[0-9a-f]{6}|rgba?\([\d., %]+\))$/i.test(style[property])) child.style[property] = style[property];
  }
  if (['left', 'center', 'right', 'justify'].includes(style.textAlign)) child.style.textAlign = style.textAlign;
  if (['1', '1.15', '1.5', '2'].includes(style.lineHeight)) child.style.lineHeight = style.lineHeight;
  if (/^(?:[1-9]|[1-9]\d|1[0-9]{2})px$/.test(style.marginInlineStart || style.marginLeft)) child.style.marginInlineStart = style.marginInlineStart || style.marginLeft;
}

function documentLink(value) {
  try { return ['http:', 'https:', 'mailto:'].includes(new URL(value).protocol); } catch { return false; }
}

function documentEditor(file, form) {
  const page = documentContent(file);
  page.className = 'document-page';
  page.contentEditable = 'true';
  page.setAttribute('role', 'textbox');
  page.setAttribute('aria-label', 'Document content');
  page.setAttribute('aria-multiline', 'true');
  const toolbar = element('div', '', 'actions document-toolbar');
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', 'Formatting');
  let bookmark;
  function captureSelection() {
    const selection = window.getSelection();
    if (selection.rangeCount && page.contains(selection.anchorNode) && page.contains(selection.focusNode)) {
      bookmark = selection.getRangeAt(0).cloneRange();
    }
  }
  page.addEventListener('mouseup', captureSelection);
  page.addEventListener('keyup', captureSelection);
  page.addEventListener('input', captureSelection);
  function focusSelection() {
    const selection = window.getSelection();
    const range = selection.rangeCount && page.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : bookmark;
    page.focus();
    if (range && page.contains(range.commonAncestorContainer)) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }
  function command(action, value, css = false) {
    focusSelection();
    document.execCommand('styleWithCSS', false, css);
    document.execCommand(action, false, value);
    captureSelection();
    refreshOutline();
  }
  function tool(label, click, name) {
    const control = button(name ? '' : label, click, 'document-tool');
    if (name) control.append(outlineIcon(name));
    control.title = label;
    control.setAttribute('aria-label', label);
    control.addEventListener('mousedown', event => { captureSelection(); event.preventDefault(); });
    toolbar.append(control);
    return control;
  }
  function picker(label, choices, change) {
    const control = element('select');
    control.title = label;
    control.setAttribute('aria-label', label);
    for (const [value, text] of choices) {
      const option = element('option', text);
      option.value = value;
      control.append(option);
    }
    control.addEventListener('mousedown', captureSelection);
    control.onchange = () => { if (control.value) change(control.value); };
    toolbar.append(control);
    return control;
  }

  const findBar = element('div', '', 'document-find');
  findBar.hidden = true;
  const search = field('Find in document', 'input', '', findBar);
  search.type = 'search';
  const findStatus = element('span');
  findStatus.setAttribute('role', 'status');
  let matchIndex = 0;
  function findMatch(direction = 0) {
    const query = search.value.trim();
    const matches = [];
    if (query) {
      const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.data.toLowerCase();
        const term = query.toLowerCase();
        for (let offset = text.indexOf(term); offset >= 0; offset = text.indexOf(term, offset + term.length)) {
          matches.push([node, offset]);
        }
      }
    }
    if (!matches.length) {
      findStatus.textContent = query ? 'No matches' : '';
      return;
    }
    matchIndex = ((matchIndex + direction) % matches.length + matches.length) % matches.length;
    const [node, offset] = matches[matchIndex];
    const range = document.createRange();
    range.setStart(node, offset);
    range.setEnd(node, offset + query.length);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    bookmark = range.cloneRange();
    node.parentElement.scrollIntoView({ block: 'nearest' });
    findStatus.textContent = (matchIndex + 1) + ' / ' + matches.length;
  }
  search.oninput = () => { matchIndex = 0; findMatch(); };
  search.onkeydown = event => {
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();findBar.hidden=true;focusSelection();return;}
    if (event.key !== 'Enter') return;
    event.preventDefault();
    findMatch(event.shiftKey ? -1 : 1);
  };
  findBar.append(button('Previous', () => findMatch(-1)), button('Next', () => findMatch(1)), findStatus,
    button('Close', () => { findBar.hidden = true; focusSelection(); }));
  tool('Find in document', () => {
    findBar.hidden = !findBar.hidden;
    if (!findBar.hidden) search.focus();
  }, 'find');
  let plainPaste;
  page.addEventListener('blur',()=>{plainPaste=undefined;});
  page.addEventListener('pointerdown',()=>{plainPaste=undefined;});
  page.addEventListener('keydown',event=>{
    if(!['Shift','Meta','Control','Alt'].includes(event.key))plainPaste=undefined;
    if(event.ctrlKey===event.metaKey || event.altKey || event.isComposing)return;
    const key=event.key.toLowerCase();
    if(key==='v' && event.shiftKey){
      // Prefer the browser paste event. Some platforms only deliver the shortcut.
      const request=plainPaste={applied:false};
      setTimeout(async()=>{
        if(plainPaste!==request)return;
        let blocked=false;
        try{
          const value=await navigator.clipboard.readText();
          if(plainPaste===request && document.activeElement===page){
            request.applied=true;
            if(value)command('insertText',value);
          }
        }catch{blocked=true;}
        setTimeout(()=>{
          if(plainPaste!==request)return;
          plainPaste=undefined;
          if(blocked)summary.textContent='Allow clipboard access or use Paste and Match Style in the browser’s Edit menu.';
        },250);
      },60);
    } else if(key==='f' && !event.shiftKey){
      event.preventDefault();findBar.hidden=false;search.focus();search.select();
    } else if(key==='z' || (!event.shiftKey && ['y','b','i','u'].includes(key))){
      event.preventDefault();
      command(key==='z' ? (event.shiftKey?'redo':'undo') : {y:'redo',b:'bold',i:'italic',u:'underline'}[key]);
    }
  });
  tool('Undo', () => command('undo'), 'undo');
  tool('Redo', () => command('redo'), 'redo');
  tool('Print document', () => window.print(), 'print');
  picker('Zoom', [['1', '100%'], ['.75', '75%'], ['.9', '90%'], ['1.15', '115%'], ['1.25', '125%']], value => { page.style.zoom = value; });
  picker('Paragraph style', [['', 'Style'], ['p', 'Paragraph'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3'], ['blockquote', 'Quote']],
    value => command('formatBlock', value));
  picker('Font family', [['', 'Font'], ...documentFonts.map(name => [name, name])], value => command('fontName', value));
  picker('Font size', [['', 'Size'], ...documentSizes.map((points, index) => [String(index + 1), points + ' pt'])],
    value => command('fontSize', value));
  for (const [label, action, name] of [
    ['Bold', 'bold', 'bold'], ['Italic', 'italic', 'italic'], ['Underline', 'underline', 'underline'],
    ['Strikethrough', 'strikeThrough', 'strike'], ['Bullets', 'insertUnorderedList', 'bullets'],
    ['Numbered list', 'insertOrderedList', 'numbered'], ['Increase indent', 'indent', 'indent'],
    ['Decrease indent', 'outdent', 'outdent'], ['Clear formatting', 'removeFormat', 'clear'],
    ['Horizontal rule', 'insertHorizontalRule', 'rule']
  ]) tool(label, () => command(action), name);
  picker('Alignment', [['', 'Alignment'], ['justifyLeft', 'Align left'], ['justifyCenter', 'Center'], ['justifyRight', 'Align right'], ['justifyFull', 'Justify']],
    value => command(value, null, true));
  picker('Line spacing', [['', 'Line spacing'], ['1', 'Single'], ['1.15', '1.15 spacing'], ['1.5', '1.5 spacing'], ['2', 'Double']], value => {
    focusSelection();
    const selection = window.getSelection();
    if (!selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    const blocks = [...page.querySelectorAll('p,div,h1,h2,h3,li,blockquote')].filter(block => range.intersectsNode(block));
    if (!blocks.length) {
      command('formatBlock', 'p');
      const parent = window.getSelection().anchorNode?.parentElement?.closest('p');
      if (parent && page.contains(parent)) blocks.push(parent);
    }
    for (const block of blocks) block.style.lineHeight = value;
    page.dispatchEvent(new Event('input', { bubbles: true }));
  });
  for (const [label, action, defaultColor, symbol] of [
    ['Text color', 'foreColor', '#ffffff', 'A'], ['Highlight color', 'hiliteColor', '#454545', '▰']
  ]) {
    const wrapper = element('label', symbol, 'document-color');
    wrapper.title = label;
    const control = element('input');
    control.type = 'color';
    control.value = defaultColor;
    control.setAttribute('aria-label', label);
    control.addEventListener('mousedown', captureSelection);
    control.onchange = () => command(action, control.value, true);
    wrapper.append(control);
    toolbar.append(wrapper);
  }
  tool('Insert link', async () => {
    const href = await workspacePrompt('Link URL');
    if (!href || !documentLink(href)) return;
    focusSelection();
    const selection = window.getSelection();
    if (selection.isCollapsed || !page.contains(selection.anchorNode)) {
      const link = element('a', href);
      link.href = href;
      command('insertHTML', link.outerHTML);
    } else command('createLink', href);
  }, 'link');
  tool('Insert table', async () => {
    const size = await chooseTableSize();
    if (!size) { focusSelection(); return; }
    const row = '<tr>' + '<td><br></td>'.repeat(size.columns) + '</tr>';
    const previousTables = new Set(page.querySelectorAll('table'));
    command('insertHTML', '<table><tbody>' + row.repeat(size.rows) + '</tbody></table><p><br></p>');
    const firstCell = [...page.querySelectorAll('table')].find(table => !previousTables.has(table))?.rows[0]?.cells[0];
    if (firstCell) {
      window.getSelection().collapse(firstCell, 0);
      captureSelection();
    }
  }, 'sheet');
  const summary = element('p', '', 'document-summary');
  summary.setAttribute('aria-live', 'polite');
  tool('Quick summary', () => {
    const text = page.innerText.trim();
    summary.textContent = text ? text.split(/(?<=[.!?])\s+|\n+/).filter(Boolean).slice(0, 3).join(' ') : 'Add document text to summarize.';
  }, 'summary');
  const outline = element('nav', '', 'document-outline');
  outline.hidden = true;
  outline.setAttribute('aria-label', 'Document outline');
  function refreshOutline() {
    outline.replaceChildren(element('strong', 'Outline'));
    for (const heading of page.querySelectorAll('h1,h2,h3')) {
      if (!heading.textContent.trim()) continue;
      outline.append(button(heading.textContent, () => heading.scrollIntoView({ block: 'center' }), 'outline-' + heading.tagName.toLowerCase()));
    }
  }
  page.addEventListener('input', refreshOutline);
  page.addEventListener('paste', event => {
    event.preventDefault();
    const text=event.clipboardData?.getData('text/plain');
    if(plainPaste){
      const applied=plainPaste.applied;
      plainPaste=undefined;
      if(!applied && text)command('insertText',text);
      return;
    }
    const html=event.clipboardData?.getData('text/html');
    const safe=html && documentContent({content:{html}}).innerHTML;
    if(safe)command('insertHTML',safe);
    else if(text)command('insertText',text);
  });
  page.addEventListener('drop', event => event.preventDefault());
  const writingArea = element('div', '', 'document-layout document-outline-hidden');
  writingArea.append(outline, page);
  form.classList.add('document-surface');
  form.append(toolbar, findBar, summary, writingArea);
  const toggleOutline = tool('Toggle outline', () => {
    outline.hidden = !outline.hidden;
    writingArea.classList.toggle('document-outline-hidden', outline.hidden);
    toggleOutline.setAttribute('aria-pressed', String(!outline.hidden));
  }, 'panel');
  toggleOutline.setAttribute('aria-pressed', 'false');
  refreshOutline();
  const read=()=>({html:documentContent({content:{html:page.innerHTML}}).innerHTML});
  read.scoutSelection=()=>{
    captureSelection();
    const range=bookmark?.cloneRange();
    if(!range || range.collapsed || !page.contains(range.commonAncestorContainer))
      throw Error('Highlight the text you want Scout to edit.');
    return {kind:'text',text:range.toString(),range};
  };
  read.applyScout=(target,replacement)=>{
    if(!page.contains(target.range.commonAncestorContainer) || target.range.toString()!==target.text)
      throw Error('The selected text changed. Select it again and retry.');
    bookmark=target.range;
    page.focus();
    const selection=window.getSelection();
    selection.removeAllRanges();selection.addRange(bookmark);
    if(!document.execCommand('insertText',false,replacement))throw Error('The editor could not replace the selected text.');
    captureSelection();refreshOutline();
  };
  return read;
}

function drawingSvg(strokes) {
  const ns = 'http://www.w3.org/2000/svg';
  const canvas = document.createElementNS(ns, 'svg');
  canvas.setAttribute('xmlns', ns);
  canvas.setAttribute('viewBox', '0 0 720 420');
  canvas.setAttribute('class', 'drawing-canvas');
  canvas.setAttribute('aria-label', 'Drawing canvas');
  canvas.style.background = '#000';
  for (const stroke of strokes) {
    const line = document.createElementNS(ns, 'polyline');
    line.setAttribute('points', (Array.isArray(stroke) ? stroke : stroke.points).map(([x, y]) => x + ',' + y).join(' '));
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', /^#[0-9a-f]{6}$/i.test(stroke.color) ? stroke.color : '#ffffff');
    line.setAttribute('stroke-width', String(stroke.width ?? 2));
    line.setAttribute('stroke-linecap', 'round');
    canvas.append(line);
  }
  return canvas;
}

function drawingEditor(file, form) {
  const strokes = structuredClone(file.content || []);
  const surface = element('div');
  surface.tabIndex=0;
  surface.setAttribute('role','group');
  surface.setAttribute('aria-label','Drawing canvas');
  const toolbar = element('div','','sketch-controls');
  let pointer, start;
  let mode = 'Pen';
  let width = 2;
  const ink = element('input');ink.type='color';ink.value='#ffffff';ink.setAttribute('aria-label','Ink color');
  const redo = [];
  const tools = new Map();
  const undoButton = ribbonTool('Undo drawing','undo',() => { redo.push(strokes.pop()); draw(); changed(); });
  const redoButton = ribbonTool('Redo drawing','redo',() => { strokes.push(redo.pop()); draw(); changed(); });
  surface.onkeydown=event=>{
    if(event.ctrlKey===event.metaKey || event.altKey || event.isComposing || pointer!==undefined)return;
    const key=event.key.toLowerCase();
    if(key!=='z' && (key!=='y' || event.shiftKey))return;
    event.preventDefault();
    (key==='y' || event.shiftKey ? redoButton : undoButton).click();
  };
  for (const [label,glyph] of [['Pen','drawing'],['Line','line'],['Rectangle','rectangle'],['Ellipse','ellipse']]) {
    tools.set(label,ribbonTool(label,glyph,() => { mode = label; draw(); }));
  }
  const thickness = ribbonSelect('Stroke width',['1 px','2 px','4 px','8 px','12 px'],value => { width = parseInt(value); });
  thickness.value = '2 px';
  const palette=element('div','','sketch-palette');
  palette.setAttribute('role','toolbar');palette.setAttribute('aria-label','Sketch tools');
  const styleMenu=libraryPopup('Stroke settings','paint');
  const line=element('label','Stroke width'),color=element('label','Ink color');
  line.append(thickness);color.append(ink);styleMenu.panel.append(line,color);
  palette.append(...tools.values(),styleMenu.trigger,styleMenu.panel,undoButton,redoButton);
  toolbar.append(palette);
  function changed() { form.dispatchEvent(new Event('input',{bubbles:true})); }
  function draw() {
    surface.replaceChildren(drawingSvg(strokes));
    for (const [label,control] of tools) control.setAttribute('aria-pressed',String(label === mode));
    undoButton.disabled = !strokes.length;
    redoButton.disabled = !redo.length;
  }
  function point(event) {
    const svg = surface.firstElementChild;
    const coordinates = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
    return [coordinates.x, coordinates.y];
  }
  surface.onpointerdown = event => {
    if (pointer !== undefined || event.button !== 0) return;
    surface.focus({preventScroll:true});
    pointer = event.pointerId;
    start = point(event);
    surface.setPointerCapture(pointer);
    strokes.push({points:[start,start],width,color:ink.value});
    redo.length = 0;
    draw();
    changed();
  };
  surface.onpointermove = event => {
    if (pointer !== event.pointerId) return;
    const stroke = strokes.at(-1);
    const end = point(event);
    const [x,y] = start;
    const [dx,dy] = [end[0]-x,end[1]-y];
    if (mode === 'Pen') stroke.points.push(end);
    if (mode === 'Line') stroke.points = [start,end];
    if (mode === 'Rectangle') stroke.points = [start,[end[0],y],end,[x,end[1]],start];
    if (mode === 'Ellipse') stroke.points = Array.from({length:65},(_,index) => {
      const angle = Math.PI * index / 32;
      return [x + dx * (1 + Math.cos(angle))/2,y + dy * (1 + Math.sin(angle))/2];
    });
    surface.firstElementChild.lastElementChild.setAttribute('points',stroke.points.map(p => p.join(',')).join(' '));
  };
  surface.onlostpointercapture = () => { pointer = undefined; changed(); };
  draw();
  form.append(toolbar, surface);
  return () => strokes;
}

const recordsKey = 'synchronous.records';
let workspaceRecords = JSON.parse(workspaceStorage.getItem(recordsKey) ?? '[]');

function isDraftView(page) {
  return page === 'Email' || page === 'Drafts';
}

function localRecordsFor(page) {
  const records = workspaceRecords.filter(record => isDraftView(page) ? record.type === 'draft' :
    page === 'Meetings' ? record.type === 'meeting' : record.type !== 'draft');
  const byStart = (a, b) => (a.when || '').localeCompare(b.when || '');
  if (page !== 'Scheduled') return records.sort(byStart);
  const now = new Date();
  const horizon = new Date(now);
  horizon.setFullYear(horizon.getFullYear() + 1);
  const upcoming = [];
  for (const record of records) {
    if (!record.series && !record.repeat) {
      if (calendarDate(record.end || record.when) >= now) upcoming.push(record);
    } else {
      const last = calendarDate(record.when) >= horizon ? new Date(calendarDate(record.when).getTime() + 86400000) : horizon;
      try {
        const next = calendarOccurrences(record, now, last).sort((a,b) => byStart(a.item,b.item))[0];
        if (next) upcoming.push({ ...next.item, scheduleOccurrence: next.key });
      } catch (error) { console.warn('Unable to expand schedule', error.message); }
    }
  }
  return upcoming.sort(byStart);
}

function emailImportButton(openDraft, allowAttachments = false) {
  const input = element('input');
  input.type = 'file';
  input.accept = '.eml,.txt,message/rfc822,text/plain';
  const trigger = ribbonTool('Import email', 'import', () => input.click());
  input.onchange = async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    trigger.disabled = true;
    try {
      if (file.size > 16 * 1024 * 1024) throw Error('Choose an email file under 16 MiB.');
      if (/\.txt$/i.test(file.name)) {
        const body = await file.text();
        if (trigger.isConnected) openDraft({subject:file.name.slice(0,-4), body});
        return;
      }
      const mail = await PostalMimeLibrary.default.parse(await file.arrayBuffer());
      if (!mail.headers.length) throw Error('Choose an EML email or a plain text file.');
      if (mail.attachments.length && !allowAttachments &&
          !await workspaceConfirm('Local drafts support message text only. Import this email without its attachments?', 'Import text')) return;
      const recipients = mail.to || [];
      if (trigger.isConnected) openDraft({
        subject:mail.subject || '',
        to:recipients.flatMap(entry => entry.group || [entry]).map(entry => entry.address).filter(Boolean).join(', '),
        body:mail.text || plainMail({html:true, body:mail.html}),
        attachments:allowAttachments ? mail.attachments.map(part => new File([part.content],part.filename || 'Attachment',{type:part.mimeType})) : []
      });
    } catch (error) { workspaceAlert(error.message || 'Could not import this email.'); }
    finally { trigger.disabled = false; }
  };
  return trigger;
}

function toolbarChoiceMenu(label, glyph, choices, onChange) {
  const {trigger,panel} = libraryPopup(label,glyph);
  const options = choices.map((choice,index) => {
    const option = button(choice, () => {
      options.forEach(other => other.setAttribute('aria-pressed',String(other === option)));
      trigger.classList.toggle('is-filtered',index !== 0);
      trigger.title = label + ' · ' + choice;
      panel.hidePopover();
      onChange(index);
    });
    option.setAttribute('aria-pressed',String(index === 0));
    return option;
  });
  panel.append(...options);
  return [trigger,panel];
}

function communicationEmpty(icon,title,description,actions=[]) {
  const state=element('div','','comm-empty'), mark=element('div','','comm-empty-mark');
  mark.append(outlineIcon(icon));state.append(mark,element('h2',title),element('p',description));
  if(actions.length){const bar=element('div','','comm-empty-actions');bar.append(...actions);state.append(bar)}
  return state;
}

function mountCommunicationActions(owner,tools) {
  if (!owner.isConnected || !$('local-workspace').contains(owner)) return;
  tools.classList.add('comm-context-actions');
  tools.dataset.section=view;
  $('collection-actions').replaceChildren(tools);
}

async function renderLocalMail(page,host) {
  const root=element('section','','comm-page'), actions=element('div','','comm-tools');
  const count=element('small','','comm-list-count');
  host.append(root);
  const accounts = await getMailAccounts();
  if (!root.isConnected) return;
  if (!accounts.some(account => account.connected)) {
    mountCommunicationActions(root,actions);
    root.append(disconnectedInbox(accounts));
    return;
  }
  const compose=()=>editRecord({type:'draft'});
  const create=pageCreate('New draft','draft',compose);
  const imported=emailImportButton(mail=>editRecord({type:'draft',title:mail.subject,recipient:mail.to,body:mail.body}));
  imported.className='';imported.textContent='Import email';
  const menu=libraryPopup('More email actions','more');
  const folderSetting=element('label','Folder','mail-location-setting');
  folderSetting.append(accountSelect('Mail folders',{inbox:'Inbox',drafts:'Drafts'},'drafts',choice=>openMailFolder(choice)));
  menu.panel.append(folderSetting);
  getMailAccounts().then(accounts=>{
    const choices=accounts.filter(account=>account.connected);
    if (!root.isConnected || !choices.length) return;
    const setting=element('label','Draft mailbox');
    setting.append(accountSelect('Draft mailbox',{local:'On this device',...Object.fromEntries(choices.map(account=>[account.provider,cloudApps[account.provider]]))},'local',value=>{if(value!=='local')openMailFolder('drafts',value);}));
    menu.panel.prepend(setting);
  });
  imported.addEventListener('click',()=>menu.panel.hidePopover());
  const list=element('div','','comm-mail-list'), surface=element('div','','comm-mail-surface'), reader=element('article','','comm-reader');
  const records=localRecordsFor('Drafts');
  const search=element('input');search.type='search';search.placeholder='Search drafts';search.setAttribute('aria-label','Search drafts');
  const searchRow=toolbarSearch(search), searchToggle=pageSearchToggle(searchRow);
  let recipientFilter=0,order=0,selected;
  function visible(){
    const term=search.value.trim().toLowerCase();
    return records.filter(r=>(!recipientFilter||Boolean(r.recipient?.trim())===(recipientFilter===1))&&
      [r.recipient,r.body,r.title].some(text=>String(text||'').toLowerCase().includes(term)))
      .sort((a,b)=>(order?-1:1)*libraryCollator.compare(a.title||'',b.title||''));
  }
  function show(r,drill){
    selected=r.id;
    for(const b of list.querySelectorAll('button[data-id]'))b.setAttribute('aria-pressed',String(b.dataset.id===r.id));
    reader.replaceChildren();
    const back=button('All drafts',()=>{surface.classList.remove('drill');list.querySelector('[aria-pressed=true]')?.focus()},'comm-back');
    const meta=element('header','','comm-reader-actions'),secondary=libraryPopup('Draft actions','more');
    secondary.panel.append(button('Create linked task',()=>{secondary.panel.hidePopover();sourceTaskDialog({kind:'record',id:r.id,name:r.title||'Untitled draft'})}));
    meta.append(back,button('Edit draft',()=>editRecord(r)),secondary.trigger,secondary.panel);
    reader.append(meta,element('h1',r.title||'Untitled draft'),element('small',r.recipient?'To '+r.recipient:'No recipient'),element('p',r.body||'Empty draft','comm-mail-body'));
    if(drill)surface.classList.add('drill');
  }
  function draw(){
    const matches=visible(),grid=surface.classList.contains('record-grid');
    surface.replaceChildren();surface.classList.remove('drill');
    count.textContent=matches.length+' '+(matches.length===1?'draft':'drafts');
    if(!matches.length){const searching=search.value.trim()||recipientFilter;
      surface.append(communicationEmpty(searching?'find':'draft',searching?'No matching drafts':'No drafts yet',searching?'Try another search or clear the filters.':'Write a draft and pick it up later on this device.',searching?[button('Clear filters',()=>{search.value='';recipientFilter=0;filter.value='0';draw()})]:[button('Write a draft',compose),button('Back to inbox',()=>openMailFolder('inbox'))]));return;}
    list.replaceChildren();
    for(const r of matches){const row=button('',()=>grid?editRecord(r):show(r,true),'comm-mail-row');row.dataset.id=r.id;
      const text=element('div');text.append(element('strong',r.title||'Untitled draft'),element('span',r.recipient||'No recipient'),element('small',r.body||'Empty draft'));row.append(outlineIcon('draft'),text);list.append(row)}
    surface.append(list);if(!grid){surface.append(reader);show(matches.find(r=>r.id===selected)||matches[0],false)}
  }
  const filter=accountSelect('Filter drafts',{'0':'All recipients','1':'With recipients','2':'Without recipients'},'0',value=>{recipientFilter=Number(value);draw()});
  const sort=accountSelect('Sort drafts',{'0':'Subject A–Z','1':'Subject Z–A'},'0',value=>{order=Number(value);draw()});
  for(const [name,field] of [['Filter',filter],['Sort',sort]]){const wrap=element('label',name);wrap.append(field);menu.panel.append(wrap)}
  const layouts=element('div','','comm-layouts');for(const control of recordViewButtons(page,surface)){control.append(element('span',control.title.split(' ')[0]));layouts.append(control)}menu.panel.append(layouts);
  menu.panel.classList.add('comm-display');menu.panel.append(imported,button('Export drafts',()=>{menu.panel.hidePopover();chartExportCsv('Email drafts',[['Subject','To','Body'],...visible().map(r=>[r.title,r.recipient,r.body])])}));
  actions.append(count,searchToggle,create,menu.trigger,menu.panel);mountCommunicationActions(root,actions);
  root.append(searchRow,surface);surface.addEventListener('record-layout',draw);search.oninput=draw;draw();
}

function renderLocalWorkspace(page, host) {
  if (page === 'Scheduled') return renderScheduledAgenda(host);
  const email = isDraftView(page);
  if (page === 'Meetings') { renderMeetings(host); return; }
  if (page === 'Email') {renderMailbox(activeMailbox,host);return;}
  if(email){renderLocalMail(page,host);return;}

}

// Restore only formatting emitted by the draft toolbar. Records may be imported.
function restoreDraftFormatting(editor,html){
  const template=document.createElement('template');
  template.innerHTML=html;
  function copy(node){
    if(node.nodeType===3)return document.createTextNode(node.data);
    const tag=node.localName;
    const out=/^(b|strong|i|em|u|s|strike|div|p|br|ol|ul|li|blockquote|font|span)$/.test(tag)
      ? document.createElement(tag) : document.createDocumentFragment();
    if(tag==='a' && /^https?:\/\//i.test(node.getAttribute('href') || '')){
      const link=document.createElement('a');
      link.href=node.getAttribute('href');
      for(const child of node.childNodes)link.append(copy(child));
      return link;
    }
    if(tag==='font')for(const attr of ['face','size','color']){
      if(node.hasAttribute(attr))out.setAttribute(attr,node.getAttribute(attr));
    }
    if(out.style)for(const prop of ['textAlign','marginLeft','fontFamily','fontSize','color','textDecoration','fontWeight','fontStyle']){
      if(node.style[prop])out.style[prop]=node.style[prop];
    }
    for(const child of node.childNodes)out.append(copy(child));
    return out;
  }
  editor.replaceChildren(copy(template.content));
}

async function editRecord(record, occurrence = null) {
  if (record.type === 'draft' && !workspaceRecords.some(r=>r.type==='draft' && r.id===record.id) &&
      !(await getMailAccounts()).some(account => account.connected)) return openMailConnections();
  if (record.scheduleOccurrence) occurrence = { record: workspaceRecords.find(item => item.id === record.id), key: record.scheduleOccurrence };
  if (!occurrence && record.id && (record.series || record.repeat)) {
    const source = new ICAL.Component(ICAL.parse(record.series || calendarEvent(record)));
    const master = source.getAllSubcomponents('vevent').find(c => !c.hasProperty('recurrence-id'));
    occurrence = { record, key: master.getFirstPropertyValue('dtstart').toString() };
    record = { ...record, ...record.exceptions?.[occurrence.key] };
  }
  const dialog = $('file-action-dialog');
  const email = record.type === 'draft';
  $('file-action-title').textContent = record.appointmentSchedule ? 'Appointment schedule' : { draft: 'Email draft', meeting: 'Meeting', event: 'Calendar event' }[record.type];
  const form = element('form');
  if (record.type === 'event' && !record.appointmentSchedule) form.classList.add('calendar-event-form');
  $('file-action-body').replaceChildren(form);
  const title = field(email ? 'Subject' : 'Title', 'input', record.title ?? '', form);
  title.required = !email;
  const newEvent = form.classList.contains('calendar-event-form') && !record.id && !occurrence;
  title.autofocus = newEvent;
  let refreshTiming, addRoom;
  const allDay = email ? null : field('All day', 'input', '', form);
  if (allDay) { allDay.type = 'checkbox'; allDay.checked = Boolean(record.allDay); }
  const extra = field(email ? 'To' : 'Start', 'input', '', form);
  if (email) extra.multiple = true;
  extra.type = email ? 'email' : allDay.checked ? 'date' : 'datetime-local';
  extra.value = (email ? record.recipient : record.when) ?? '';
  extra.required = !email;
  const end = email ? null : field('End (exclusive for all-day events)', 'input', '', form);
  if (end) {
    end.type = extra.type;
    end.value = record.end ?? '';
    end.oninput = extra.oninput = () => end.setCustomValidity('');
    allDay.onchange = () => {
      for (const input of [extra,end]) {
        const current = input.value;
        input.type = allDay.checked ? 'date' : 'datetime-local';
        input.value = current ? (allDay.checked ? current.slice(0,10) : current.slice(0,10) + 'T09:00') : '';
      }
      end.setCustomValidity('');
    };
  }
  const locationField = email ? null : field('Location', 'input', record.location || '', form);
  const guests = email ? null : field('Guests', 'input', (record.guests || []).join(', '), form);
  let availability, reminder;
  if (guests) {
    guests.type = 'email'; guests.multiple = true; guests.placeholder = 'name@example.com, colleague@example.com';
    availability = field('Show as', 'select', '', form);
    availability.add(new Option('Busy','busy')); availability.add(new Option('Free','free')); availability.value = record.availability || 'busy';
    reminder = field('Calendar invite reminder', 'select', '', form);
    reminder.add(new Option('None',''));
    for (const minutes of [...new Set([0,5,10,15,30,60,1440,...(record.reminder != null ? [record.reminder] : [])])].sort((a,b) => a-b))
      reminder.add(new Option(minutes === 0 ? 'At start' : minutes + ' minutes before', String(minutes)));
    reminder.value = newEvent && record.reminder == null ? String(parseInt(briqPreferences.get('invite'),10) || '') : String(record.reminder ?? '');
    const feedback = element('output');
    feedback.setAttribute('aria-live','polite');
    form.append(button('Find available time', () => {
      if (!extra.value) return extra.reportValidity();
      const slot = findCalendarSlot(record, occurrence, extra.value, end.value, allDay.checked);
      if (!slot) { feedback.textContent = 'No free slot in the next 30 days of this calendar.'; return; }
      const same = extra.value === slot.when;
      extra.value = slot.when; end.value = slot.end; end.setCustomValidity('');
      refreshTiming?.();
      feedback.textContent = same ? 'This time is free on this calendar.' : 'Moved to the next free time on this calendar.';
    }), feedback);
  }
  let repeat;
  if (!email && !occurrence) {
    const label = element('label', 'Repeat');
    repeat = element('select');
    repeat.setAttribute('aria-label', 'Repeat');
    for (const [value,name] of [['','Does not repeat'],['DAILY','Daily'],['WEEKLY','Weekly'],['MONTHLY','Monthly'],['YEARLY','Yearly']]) repeat.add(new Option(name,value));
    repeat.value = record.repeat || '';
    label.append(repeat); form.append(label);
  }
  const body = field(email ? 'Message' : newEvent ? 'Description' : 'Notes', 'textarea', record.body ?? '', form);
  const meetingLink = !email ? field(newEvent ? 'Meetings' : 'Video meeting URL', 'input', '', form) : null;
  if (meetingLink) {
    meetingLink.type = 'url';
    meetingLink.value = record.url ?? '';
    meetingLink.placeholder = 'https://';
    meetingLink.oninput = () => meetingLink.setCustomValidity('');
    if (workspaceHasServer) {
      addRoom = button(newEvent ? 'Add meeting' : 'Add Synchronous meeting', async () => {
        addRoom.disabled=true;
        try {
          const link=await createSynchronousRoom();
          if(!dialog.open || !form.isConnected)return;
          meetingLink.value = link; meetingLink.setCustomValidity('');
          meetingLink.focus();
        } catch (error) {
          if(dialog.open && form.isConnected){meetingLink.setCustomValidity(error.message);meetingLink.reportValidity();}
        } finally {addRoom.disabled=false;}
      });
      form.append(addRoom);
    }
  }
  if (newEvent) {
    meetingLink.placeholder = 'Paste a meeting link';
    refreshTiming = compactEventFields(form,{title,allDay,start:extra,end,guests,meeting:meetingLink,addRoom,place:locationField,description:body});
  }
  function persist(next, close = true) {
    if (record.id && JSON.stringify(occurrence?.record || record) !== JSON.stringify(workspaceRecords.find(item => item.id === record.id))) {
      workspaceAlert('This item changed in another tab. Reopen it before saving.');
      return false;
    }
    const merged = persistRecords(recordsKey,workspaceRecords,next);
    if (!merged) return false;
    workspaceRecords = merged;
    if (close) dialog.close();
    render();
    return true;
  }
  const actions = element('div', '', 'actions');
  const dismiss = button('Cancel', () => dialog.close());
  actions.append(element('button', 'Save', 'primary'), dismiss);
  let draft, draftEditor;
  const copies={};
  if (email) {
    const sheet=element('div','','mail-detail compose-sheet draft-sheet');
    form.replaceWith(sheet);sheet.append(form);
    form.prepend(extra.parentElement);
    extra.autofocus=true;
    draftEditor=composeFields(form,extra,title,body,record,copies,()=>scheduleDraft());
    const {rich}=draftEditor;
    body.removeAttribute('aria-label');
    if(record.draftHtml && record.draftText===body.value)restoreDraftFormatting(rich,record.draftHtml);
    const id = record.id || crypto.randomUUID();
    const attachments=[...(record.draftAttachments || [])];
    draft = () => ({...record,draftAttachments:attachments,id,title:title.value.trim(),recipient:extra.value,body:body.value,
      cc:copies.cc.value,bcc:copies.bcc.value,draftHtml:rich.innerHTML,draftText:body.value});
    let baseline = !record.id && (record.title || record.recipient || record.body) ? '' : JSON.stringify(draft()), timer;
    const feedback = element('span','','draft-save-status');
    feedback.setAttribute('role','status');
    function saveDraft() {
      clearTimeout(timer);
      const next = draft();
      if (JSON.stringify(next) === baseline) return true;
      const records = record.id ? workspaceRecords.map(item => item.id === id ? next : item) : [...workspaceRecords,next];
      if (!persist(records,false)) { feedback.textContent='Could not save draft'; return false; }
      record = next;
      baseline = JSON.stringify(next);
      feedback.textContent=window.betaAccount ? 'Saving to your account…' : 'Draft saved';
      if (window.betaAccount) {
        const checkpoint=baseline;
        betaFlush().then(()=>{if(JSON.stringify(draft())===checkpoint)feedback.textContent='Draft saved';},error=>{feedback.textContent=error.message;});
      }
      return true;
    }
    actions.append(button('Create linked task',()=>{if(saveDraft())sourceTaskDialog({kind:'record',id,name:title.value.trim()||'Untitled draft'})}));
    function scheduleDraft() {
      clearTimeout(timer);
      dismiss.textContent = autosaveEnabled() ? 'Close draft' : 'Cancel';
      if (JSON.stringify(draft()) === baseline) return;
      feedback.textContent = 'Unsaved changes';
      if (autosaveEnabled()) timer = setTimeout(()=>{if(dialog.open && form.isConnected)saveDraft();},autosaveDelay);
    }
    function onBackground() {
      if (document.hidden && dialog.open && autosaveEnabled()) saveDraft();
    }
    function warnOnLeave(event) {
      if (dialog.open && JSON.stringify(draft()) !== baseline) event.preventDefault();
    }
    function beforeDismiss(event) {
      if (autosaveEnabled() && !saveDraft()) event.preventDefault();
    }
    const header = dialog.querySelector('.dialog-top');
    header.addEventListener('submit',beforeDismiss);
    dialog.addEventListener('cancel',beforeDismiss);
    // The footer closes the dialog directly, so commit before its click handler.
    dismiss.addEventListener('click',event=>{
      if (autosaveEnabled() && !saveDraft()) event.stopImmediatePropagation();
    },{capture:true});
    form.addEventListener('input',scheduleDraft);
    window.addEventListener('workspace-autosave-change',scheduleDraft);
    document.addEventListener('visibilitychange',onBackground);
    window.addEventListener('beforeunload',warnOnLeave);
    dialog.addEventListener('close',()=>{
      clearTimeout(timer);
      window.removeEventListener('workspace-autosave-change',scheduleDraft);
      document.removeEventListener('visibilitychange',onBackground);
      window.removeEventListener('beforeunload',warnOnLeave);
      header.removeEventListener('submit',beforeDismiss);
      dialog.removeEventListener('cancel',beforeDismiss);
    },{once:true});
    actions.prepend(autosaveSwitch());
    const upload=element('input');
    upload.type='file';upload.multiple=true;upload.hidden=true;upload.ariaLabel='Attachment files';
    const list=element('div','','mail-attachments');
    const save=actions.querySelector('.primary');
    const status=element('small');
    status.setAttribute('role','alert');
    function drawFiles(){
      list.replaceChildren(...attachments.map((file,index)=>button(file.name+' ×',()=>{
        attachments.splice(index,1);drawFiles();scheduleDraft();
      })));
    }
    async function addFiles(files){
      if(!files.length)return;
      const size=items=>items.reduce((sum,file)=>sum+file.size,0);
      if(files.length+attachments.length>8 || size(files)+size(attachments)>2*1024*1024){
        status.textContent='Choose up to eight files, 2 MiB total.';return;
      }
      save.disabled=true;
      try{
        const items=await Promise.all(files.map(async file=>({
          name:file.name,type:file.type,size:file.size,base64:await fileBase64(file)
        })));
        attachments.push(...items);status.textContent='';drawFiles();scheduleDraft();
      }catch(error){status.textContent=error.message;}
      finally{save.disabled=false;}
    }
    upload.onchange=()=>{addFiles([...upload.files]);upload.value='';};
    drawFiles();
    const picker=composeSpacePicker(addFiles,status,busy=>{save.disabled=busy;});
    form.append(upload,list,status,feedback);
    draftEditor.upload=upload;
    draftEditor.picker=picker;
    scheduleDraft();
  }
  if (email) actions.append(button('Open in mail app', () => {
    if (!extra.reportValidity()) return;
    const recipient = encodeURIComponent(extra.value.trim()).replace(/%40/g,'@');
    const params=new URLSearchParams({subject:title.value,body:body.value});
    for(const key of ['cc','bcc'])if(copies[key].value)params.set(key,copies[key].value);
    window.location.href='mailto:'+recipient+'?'+params.toString().replaceAll('+','%20');
  }));
  const linkedNote = record.noteId && files.find(f=>f.id===record.noteId && !f.trash);
  if(linkedNote) actions.append(button('Open linked note',()=>{dialog.close();openWorkspaceFile(linkedNote);}));
  if (record.id && !email) actions.append(button('Download calendar invite', () => exportCalendarEvent(occurrence?.record || record)));
  if (record.url && safeMeetingUrl(record.url)) {
    actions.append(meetingAnchor(record.meetingArchiveAccess?'Start as host':'Join meeting', organizerMeetingLink(record)));
  } else if (record.type === 'meeting' && record.id && !record.provider) {
    actions.append(button('Join here', async () => {
      try { openNativeMeeting(await ensureBriqMeetingLink(record)); }
      catch (error) { workspaceAlert(error.message || 'Could not start the meeting.'); }
    }));
  }
  if (occurrence) actions.append(button('Delete this occurrence', async () => {
    if (await workspaceConfirm('Delete this occurrence?', 'Delete occurrence')) persist(workspaceRecords.map(r => r.id === record.id ? occurrenceChange(occurrence.record, occurrence.key, null) : r));
  }));
  if (record.id) actions.append(button(occurrence ? 'Delete series' : 'Delete', async () => {
    if (await workspaceConfirm('Delete this saved item?', 'Delete')) persist(workspaceRecords.filter(item => item.id !== record.id));
  }));
  if (record.type === 'meeting' && record.id) {
    actions.append(button('Open meeting notes', () => openMeetingNote(record,title.value.trim() || record.title,body.value)));
    const archivePicker=element('input');
    archivePicker.type='file';archivePicker.accept='.zip,application/zip';archivePicker.hidden=true;
    const importArchive=button('Import meeting archive',()=>archivePicker.click());
    archivePicker.onchange=async()=>{
      const blob=archivePicker.files[0];
      if(!blob || importArchive.disabled)return;
      importArchive.disabled=true;
      try{
        const note=await saveMeetingArchive(occurrence?.record || record,blob);
        if(dialog.open && form.isConnected){dialog.close();openWorkspaceFile(note);}
      }catch(error){workspaceAlert(error.message);}
      finally{archivePicker.value='';importArchive.disabled=false;}
    };
    actions.append(importArchive,archivePicker);
    const archives=files.filter(file=>!file.trash && file.meetingId===(occurrence?.record.id || record.id) && file.meetingArchiveKey);
    for(const archive of archives){
      const open=button(archives.length===1?'Open saved meeting archive':archive.name,()=>{dialog.close();openWorkspaceFile(archive);});
      actions.append(open);
    }
    showAutomaticMeetingArchives(occurrence?.record || record,form);
    actions.append(button('Draft follow-up', () => {
      editRecord({ type: 'draft', title: 'Follow-up · ' + title.value, recipient: (record.guests || []).join(', '), body: 'Thanks for meeting.\n\n' + body.value });
    }));
  }
  form.append(actions);
  if(email){
    const group=element('div','','compose-send-group');
    group.append(actions.querySelector('.primary'));
    const more=[...actions.children];
    actions.replaceChildren(group);
    composeTools(form,actions,draftEditor,draftEditor.upload,draftEditor.picker,'draft',more);
  }
  let creatingRoom=false;
  form.onsubmit = async event => {
    event.preventDefault();
    if(creatingRoom)return;
    if (!email && !title.value.trim()) return title.focus();
    if (end?.value && new Date(end.value) <= new Date(extra.value)) {
      end.setCustomValidity('Enter an end time after the start.');
      end.reportValidity();
      return;
    }
    if (meetingLink?.value && !safeMeetingUrl(meetingLink.value)) {
      meetingLink.setCustomValidity('Enter an HTTPS meeting link.');
      meetingLink.reportValidity();
      return;
    }
    if(record.type==='meeting' && !record.id && !meetingLink.value.trim() && workspaceHasServer){
      creatingRoom=true;
      const submit=event.submitter;
      if(submit)submit.disabled=true;
      try{
        const link=await createSynchronousRoom();
        if(!dialog.open || !form.isConnected)return;
        if(!meetingLink.value.trim())meetingLink.value=link;
      }catch(error){
        if(dialog.open && form.isConnected)workspaceAlert(error.message || 'Meeting service unavailable.');
        return;
      }finally{
        creatingRoom=false;
        if(submit)submit.disabled=false;
      }
      if(!form.reportValidity() || !safeMeetingUrl(meetingLink.value))return;
    }
    const saved = email ? draft() : { ...record, id: record.id ?? crypto.randomUUID(), title: title.value.trim(), body: body.value };
    if (!email) {
      saved.when = extra.value;
      saved.end = end.value;
      saved.allDay = allDay.checked;
      saved.location = locationField.value.trim();
      if (repeat) saved.repeat = repeat.value;
    }
    if (meetingLink) {
      saved.url = meetingLink.value.trim();
      if(saved.url!==record.url)delete saved.meetingArchiveAccess;
      saved.guests = [...new Set(guests.value.split(',').map(v => v.trim()).filter(Boolean))];
      saved.availability = availability.value;
      saved.reminder = reminder.value === '' ? null : Number(reminder.value);
      if (saved.url) saved.type = 'meeting';
    }
    if(!occurrence && saved.type==='meeting' && meetingRoomId(saved.url) && !saved.meetingArchiveAccess){
      creatingRoom=true;
      const submit=event.submitter;
      if(submit)submit.disabled=true;
      try{await reserveScheduledRoom(saved);}
      catch(error){if(dialog.open && form.isConnected)workspaceAlert(error.message);return;}
      finally{creatingRoom=false;if(submit)submit.disabled=false;}
      if(!dialog.open || !form.isConnected)return;
    }
    const changed = occurrence ? occurrenceChange(occurrence.record, occurrence.key, saved) : saved;
    if(persist(record.id ? workspaceRecords.map(item => item.id === record.id ? changed : item) : [...workspaceRecords, changed]) && !email){
      const meeting=saved.type==='meeting';
      briqPreferences.notify(meeting?'meetings':'calendar',meeting?'Meeting saved.':'Event saved.',undefined,
        {type:meeting?'Meetings':'Calendar',recordId:changed.id,occurrence:occurrence?.key,label:saved.title});
    }
  };
  if (!dialog.open) dialog.showModal();
  if(email)extra.focus();
}

function safeMeetingUrl(value) {
  try { const url = new URL(value); return !url.username && !url.password && (url.protocol === 'https:' || isLocalRoom(url)); } catch { return false; }
}

function calendarEvent(record, now = new Date()) {
  const original = record.series || record.icalSource;
  const root = original ? new ICAL.Component(ICAL.parse(original)) : new ICAL.Component('vcalendar');
  const uid = record.icalUid || record.id + '@synchronous.local';
  function fill(event, value, prior) {
    const start = calendarDate(value.when);
    const end = value.end ? calendarDate(value.end) : new Date(start);
    if (!value.end) {
      if (value.allDay) end.setDate(end.getDate() + 1);
      else end.setMinutes(end.getMinutes() + 30);
    }
    const timestamp = date => value.allDay ? ICAL.Time.fromDateString(localDayKey(date))
      : ICAL.Time.fromJSDate(date, !record.repeat);
    event.uid = uid;
    event.summary = value.title;
    event.description = value.body || '';
    if (!prior || prior.when !== value.when || prior.allDay !== value.allDay) event.startDate = timestamp(start);
    if (!prior || prior.end !== value.end || prior.allDay !== value.allDay || (!value.end && prior.when !== value.when)) {
      event.component.removeAllProperties('duration');
      event.endDate = timestamp(end);
    }
    if (value.location) event.location = value.location;
    else event.component.removeAllProperties('location');
    if (safeMeetingUrl(value.url)) event.component.updatePropertyWithValue('url',value.url);
    else if (prior?.url !== value.url) event.component.removeAllProperties('url');
    writeInvitePreferences(event.component, value);
    event.component.updatePropertyWithValue('dtstamp',ICAL.Time.fromJSDate(now,true));
  }
  if (record.icalSource && !record.series) {
    const event = new ICAL.Event(root.getFirstSubcomponent('vevent'));
    fill(event, record, calendarFields(event));
    if (record.repeat) event.component.updatePropertyWithValue('rrule',ICAL.Recur.fromString('FREQ=' + record.repeat));
  } else if (!record.series) {
    root.addPropertyWithValue('version','2.0');
    root.addPropertyWithValue('prodid','-//Synchronous//Calendar//EN');
    const event = new ICAL.Event();
    fill(event,record);
    if (record.repeat) event.component.addPropertyWithValue('rrule',ICAL.Recur.fromString('FREQ=' + record.repeat));
    root.addSubcomponent(event.component);
  }
  const master = root.getAllSubcomponents('vevent').find(c => !c.hasProperty('recurrence-id'));
  for (const [key, change] of Object.entries(record.exceptions || {})) {
    const existing = root.getAllSubcomponents('vevent').find(c => c.getFirstPropertyValue('recurrence-id')?.toString() === key);
    if (existing) root.removeSubcomponent(existing);
    const inherited = new ICAL.Component(structuredClone((existing || master).toJSON()));
    for (const name of ['rrule','rdate','exdate','exrule','recurrence-id']) inherited.removeAllProperties(name);
    const event = new ICAL.Event(change ? inherited : new ICAL.Component('vevent'));
    const occurrence = ICAL.Time.fromString(key);
    const property = new ICAL.Property('recurrence-id');
    property.setValue(occurrence);
    const tzid = master.getFirstProperty('dtstart')?.getParameter('tzid');
    if (tzid && !occurrence.isDate) property.setParameter('tzid',tzid);
    event.component.addProperty(property);
    if (change) fill(event,{ ...record,...change },existing ? calendarFields(new ICAL.Event(existing)) : undefined);
    else {
      event.uid = uid;
      event.startDate = occurrence;
      event.component.addPropertyWithValue('status','CANCELLED');
      event.component.addPropertyWithValue('dtstamp',ICAL.Time.fromJSDate(now,true));
    }
    root.addSubcomponent(event.component);
  }
  return root.toString() + '\r\n';
}

function exportCalendarEvent(record) {
  downloadFile(record.title + '.ics', 'text/calendar;charset=utf-8', calendarEvent(record));
}
