// These preferences are written to the engine's isolated session, outside the edited file.
let workspaceAppearance='dark';
// The native canvas uses packed RGB. Match theme.css --divider on black.
const workspaceDivider=0x121212;
function applyWorkspaceColors(css,bridge,factory,theme='dark',palette={}) {
  workspaceAppearance=theme==='light'?'light':'dark';
  const access=css.configuration.ReadWriteAccess.create(bridge.getUnoComponentContext(),'en-US');
  const scheme=access.getByHierarchicalName('/org.openoffice.Office.UI/ColorScheme/ColorSchemes').getByName('COLOR_SCHEME_LIBREOFFICE_AUTOMATIC');
  const colors=workspaceAppearance==='light'?{
    DocColor:0xffffff,AppBackground:0xffffff,FontColor:0x141414,DocBoundaries:0xededee,
    ObjectBoundaries:0xc2c2c8,TableBoundaries:0xe5e5e7,CalcGrid:0xe5e5e7,WriterTextGrid:0xe6e6e9,
    CalcNotesBackground:0xfff4cc,CalcComments:0x5c5c62,DrawGrid:0xe5e5e7,Shadow:0xededee,WriterFieldShadings:0xe6e6e9,CalcText:0x141414
  }:{DocColor:0x000000,AppBackground:0x000000,FontColor:0xf3f3f3,DocBoundaries:0x373737,
    ObjectBoundaries:0x494949,TableBoundaries:workspaceDivider,CalcGrid:0x1a1a1a,WriterTextGrid:workspaceDivider,
    CalcNotesBackground:0x303030,CalcComments:0xcacaca,DrawGrid:workspaceDivider,Shadow:0x080808,WriterFieldShadings:0x343434,CalcText:0xf3f3f3};
  // Change only the editor session's automatic colors, never explicit file styles.
  const background=/^#[0-9a-f]{6}$/i.test(palette.bg);
  const foreground=/^#[0-9a-f]{6}$/i.test(palette.text);
  if(background)colors.DocColor=colors.AppBackground=parseInt(palette.bg.slice(1),16);
  if(foreground)colors.FontColor=colors.CalcText=parseInt(palette.text.slice(1),16);
  const tint=amount=>{
    let result=0;
    for(const shift of [0,8,16]){
      const base=(colors.AppBackground>>shift)&255;
      const ink=(colors.FontColor>>shift)&255;
      result|=Math.round(base+(ink-base)*amount)<<shift;
    }
    return result;
  };
  if(background||foreground){
    colors.TableBoundaries=colors.DrawGrid=colors.WriterTextGrid=tint(.08);
    colors.CalcGrid=tint(.12);
    colors.DocBoundaries=colors.ObjectBoundaries=tint(.2);
    colors.CalcComments=tint(.72);
  }
  if (factory === 'swriter') {
    colors.DocColor = background||foreground?tint(.07):workspaceAppearance==='light'?0xf3f3f4:0x202020;
    colors.DocBoundaries = colors.DocColor;
    const boundaries = scheme.getByName("DocBoundaries");
    if (boundaries.getPropertySetInfo().hasPropertyByName("IsVisible")) boundaries.setPropertyValue("IsVisible", false);
    // Writer also uses the section boundary color to fill the whole comments margin.
    colors.WriterSectionBoundaries = colors.AppBackground;
    colors.Shadow = colors.AppBackground;
  }
  for(const [name,value] of Object.entries(colors)) if (scheme.hasByName(name))
    scheme.getByName(name).setPropertyValue('Color',new bridge.Any(bridge.type.long,value));
  const misc=access.getByHierarchicalName('/org.openoffice.Office.Common/Misc');
  // The engine falls back to its bundled theme when a theme is unavailable.
  misc.setPropertyValue('SymbolStyle', workspaceAppearance==='light'?'sifr':'sifr_dark');
  // Use the 24px native slots for ribbon-sized hit targets and inset their artwork.
  misc.setPropertyValue('SymbolSet',new bridge.Any(bridge.type.short,1));
  misc.setPropertyValue('ApplicationAppearance',new bridge.Any(bridge.type.short,workspaceAppearance==='light'?1:2));
  misc.setPropertyValue('Appearance',new bridge.Any(bridge.type.short,workspaceAppearance==='light'?1:2));
  const fontList=access.getByHierarchicalName('/org.openoffice.Office.Common/Font/View');
  fontList.setPropertyValue('ShowFontBoxWYSIWYG',false);
  access.commitChanges();
}
function hideDesktopControls(frame,css,bridge,moduleName,onTextToolbar) {
  const layout=frame.getPropertyValue('LayoutManager');
  const menu='private:resource/menubar/menubar';
  const textToolbar='private:resource/toolbar/'+(moduleName==='swriter'?'drawtextobjectbar':'textobjectbar');
  const hidden=[];
  let desktop=false,pending=false;
  const queue=css.awt.AsyncCallback.create(bridge.getUnoComponentContext());
  const reconcileToolbars=bridge.unoObject([css.awt.XCallback],{notify(){
    pending=false;
    if(desktop)return;
    const textVisible=layout.isElementVisible(textToolbar);
    hide();
    if(textVisible)onTextToolbar();
  }});
  // Context changes run inside native layout. Finish that layout before replacing the bar.
  layout.addLayoutManagerEventListener(bridge.unoObject([css.frame.XLayoutManagerListener],{
    disposing(){},
    layoutEvent(_source,event){
      if(desktop || pending || event!==css.frame.LayoutManagerEvents.UIELEMENT_VISIBLE)return;
      pending=true;queue.addCallback(reconcileToolbars,null);
    }
  }));
  function hide() {
    layout.lock();
    try {
      for(const ui of layout.getElements()) {
        const url=ui.ResourceURL;
        if (url && (url.includes('/toolbar/') || url.includes('/menubar/') || url.includes('/statusbar/')) && layout.isElementVisible(url)) {
          if(!hidden.includes(url)) hidden.push(url);
          layout.hideElement(url);
        }
      }
      layout.hideElement(menu);
    } finally {layout.unlock();}
  }
  return show=>{
    desktop=show;
    if(!show) {hide();return;}
    for(const url of new Set([menu,...hidden])) layout.showElement(url);
    const toolbars=layout.getElements().filter(ui=>ui.ResourceURL.includes('/toolbar/') && layout.isElementVisible(ui.ResourceURL))
      .map(ui=>ui.getRealInterface());
    styleOfficeWindows(toolbars,true,workspaceAppearance==='light'?{FaceColor:0xffffff,ButtonTextColor:0x5c5c62}:{FaceColor:0x000000,ButtonTextColor:0xb3b3b3});
  };
}

