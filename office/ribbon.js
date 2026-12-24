// The catalog comes from this engine's own notebookbars, command descriptions and icon theme.
let officeCommandCatalog;
let officeRibbonMount;
function unmountOfficeRibbon() {
  officeRibbonMount?.abort();
  officeRibbonMount=undefined;
  document.body.classList.remove('drawing-menus','menu-editor');
  document.querySelectorAll('.compact-editor-tools,.ribbon-color-options,.sheet-workflow,dialog.command-palette').forEach(node=>node.remove());
  const ribbon=document.getElementById('ribbon');
  if (!ribbon) return;
  ribbon.hidden=true;
  ribbon.className='';
  const tabs=document.createElement('div');
  tabs.id='tabs';tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Editor tools');
  const commands=document.createElement('div');
  commands.id='commands';commands.setAttribute('role','toolbar');commands.setAttribute('aria-label','Commands');
  ribbon.replaceChildren(tabs,commands);
}
function loadOfficeCommandCatalog() {
  if (!officeCommandCatalog) officeCommandCatalog=fetch('runtime/ribbon.json').then(response=>{
    if (!response.ok) throw Error('Office command catalog unavailable.');
    return response.json();
  }).catch(error=>{officeCommandCatalog=undefined;throw error;});
  return officeCommandCatalog;
}
async function mountOfficeRibbon(moduleName, port, insertImage,installedFonts=[],floatingForms=true) {
  unmountOfficeRibbon();
  officeRibbonMount=new AbortController();
  const ribbonSignal=officeRibbonMount.signal;
  const { modules, commands, palettes } = await loadOfficeCommandCatalog();
  if (ribbonSignal.aborted) return ()=>{};
  const commandGroups = palettes[moduleName];
  // Window font enumeration is optional in the browser runtime. Keep the packaged
  // families available even when the window returns no font descriptors.
  const fonts = [...new Set([...officeFontFamilies, ...installedFonts])].sort((a,b) => a.localeCompare(b));
  const fontSizes=[8,9,10,11,12,14,16,18,20,24,28,32,36,48,60,72,96];
  const panes = modules[moduleName];
  const tabs = document.getElementById('tabs');
  const toolbar = document.getElementById('commands');
  let controls = toolbar;
  function enableToolbarScroll(viewport,label) {
    const row=document.createElement('div');
    row.className='ribbon-scroll-row';
    viewport.before(row);
    function arrow(direction,icon,description) {
      const control=document.createElement('button');
      control.type='button';control.className='ribbon-scroll';control.hidden=true;
      control.title=description+' '+label;control.setAttribute('aria-label',control.title);
      control.setAttribute('aria-controls',viewport.id);control.append(parent.outlineIcon(icon));
      control.onclick=()=>viewport.scrollBy({left:direction*Math.max(90,viewport.clientWidth*.75)});
      return control;
    }
    const previous=arrow(-1,'previous','Scroll back through'),next=arrow(1,'next','Scroll forward through');
    row.append(previous,viewport,next);
    function refresh() {
      const arrowSpace=previous.hidden?0:previous.offsetWidth+next.offsetWidth+2*(parseFloat(getComputedStyle(row).columnGap)||0);
      const overflow=viewport.scrollWidth>viewport.clientWidth+arrowSpace+1;
      previous.hidden=next.hidden=!overflow;
      previous.disabled=viewport.scrollLeft<1;
      next.disabled=viewport.scrollLeft+viewport.clientWidth>=viewport.scrollWidth-1;
    }
    viewport.addEventListener('scroll',refresh,{passive:true});
    new ResizeObserver(refresh).observe(row);
    return refresh;
  }
  const refreshTabs=enableToolbarScroll(tabs,'tool groups');
  const refreshCommands=enableToolbarScroll(controls,'commands');
  const buttons = new Map();
  const browserCommands=new Set(['.uno:Print','.uno:NewWindow','.uno:RehearseTimings','.uno:FullScreen','.uno:Paste']);
  if(['swriter','scalc'].includes(moduleName)){
    browserCommands.add('.uno:PrintPreview');
  }
  const workspacePanels={
    scalc:['.uno:InputLineVisible','formula-strip'],
    simpress:['.uno:LeftPaneImpress','page-strip'],
    sdraw:['.uno:LeftPaneDraw','page-strip']
  };
  const [panelCommand,panelId]=workspacePanels[moduleName] || [];
  if(panelCommand)browserCommands.add(panelCommand);
  document.addEventListener('fullscreenchange',()=>{
    buttons.get('.uno:FullScreen')?.setAttribute('aria-pressed',String(Boolean(document.fullscreenElement)));
  },{signal:ribbonSignal});
  const drawingTools=new Set(['SelectObject','Rect','Ellipse','Line','LineArrowEnd','Text','DrawText','Polygon','Polygon_Unfilled','Bezier_Unfilled','Freeline','Freeline_Unfilled','Connector','BasicShapes.rectangle','BasicShapes.ellipse']);
  const formTools=new Set(['Label','Edit','CheckBox','RadioButton','ListBox','ComboBox','NumericField','CurrencyField',
    'PatternField','FormattedField','DateField','TimeField','Pushbutton','Imagebutton','ImageControl','FileControl','NavigationBar','Grid','GroupBox']);
  const nativeChoices = {
    '.uno:FontworkAlignment': [[0,'Left'],[1,'Center'],[2,'Right'],[4,'Stretch']],
    '.uno:FontworkCharacterSpacing': [[80,'Very tight'],[90,'Tight'],[100,'Normal'],[120,'Loose'],[150,'Very loose']],
    '.uno:ExtrusionDirection': [[135,'Top left'],[90,'Top'],[45,'Top right'],[180,'Left'],[0,'Center'],
      [-360,'Right'],[-135,'Bottom left'],[-90,'Bottom'],[-45,'Bottom right']],
    '.uno:ExtrusionDepth': [[0,'0 mm'],[1000,'10 mm'],[2500,'25 mm'],[5000,'50 mm'],[10000,'100 mm'],[338666.6,'Infinity']]
  };
  const drawingPalettes = new Set(['BasicShapes','SymbolShapes','ArrowShapes','StarShapes','CalloutShapes',
    'FlowChartShapes','ArrowsToolbox','LineToolbox','Objects3DToolbox','ConnectorToolbox'].map(name=>'.uno:'+name));
  const primary = ['Home', 'Insert', 'Text format', 'Table', 'Layout', 'Page', 'Draw', 'Arrange', 'Formulas', 'Data', 'References', 'Transitions', 'Animations', 'Slide Show', 'Review', 'View'];
  if(moduleName==='sdraw')primary.unshift('Canvas');
  const secondary = Object.keys(panes).filter(name => !primary.includes(name));
  const more = document.createElement('select');
  // Compact editing uses the same UNO dispatch, availability and selection tracking as the full ribbon.
  const compactProfiles={
    swriter:{label:'Writing', commands:['Undo','Redo','Bold','Italic','Underline','Strikeout','LeftPara','CenterPara','RightPara','JustifyPara','DefaultBullet','DefaultNumbering','DecrementIndent','IncrementIndent','HyperlinkDialog','InsertGraphic','InsertAnnotation','SearchDialog']},
    scalc:{label:'Cells', commands:['Undo','Redo','Bold','Italic','Underline','NumberFormatCurrency','NumberFormatPercent','NumberFormatIncDecimals','NumberFormatDecDecimals','AlignLeft','AlignHorizontalCenter','AlignRight','WrapText','ToggleMergeCells','AutoSum','DataFilterAutoFilter','SearchDialog']},
    simpress:{label:'Slides', commands:['Undo','Redo','Bold','Italic','Underline','LeftPara','CenterPara','RightPara','JustifyPara','Text','InsertGraphic','InsertSlide','AssignLayout','PresentationCurrentSlide','NotesMode','NormalMultiPaneGUI','ZoomPage','Sidebar','DuplicateSlide']},
    sdraw:{label:'Canvas', commands:['Undo','Redo','Bold','Italic','Underline','LeftPara','CenterPara','RightPara','JustifyPara','SelectObject','Freeline_Unfilled','Line','BasicShapes.rectangle','BasicShapes.ellipse','Text','ZoomPage','Sidebar','FormatArea','FormatLine','ConnectorToolbox','InsertGraphic']}
  };
  const profile=compactProfiles[moduleName];
  const sheet = moduleName === 'scalc';
  const writer = moduleName === 'swriter';
  const slides = moduleName === 'simpress';
  const draw = moduleName === 'sdraw' || slides;
  if(draw)document.body.classList.add('drawing-menus');
  const menuEditor = sheet || writer || draw;
  if (menuEditor) document.body.classList.add('menu-editor');
  const sheetToolbarIds=new Set(sheet ? [...profile.commands,'CharFontName','FontHeight','Color','BackgroundColor'].map(name=>'.uno:'+name) : []);
  const workflows=draw ? {find:()=>port.postMessage({kind:'command',id:'.uno:SearchDialog',generation})} : menuEditor && mountEditorWorkflows(port,()=>port.postMessage({kind:'command',id:'.uno:SearchDialog',generation}),writer);
  if(menuEditor)canvas.addEventListener('editor-find',workflows.find,{signal:ribbonSignal});
  const sheetLabels = {Home:'Format',Layout:'Design'};
  const sheetEdit = ['Undo','Redo','Cut','Copy','Paste','SearchDialog'].map(name=>'.uno:'+name);
  const visibleTabs=slides ? ['File','Edit','View','Insert','Home','Layout','Draw','Transitions','Animations','Slide Show','Review','Tools'] : draw ? ['File','Edit','View','Insert','Home','Draw','Arrange','Page','Review','Tools'] : writer ? ['File','Edit','View','Insert','Home','Table','Layout','References','Review','Tools'] : sheet ? ['File','Edit','View','Insert','Home','Formulas','Data','Charts','Review','Tools'] :
    primary.filter(title => title === 'Home' || title === 'Canvas' || panes[title]?.length);
  const toolGroups=menuEditor ? Object.keys(panes).filter(title=>!visibleTabs.includes(title)) : secondary;
  const groupLabel=title=>(writer || draw) && title==='Home' ? 'Format' : sheet ? sheetLabels[title] || title : title;
  const sheetExtras={
    PasteSpecial:'Paste special…',DeleteCell:'Delete cells…',DeleteContents:'Clear contents…',
    InsertRowsAfter:'Insert rows below',InsertColumnsAfter:'Insert columns to the right',
    ConditionalFormatManagerDialog:'Conditional formatting…',FormatCellDialog:'Format cells…'
  };
  function sheetCommand(id){
    const label=sheetExtras[id.slice(5)];
    return commands[id] || (sheet && label ? [label,null,id] : undefined);
  }
  const sheetMenuCommands = {
    File:['Print'],
    Edit:['Undo','Redo','Cut','Copy','Paste','PasteSpecial','DeleteCell','DeleteContents','DeleteRows','DeleteColumns','SearchDialog'],
    View:['NormalViewMode','PagebreakMode','PrintPreview','ToggleFormula','Show','Group','Ungroup','ShowAllNotes','HideAllNotes'],
    Insert:['InsertRowsBefore','InsertRowsAfter','InsertColumnsBefore','InsertColumnsAfter','DataDataPilotRun','InsertAnnotation','CheckBox','Validation'],
    Home:['NumberFormatDate','ChooseDesign','FormatCellDialog','ConditionalFormatManagerDialog','AutoFormat','ResetAttributes'],
    Data:['DefineName','AddName','Protect','ToolProtectionDocument','DataSort','SortAscending','DataFilterAutoFilter'],
    Charts:['InsertObjectChart']
  };
  const menuOwners=new Map(Object.entries(sheetMenuCommands).flatMap(([group,names])=>names.map(name=>['.uno:'+name,group])));
  if(sheet){
    for(const group of ['View','Data','Review','Insert','Home','Formulas','Layout','Draw','Image','Object','Media','Print','Text format','Form']){
      for(const id of panes[group] || [])if(!menuOwners.has(id))menuOwners.set(id,group);
    }
  }
  // Outline symbols for commands whose catalog art is missing or shared.
  const dataPaths = {
    ChooseDesign:'M3 4h14v8M3 4v16h8 M3 9h13M8 9v9 M12 19l1-4 6-6 3 3-6 6z',
    DataFilterStandardFilter:'M3 4h18l-7 8v7l-4 2v-9z',
    DataFilterSpecialFilter:'M2 4h16l-6 7v7l-4 2v-9z M15 14h7m-7 5h7 M17 12v4m3 1v4',
    CalloutShapes:'M3 4h14v10H9l-5 4v-4H3z M19 8h2v11h-3v3l-4-3h-3',
    InsertDraw:'M2 19l4-9 4 9z M13 12h8v8h-8z M11 4a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
    DataProviderRefresh:'M4 5c0-3 12-3 12 0s-12 3-12 0v9c0 2 3 3 6 3 M21 13a5 5 0 1 0 0 6 M21 9v5h-5',
    Calculate:'M18 4H6l7 8-7 8h12',
    RecalcPivotTable:'M3 4h13v5H3z M3 9v10h5V9 M20 13a5 5 0 1 0 0 7 M21 10v5h-5',
    DeletePivotTable:'M3 4h15v5H3z M3 9v11h5V9 M13 13l8 8m0-8-8 8',
    TextToColumns:'M2 7h6M5 7v10 M9 12h5m-3-3 3 3-3 3 M16 5h6v14h-6z M19 5v14',
    DataConsolidate:'M3 3h5v5H3z M16 3h5v5h-5z M5 10v2l7 3 7-3v-2 M9 17h6v5H9z',
    DefineDBName:'M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5 M8 15l1-4 6-6 3 3-6 6z',
    SelectDB:'M8 3H3v5m13-5h5v5M3 16v5h5 M10 9l4 12 2-5 5-2z',
    DataAreaRefresh:'M8 3H3v5m13-5h5v5M3 16v5h5 M17 11a5 5 0 1 0 3 8 M20 9v5h-5',
    Protect:'M3 4h12v7H3z M9 4v7 M12 15h9v7h-9z M14 15v-3a2.5 2.5 0 0 1 5 0v3',
    ToolProtectionDocument:'M3 3h14v5 M3 3v16h6 M6 7h6 M16 10l6 2v4q0 4-6 7-6-3-6-7v-4z',
    DataSubTotals:'M3 4h9M3 9h7M3 14h7 M14 9h7l-4 5 4 5h-7 M3 20h7',
    HideDetail:'M3 5v13h6 M10 7h11v11H10z M13 12h5',
    ShowDetail:'M3 5v13h6 M10 7h11v11H10z M13 12h5m-2.5-2.5v5'
  };
  const sheetSymbols=new Map(), usedSymbols=new Set();
  function sheetMenuSymbol(command,label){
    if(sheetSymbols.has(command))return sheetSymbols.get(command).cloneNode(true);
    let svg=parent.outlineIcon(parent.officeCommandGlyph(command) || 'grid');
    if(dataPaths[command])svg.replaceChildren(svg.querySelector('path') || document.createElementNS(svg.namespaceURI,'path'));
    if(dataPaths[command])svg.firstChild.setAttribute('d',dataPaths[command]);
    const known=dataPaths[command] || parent.officeCommandGlyph(command);
    let key=svg.innerHTML;
    if(!known || usedSymbols.has(key)){
        const words=label.match(/[a-z0-9]+/gi) || [command];
        const initials=words.map(word=>word[0]).join('').slice(0,3).toUpperCase();
        const letters=command.replace(/[^a-z0-9]/gi,'').toUpperCase();
        const candidates=[initials,...Array.from(letters.slice(1),ch=>letters[0]+ch)];
        let mark=candidates.find(candidate=>!usedSymbols.has(candidate));
        for(let suffix=2;!mark;suffix++)if(!usedSymbols.has(initials[0]+suffix))mark=initials[0]+suffix;
        const text=document.createElementNS(svg.namespaceURI,'text');
        text.setAttribute('x','12');text.setAttribute('y','16');text.setAttribute('text-anchor','middle');
        text.setAttribute('style','font:600 12px system-ui;fill:currentColor;stroke:none');
        text.textContent=mark;svg.replaceChildren(text);key=mark;
    }
    usedSymbols.add(key);sheetSymbols.set(command,svg);return svg.cloneNode(true);
  }

  let groupPicker;

  const homeOrder={
    swriter:['Bold','Italic','Underline','Strikeout','LeftPara','CenterPara','RightPara','JustifyPara','DefaultBullet','DefaultNumbering','IncrementIndent','DecrementIndent','InsertGraphic','InsertAnnotation'],
    scalc:['Bold','Italic','Underline','AlignLeft','AlignHorizontalCenter','AlignRight','WrapText','ToggleMergeCells','NumberFormatPercent','NumberFormatIncDecimals','NumberFormatDecDecimals','AutoSum','DataSort','DataFilterAutoFilter','InsertRowsBefore','InsertColumnsBefore'],
    simpress:['Cut','Copy','Paste','InsertSlide','DuplicateSlide','DeleteSlide','AssignLayout','Text','InsertGraphic','BasicShapes.rectangle','Bold','Italic','Underline','LeftPara','CenterPara','DefaultBullet','PresentationCurrentSlide'],
    sdraw:['SelectObject','Freeline_Unfilled','Line','BasicShapes.rectangle','BasicShapes.ellipse','Text','Cut','Copy','Paste','ConnectorToolbox','Polygon_Unfilled','Bezier_Unfilled','FormatArea','FormatLine','InsertGraphic','DistributeSelection']
  };
  let generation = 0;
  let paletteButtons;
  function watch(ids) {
    // Each command enables itself when the engine confirms its state. A slow
    // query for another button must not block a command that's already ready.
    controls.setAttribute('aria-busy','true');
    port.postMessage({kind:'watch',ids,generation:++generation});
  }
  let ribbonIds = [];
  let fixedIds;
  let tableHint;
  let tableRequest;
  let pointerRequest=0;
  let insertingSheetShape=false;
  if(moduleName==='scalc'){
    canvas.addEventListener('dblclick',()=>{insertingSheetShape=false;},{capture:true,signal:ribbonSignal});
    canvas.addEventListener('keydown',event=>{
      if(event.key==='F2' || (event.key.length===1 && !event.ctrlKey && !event.metaKey && !event.altKey))insertingSheetShape=false;
    },{capture:true,signal:ribbonSignal});
  }
  function activateTool(id,pointerTool) {
    if(moduleName==='scalc')insertingSheetShape=pointerTool && !['.uno:Text','.uno:DrawText','.uno:SelectObject'].includes(id);
    if(pointerTool)canvas.setAttribute('aria-busy','true');
    port.postMessage({kind:'command',id,generation,pointerTool,request:pointerTool ? ++pointerRequest : undefined});
  }
  function openCommandPalette(command) {
    const dialog = document.createElement('dialog');
    dialog.className = 'workspace-dialog command-palette';
    const title = commands[command][0].split(' (')[0];
    dialog.setAttribute('aria-label',title);
    const heading = document.createElement('h2');
    heading.textContent = title;
    const choices = document.createElement('div');
    choices.className = 'palette-choices';
    const close = document.createElement('button');
    close.textContent = 'Cancel';
    function closePalette() {
      if (!dialog.isConnected) return;
      if (dialog.open) dialog.close();
      dialog.remove();
      paletteButtons = null;
      watch((writer || draw) ? [...new Set([...fixedIds,...ribbonIds])] : ribbonIds);
      canvas.focus();
    }
    close.onclick = closePalette;
    paletteButtons = new Map();
    for (const choice of commandGroups[command]) {
      const [label, png, id] = commands[choice];
      const option = document.createElement('button');
      option.type = 'button';
      option.disabled = true;
      option.dataset.command = id;
      option.title = label;
      if (png) {
        const icon = new Image();
        icon.src = 'data:image/png;base64,' + png;
        icon.alt = '';
        option.append(icon);
      }
      option.append(label.split(' (')[0]);
      option.onclick = () => {
        const pointerTool = drawingPalettes.has(command);
        activateTool(id,pointerTool);
        closePalette();
      };
      choices.append(option);
      paletteButtons.set(id,option);
    }
    dialog.append(heading, choices, close);
    document.body.append(dialog);
    dialog.oncancel = event => {event.preventDefault();closePalette();};
    dialog.onclose = closePalette;
    dialog.showModal();
    watch([...new Set([...ribbonIds,...paletteButtons.keys()])]);
  }
  function formatPicker(label,values,send) {
    const picker=document.createElement('select');picker.setAttribute('aria-label',label);picker.title=label;
    if(writer)picker.dataset.command=label==='Font family'?'.uno:CharFontName':'.uno:FontHeight';
    picker.className=label==='Font family' ? 'font-picker' : 'size-picker';
    picker.add(new Option(label==='Font family'?'Font':'Size',''));
    for (const value of values) picker.add(new Option(String(value),value));
    picker.onchange=()=>{canvas.focus();send(picker.value);};
    return picker;
  }
  function separator() {const line=document.createElement('span');line.className='command-separator';line.setAttribute('aria-hidden','true');return line;}
  function appendFontPickers(){
    if(menuEditor && controls!==toolbar)return;
    controls.append(formatPicker('Font family',fonts,font=>port.postMessage({kind:'font-format',font})),
      formatPicker('Font size',fontSizes,size=>port.postMessage({kind:'font-format',size:Number(size)})),separator());
  }
  const colorOptions=document.createElement('div');
  colorOptions.className='ribbon-color-options';colorOptions.popover='auto';
  document.body.append(colorOptions);
  function colorPicker(label,glyph,initial,change,resetLabel='No fill') {
    const group=document.createElement('span');group.className='ribbon-color';
    const control=document.createElement('label');
    control.className='color-picker';control.title=label;
    const input=document.createElement('input');
    input.type='color';input.value=initial;input.setAttribute('aria-label',label);
    control.style.setProperty('--swatch',initial);
    const apply=value=>{
      if(value)input.value=value;
      control.style.setProperty('--swatch',value || 'transparent');group.style.setProperty('--swatch',value || 'transparent');
      canvas.focus();
      change(value);
    };
    input.onchange=()=>apply(input.value);
    control.append(parent.outlineIcon(glyph),input);
    const moreColors=document.createElement('button');moreColors.type='button';moreColors.className='color-options-trigger';
    moreColors.setAttribute('aria-label',label+' options');moreColors.title=label+' options';
    moreColors.setAttribute('aria-haspopup','dialog');moreColors.append(parent.outlineIcon('down'));
    moreColors.onclick=()=>{
      colorOptions.replaceChildren();colorOptions.setAttribute('role','dialog');colorOptions.setAttribute('aria-label',label+' options');
      const choose=(name,value)=>{
        const option=document.createElement('button');option.type='button';option.title=name;
        option.setAttribute('aria-label',name);
        if(value){option.className='color-sample';option.style.backgroundColor=value;}else option.textContent=name;
        option.onclick=()=>{colorOptions.hidePopover();apply(value);};return option;
      };
      const samples=document.createElement('div');samples.className='ribbon-color-samples';
      for(const [name,value] of [['Black','#000000'],['Gray','#808080'],['White','#ffffff'],['Red','#d44b48'],['Orange','#ee913f'],['Yellow','#ffdc62'],['Green','#41a66b'],['Blue','#4584db'],['Purple','#9a69ca'],['Pink','#de76a0']])samples.append(choose(name,value));
      if(menuEditor){
        colorOptions.classList.add('sheet-swatches');
        const base=Array.from(samples.children);
        for(const lightness of [84,66,44,28]){
          for(const swatch of base){
            const rgb=swatch.style.backgroundColor.match(/\d+/g).map(Number);
            const hue=rgb.map(n=>lightness>50 ? n+(255-n)*(lightness-50)/50 : n*lightness/50);
            const hex='#'+hue.map(n=>Math.round(n).toString(16).padStart(2,'0')).join('');
            samples.append(choose(swatch.title+' '+hex,hex));
          }
        }
        for(const swatch of samples.children){
          const current=swatch.style.backgroundColor.match(/\d+/g).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
          if('#'+current===control.style.getPropertyValue('--swatch').toLowerCase()){
            swatch.textContent='✓';swatch.style.color=parseInt(current.slice(2,4),16)>140?'#121212':'#fff';
          }
        }
        const custom=document.createElement('button');custom.type='button';custom.textContent='Custom color…';
        custom.onclick=()=>{colorOptions.hidePopover();input.showPicker();};
        colorOptions.append(choose(resetLabel,null),samples,custom);
      }else colorOptions.append(samples,choose(resetLabel,null));
      colorOptions.showPopover();
      const rect=group.getBoundingClientRect();
      colorOptions.style.left=Math.max(4,Math.min(rect.left,innerWidth-colorOptions.offsetWidth-4))+'px';
      colorOptions.style.top=Math.max(4,Math.min(rect.bottom+4,innerHeight-colorOptions.offsetHeight-4))+'px';
      samples.firstElementChild.focus();
    };
    if(menuEditor){
      moreColors.replaceChildren(parent.outlineIcon(glyph));
      moreColors.classList.add('sheet-palette-trigger');
      moreColors.setAttribute('aria-label',label);
      group.classList.add('sheet-color-control');
      group.style.setProperty('--swatch',initial);
      moreColors.title=label;
    }
    group.append(control,moreColors);return group;
  }
  function showFormulaReport(data) {
    const dialog = document.getElementById('formula-report');
    const summary = document.getElementById('formula-summary');
    const list = document.getElementById('formula-errors');
    list.replaceChildren();
    if (!data) summary.textContent = 'Recalculating workbook…';
    else if (data.failed) summary.textContent = 'The workbook could not be checked.';
    else {
      summary.textContent = data.total === 0 ? 'No formula errors found.' : data.total + ' formula error' + (data.total === 1 ? '' : 's') + (data.total > data.errors.length ? ' · first ' + data.errors.length + ' shown' : '');
      for (const error of data.errors) {
        let column = '';
        for (let i = error.col + 1; i; i = Math.floor((i - 1) / 26)) column = String.fromCharCode(65 + (i - 1) % 26) + column;
        const item = document.createElement('button');
        item.type = 'button';
        item.textContent = error.name + '!' + column + (error.row + 1) + ' · ' + error.message;
        const formula = document.createElement('code');
        formula.textContent = error.formula;
        item.append(formula);
        item.onclick = () => { dialog.close(); port.postMessage({ ...error, kind: 'show-cell' }); canvas.focus(); };
        list.append(item);
      }
    }
    if (!data && !dialog.open) dialog.showModal();
  }
  const insertDialog = document.getElementById('insert-content');
  const insertValue = document.getElementById('insert-value');
  const insertStatus = document.getElementById('insert-status');
  const insertCommit = document.getElementById('insert-commit');
  let insertMode,editingComment;
  if(moduleName==='swriter')document.addEventListener('compose-comment',event=>{
    openInsertion('comment');
    editingComment=event.detail;
    if(editingComment){
      document.getElementById('comment-value').value=editingComment.text;
      document.getElementById('insert-title').textContent='Edit comment';
      insertCommit.textContent='Save changes';
    }
  },{signal:ribbonSignal});
  const notation = document.getElementById('equation-notation');
  const latexTemplates = {
    Fraction:'\\frac{a}{b}', 'Square root':'\\sqrt{x}', Power:'x^{n}',
    Sum:'\\sum_{i=1}^{n} i', Integral:'\\int_{a}^{b} f(x)\\,dx',
    Matrix:'\\begin{pmatrix}a & b \\\\ c & d\\end{pmatrix}', 'Nth root':'\\sqrt[n]{x}',
    Limit:'\\lim_{x\\to 0} f(x)', Product:'\\prod_{i=1}^{n} a_i',
    Derivative:'\\frac{df}{dx}', 'Partial derivative':'\\frac{\\partial f}{\\partial x}',
    'Binomial coefficient':'\\binom{n}{k}', Vector:'\\vec{v}',
    'Quadratic formula':'x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}'
  };
  notation.onchange = () => {
    const latex = notation.value === 'latex';
    document.getElementById('insert-label').textContent = latex ? 'LaTeX equation' : 'Equation in StarMath notation';
    insertValue.placeholder = latex ? latexTemplates.Fraction : 'x = {a} over {b}';
    insertStatus.textContent = '';
    insertValue.focus();
  };
  function browseCharacters(choices) {
    const ranges = [
      ['Math operators',0x2200,0x22ff],['Arrows',0x2190,0x21ff],['Greek',0x370,0x3ff],
      ['Latin supplement',0xa1,0xff],['Extended Latin',0x100,0x24f],['Cyrillic',0x400,0x4ff],
      ['Currency',0x20a0,0x20c0],['Letterlike symbols',0x2100,0x214f],['Superscripts and subscripts',0x2070,0x209f],
      ['Number forms',0x2150,0x218f],['Technical symbols',0x2300,0x23ff],['Miscellaneous symbols',0x2600,0x26ff],
      ['Math letters and digits',0x1d400,0x1d7ff]
    ];
    const block = document.createElement('select');
    block.setAttribute('aria-label','Character group');
    ranges.forEach(([label],index)=>block.add(new Option(label,index)));
    const grid = document.createElement('div');
    grid.className = 'character-grid';
    let offset = 0;
    function change(label, delta) {
      const control = document.createElement('button');
      control.type = 'button';
      control.textContent = label;
      control.onclick = () => {offset += delta; paint();};
      return control;
    }
    const previous = change('Previous',-48), next = change('Next',48);
    function paint() {
      const [,start,end] = ranges[block.selectedIndex];
      grid.replaceChildren();
      previous.disabled = offset === 0;
      next.disabled = start + offset + 48 > end;
      for (let code = start+offset; code <= Math.min(start+offset+47,end); code++) {
        const glyph = document.createElement('button');
        const value = String.fromCodePoint(code);
        glyph.type = 'button';
        glyph.textContent = value;
        glyph.title = 'U+' + code.toString(16).toUpperCase().padStart(4,'0');
        glyph.setAttribute('aria-label',value+' '+glyph.title);
        glyph.onclick = () => {insertValue.value=value; insertValue.focus();};
        grid.append(glyph);
      }
    }
    block.onchange = () => {offset=0;paint();};
    choices.replaceChildren(block,grid,previous,next);
    paint();block.focus();
  }
  function openInsertion(mode) {
    insertMode = mode;
    editingComment=null;
    const math = mode === 'equation';
    notation.hidden = !math;
    notation.value = 'starmath';
    const comment = mode === 'comment';
    const commentValue = document.getElementById('comment-value');
    commentValue.value = '';
    commentValue.hidden = !comment;
    commentValue.required = comment;
    insertValue.hidden = comment;
    insertValue.required = !comment;
    const label = document.getElementById('insert-label');
    label.hidden = comment;
    insertCommit.textContent = comment ? 'Add comment' : 'Insert';
    document.getElementById('insert-title').textContent = comment ? 'Add comment' : math ? 'Insert equation' : 'Insert symbol';
    document.getElementById('insert-label').textContent = math ? 'Equation in StarMath notation' : 'Symbol or special character';
    insertValue.value = '';
    insertValue.maxLength = math ? 2048 : 32;
    insertValue.placeholder = math ? 'x = {a} over {b}' : 'Type or choose a symbol';
    insertStatus.textContent = '';
    insertCommit.disabled = false;
    const choices = document.getElementById('insert-choices');
    choices.replaceChildren();
    choices.hidden = comment;
    choices.className = math ? 'equations' : 'symbols';
    choices.setAttribute('aria-label', math ? 'Equation templates' : 'Common symbols');
    const options = math ? [
      ['Fraction','{a} over {b}'], ['Square root','sqrt {x}'], ['Power','x^{n}'],
      ['Sum','sum from {i=1} to {n} i'], ['Integral','int from {a} to {b} f(x) dx'],
      ['Matrix','left ( matrix {a # b ## c # d} right )'], ['Nth root','nroot {n} {x}'],
      ['Limit','lim from {x toward 0} f(x)'], ['Product','prod from {i=1} to {n} a_i'],
      ['Derivative','{d f} over {d x}'], ['Partial derivative','{partial f} over {partial x}'],
      ['Binomial coefficient','left ( binom {n} {k} right )'], ['Vector','vec v'],
      ['Quadratic formula','x = {-b +- sqrt {b^2 - 4 a c}} over {2 a}']
    ] : [
      ['Plus or minus','±'],['Multiply','×'],['Divide','÷'],['Not equal','≠'],['Approximately equal','≈'],
      ['Less than or equal','≤'],['Greater than or equal','≥'],['Infinity','∞'],['Pi','π'],['Alpha','α'],
      ['Beta','β'],['Delta','Δ'],['Omega','Ω'],['Degree','°'],['Right arrow','→'],['Copyright','©']
    ];
    for (const [label, value] of comment ? [] : options) {
      const option = document.createElement('button');
      option.type = 'button';
      option.textContent = math ? label : value;
      option.title = label;
      option.setAttribute('aria-label', label);
      option.onclick = () => { insertValue.value = math && notation.value === 'latex' ? latexTemplates[label] : value; insertValue.focus(); };
      choices.append(option);
    }
    if (mode === 'symbol') {
      const browse = document.createElement('button');
      browse.type = 'button';
      browse.className = 'browse-symbols';
      browse.textContent = 'More symbols…';
      browse.onclick = () => browseCharacters(choices);
      choices.append(browse);
    }
    if (math && moduleName !== 'swriter') port.postMessage({kind:'equation-selection'});
    insertDialog.showModal();
    (comment ? commentValue : insertValue).focus();
  }
  document.getElementById('insert-cancel').onclick = () => insertDialog.close();
  insertDialog.oncancel = event => { if (insertCommit.disabled) event.preventDefault(); };
  insertDialog.onclose = () => canvas.focus();
  document.getElementById('insert-form').onsubmit = async event => {
    event.preventDefault();
    const value = insertMode === 'comment' ? document.getElementById('comment-value').value : insertValue.value;
    if (!value.trim() || insertCommit.disabled) return;
    insertCommit.disabled = true;
    document.getElementById('insert-cancel').disabled = true;
    try {
      let mathML;
      if (insertMode === 'equation' && notation.value === 'latex') {
        await loadEquationRenderer();
        mathML = MathJax.tex2mml(value, {display:true});
        const parsed = new DOMParser().parseFromString(mathML,'application/xml');
        if (parsed.querySelector('parsererror,merror')) throw Error('Check the LaTeX equation.');
        if (mathML.length > 128000) throw Error('This equation is too large to insert.');
      }
      if (insertDialog.open) port.postMessage({kind:'insert-content', mode:insertMode, value, mathML,editingComment});
    } catch (error) {
      insertStatus.textContent = error.message || 'Could not read the equation.';
      document.getElementById('insert-cancel').disabled = false;
      insertCommit.disabled = false;
    }
  };
  let activeTitle,previousTextTab,selectedTextShape=false;
  function select(title) {
    activeTitle=title;
    if(groupPicker)groupPicker.value=title;
    controls.classList.toggle('canvas-tools',moduleName==='sdraw' && title==='Canvas');
    if(title!=='Text format'){previousTextTab=undefined;selectedTextShape=false;}
    buttons.clear();
    tableHint = null;
    controls.replaceChildren();
    for (const tab of tabs.querySelectorAll('[role="tab"]')) {
      const active=(tab.dataset.group || tab.textContent)===title;
      tab.setAttribute('aria-selected',String(active));
      tab.tabIndex=active || (!visibleTabs.includes(title) && tab.dataset.group===visibleTabs[0]) ? 0 : -1;
    }
    more.value = toolGroups.includes(title) ? title : '';
    let ids = panes[title] || [];
    if(sheet){
      const entry={File:['Record video…',workflows.record],Data:['Saved filter views…',workflows.filters],Insert:['Smart chips · Link…',workflows.chip]}[title];
      if(entry){const item=document.createElement('button');item.type='button';item.textContent=entry[0];item.onclick=entry[1];controls.append(item);}
    }
    if(menuEditor && title==='Edit')ids=writer ? [...sheetEdit,'.uno:SelectAll'] : sheetEdit;
    if(sheet && title==='Charts')ids=['.uno:InsertObjectChart'];
    if(menuEditor && title==='File'){
      for(const [action,label] of [slides ? ['new-slide','New presentation'] : draw ? ['new-drawing','New drawing'] : writer ? ['new-doc','New document'] : ['new-sheet','New spreadsheet'],['open','Open…'],['import','Import…'],['copy-file','Make a copy'],['share-file','Share…'],['rename-file','Rename…'],['history','Version history'],['file-details','File details'],['trash-file','Move to trash…'],['save','Save'],['save-as','Download a copy…'],['pdf','Export PDF']]){
        const control=document.createElement('button');
        control.type='button';control.append(parent.outlineIcon(({'new-slide':'newFile','new-drawing':'newFile','new-doc':'newFile','new-sheet':'newFile',open:'folder',import:'import','copy-file':'copy','share-file':'sheetShare','rename-file':'sheetRename',history:'sheetHistory','file-details':'sheetDetails','trash-file':'trash',save:'save','save-as':'sheetDownload',pdf:'export'})[action]),label);
        control.onclick=()=>notify({kind:'file-action',action});
        controls.append(control);
      }
      ids=['.uno:Print'];
    }
    if(profile && title===profile.label){
      ids=profile.commands.map(name=>'.uno:'+name).filter(id=>commands[id]);
    }
    if(title==='Text format'){
      appendFontPickers();
      const frequent=['Bold','Italic','Underline','Strikeout','Color','CharBackColor','FormatArea','AlignLeft','AlignHorizontalCenter','AlignRight','AlignBlock','LeftPara','CenterPara','RightPara','JustifyPara','ParagraphDialog'];
      ids=[...new Set([...frequent.map(name=>'.uno:'+name).filter(id=>ids.includes(id)),...ids])].filter(id=>id!=='.uno:CharFontName' && id!=='.uno:FontHeight');
    }
    if(title==='Form' && !floatingForms){
      // Without the forms service the native designer draws empty boxes that disappear on save.
      ids=ids.filter(id=>id.includes('ContentControl') || id==='.uno:Validation');
    }
    if (title === 'Table') ids = [...new Set(['.uno:InsertTable', '.uno:TableDialog', ...ids])];
    if (moduleName === 'sdraw' && title === 'Draw') {
      ids = [...new Set(['.uno:SelectObject','.uno:Freeline_Unfilled',...ids])];
    }
    if (title === 'Insert') {
      for (const [mode,label] of [['symbol','Symbol'],['equation','Equation']]) {
        const tool = document.createElement('button');
        tool.type = 'button';
        tool.textContent = label;
        if(writer)tool.dataset.command=mode==='symbol'?'.uno:CharmapControl':'.uno:InsertObjectStarMath';
        tool.setAttribute('aria-haspopup','dialog');
        tool.onclick = () => openInsertion(mode);
        controls.append(tool);
      }
      controls.append(separator());
      ids = [...new Set([...(panes.Table ? ['.uno:InsertTable'] : []), '.uno:InsertAnnotation', ...ids])];
      ids = ids.filter(id => !['.uno:CharmapControl','.uno:InsertObjectStarMath','.uno:InsertMath'].includes(id));
    }
    if(title==='Home') {
      const ordered=['Undo','Redo',...(homeOrder[moduleName] || [])].map(name=>'.uno:'+name).filter(id=>commands[id]);
      ids=[...new Set([...ordered,...ids])];
    }
    if (!parent.betaAccount && ((moduleName==='scalc' && title==='Data') || (moduleName==='simpress' && title==='Animations'))) {
      const timeline=moduleName==='simpress',tool=document.createElement('button');
      tool.type='button';tool.textContent=timeline?'Animation timeline':'Power Query M editor';tool.setAttribute('aria-haspopup','dialog');
      tool.onclick=()=>notify({kind:'file-action',action:timeline?'timeline':'power-query'});controls.append(tool,separator());
    }
    if (moduleName === 'simpress' && title === 'Transitions') {
      const effects = document.createElement('select');
      effects.setAttribute('aria-label', 'Apply transition to current slide');
      effects.add(new Option('Apply transition…', ''));
      for (const effect of ['None', 'Fade', 'Wipe', 'Push', 'Dissolve']) effects.add(new Option(effect, effect));
      effects.onchange = () => {
        if (effects.value) port.postMessage({ kind: 'transition', effect: effects.value });
        effects.value = '';
        canvas.focus();
      };
      controls.append(effects);
    }
    if(moduleName==='scalc' && title==='Data'){
      const goal=document.createElement('button');goal.type='button';goal.textContent='Goal Seek';
      goal.setAttribute('aria-haspopup','dialog');goal.onclick=()=>updateNavigation?.({kind:'open-goal-seek'});controls.append(goal);
    }
    if(sheet && title==='Insert')ids=ids.filter(id=>id!=='.uno:FunctionBox');
    if (moduleName === 'scalc' && title === 'Formulas') {
      const library = document.createElement('button');
      library.type = 'button';
      library.append(parent.outlineIcon('find'),'Function library');
      library.setAttribute('aria-haspopup','dialog');
      library.onclick = () => updateNavigation?.({kind:'browse-functions'});
      const check = document.createElement('button');
      check.type = 'button';
      check.textContent = 'Check formulas';
      check.onclick = () => { showFormulaReport(); port.postMessage({ kind: 'check-formulas' }); };
      controls.append(library,check);
    }
    if (title==='View') {
      if(moduleName==='swriter'){
        const outline=document.createElement('button');
        outline.type='button';outline.textContent='Document outline';
        outline.setAttribute('aria-controls','document-outline');
        outline.setAttribute('aria-expanded',String(!document.getElementById('document-outline').hidden));
        outline.onclick=()=>updateNavigation?.({kind:'toggle-outline',anchor:tabs.querySelector('[aria-expanded=true]')});
        controls.append(outline);
      }
      const percentages=[50,75,100,125,150,200];
      if(sheet){
        for(const percent of percentages){
          const option=document.createElement('button');
          option.type='button';option.textContent=percent+'%';option.dataset.zoom=String(percent);
          option.onclick=()=>port.postMessage({kind:'zoom',value:String(percent)});
          controls.append(option);
        }
      }else{
      const zoom=document.createElement('select');
      zoom.title='Zoom';zoom.setAttribute('aria-label','Zoom');
      zoom.add(new Option('Zoom…',''));
      if (moduleName==='swriter') {zoom.add(new Option('Fit page width','width'));zoom.add(new Option('Fit page','page'));}
      for (const percent of percentages) zoom.add(new Option(percent+'%',String(percent)));
      zoom.onchange=()=>{if(zoom.value)port.postMessage({kind:'zoom',value:zoom.value});zoom.value='';canvas.focus();};
      controls.append(zoom);
      }
    }
    if (moduleName === 'simpress' && title === 'Slide Show') {
      const animated = document.createElement('button');
      animated.type = 'button';
      animated.textContent = 'Play with animations';
      animated.onclick = startAnimatedShow;
      const notes = document.createElement('button');
      notes.type = 'button';
      notes.textContent = 'Present with notes';
      notes.onclick = () => startSlideShow(false, false);
      controls.append(animated,notes);
      if(canRecordSlides){
        const record=document.createElement('button');
        record.type='button';record.textContent='Record slide show';
        record.onclick=()=>startSlideShow(false,false,false,true);
        controls.append(record);
      }
    }
    if(writer && controls!==toolbar){
      // The text-format pane remains available in Tools for shape editing.
      if(title==='Home'){
        ids=[...new Set([...ids,...panes['Text format']])].filter(id=>
          !['Cut','Copy','Paste','Undo','Redo','CharFontName','FontHeight','InsertGraphic','InsertPagebreak',
            'InsertAnnotation','CharmapControl','Zoom','Navigator','PrintPreview'].includes(id.slice(5)));
      }
      if(title==='View')ids=ids.filter(id=>id!=='.uno:Print');
    }
    if(sheet)ids=ids.filter(id=>!['.uno:Sidebar','.uno:Menubar','.uno:InputLineVisible'].includes(id));
    if(sheet && controls!==toolbar){
      ids=[...new Set([...(sheetMenuCommands[title] || []).map(name=>'.uno:'+name),...ids])]
        .filter(id=>sheetCommand(id) && !sheetToolbarIds.has(id) && (!menuOwners.has(id) || menuOwners.get(id)===title) && id!=='.uno:Zoom');
    }
    ids.forEach((command, index) => {
      const [nativeLabel, png, id] = sheetCommand(command);
      const pencil = moduleName === 'sdraw' && id === '.uno:Freeline_Unfilled';
      const spellingLabels={'.uno:SpellDialog':'Check spelling now','.uno:SpellOnline':'Check spelling as I type'};
      const label = menuEditor ? spellingLabels[id] || nativeLabel.replace(/\s*\(double[- ]click for multi-selection\)/ig,'').trim() : pencil ? 'Pencil' : nativeLabel;
      if (buttons.has(id)) return;
      if (nativeChoices[id]) {
        const picker = document.createElement('select');
        picker.title = label;
        picker.setAttribute('aria-label',label);
        picker.dataset.command = id;
        picker.disabled = true;
        picker.add(new Option(label,''));
        for (const [value, name] of nativeChoices[id]) picker.add(new Option(name,String(value)));
        picker.onchange = () => {
          if (picker.value !== '') port.postMessage({kind:'command', id, generation, value:Number(picker.value)});
          canvas.focus();
        };
        buttons.set(id,picker);
        controls.append(picker);
        return;
      }
      if (['.uno:BackgroundColor','.uno:Color','.uno:CharBackColor'].includes(id)) {
        const foreground=id==='.uno:Color',highlight=id==='.uno:CharBackColor';
        const picker = colorPicker(foreground?'Text color':highlight?'Highlight color':label,foreground?'textColor':highlight?'paint':'fillColor',foreground?'#ffffff':'#333333',
          color=>port.postMessage({kind:'command',id,generation,color}),foreground?'Automatic text color':highlight?'No highlight':'No fill');
        const input = picker.querySelector('input');
        input.disabled = true;
        buttons.set(id,input);
        if(menuEditor && controls!==toolbar){
          picker.dataset.command=id;
          const trigger=picker.querySelector('.sheet-palette-trigger');
          trigger.append(trigger.title);
          trigger.classList.add('sheet-menu-color-action');
        }
        controls.append(picker);
        return;
      }
      if (id === '.uno:AssignLayout' && moduleName === 'simpress') {
        const layouts = [[20,'Blank'],[0,'Title slide'],[1,'Title and content'],[3,'Title and two content areas'],
          [19,'Title only'],[32,'Centered text'],[15,'Two content areas beside one'],[12,'One content area beside two'],
          [16,'Two content areas above one'],[14,'Stacked content'],[18,'Four content areas'],[34,'Six content areas'],
          [27,'Vertical title and stacked content'],[28,'Vertical title and content'],[29,'Title and vertical content'],
          [30,'Title and two vertical content areas']];
        const picker = document.createElement('select');
        picker.setAttribute('aria-label','Slide layout');
        picker.title = 'Slide layout';
        picker.disabled = true;
        picker.add(new Option('Slide layout…',''));
        for (const [value, text] of layouts) picker.add(new Option(text,String(value)));
        picker.onchange = () => {
          if (picker.value) port.postMessage({kind:'command',id,generation,layout:Number(picker.value)});
          canvas.focus();
        };
        buttons.set(id,picker);
        controls.append(picker);
        return;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.disabled = !browserCommands.has(id);
      if(id===panelCommand) {
        button.setAttribute('aria-controls',panelId);
        button.setAttribute('aria-pressed',String(!document.getElementById(panelId).hidden));
      }
      if (id === '.uno:FullScreen') {
        button.disabled = !document.fullscreenEnabled;
        button.setAttribute('aria-pressed',String(Boolean(document.fullscreenElement)));
      }
      button.dataset.command = id;
      button.title = id === '.uno:TableDialog' ? 'Table properties, borders, and shading' : label;
      if(menuEditor && nativeLabel!==label && /double[- ]click/i.test(nativeLabel))button.title=nativeLabel;
      button.setAttribute('aria-label', label);
      if((title==='Home' && (moduleName==='sdraw' ? id==='.uno:Text' : index===2)) || (title===profile?.label && (writer || sheet || draw) && index===2)){
        controls.append(separator());appendFontPickers();
      }
      if((writer || draw) && controls===toolbar && ['.uno:LeftPara','.uno:SelectObject','.uno:DefaultBullet','.uno:HyperlinkDialog'].includes(id))controls.append(separator());
      if(sheet && controls===toolbar && ['.uno:NumberFormatCurrency','.uno:AlignLeft','.uno:AutoSum'].includes(id))controls.append(separator());
      const glyph=parent.officeCommandGlyph(command.slice(5));
      if(sheet && controls!==toolbar) button.append(sheetMenuSymbol(command.slice(5),label));
      else if(glyph) button.append(parent.outlineIcon(glyph));
      else if (png) {
        const icon = new Image();
        icon.src = 'data:image/png;base64,' + png;
        icon.alt = '';
        button.append(icon);
      }
      if ((menuEditor && controls !== toolbar) || pencil || (!glyph && !png) || (ids.length < 5 && title!=='Home')) button.append(label);
      if (commandGroups[command] || id === '.uno:InsertTable') button.setAttribute('aria-haspopup','dialog');
      button.addEventListener('mousedown',event=>{if(event.button===0)event.preventDefault();});
      button.addEventListener('click', async () => {
        if(moduleName==='sdraw' && (id==='.uno:InsertLayer' || id==='.uno:ModifyLayer')){
          return port.postMessage({kind:'read-layer',create:id==='.uno:InsertLayer'});
        }
        if(sheet && id==='.uno:DataDataPilotRun')return workflows.pivot();
        if(menuEditor && id==='.uno:SearchDialog')return workflows.find();
        if(id==='.uno:Paste' && browserCommands.has(id))return pasteFromBrowser();
        if(id==='.uno:RenameTable' && moduleName==='scalc')return updateNavigation?.({kind:'rename-sheet-prompt'});
        if(id===panelCommand) {
          const strip=document.getElementById(panelId);
          strip.hidden=!strip.hidden;
          button.setAttribute('aria-pressed',String(!strip.hidden));
          window.dispatchEvent(new Event('resize'));
          canvas.focus();
          return;
        }
        if(['.uno:CompareDocuments','.uno:MergeDocuments'].includes(id) && ['swriter','scalc'].includes(moduleName))
          return chooseReviewFile(moduleName,id,generation);
        if (id === '.uno:FullScreen') {
          try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await document.documentElement.requestFullscreen();
          } catch { document.getElementById('editor-feedback').textContent='The browser could not switch full screen.'; }
          return;
        }
        if (id === '.uno:Print' || (id==='.uno:PrintPreview' && browserCommands.has(id))) return notify({kind:'file-action',action:'print'});
        if (id === '.uno:NewWindow') return notify({kind:'file-action',action:'new-window'});
        if (id === '.uno:Presentation' || id === '.uno:PresentationCurrentSlide') return startSlideShow(id.endsWith('CurrentSlide'));
        if (id === '.uno:RehearseTimings') return startSlideShow(false,false,true);
        if (id === '.uno:Validation') return port.postMessage({kind:'read-validation'});
        if (id === '.uno:InsertGraphic') return insertImage();
        if (id === '.uno:InsertAnnotation') return openInsertion('comment');
        if (id === '.uno:CharmapControl') return openInsertion('symbol');
        if (id === '.uno:InsertObjectStarMath' || id === '.uno:InsertMath') return openInsertion('equation');
        if (commandGroups[command]) return openCommandPalette(command);
        if (id === '.uno:InsertTable') {
          const size = await chooseTableSize({advanced:true,insert:dimensions=>new Promise((resolve,reject)=>{
            tableRequest = {resolve,reject};
            port.postMessage({kind:'command', id, generation, dimensions});
          })});
          canvas.focus();
          if (size?.advanced) port.postMessage({kind:'command', id, generation});
          return;
        }
        canvas.focus();
        const pointerTool=drawingTools.has(id.slice(5)) || (title==='Form' && formTools.has(id.slice(5)));
        activateTool(id,pointerTool);
      });
      buttons.set(id, button);
      controls.append(button);
      if (title === 'Table' && id === '.uno:InsertTable') {
        tableHint = document.createElement('span');
        tableHint.className = 'table-selection-hint';
        tableHint.textContent = 'Select an editable table cell to change rows and columns.';
        tableHint.hidden = true;
        controls.append(tableHint);
      }
      if(menuEditor && controls===toolbar && id===(writer ? '.uno:Strikeout' : '.uno:Underline')) {
        const applyColor = property => value => port.postMessage({kind:'selection-color',property,value});
        controls.append(colorPicker('Text color','textColor','#ffffff',applyColor('CharColor'),'Automatic text color'),
          moduleName==='scalc' ? colorPicker('Cell fill','fillColor','#333333',applyColor('CellBackColor')) : colorPicker('Highlight color','paint','#454545',applyColor('CharBackColor'),'No highlight'),separator());
      }
    });
    ribbonIds = [...buttons.keys()].filter(id=>!browserCommands.has(id));
    // Draw exposes the individual distribution actions even when its desktop popup has no dispatch.
    if (buttons.has('.uno:DistributeSelection') && commandGroups['.uno:DistributeSelection']) {
      ribbonIds=ribbonIds.filter(id=>id!=='.uno:DistributeSelection');
      ribbonIds.push('.uno:DistributeHorzLeft');
    }
    if(title==='Home' || title==='Text format' || (title===profile?.label && (writer || sheet || draw))) ribbonIds.push('.uno:CharFontName','.uno:FontHeight');
    // Keep the fixed toolbar commands live while a document menu is open.
    // Closing a menu must not invalidate a pending file picker or table dialog.
    if((writer || draw) && controls===toolbar)fixedIds=ribbonIds;
    watch((writer || draw) && controls!==toolbar ? [...new Set([...fixedIds,...ribbonIds])] : ribbonIds);
    controls.scrollLeft=0;
    if((writer || draw) && controls!==toolbar)return;
    requestAnimationFrame(()=>{refreshTabs();refreshCommands();});
    window.dispatchEvent(new Event('resize'));
  }
  function mountEditorMenus() {
    const popup=document.createElement('div');
    popup.className='sheet-command-menu';
    popup.hidden=true;
    document.body.append(popup);
    tabs.setAttribute('role','group');
    tabs.setAttribute('aria-label',slides ? 'Presentation menus' : draw ? 'Drawing menus' : writer ? 'Document menus' : 'Spreadsheet menus');
    let anchor, toolbarButtons, toolbarIds, desktopVisible=false;
    function close() {
      if (!anchor) return;
      anchor.setAttribute('aria-expanded','false');
      anchor=null;
      popup.hidden=true;
      controls=toolbar;
      activeTitle=profile.label;
      buttons.clear();
      for(const [id,control] of toolbarButtons)buttons.set(id,control);
      ribbonIds=toolbarIds;
      tableHint=null;
      if(!writer)watch(ribbonIds);
    }
    function position() {
      const rect=anchor.getBoundingClientRect();
      popup.style.top=rect.bottom+'px';
      popup.style.left=Math.max(4,Math.min(rect.left,innerWidth-popup.offsetWidth-4))+'px';
      popup.style.maxHeight=Math.max(80,innerHeight-rect.bottom-8)+'px';
    }
    function organizeMenu(title,container){
      const sections={
        File:[['Create and import',/new spreadsheet|new document|import/i],['Manage file',/copy-file|make a copy|share|rename|history|details|trash/i],['Export and print',/download|pdf|print/i]],
        Edit:[['Clipboard',/cut|copy|paste/i],['Delete and clear',/delete|clear/i]],
        View:[['Zoom and fit',/zoom|optimal|entire page|page width/i],['Display',/view|formula|headers|grid|highlight|page break/i],['Groups and comments',/group|comment/i]],
        Insert:[['Shapes',/polygon|rectangle|ellipse|callout|curve|shapes|stars and banners|flowchart|line toolbox|insert line|lines and arrows|draw functions/i],['Cells and sheets',/rows|columns|sheet|cell/i],['Drawing and media',/shape|graphic|image|draw|line|polygon|ellipse|text|caption|gallery|symbol|equation/i],['Fields and links',/function|link|checkbox|validation|name/i]],
        Home:[['Text and font',/font|bold|italic|underline|strike|script|grow|shrink|color/i],['Alignment and wrapping',/align|indent|wrap|direction|merge/i],['Number formats',/number|decimal|percent/i],['Cell appearance',/format|design|attributes/i]],
        Data:[['Sort and filter',/sort|filter/i],['Names and ranges',/name|range|selectdb/i],['Groups and subtotals',/group|detail|subtotal/i],['Protection and validation',/protect|valid/i],['Queries and analysis',/query|pivot|calculate|provider|consolidate|goal seek|text to columns/i]],
        Review:[['Spelling and language',/spell|thesaurus|hyphen/i],['Comments and notes',/comment|note/i],['Changes and comparisons',/change|compare|merge/i]]
      };
      if(writer){
        sections.Home=[['Text and font',/font|bold|italic|underline|strike|script|grow|shrink|color|case|caps|shadow|overline/i],['Alignment and indentation',/align|indent|leftpara|rightpara|centerpara|justifypara|direction/i],['Lists and spacing',/bullet|numbering|space/i]];
        sections.Table=[['Insert',/insert/i],['Delete',/delete/i],['Select',/select/i],['Rows and columns',/row|column/i]];
        sections.File[0]=['Create and import',/new document|open|import/i];
        sections.Insert[1]=['Pages and sections',/page|section/i];
      }
      const items=Array.from(container.children);
      for(const separator of container.querySelectorAll('.command-separator'))separator.remove();
      for(const [label,pattern] of sections[title] || []){
        const matches=items.filter(item=>item.parentElement===container && pattern.test([item.dataset.zoom && 'Zoom',item.dataset.command,item.title,item.getAttribute('aria-label'),item.textContent].join(' ')));
        if(matches.length<2)continue;
        const group=document.createElement('details'),summary=document.createElement('summary');
        summary.append(label,parent.outlineIcon('chevronDown'));
        group.append(summary);container.insertBefore(group,matches[0]);group.append(...matches);
      }
    }
    function addDocPanels(){
      const fragment=document.createDocumentFragment();
      for(const [name,id] of [['Tabs','doc-labels'],['Comments','doc-comments']]){
        const item=document.createElement('button');
        item.type='button';
        item.textContent=name;
        item.setAttribute('aria-controls',id);
        item.onclick=()=>{
          const panel=document.getElementById(id);
          if(!panel)return;
          const rect=anchor.getBoundingClientRect();
          close();
          showDocPanel(panel,rect);
          const target=panel.querySelector('[aria-current],.doc-label button') || panel.querySelector('button');
          target?.focus();
        };
        fragment.append(item);
      }
      popup.prepend(fragment);
    }
    function open(button,title) {
      if(!anchor){toolbarButtons=new Map(buttons);toolbarIds=ribbonIds;}
      anchor?.setAttribute('aria-expanded','false');
      anchor=button;
      anchor.setAttribute('aria-expanded','true');
      popup.hidden=false;
      popup.scrollTop=0;
      controls=popup;
      if(title==='Tools'){
        popup.replaceChildren();
        if(writer){
          const desktop=document.createElement('button');
          desktop.type='button';
          desktop.textContent='Toggle desktop menus';
          desktop.onclick=()=>{
            desktopVisible=!desktopVisible;
            port.postMessage({kind:'desktop-controls',show:desktopVisible});
          };
          popup.append(desktop);
        }
        let expanded;
        for(const group of toolGroups){
          if(group==='Form' && !floatingForms && !panes.Form.some(id=>id.includes('ContentControl')))continue;
          const item=document.createElement('button');
          const panel=document.createElement('div');
          panel.id='sheet-tools-'+toolGroups.indexOf(group);
          panel.className='sheet-tool-panel';
          panel.hidden=true;
          item.type='button';
          item.append(groupLabel(group),parent.outlineIcon('chevronDown'));
          item.setAttribute('aria-controls',panel.id);
          item.setAttribute('aria-expanded','false');
          item.onclick=event=>{
            event.stopPropagation();
            const opening=panel.hidden;
            if(expanded){
              expanded.item.setAttribute('aria-expanded','false');
              expanded.panel.hidden=true;
              expanded.panel.replaceChildren();
              expanded=null;
            }
            if(opening){
              expanded={item,panel};
              panel.hidden=false;
              item.setAttribute('aria-expanded','true');
              controls=panel;
              select(group);
            }
            position();
          };
          popup.append(item,panel);
        }
      }else {
        select(title);
        organizeMenu(title,popup);
        if(writer && title==='Edit')addDocPanels();
      }
      position();
      popup.querySelector('button:not(:disabled),select:not(:disabled)')?.focus({preventScroll:true});
    }
    for(const title of visibleTabs){
      const button=document.createElement('button');
      button.type='button';button.textContent=groupLabel(title);
      button.setAttribute('aria-expanded','false');
      button.onclick=()=>anchor===button?close():open(button,title);
      tabs.append(button);
    }
    popup.addEventListener('click',event=>{
      if(event.target.closest('button') && !event.target.closest('.ribbon-color') && !paletteButtons)close();
    });
    document.addEventListener('pointerdown',event=>{
      if(anchor && !colorOptions.contains(event.target) && !popup.contains(event.target) && !tabs.contains(event.target) && !event.target.closest('dialog'))close();
    },{capture:true,signal:ribbonSignal});
    document.addEventListener('keydown',event=>{
      if(anchor && event.key==='Escape' && !document.querySelector('dialog[open]')){
        const button=anchor;close();button.focus();event.preventDefault();
      }
    },{signal:ribbonSignal});
    window.addEventListener('resize',()=>{if(anchor)position()},{signal:ribbonSignal});
    tabs.addEventListener('scroll',()=>{if(anchor)position()});
    document.getElementById('ribbon').classList.add('focused-ribbon','sheet-menus');
    document.getElementById('ribbon').hidden=false;
  }
  if(menuEditor)mountEditorMenus();
  else {
  for (const title of visibleTabs) {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.setAttribute('role','tab');
    tab.setAttribute('aria-controls','commands');
    tab.dataset.group = title;
    tab.textContent = groupLabel(title);
    tab.onclick = () => select(title);
    tab.onkeydown = event => {
      const primaryTabs=Array.from(tabs.querySelectorAll('[role="tab"]'));
      const index=primaryTabs.indexOf(tab),count=primaryTabs.length;
      const positions={Home:0,End:count-1,ArrowRight:(index+1)%count,ArrowLeft:(index+count-1)%count};
      if(!Object.hasOwn(positions,event.key))return;
      event.preventDefault();
      const next=primaryTabs[positions[event.key]];
      next.focus();
      next.click();
    };
    tabs.append(tab);
  }
  {
    more.setAttribute('aria-label', 'More tool groups');
    more.add(new Option(sheet ? 'Tools' : 'More tools', ''));
    for (const title of toolGroups) more.add(new Option(title, title));
    let desktop=false;
    const advanced=new Option('Show desktop menus','desktop');if(!sheet)more.add(advanced);
    more.onchange=()=>{
      if (more.value!=='desktop') return select(more.value || 'Home');
      desktop=!desktop;advanced.textContent=desktop?'Hide desktop menus':'Show desktop menus';
      port.postMessage({kind:'desktop-controls',show:desktop});more.value='';
    };
    tabs.append(more);
  }
  const ribbon=document.getElementById('ribbon');
  if(profile){
    const tabRow=tabs.parentElement;
    const commandRow=controls.parentElement;
    ribbon.classList.add('focused-ribbon');
    groupPicker=document.createElement('select');
    groupPicker.className='editor-group-picker';
    groupPicker.setAttribute('aria-label','Editing tool group');
    groupPicker.add(new Option(profile.label,profile.label));
    const groups=document.createElement('optgroup');groups.label='Tool groups';groupPicker.append(groups);
    for(const title of [...visibleTabs,...toolGroups]){
      if(sheet || panes[title]?.length)groups.append(new Option(groupLabel(title),title));
    }
    const reveal=new Option('Show full ribbon','full');if(!sheet)groupPicker.add(reveal);
    if(!sheet)groupPicker.add(new Option('Toggle desktop menus','desktop'));
    groupPicker.onchange=()=>{
      if(groupPicker.value==='full'){
        tabRow.hidden=!tabRow.hidden;
        reveal.textContent=tabRow.hidden?'Show full ribbon':'Hide full ribbon';
        select(tabRow.hidden?profile.label:(activeTitle===profile.label?'Home':activeTitle));
      }else if(groupPicker.value==='desktop'){
        more.value='desktop';more.onchange();groupPicker.value=activeTitle;
      }else select(groupPicker.value);
    };
    tabRow.hidden=!sheet;
    commandRow.prepend(groupPicker);
    if(sheet){
      ribbon.hidden=false;
    }else{
      const compact=matchMedia('(max-width:480px)');
      const toggle=document.createElement('button');
      toggle.type='button';toggle.className='compact-editor-tools';toggle.textContent='Tools';
      toggle.setAttribute('aria-label','Editing tools');toggle.setAttribute('aria-controls','ribbon');
      let expanded=false;
      function arrange(){
        ribbon.before(toggle);
        toggle.hidden=!compact.matches;
        ribbon.hidden=compact.matches && !expanded;
        toggle.setAttribute('aria-expanded',String(!ribbon.hidden));
        window.dispatchEvent(new Event('resize'));
      }
      toggle.onclick=()=>{expanded=!expanded;arrange();if(expanded)groupPicker.focus()};
      compact.addEventListener('change',()=>{expanded=false;arrange()},{signal:ribbonSignal});
      arrange();
    }
  }else ribbon.hidden=false;
  }
  select(profile?.label || (moduleName==='sdraw'?'Canvas':'Home'));
  return data => {
    if(data.kind==='text-format-context'){
      // Calc also shows its text toolbar when a newly drawn shape is selected.
      if(!menuEditor && !insertingSheetShape && panes['Text format'] && activeTitle!=='Text format'){
        previousTextTab=activeTitle;
        select('Text format');
      }
      return;
    }
    if (data.kind === 'navigation-state') {
      if(moduleName==='scalc' && previousTextTab && activeTitle==='Text format'){
        if(data.address==='')selectedTextShape=true;
        else if(selectedTextShape && data.address)select(previousTextTab);
      }
      const picker = buttons.get('.uno:AssignLayout');
      if (picker && data.layout !== undefined) picker.value = String(data.layout);
      return;
    }
    if (data.kind === 'table-result') {
      if (data.error) tableRequest?.reject(Error(data.error));
      else tableRequest?.resolve();
      tableRequest = null;
      return;
    }
    if (data.kind === 'watch-ready') {
      if (data.generation === generation) {
        controls.setAttribute('aria-busy','false');
        refreshCommands();
      }
      return;
    }
    if (data.kind === 'equation-selection') {
      if (data.source && insertDialog.open && insertMode === 'equation' && notation.value === 'starmath' && !insertValue.value) {
        insertValue.value = data.source;
        document.getElementById('insert-title').textContent = 'Edit equation';
        insertCommit.textContent = 'Update';
      }
      return;
    }
    if (data.kind === 'insertion-result') {
      document.getElementById('insert-cancel').disabled = false;
      insertCommit.disabled = false;
      if (data.error) insertStatus.textContent = data.error;
      else { insertDialog.close(); canvas.focus(); }
      return;
    }
    if (data.kind === 'formula-report') return showFormulaReport(data);
    if (data.kind === 'pointer-tool') {
      if(data.request===pointerRequest)canvas.setAttribute('aria-busy','false');
      return;
    }
    if (data.generation !== generation) return;
    if (data.id==='.uno:CharFontName' || data.id==='.uno:FontHeight') {
      const picker=(writer || draw ? toolbar : controls).querySelector(data.id==='.uno:CharFontName'?'.font-picker':'.size-picker');
      if (picker) {
        picker.disabled=!data.enabled;
        const value=String(data.display ?? '');
        if (value && !Array.from(picker.options).some(option=>option.value===value)) picker.add(new Option(value,value));
        picker.value=value;
      }
      return;
    }
    const button = !paletteButtons && data.id==='.uno:DistributeHorzLeft' && buttons.has('.uno:DistributeSelection')
      ? buttons.get('.uno:DistributeSelection') : (paletteButtons || buttons).get(data.id);
    if (!button) return;
    if(button.type==='color'){
      const group=button.closest('.ribbon-color');
      group.hidden=data.supported===false;
      group.querySelector('.color-options-trigger').disabled=!data.enabled;
      button.disabled=!data.enabled;
      if(Number.isInteger(data.display)){
        const value=data.display>=0 && data.display<=0xffffff?'#'+data.display.toString(16).padStart(6,'0'):'transparent';
        if(value!=='transparent')button.value=value;
        button.parentElement.style.setProperty('--swatch',value);group.style.setProperty('--swatch',value);
      }
      return;
    }
    button.hidden = data.supported === false;
    button.disabled = !data.enabled;
    if (nativeChoices[data.id] && button.tagName === 'SELECT') {
      button.value = nativeChoices[data.id].some(([value])=>value === data.display) ? String(data.display) : '';
    }
    if (tableHint && data.id === '.uno:InsertRowsAfter') tableHint.hidden = data.enabled;
    if (data.id === '.uno:AssignLayout' && button.tagName === 'SELECT') button.value = String(data.display ?? '');
    if (typeof data.checked === 'boolean') button.setAttribute('aria-pressed', String(data.checked));
  };
}