function styleOfficeWindows(windows, styleFonts=false, overrides={}) {
  const colors=workspaceAppearance==='light'?{
    FaceColor:0xf7f7f8,LightColor:0xffffff,LightBorderColor:0xe6e6e9,ShadowColor:0xededee,DarkShadowColor:0xc2c2c8,
    ActiveBorderColor:0xc2c2c8,DeactiveBorderColor:0xededee,WindowColor:0xfafafa,FieldColor:0xf7f7f8,
    DialogColor:0xfafafa,ActiveTabColor:0xe6e6e9,InactiveTabColor:0xfafafa,ButtonTextColor:0x141414,
    DialogTextColor:0x141414,FieldTextColor:0x141414,WindowTextColor:0x141414,LabelTextColor:0x222226,GroupTextColor:0x141414,
    MenuColor:0xfafafa,MenuBarColor:0xffffff,MenuTextColor:0x141414,MenuBarTextColor:0x5c5c62,MenuBorderColor:0xededee,
    HighlightColor:0xdcdce0,HighlightTextColor:0x141414,MenuHighlightColor:0xe6e6e9,MenuHighlightTextColor:0x141414,
    HelpColor:0xf1f1f2,HelpTextColor:0x141414,DisableColor:0x8a8a90,RadioCheckTextColor:0x141414,...overrides
  }:{
    FaceColor:0x161616,LightColor:0x333333,LightBorderColor:0x2f2f2f,ShadowColor:0x1e1e1e,DarkShadowColor:0x333333,
    ActiveBorderColor:0x363636,DeactiveBorderColor:0x292929,WindowColor:0x101010,FieldColor:0x171717,
    DialogColor:0x101010,ActiveTabColor:0x262626,InactiveTabColor:0x111111,ButtonTextColor:0xf2f2f2,
    DialogTextColor:0xf2f2f2,FieldTextColor:0xf2f2f2,WindowTextColor:0xf2f2f2,LabelTextColor:0xe8e8e8,GroupTextColor:0xeeeeee,
    MenuColor:0x111111,MenuBarColor:0x000000,MenuTextColor:0xf2f2f2,MenuBarTextColor:0xb3b3b3,MenuBorderColor:0x303030,
    HighlightColor:0x454545,HighlightTextColor:0xffffff,MenuHighlightColor:0x353535,MenuHighlightTextColor:0xffffff,
    HelpColor:0x222222,HelpTextColor:0xf2f2f2,DisableColor:0x858585,RadioCheckTextColor:0xe8e8e8,...overrides
  };
  for (const win of windows) {
    if (!styleFonts && win?.isVisible?.()===false)continue;
    const children=win?.getWindows?.() || [];
    if (windows.length < 120) windows.push(...children);

    const style=win?.StyleSettings;
    if (!style) continue;
    for (const [name,color] of Object.entries(colors)) {
      if (name in style && style[name]!==color) style[name]=color;
    }
    if (styleFonts) {
      for (const name of ['ApplicationFont','LabelFont','FieldFont','PushButtonFont','RadioCheckFont','GroupFont','TitleFont','FloatTitleFont','HelpFont','MenuFont','ToolFont']) {
        const font = style[name];
        if (!font || (font.Name==='Inter' && font.Height===10)) continue;
        font.Name='Inter';
        font.Height=10;
        style[name]=font;
      }
    }
  }
}

function styleEditorWindows(frame) {
  styleOfficeWindows([frame.getContainerWindow(),frame.getComponentWindow()],false,workspaceAppearance==='light'?{FaceColor:0xffffff}:
    {FaceColor:0x000000,LightColor:workspaceDivider,DarkShadowColor:workspaceDivider,ShadowColor:workspaceDivider,LightBorderColor:workspaceDivider});
}

// Impress and Draw expose generic XWindow peers for their canvas and its two
// scrollbars. Match the three adjacent siblings in the editing pane, so side
// panels, embedded objects and dialogs keep their controls.
function drawingViewControls(frame,withLayers) {
  const pending=[frame.getComponentWindow()];
  while(pending.length) {
    const children=pending.pop().getWindows?.() || [];
    const bounds=children.map(child=>child.getPosSize());
    for (const page of bounds.filter(r=>r.X===0 && r.Y===0 && r.Width>80 && r.Height>80)) {
      const x=bounds.findIndex(r=>r.X===0 && r.Y===page.Height && r.Width===page.Width && r.Height>0 && r.Height<=32);
      const y=bounds.findIndex(r=>r.Y===0 && r.X===page.Width && r.Height===page.Height && r.Width===bounds[x]?.Height);
      if (x>=0 && y>=0) {
        const nativeControls=[children[x],children[y]];
        if (withLayers) {
          const tabs=bounds.findIndex(r=>r.X===0 && r.Y===page.Height+bounds[x].Height &&
            r.Width===page.Width+bounds[y].Width && r.Height>0 && r.Height<=40);
          if (tabs>=0) nativeControls.push(children[tabs]);
        }
        return nativeControls;
      }
    }
    pending.push(...children);
  }
  return [];
}