// Search and workbook dialogs use the editor thread for document operations.
function mountEditorWorkflows(port,advancedSearch,writer) {
  const dialog=document.createElement('dialog');
  dialog.className='sheet-workflow';
  document.body.append(dialog);
  let status,serial=0;
  function send(action,values={}) {
    const id=++serial;
    return new Promise((resolve,reject)=>{
      const receive=({data})=>{
        if(data.kind!=='sheet-workflow-result'||data.id!==id)return;
        port.removeEventListener('message',receive);
        data.error?reject(Error(data.error)):resolve(data.result);
      };
      port.addEventListener('message',receive);
      port.postMessage({kind:'sheet-workflow',id,action,...values});
    });
  }
  function button(host,label,run){
    const b=document.createElement('button');b.type='button';b.textContent=label;
    b.onclick=async()=>{b.disabled=true;try{await run();}catch(e){status.textContent=e.message;}finally{b.disabled=false;}};
    host.append(b);return b;
  }
  function field(host,label,type='text'){
    const wrap=document.createElement('label'),input=document.createElement('input');
    input.type=type;wrap.append(label,input);host.append(wrap);return input;
  }
  function open(title){
    dialog.replaceChildren();
    const heading=document.createElement('header'),h=document.createElement('h2');
    h.textContent=title;heading.append(h);
    button(heading,'×',()=>dialog.close()).setAttribute('aria-label','Close');
    dialog.append(heading);dialog.setAttribute('aria-label',title);
    status=document.createElement('output');dialog.showModal();
  }
  function finish(){dialog.append(status);dialog.querySelector('input')?.focus();}
  function find(){
    open('Find and replace');
    const text=field(dialog,'Find'),replacement=field(dialog,'Replace with');
    const options=document.createElement('details'),summary=document.createElement('summary');
    summary.textContent='Search options';options.append(summary);dialog.append(options);
    const exact=field(options,writer?'Whole words':'Entire cells','checkbox'),match=field(options,'Match case','checkbox'),
      formatted=!writer && field(options,'Formatted display','checkbox'),all=!writer && field(options,'All sheets','checkbox');
    button(options,'Advanced search options…',()=>{dialog.close();advancedSearch();});
    const actions=document.createElement('footer');dialog.append(actions);
    for(const [index,label] of ['Find next','Find all','Replace','Replace all','Find previous'].entries()){
      button(actions,label,async()=>{
        if(!text.value){text.focus();return;}
        const query={text:text.value,replacement:replacement.value,exact:exact.checked,match:match.checked,index};
        status.textContent=await send('search',writer ? query : {...query,formatted:formatted.checked,all:all.checked});

      });
    }
    text.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();actions.firstElementChild.click();}};
    finish();
  }
  function chip(){
    open('Insert link chip');
    const label=field(dialog,'Display text'),url=field(dialog,'Link','url');
    button(dialog,'Insert',async()=>{
      const target=new URL(url.value);
      if(!['https:','http:','mailto:'].includes(target.protocol))throw Error('Enter a web or email link.');
      await send('chip',{label:label.value.trim() || target.href,url:target.href});dialog.close();
    });finish();
  }
  async function filters(){
    open('Saved filter views');
    const saved=document.createElement('select');saved.setAttribute('aria-label','Saved views');dialog.append(saved);
    async function reload(){
      const views=await send('views');saved.replaceChildren();
      for(const v of views)saved.add(new Option(v,v));
    }
    button(dialog,'Apply saved view',async()=>{if(saved.value){await send('apply-view',{name:saved.value});dialog.close();}});
    const name=field(dialog,'View name'),range=field(dialog,'Range including headers'),column=field(dialog,'Column number within range','number'),value=field(dialog,'Equals');
    column.min='1';column.value='1';range.placeholder='A1:C20';
    button(dialog,'Save and apply',async()=>{
      if(!name.value.trim() || !range.value.trim() || !column.checkValidity())throw Error('Enter a name, range and column.');
      await send('save-view',{name:name.value.trim(),range:range.value.trim(),column:Number(column.value),value:value.value});await reload();status.textContent='View saved and applied.';
    });
    button(dialog,'Clear filter',async()=>{if(saved.value){await send('clear-view',{name:saved.value});dialog.close();}});
    finish();try{await reload();}catch(e){status.textContent=e.message;}
  }
  let recorder;
  function record(){
    if(recorder?.state==='recording'){recorder.stop();return;}
    open('Record worksheet video');
    button(dialog,'Start recording',()=>{
      const stream=document.querySelector('#qtcanvas').captureStream(24);
      const chunks=[];
      try{recorder=new MediaRecorder(stream);}catch(e){stream.getTracks().forEach(t=>t.stop());throw e;}
      const stop=document.createElement('button');stop.className='sheet-record-stop';stop.textContent='Stop recording';
      stop.onclick=()=>{if(recorder.state==='recording')recorder.stop();};
      recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
      recorder.onstop=()=>{
        stream.getTracks().forEach(t=>t.stop());stop.remove();
        const blob=new Blob(chunks,{type:recorder.mimeType}),a=document.createElement('a');
        a.href=URL.createObjectURL(blob);a.download='Worksheet recording.'+(blob.type.includes('mp4')?'mp4':'webm');a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),60000);
      };
      recorder.start(500);document.body.append(stop);dialog.close();
    });finish();
  }
  async function pivot(){
    open('Pivot table');
    const source=field(dialog,'Source range'),fields=document.createElement('section');
    const pick=(label,options)=>{
      const wrap=document.createElement('label'),select=document.createElement('select');
      select.setAttribute('aria-label',label);wrap.append(label,select);fields.append(wrap);
      for(const [value,text] of options)select.add(new Option(text,value));
      return select;
    };
    async function load(){
      const info=await send('pivot-source',{range:source.value.trim()});
      source.value=info.range;source.readOnly=Boolean(info.existing);fields.replaceChildren();
      const choices=info.headers.map((h,i)=>[i,h||'Column '+(i+1)]);
      const rows=pick('Rows',choices),cols=pick('Columns',[[-1,'None'],...choices]),values=pick('Values',choices);
      const aggregation=pick('Summarize by',['Sum','Count','Average','Min','Max'].map(x=>[x.toUpperCase(),x]));
      rows.value=info.row;cols.value=info.column;values.value=info.value;aggregation.value=info.aggregate;
      status.textContent=info.existing?'Editing '+info.existing:'Results will open in a new worksheet.';
      button(fields,info.existing?'Apply changes':'Create pivot table',async()=>{
        if(source.value!==info.range){await load();return;}
        await send('pivot-save',{existing:info.existing,range:info.range,row:Number(rows.value),column:Number(cols.value),value:Number(values.value),aggregate:aggregation.value});dialog.close();
      });
    }
    button(dialog,'Load fields',load);dialog.append(fields);finish();
    try{await load();}catch(error){status.textContent=error.message;}
  }
  return {find,chip,filters,record,pivot};
}
