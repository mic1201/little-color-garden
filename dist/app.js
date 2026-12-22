import {t, english, setupLanguage} from './language.js';
import {tutorialSteps, tutorialIntroText, englishTutorialLines} from './tutorial-steps.js';
import {getFillRegions} from './fill-regions.js';
import {ORIGINAL_PAPER,paperView,paperPoint,includePoint,rasterSize,beginPaper,paperMarkup} from './paper.js';
import {createMusic} from './music.js';
import {setupAdultActions} from './adult-actions.js';
import {createRewards,rewardCollection,rewardExportMarkup} from './rewards.js';
import {createGameAvatar} from './avatar-game.js';
import {clampSpectrum,spectrumColor,spectrumName} from './color-spectrum.js';
import {drawFills,fillTarget,randomFillGradient,RAINBOW_COLORS,validFills} from './fills.js';
import {closureSvgMarkup} from './number-patterns.js';
import {brushes,stamps,updateBrushSummary} from './brush-ui.js';
import {createFocusMode} from './viewport.js';
import {patterns,patternCategories,availablePatterns,isLegacyPattern,svgMarkup,freeBoardIds} from './patterns.js';
import {W,H,MAX_STROKES,MAX_POINTS,coordinate,drawStroke,validDocument,backgroundColor} from './engine.js';
const $=s=>document.querySelector(s),canvas=$('#ink'),ctx=canvas.getContext('2d'),KEY='little-color-garden-v1';
setupLanguage(document);
const BASIC_COLORS = [
  ['red',t('紅色'),{x:.005,y:.28}],['orange',t('橘色'),{x:.078,y:.5}],
  ['yellow',t('黃色'),{x:.15,y:.5}],['green',t('綠色'),{x:.3,y:.62}],
  ['blue',t('藍色'),{x:.58,y:.55}],['purple',t('紫色'),{x:.762,y:.6}],
  ['black',t('黑色'),{x:0,y:1}],['white',t('白色'),{x:0,y:0}]
];
let colorPosition = BASIC_COLORS[0][2];
let rewards;
let avatar;
let tutorial, tutorialStep;
let stampShape='star',rainbow=false;
let state={version:1,pattern:'blank',strokes:[]},redo=[],color=spectrumColor(colorPosition),tool='marker',size=20,active=null,pointer=null,frame=0,saving=0,confirmAction=null,exportUrl=null,restoreMessage='',saveFailed=false;
try{const raw=localStorage.getItem(KEY);if(raw){const parsed=JSON.parse(raw);if(validDocument(parsed,patterns.map(p=>p.id))&&validFills(parsed)){const {numbers,...drawing}=parsed;state={...drawing,fillMode:drawing.fillMode??(numbers===true)}}else restoreMessage=t('舊暫存無法讀取；請另存喜歡的作品。')}}catch{restoreMessage=t('瀏覽器無法讀取暫存，離開前請儲存圖片。')}
let view={...ORIGINAL_PAPER};
let history=[...(state.fills||[]).map(fill=>({kind:'fill',region:fill.region,before:null,after:fill})),...state.strokes.map(stroke=>({kind:'stroke',stroke}))];
const liveInk=document.createElement('canvas');liveInk.width=W;liveInk.height=H;const liveInkCtx=liveInk.getContext('2d');
const androidCanvasOptions = globalThis.Capacitor?.getPlatform?.() === 'android'
  ? { willReadFrequently: true }
  : undefined;
const filled = document.createElement('canvas');
filled.width = W;
filled.height = H;
const filledCtx = filled.getContext('2d', androidCanvasOptions);
const committed = document.createElement('canvas');
committed.width = W;
committed.height = H;
const committedCtx = committed.getContext('2d', androidCanvasOptions);
let dirty = true;
function updateOverlays(){ $('#outline').innerHTML=paperMarkup(outlineMarkup(state.pattern),view) }
function paintInk(target,layer,area,preview=false,strokes=state.strokes){beginPaper(target,layer,area);for(const stroke of strokes)drawStroke(target,stroke);if(preview&&active)drawStroke(target,active);target.setTransform(1,0,0,1,0,0)}
function render(){frame=0;$('#board').style.background=backgroundColor(state);if(dirty){beginPaper(filledCtx,filled,view);drawFills(filledCtx,state,view);filledCtx.setTransform(1,0,0,1,0,0);paintInk(committedCtx,committed,view);dirty=false}ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(filled,0,0);if(active){liveInkCtx.setTransform(1,0,0,1,0,0);liveInkCtx.clearRect(0,0,liveInk.width,liveInk.height);liveInkCtx.drawImage(committed,0,0);liveInkCtx.setTransform(liveInk.width/view.width,0,0,liveInk.height/view.height,-view.x*liveInk.width/view.width,-view.y*liveInk.height/view.height);drawStroke(liveInkCtx,active);liveInkCtx.setTransform(1,0,0,1,0,0);ctx.drawImage(liveInk,0,0)}else ctx.drawImage(committed,0,0);$('#welcome').hidden=state.pattern!=='blank'||state.strokes.length>0||!!state.fills?.length||!!active;$('#welcome').style.display=$('#welcome').hidden?'none':'';$('#undo').disabled=!history.length;$('#redo').disabled=!redo.length}
function pointAt(x,y,rect){return paperPoint(x,y,rect,view)}
function rememberPoint(p){state.paper=includePoint(state.paper,p,size*2)}
function schedule(){if(!frame)frame=requestAnimationFrame(render)}
function storageWarning(message){$('#save-status').textContent=message;$('#storage-warning').hidden=false}
$('#storage-warning').onclick=()=>{finish();return adultActions.openParent()};
function save(){clearTimeout(saving);if(tutorial)return;try{localStorage.setItem(KEY,JSON.stringify(state));saveFailed=false;$('#storage-warning').hidden=true;$('#save-status').textContent=t('✓ 已暫存在這台裝置')}catch{saveFailed=true;storageWarning(t('暫存空間不足，請大人儲存圖片。'))}}
function changed(){dirty=true;render();if(tutorial)return;rewards?.stop();rewards?.sync();clearTimeout(saving);saving=setTimeout(save,300)}
function finish(){if(pointer===null)return;const id=pointer;pointer=null;if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);if(active?.points.length){state.strokes.push(active);history.push({kind:'stroke',stroke:active});redo=[];if(tutorialStep==='stroke'&&active.points.length>1)showTutorialStep('bucket')}active=null;changed()}
function setPattern(id){finish();avatar?.showDrawing();state={version:1,pattern:id,background:backgroundColor(state),fillMode:state.fillMode===true,strokes:[],rewardCollection:state.rewardCollection,rewardCollectionBackup:state.rewardCollectionBackup};history=[];redo=[];syncPaper();changed()}
function syncPaper() {
  const p = patterns.find(p => p.id === state.pattern);
  $('#picture-title').textContent = p.icon + ' ' + t(p.name);
  document.querySelectorAll('.pattern').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === state.pattern)));
  filterPatterns();
  syncTool();
  if (tutorial) fit();
}
function ask(title,message,fn,target=state.pattern){finish();const preview=$('#confirm-preview');preview.replaceChildren();const before=document.createElement('div');before.className='confirm-sheet';before.style.background=backgroundColor(state);if(typeof canvas.toDataURL==='function'){const image=document.createElement('img');image.src=canvas.toDataURL('image/png');image.alt='';before.append(image)}const lines=document.createElement('div');lines.innerHTML=paperMarkup(outlineMarkup(state.pattern),view);before.style.aspectRatio=String(view.width/view.height);before.append(lines);const arrow=document.createElement('span');arrow.textContent='→';const after=document.createElement('div');after.className='confirm-sheet';after.style.background=backgroundColor(state);after.innerHTML=outlineMarkup(target);preview.append(before,arrow,after);confirmAction=fn;$('#confirm-title').textContent=title;$('#confirm-message').textContent=message;$('#confirm-dialog').showModal()}
const brushPicker = $('#brush-picker');
const stampOptions = $('#stamp-options');
function syncTool() {
  const editingAvatar = Boolean(avatar?.editing);
  const selected = editingAvatar ? avatar.tool : state.fillMode ? 'fill' : tool;
  const selectedStamp = editingAvatar ? avatar.stamp : stampShape;
  const summary = $(editingAvatar ? '#avatar-brush-open' : '#brush-summary');
  summary.dataset.activeTool = selected;
  updateBrushSummary(summary, $(editingAvatar ? '#avatar-brush-name' : '#brush-name'), selected, selectedStamp,
    $(editingAvatar ? '#avatar-brush-icon' : '#brush-icon'), $('#brush-picker-icon'));
  stampOptions.hidden = selected !== 'stamp';
  for (const entry of document.querySelectorAll('.tool')) {
    entry.hidden = editingAvatar && entry.dataset.tool === 'fill';
    entry.setAttribute('aria-pressed', String(entry.dataset.tool === selected));
  }
  for (const entry of document.querySelectorAll('.stamp-choice')) {
    entry.setAttribute('aria-pressed', String(entry.dataset.stamp === selectedStamp));
  }
  canvas.setAttribute('aria-label', state.fillMode
    ? t('點填色畫布，選色後點圖案區塊或畫紙背景') : t('畫畫區，用手指或觸控筆拖曳繪畫'));
}
$('#brush-summary').onclick = () => {
  finish();
  brushPicker.showModal();
  if (tutorialStep === 'brush') showTutorialStep('marker', brushPicker);
  if (tutorialStep === 'bucket') showTutorialStep('bucket-choice', brushPicker);
};
$('#avatar-brush-open').onclick = () => {
  avatar.pauseEditor();
  syncTool();
  brushPicker.showModal();
};
$('#brush-close').onclick = () => brushPicker.close();
for (const [id,icon,name] of brushes) {
  const button = document.createElement('button');
  button.className = 'tool';
  button.dataset.tool = id;
  button.innerHTML = `<span class="tool-icon" aria-hidden="true">${icon}</span><span class="sr-only">${name}</span>`;
  button.setAttribute('aria-label',name);
  button.onclick = () => {
    finish();
    if (avatar?.editing) {
      if (id==='fill') return;
      avatar.setTool(id);
      syncTool();
      if (stampOptions.hidden) brushPicker.close();
      return;
    }
    const isFill = id === 'fill';
    const changedMode = !!state.fillMode !== isFill;
    state.fillMode = isFill;
    if (!isFill) tool = id;
    syncTool();
    if (changedMode) save();
    if (stampOptions.hidden) brushPicker.close();
    if (tutorialStep === 'marker' && id === 'marker') showTutorialStep('color');
    if (tutorialStep === 'bucket-choice' && isFill) showTutorialStep('fill-apple');
  };
  $('#tools').append(button);
}
for (const [id,icon,name] of stamps) {
  const button = document.createElement('button');
  button.className = 'stamp-choice';
  button.dataset.stamp = id;
  button.textContent = icon;
  button.setAttribute('aria-label',english ? name+' stamp' : name+'印章');
  button.setAttribute('aria-pressed',String(id===stampShape));
  button.onclick = () => {
    finish();
    if (avatar?.editing) avatar.setStamp(id);
    else stampShape = id;
    syncTool();
    brushPicker.close();
  };
  stampOptions.append(button);
}
const brushSizes = [[9,t('細筆'),5],[20,t('中筆'),10],[38,t('粗筆'),17]];
const sizePicker = $('#size-picker');
const sizeOpen = $('#size-open');
function syncSize() {
  const [,label] = brushSizes.find(([value]) => value === size);
  sizeOpen.setAttribute('aria-label', english ? 'Brush size: '+label : '畫筆粗細，目前是'+label);
  sizeOpen.title = t('畫筆粗細');
  sizeOpen.dataset.size = size;
  for(const option of document.querySelectorAll('.size')) {
    option.setAttribute('aria-pressed', String(Number(option.dataset.size) === size));
  }
}
function addSizeOptions(group) {
  for(const [value,label,diameter] of brushSizes) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'size';
    button.dataset.size = value;
    button.innerHTML = `<span style="width:${diameter}px;height:${diameter}px"></span>`;
    button.setAttribute('aria-label',label);
    button.onclick = () => {
      finish();
      size = value;
      syncSize();
      if (sizePicker.open) sizePicker.close();
    };
    group.append(button);
  }
}
addSizeOptions($('#sizes'));
syncSize();
let patternCategory='all';
let switchingPaper = false;
const patternDialog = $('#pattern-dialog');
const lockedBoardDialog = $('#locked-board-dialog');
function isBoardLocked(id) {
  return id !== state.pattern && !freeBoardIds.includes(id) && adultActions.hasLockedBoards();
}
function updatePatternLocks() {
  for (const button of document.querySelectorAll('.pattern')) {
    const locked = isBoardLocked(button.dataset.id);
    button.setAttribute('data-locked', String(locked));
    button.setAttribute('aria-label', english ? button.title + (locked ? ' page (locked)' : ' page') : button.title + (locked ? '畫紙（已上鎖）' : '畫紙'));
  }
}
$('#locked-board-parent').onclick = () => {
  lockedBoardDialog.close();
  patternDialog.close();
  void adultActions.openBoardPurchase();
};
function filterPatterns(){document.querySelectorAll('.pattern').forEach(b=>{b.hidden=(b.dataset.legacy==='true'&&b.dataset.id!==state.pattern)||(patternCategory!=='all'&&b.dataset.category!==patternCategory)});document.querySelectorAll('.category-choice').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.id===patternCategory)));requestAnimationFrame(fit)}
for(const c of [{id:'all',name:t('全部'),icon:'✨'},...patternCategories]){const b=document.createElement('button');b.className='category-choice';b.dataset.id=c.id;b.textContent=c.icon;b.title=english?t(c.name):c.name+'圖案';b.setAttribute('aria-label',b.title);b.setAttribute('aria-pressed',String(c.id==='all'));b.onclick=()=>{finish();patternCategory=c.id;filterPatterns()};$('#pattern-categories').append(b)}
for(const p of availablePatterns(state.pattern)){const b=document.createElement('button');const legacy=isLegacyPattern(p.id);const caption=t(p.name)+(legacy?(english?' (Original)':'（舊稿）'):'');b.className='pattern';b.dataset.id=p.id;b.dataset.category=p.category;b.dataset.legacy=String(legacy);b.setAttribute('aria-pressed',String(p.id===state.pattern));b.innerHTML=(p.id==='blank'?'<span class="blank-icon">✨</span>':outlineMarkup(p.id))+`<span class="${legacy?'legacy-caption':'sr-only'}">${legacy?t('舊稿'):t(p.name)}</span>`;b.setAttribute('aria-label',english?caption+' page':caption+'畫紙');b.title=caption;b.onclick=()=>{
  if (tutorial) {
    if (p.id !== tutorialPaper) return;
    if (tutorialStep === 'drawing-choice') {
      patternDialog.close();
      avatar.showDrawing();
      showTutorialStep('undo');
      return;
    }
    if (tutorialStep !== 'paper-choice') return;
    patternDialog.close();
    setPattern(p.id);
    showTutorialStep('brush');
    return;
  }
  if (switchingPaper) return;
  if (isBoardLocked(p.id)) {
    lockedBoardDialog.showModal();
    return;
  }
  patternDialog.close();
  if(p.id===state.pattern){avatar?.showDrawing();return}
  const switchPaper = () => {
    if (isBoardLocked(p.id)) {
      patternDialog.showModal();
      lockedBoardDialog.showModal();
      return;
    }
    const openPaper = () => {
      setPattern(p.id);
      updatePatternLocks();
    };
    if (window.navigator?.onLine === false || !paperAds) {
      openPaper();
      return;
    }
    if (androidPaperAds) {
      switchingPaper = true;
      app.inert = true;
      return paperAds.showPaperAd().catch(() => {}).finally(() => {
        app.inert = false;
        switchingPaper = false;
        openPaper();
      });
    }
    openPaper();
    paperAds.showPaperAd().catch(() => {});
  };
  if(state.strokes.length||state.fills?.length||active)ask(t('換一張圖案嗎？'),t('這張畫會被換掉。喜歡的作品，先請大人幫忙存成圖片。'),switchPaper,p.id);
  else return switchPaper();
};$('#patterns').append(b)}
canvas.addEventListener('pointerdown',e=>{if(pointer!==null||!e.isPrimary||(e.pointerType==='mouse'&&e.button!==0))return;if(tutorial && !insideTutorialCanvas(e.clientX,e.clientY))return;e.preventDefault();if(!tutorial)rewards?.drawingStarted(e.pointerId);if(state.fillMode){const point=pointAt(e.clientX,e.clientY,canvas.getBoundingClientRect());fillAt(point);return}if(state.strokes.length>=MAX_STROKES||state.strokes.reduce((n,s)=>n+s.points.length,0)>=MAX_POINTS-15000){storageWarning(t('這張畫很豐富了！請大人儲存，再開新畫。'));return}pointer=e.pointerId;canvas.setPointerCapture(pointer);active={tool,color,rainbow:tool!=='eraser'&&rainbow,size,stamp:stampShape,seed:crypto.getRandomValues(new Uint32Array(1))[0],points:[pointAt(e.clientX,e.clientY,canvas.getBoundingClientRect())]};rememberPoint(active.points[0]);schedule()});
canvas.addEventListener('pointermove',e=>{if(e.pointerId!==pointer||!active)return;e.preventDefault();const rect=canvas.getBoundingClientRect();const events=e.getCoalescedEvents?.();for(const ev of events?.length?events:[e]){if(tutorial && !insideTutorialCanvas(ev.clientX,ev.clientY))continue;const p=pointAt(ev.clientX,ev.clientY,rect),last=active.points.at(-1);if(Math.hypot(p.x-last.x,p.y-last.y)>1.3&&active.points.length<14999){active.points.push(p);rememberPoint(p)}}schedule()});
for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,e=>{if(e.pointerId===pointer)finish()});
window.addEventListener('blur',finish);window.addEventListener('pagehide',()=>{finish();save()});document.addEventListener('visibilitychange',()=>{if(document.hidden){finish();save()}});window.addEventListener('resize',finish);
$('#undo').onclick=()=>{finish();const a=history.pop();if(a){if(a.kind==='stroke')state.strokes.pop();else restoreFill(a.region,a.before);redo.push(a);if(tutorialStep==='undo'&&a.kind==='fill')showTutorialStep('helper')}changed()};$('#redo').onclick=()=>{finish();const a=redo.pop();if(a){if(a.kind==='stroke')state.strokes.push(a.stroke);else restoreFill(a.region,a.after);history.push(a)}changed()};
const parentDialog = $('#parent-dialog');
$('#parent').onclick = () => {
  finish();
  avatar?.pauseEditor();
  const opening = adultActions.openParent();
  syncTutorialParentDialog();
  return opening;
};
parentDialog.addEventListener('close', () => {
  if (!parentDialog.open && (tutorialStep === 'parent-gate' || tutorialStep === 'save')) showTutorialStep('helper');
});
$('[data-close]').onclick=()=>$('#parent-dialog').close();$('#cancel').onclick=()=>{$('#confirm-dialog').close();confirmAction=null};$('#confirm').onclick=()=>{const action=confirmAction;confirmAction=null;$('#confirm-dialog').close();return action?.()};$('#confirm-dialog').addEventListener('cancel',()=>confirmAction=null);
$('#clear').onclick=()=>{
  $('#parent-dialog').close();
  if(!avatar?.editing){ask(t('換一張乾淨的紙嗎？'),t('現在的顏色會清掉，圖案保留。請先儲存想留下的作品。'),()=>setPattern(state.pattern));return}
  const arrow = document.createElement('span');
  arrow.textContent = '→';
  const sheets = [false,true].map(blank => {
    const sheet = document.createElement('div');
    const image = document.createElement('img');
    image.src = avatar.exportCanvas(blank).toDataURL();
    image.alt = '';
    sheet.className = 'confirm-sheet';
    sheet.append(image);
    return sheet;
  });
  $('#confirm-preview').replaceChildren(sheets[0],arrow,sheets[1]);
  $('#confirm-title').textContent = t('清除主角筆跡嗎？');
  $('#confirm-message').textContent = t('清除後可以重新畫在主角身上。');
  confirmAction = () => avatar.clearMarks();
  $('#confirm-dialog').showModal();
};
const nativeApp = window.Capacitor?.isNativePlatform();
const paperAds = nativeApp && ['DrawingAds', 'PaperTestAds', 'ParentTestAds']
  .map(name => window.Capacitor.isPluginAvailable(name) ? window.Capacitor.Plugins[name] : null)
  .find(Boolean);
const androidPaperAds = Boolean(paperAds && window.Capacitor.getPlatform?.() === 'android');
if (paperAds) {
  const preparePaperAd = () => { paperAds.preparePaperAd().catch(() => {}); };
  preparePaperAd();
  window.addEventListener('online', preparePaperAd);
}
const exportButton = $('#export');
const exportLabel = nativeApp ? t('分享作品 PNG') : t('↓ 儲存作品 PNG');
const adultActions = setupAdultActions(document, nativeApp ? window.Capacitor : null, updatePatternLocks, syncTutorialParentDialog);
updatePatternLocks();
if (nativeApp) {
  addSizeOptions($('#size-options'));
  syncSize();
  sizeOpen.hidden = false;
  sizeOpen.onclick = () => { finish(); sizePicker.showModal(); };
  $('#size-close').onclick = () => sizePicker.close();
  exportButton.textContent = exportLabel;
  $('#storage-help').textContent = t('畫作暫存在這個 App。移除 App 或清除 App 資料會移除暫存，喜歡的作品可以分享成 PNG。');
  $('#export-help').textContent = t('用系統分享選單儲存或傳送圖片。直向、橫向都可以畫。');
}

function artworkCanvas({width, height}) {
  const layer = document.createElement('canvas');
  layer.width = width;
  layer.height = height;
  return layer;
}

function paintArtworkPaper(context, snapshot, area) {
  const output = context.canvas;
  context.fillStyle = backgroundColor(snapshot);
  context.fillRect(0, 0, output.width, output.height);
  context.save();
  context.setTransform(output.width / area.width, 0, 0, output.height / area.height,
    -area.x * output.width / area.width, -area.y * output.height / area.height);
  drawFills(context, snapshot, area);
  context.restore();
}

async function drawArtwork(snapshot, area, maxSize, stickerMarkup='') {
  const dimensions = rasterSize(area, maxSize);
  const output = artworkCanvas(dimensions);
  const ink = artworkCanvas(dimensions);
  const context = output.getContext('2d');
  paintArtworkPaper(context, snapshot, area);
  paintInk(ink.getContext('2d'), ink, area, false, snapshot.strokes);
  context.drawImage(ink, 0, 0);

  await drawSvg(context, exportMarkup(snapshot.pattern), area);
  if (stickerMarkup) await drawSvg(context, stickerMarkup, area);
  return output;
}

async function motionArtwork(snapshot) {
  const area = snapshot.paper ?? ORIGINAL_PAPER;
  const dimensions = rasterSize(area, 1200);
  const paper = artworkCanvas(dimensions);
  const ink = artworkCanvas(dimensions);
  const outline = artworkCanvas(dimensions);
  paintArtworkPaper(paper.getContext('2d'), snapshot, area);
  paintInk(ink.getContext('2d', {willReadFrequently: true}), ink, area, false, snapshot.strokes);
  await drawSvg(outline.getContext('2d'), exportMarkup(snapshot.pattern), area);
  return {area, paper, ink, outline};
}

async function drawSvg(context, markup, area) {
  const outline = new Blob([paperMarkup(markup, area)], {type: 'image/svg+xml'});
  const outlineUrl = URL.createObjectURL(outline);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
      image.src = outlineUrl;
    });
    context.drawImage(image, 0, 0, context.canvas.width, context.canvas.height);
  } finally {
    URL.revokeObjectURL(outlineUrl);
  }
}

async function createArtworkPng() {
  if (avatar?.editing) await avatar.decorations.ready();
  const output = avatar?.editing ? avatar.exportCanvas()
    : await drawArtwork(state, paperView(view.width, view.height, state.paper), 4096, rewards ? rewardExportMarkup(state) : '');
  const png = await new Promise(resolve => output.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('PNG encoding failed');
  return png;
}

async function shareArtwork(png, confirmed) {
  const {Filesystem, Share} = window.Capacitor.Plugins;
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(png);
  });
  const {uri} = await Filesystem.writeFile({
    path: `artwork/${english ? 'little-picture' : '小小畫作'}-${Date.now()}.png`,
    directory: 'CACHE',
    data: dataUrl.slice(dataUrl.indexOf(',') + 1),
    recursive: true
  });
  if (!confirmed()) return;
  try {
    await Share.share({files: [uri], dialogTitle: t('分享小小畫作')});
  } catch (error) {
    if (error.message !== 'Share canceled') throw error;
  }
}

exportButton.onclick = async () => {
  if (tutorialStep === 'save') {
    endTutorial();
    return;
  }
  if (exportButton.disabled) return;
  const confirmed = nativeApp && await adultActions.confirm(
    t('要分享這張畫嗎？'), t('接下來會開啟裝置的分享選單。'), t('開啟分享選單')
  );
  if (nativeApp && (!confirmed || !confirmed())) return;
  finish();
  exportButton.disabled = true;
  exportButton.textContent = t('正在準備圖片…');
  const panel = $('#export-preview');
  try {
    const png = await createArtworkPng();
    if (!avatar?.editing && (state.strokes.some(s => s.tool !== 'eraser') || state.fills?.length)) {
      adultActions.completedArtwork();
    }
    if (exportUrl) URL.revokeObjectURL(exportUrl);
    exportUrl = URL.createObjectURL(png);
    const preview = document.createElement('img');
    preview.src = exportUrl;
    preview.alt = nativeApp ? t('完成的畫作') : t('完成的畫作，可長按儲存');
    panel.replaceChildren(preview);
    if (nativeApp && confirmed()) {
      try {
        await shareArtwork(png, confirmed);
      } catch {
        const notice = document.createElement('p');
        notice.setAttribute('role', 'status');
        notice.textContent = t('暫時無法分享圖片，請再試一次。作品仍在畫布上。');
        panel.append(notice);
      }
    } else if (!nativeApp) {
      const download = document.createElement('a');
      download.href = exportUrl;
      download.download = t('我的小小畫作.png');
      download.textContent = t('下載圖片（或長按上圖儲存）');
      panel.append(download);
      download.click();
    }
  } catch {
    panel.textContent = t('圖片暫時無法產生，請再試一次。作品仍在畫布上。');
  } finally {
    exportButton.disabled = false;
    exportButton.textContent = exportLabel;
  }
};
$('#outline').innerHTML=outlineMarkup(state.pattern);const p=patterns.find(p=>p.id===state.pattern);$('#picture-title').textContent=p.icon+' '+t(p.name);render();if(restoreMessage)storageWarning(restoreMessage);

// Resize only the presentation; vector coordinates and the stored document stay intact.
const app=$('.app'),board=$('#board'),paper=$('.paper-frame');
function fit(){
  if (avatar) {
    board.style.width='';
    board.style.height='';
  }
  const r=(avatar ? board : paper).getBoundingClientRect();
  const width=Math.max(1,r.width),height=Math.max(1,r.height);
  view=paperView(width,height,state.paper);
  if (!avatar) {
    board.style.width=width+'px';
    board.style.height=height+'px';
  }
  const dimensions=rasterSize(view);
  for(const layer of [canvas,filled,committed,liveInk]){layer.width=dimensions.width;layer.height=dimensions.height}
  updateOverlays();
  dirty=true;
  render();
  rewards?.resize(view);
  avatar?.resize(view);
  if (tutorial) positionTutorialSpotlight();
}

let barsHidden;
const systemBars = nativeApp && window.Capacitor.Plugins.SystemBars;
const fullscreenToggle = $('#fullscreen-toggle');
const focusMode = createFocusMode({
  root: document.documentElement,
  doc: document,
  onChange({focused}) {
    finish();
    fullscreenToggle.setAttribute('aria-pressed',String(focused));
    if (systemBars && barsHidden !== focused) {
      barsHidden = focused;
      void systemBars[focused ? 'hide' : 'show']({}).catch(() => {});
    }
    requestAnimationFrame(fit);
  }
});
function enterFocus() {
  return focusMode.enter({systemFullscreen: !nativeApp});
}
fullscreenToggle.onclick = () => focusMode.getState().focused ? focusMode.exit() : enterFocus();
for (const event of ['fullscreenchange','webkitfullscreenchange']) {
  document.addEventListener(event,() => focusMode.change());
}
document.addEventListener('keydown',event => {
  if (event.key==='Escape' && !event.defaultPrevented && focusMode.getState().focused && !document.querySelector('dialog[open]')) {
    void focusMode.exit();
  }
});
$('#pattern-open').onclick = () => {
  finish();
  avatar?.pauseEditor();
  $('#pattern-dialog').showModal();
  if (tutorialStep === 'paper') showTutorialStep('paper-choice', patternDialog);
  if (tutorialStep === 'avatar-picker') showTutorialStep('avatar-choice', patternDialog);
  if (tutorialStep === 'drawing-picker') showTutorialStep('drawing-choice', patternDialog);
};
$('#pattern-close').onclick = () => $('#pattern-dialog').close();
if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{finish();fit()}).observe(paper);
window.addEventListener('resize',fit);window.visualViewport?.addEventListener('resize',fit);requestAnimationFrame(fit);

const colorDialog = $('#color-dialog');
const colorButton = $('#color-open');
const colorSpectrum = $('#color-spectrum');
const spectrumSelection = $('#spectrum-selection');
const customColorButton = $('#custom-color-open');
const backToBasicColors = $('#basic-colors-back');
let spectrumPointer = null;
let draftColorPosition = colorPosition;

const rainbowPreview = `linear-gradient(135deg,${RAINBOW_COLORS.join(',')})`;
function syncColorSwatch() {
  $('#current-color').style.background = rainbow ? rainbowPreview : color;
  const selected = rainbow ? undefined : basicSwatches.find(swatch => swatch.hex===color);
  const name = rainbow ? t('彩虹色') : (selected?.name || spectrumName(colorPosition));
  colorButton.setAttribute('aria-label',english ? 'Choose a color. Current color: '+name : '選顏色，目前是'+name);
  for (const swatch of basicSwatches) {
    swatch.button.setAttribute('aria-pressed',String(swatch===selected));
  }
  rainbowSwatch.setAttribute('aria-pressed',String(rainbow));
}
function previewColor(position) {
  draftColorPosition = position;
  spectrumSelection.style.left = `clamp(14px, ${position.x*100}%, calc(100% - 14px))`;
  spectrumSelection.style.top = `clamp(14px, ${position.y*100}%, calc(100% - 14px))`;
  spectrumSelection.style.background = spectrumColor(position);
  colorSpectrum.setAttribute('aria-valuenow',String(Math.round(position.x*100)));
  colorSpectrum.setAttribute('aria-valuetext',spectrumName(position));
}
function positionOnSpectrum(event) {
  const rect = colorSpectrum.getBoundingClientRect();
  const width = colorSpectrum.clientWidth || rect.width;
  const height = colorSpectrum.clientHeight || rect.height;
  return {
    x: clampSpectrum((event.clientX-rect.left-(colorSpectrum.clientLeft||0))/width),
    y: clampSpectrum((event.clientY-rect.top-(colorSpectrum.clientTop||0))/height)
  };
}
function applyColor(position=draftColorPosition,useRainbow=false) {
  rainbow = useRainbow;
  colorPosition = position;
  color = spectrumColor(colorPosition);
  syncColorSwatch();
  colorDialog.close();
  if (tutorialStep === 'color-choice') showTutorialStep('stroke');
  if (tutorialStep === 'green') showTutorialStep('fill-leaf');
}
const basicSwatches = BASIC_COLORS.map(([id,name,position]) => {
  const button = document.createElement('button');
  const hex = spectrumColor(position);
  button.className = 'basic-swatch';
  button.dataset.color = id;
  button.style.background = hex;
  button.setAttribute('aria-label',name);
  button.title = name;
  button.onclick = () => applyColor(position);
  $('#basic-colors').append(button);
  return {name,hex,button};
});
const rainbowSwatch = document.createElement('button');
rainbowSwatch.className = 'basic-swatch';
rainbowSwatch.style.background = rainbowPreview;
rainbowSwatch.setAttribute('aria-label',t('彩虹色'));
rainbowSwatch.title = t('彩虹色');
rainbowSwatch.onclick = () => applyColor(colorPosition,true);
$('#basic-colors').append(rainbowSwatch);

function showColorPanel(custom) {
  if (!custom) spectrumPointer = null;
  $('#basic-palette').hidden = custom;
  $('#spectrum-panel').hidden = !custom;
  backToBasicColors.hidden = !custom;
  $('#color-title').textContent = custom ? t('自訂顏色') : t('選顏色');
}
colorButton.onclick = () => {
  finish();
  showColorPanel(false);
  colorDialog.showModal();
  if (tutorialStep === 'color') showTutorialStep('color-choice', colorDialog);
  if (tutorialStep === 'leaf-color') showTutorialStep('green', colorDialog);
};
customColorButton.onclick = () => {
  showColorPanel(true);
  previewColor(colorPosition);
  colorSpectrum.focus({preventScroll:true});
};
backToBasicColors.onclick = () => {
  showColorPanel(false);
  customColorButton.focus({preventScroll:true});
};
$('#color-close').onclick = () => colorDialog.close();
colorDialog.addEventListener('close',() => { spectrumPointer = null; });
colorSpectrum.addEventListener('pointerdown',event => {
  if (spectrumPointer!==null || (event.pointerType==='mouse' && event.button!==0)) return;
  event.preventDefault();
  spectrumPointer = event.pointerId;
  colorSpectrum.setPointerCapture(event.pointerId);
  previewColor(positionOnSpectrum(event));
});
colorSpectrum.addEventListener('pointermove',event => {
  if (event.pointerId===spectrumPointer) previewColor(positionOnSpectrum(event));
});
colorSpectrum.addEventListener('pointerup',event => {
  if (event.pointerId!==spectrumPointer) return;
  spectrumPointer = null;
  previewColor(positionOnSpectrum(event));
  applyColor();
});
function cancelSpectrumGesture(event) {
  if (event.pointerId!==spectrumPointer) return;
  spectrumPointer = null;
  previewColor(colorPosition);
}
colorSpectrum.addEventListener('pointercancel',cancelSpectrumGesture);
colorSpectrum.addEventListener('lostpointercapture',cancelSpectrumGesture);
colorSpectrum.addEventListener('keydown',event => {
  const steps = {ArrowLeft:[-.025,0],ArrowRight:[.025,0],ArrowUp:[0,-.04],ArrowDown:[0,.04]};
  const step = steps[event.key];
  if (step) {
    event.preventDefault();
    previewColor({x:clampSpectrum(draftColorPosition.x+step[0]), y:clampSpectrum(draftColorPosition.y+step[1])});
  }
  if (event.key==='Enter' || event.key===' ') {
    event.preventDefault();
    applyColor();
  }
});
syncColorSwatch();

// Keep the fill boundaries for earlier artwork, including saved v1 drawings.
function outlineMarkup(id){const base=svgMarkup(id);return base.replace('</svg>',closureSvgMarkup(id).replace(/^<svg[^>]*>/,'').replace('</svg>','')+'</svg>')}
function exportMarkup(pattern=state.pattern){return outlineMarkup(pattern)}
syncTool();
if (nativeApp) void enterFocus();

const soundtrack = $('#soundtrack');
const soundtrackVolume = soundtrack.volume;
const music = createMusic({audio: soundtrack, visible: !document.hidden});
document.addEventListener('pointerup', music.start);
document.addEventListener('keydown', music.start);
document.addEventListener('visibilitychange', () => music.setVisible(!document.hidden));
window.addEventListener('pagehide', () => music.setVisible(false));
window.addEventListener('pageshow', () => music.setVisible(!document.hidden));

function restoreFill(region,fill){state.fills=(state.fills||[]).filter(f=>f.region!==region);if(fill)state.fills.push(fill)}
function fillAt(point) {
  const region = fillTarget(state.pattern, point.x, point.y);
  if (!region || (tutorial && region !== tutorialFillRegions[tutorialStep])) return;
  const before = (state.fills || []).find(fill => fill.region === region) ?? null;
  if (!rainbow && before?.color === color && !before.rainbow) return;
  const after = {region, color, rainbow};
  if (rainbow) after.gradient = randomFillGradient(state.pattern, region, state.paper);
  restoreFill(region, after);
  history.push({kind:'fill', region, before, after});
  redo = [];
  changed();
  if (tutorialStep === 'fill-apple') showTutorialStep('leaf-color');
  if (tutorialStep === 'fill-leaf') playTutorialCelebration();
}

const tutorialKey = 'little-color-garden-tutorial-seen';
const tutorialPaper = 'apple-clean';
const tutorialHat = 'cap';
const tutorialReward = 'wear:' + tutorialHat;
const tutorialSticker = 'star';
const tutorialIntro = $('#tutorial-intro');
const tutorialHint = $('#tutorial-hint');
const tutorialOpen = $('#tutorial-open');
const tutorialStop = $('#tutorial-stop');
const tutorialSpotlight = $('#tutorial-spotlight');
const tutorialGesture = $('#tutorial-gesture');
const tutorialVoice = $('#tutorial-voice');
$('#tutorial-intro-hint').textContent = english ? englishTutorialLines.intro : tutorialIntroText;
let tutorialVoiceRequest;

function stopTutorialVoice() {
  tutorialVoiceRequest = undefined;
  tutorialVoice.pause();
  soundtrack.volume = soundtrackVolume;
}

function speakTutorial(step) {
  stopTutorialVoice();
  if (document.hidden) return;

  tutorialVoice.src = `tutorial-audio/${english ? 'en/' : ''}${step}.wav`;
  soundtrack.volume = soundtrackVolume * .18;
  const request = tutorialVoice.play();
  tutorialVoiceRequest = request;
  void request.catch(() => {
    // A browser may require a gesture before it will play the invitation.
    if (tutorialVoiceRequest === request) stopTutorialVoice();
  });
}

function restoreVolumeAfterVoice() {
  if (tutorialVoice.ended || tutorialVoice.error) stopTutorialVoice();
}
tutorialVoice.addEventListener('ended', restoreVolumeAfterVoice);
tutorialVoice.addEventListener('error', restoreVolumeAfterVoice);
window.addEventListener('pagehide', stopTutorialVoice);

const tutorialStrokeArea = {x: 90, y: 568, width: 240, height: 155};
const tutorialFillRegions = {'fill-apple': '2', 'fill-leaf': '1'};
// Use the bucket's region data for the spotlight and its tap cue.
const tutorialFillGuides = new Map(getFillRegions(tutorialPaper).map(({id, spans, seeds}) => [
  id, {
    mask: spans.map(([y, left, right]) => `M${left} ${y}h${right - left}v1H${left}Z`).join(''),
    point: seeds[0],
  },
]));
let tutorialDialog, tutorialTarget;
const tutorialLocked = [];

function unlockTutorialControls() {
  for (const element of tutorialLocked) element.removeAttribute('inert');
  tutorialLocked.length = 0;
}

function lockOutsideTutorialTarget(container) {
  for (const child of container.children) {
    if (child === tutorialTarget || child === tutorialStop || child === tutorialSpotlight || child === tutorialHint) continue;
    if ([tutorialTarget, tutorialStop, tutorialHint].some(element => element && child.contains(element))) {
      lockOutsideTutorialTarget(child);
    } else if (!child.hasAttribute('inert')) {
      child.setAttribute('inert', '');
      tutorialLocked.push(child);
    }
  }
}

function tutorialCanvasRect(area) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = rect.width / view.width;
  const scaleY = rect.height / view.height;
  return {
    x: rect.left + (area.x - view.x) * scaleX,
    y: rect.top + (area.y - view.y) * scaleY,
    width: area.width * scaleX,
    height: area.height * scaleY,
  };
}

function insideTutorialCanvas(x, y) {
  const region = tutorialFillRegions[tutorialStep];
  if (region) {
    const point = pointAt(x, y, canvas.getBoundingClientRect());
    return fillTarget(state.pattern, point.x, point.y) === region;
  }
  if (tutorialStep !== 'stroke') return false;
  const rect = tutorialCanvasRect(tutorialStrokeArea);
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

function positionTutorialGesture(rect, fillGuide) {
  tutorialGesture.toggleAttribute('hidden', !tutorialTarget);
  if (!tutorialTarget) return;

  const {innerWidth, innerHeight} = window;
  const movingSticker = tutorialStep === 'avatar-move-star';
  let x = rect.x + rect.width * .75;
  let y = rect.bottom > innerHeight - 34 ? rect.y + rect.height * .2 : rect.y + rect.height * .76;
  let dx = 0;
  let dy = 0;
  if (fillGuide) {
    const [fillX, fillY] = fillGuide.point;
    ({x, y} = tutorialCanvasRect({x: fillX, y: fillY, width: 0, height: 0}));
  } else if (tutorialStep === 'stroke' || tutorialStep === 'avatar-stroke') {
    x = rect.x + rect.width * .2;
    y = rect.y + rect.height * .42;
    dx = rect.width * .6;
    dy = rect.height * .16;
  } else if (movingSticker) {
    x = rect.x + rect.width / 2;
    y = rect.y + rect.height / 2;
    dx = Math.min(64, innerWidth / 6) * (x > innerWidth / 2 ? -1 : 1);
    dy = y > innerHeight * .6 ? -36 : 36;
  }

  tutorialGesture.dataset.gesture = dx ? 'drag' : 'tap';
  tutorialGesture.setAttribute('transform', `translate(${x} ${y})`);
  tutorialGesture.style.setProperty('--gesture-x', `${dx}px`);
  tutorialGesture.style.setProperty('--gesture-y', `${dy}px`);
  const dragGuide = tutorialGesture.querySelector('.tutorial-drag-guide');
  dragGuide.toggleAttribute('hidden', !movingSticker);
  if (movingSticker) dragGuide.setAttribute('d', `M0 0L${dx} ${dy}`);
  const flipX = Math.max(x, x + dx) > innerWidth - 30 ? -1 : 1;
  const flipY = Math.max(y, y + dy) > innerHeight - 34 ? -1 : 1;
  tutorialGesture.querySelector('.tutorial-gesture-hand path').setAttribute('transform', `scale(${flipX} ${flipY})`);
}

function positionTutorialSpotlight() {
  if (!tutorial) return;
  const fillGuide = tutorialFillGuides.get(tutorialFillRegions[tutorialStep]);
  const mask = tutorialSpotlight.querySelector('[data-spotlight-region]');
  mask.toggleAttribute('hidden', !fillGuide);
  if (fillGuide) {
    const {x, y, width, height} = tutorialCanvasRect({x: 0, y: 0, width: 1, height: 1});
    mask.setAttribute('d', fillGuide.mask);
    mask.setAttribute('transform', `translate(${x} ${y}) scale(${width} ${height})`);
  }
  const rect = tutorialStep === 'avatar-stroke' ? avatar.tutorialStrokeRect()
    : tutorialStep === 'stroke' ? tutorialCanvasRect(tutorialStrokeArea)
    : (tutorialTarget ?? board).getBoundingClientRect();
  const radius = tutorialTarget === canvas ? 0 : 12;
  for (const selector of ['[data-spotlight-hole]', '[data-spotlight-outline]']) {
    const shape = tutorialSpotlight.querySelector(selector);
    shape.toggleAttribute('hidden', Boolean(fillGuide));
    if (fillGuide) continue;
    for (const name of ['x', 'y', 'width', 'height']) shape.setAttribute(name, rect[name]);
    shape.setAttribute('rx', radius);
  }
  positionTutorialGesture(rect, fillGuide);
}

let tutorialOffered = false;
function playTutorialCelebration() {
  showTutorialStep('animation');
  rewards.playTutorialReward(avatar ? tutorialReward : tutorialSticker, () => {
    if (!tutorial) return;
    if (!avatar) {
      showTutorialStep('undo');
      return;
    }
    const collection = rewardCollection(tutorial.state);
    if (!collection.includes(tutorialReward)) {
      tutorial.state.rewardCollection = [...collection, tutorialReward];
      try { localStorage.setItem(KEY, JSON.stringify(tutorial.state)); } catch {}
    }
    rewards.giveTutorialSticker(tutorialSticker);
    showTutorialStep('avatar-picker');
  }, () => showTutorialStep('chest'));
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopTutorialVoice();
  else if (tutorialStep === 'animation' || tutorialStep === 'chest') playTutorialCelebration();
  else if (tutorialStep) speakTutorial(tutorialStep);
});

function hasSeenTutorial() {
  try { return Boolean(localStorage.getItem(tutorialKey)); } catch { return false; }
}

function offerTutorial() {
  if (tutorialOffered || avatar?.editing || $('#avatar-choose').open) return;
  tutorialOffered = true;
  if (hasSeenTutorial()) return;
  tutorialIntro.showModal();
  speakTutorial('intro');
}

function rememberTutorialChoice() {
  tutorialOffered = true;
  try { localStorage.setItem(tutorialKey, '1'); } catch {}
}

function showTutorialStep(step, dialog) {
  unlockTutorialControls();
  tutorialDialog?.removeAttribute('data-tutorial-dialog');
  tutorialTarget?.removeAttribute('data-tutorial-target');
  tutorialStep = step;
  app.dataset.tutorial = step;
  tutorialDialog = dialog;
  dialog?.setAttribute('data-tutorial-dialog', '');
  const [selector, hint] = tutorialSteps[step];
  tutorialTarget = selector ? $(selector) : null;
  tutorialTarget?.setAttribute('data-tutorial-target', '');
  const prompt = english ? englishTutorialLines[step] : hint;
  tutorialHint.textContent = step === 'paper' ? `${prompt} ${t('教學語音由 AI 生成。')}` : prompt;
  speakTutorial(step);
  (dialog ?? $('.tutorial-bar')).append(tutorialHint, tutorialStop);
  (dialog ?? app).append(tutorialSpotlight);
  tutorialSpotlight.removeAttribute('hidden');
  lockOutsideTutorialTarget(dialog ?? app);
  if (dialog) tutorialTarget.scrollIntoView({block: 'nearest'});
  if (tutorialTarget && tutorialTarget !== canvas && tutorialTarget.id !== 'avatar-portrait') tutorialTarget.focus({preventScroll: true});
  positionTutorialSpotlight();
  requestAnimationFrame(positionTutorialSpotlight);
}

function syncTutorialParentDialog() {
  if (!parentDialog.open || (tutorialStep !== 'helper' && tutorialStep !== 'parent-gate')) return;
  const next = $('#parent-tools').hidden ? 'parent-gate' : 'save';
  if (next !== tutorialStep) showTutorialStep(next, parentDialog);
}

function startTutorial() {
  if (tutorial || switchingPaper) return;
  rememberTutorialChoice();
  tutorialIntro.close();
  $('#parent-dialog').close();
  avatar?.showDrawing();
  finish();
  save();
  rewards?.stop(true);
  tutorial = {state, history, redo, tool, color, colorPosition, size, rainbow, patternCategory};
  avatar?.beginTutorial();
  patternCategory = 'all';
  tool = 'marker';
  colorPosition = BASIC_COLORS[0][2];
  color = spectrumColor(colorPosition);
  size = 20;
  rainbow = false;
  state = {version: 1, pattern: 'blank', strokes: []};
  updatePatternLocks();
  history = [];
  redo = [];
  tutorialStop.hidden = false;
  tutorialHint.hidden = false;
  syncSize();
  syncColorSwatch();
  syncPaper();
  showTutorialStep('paper');
}

function endTutorial(completed = true) {
  if (!tutorial) return;
  finish();
  rewards?.stop(true);
  const earnedHat = completed && rewardCollection(tutorial.state).includes(tutorialReward);
  avatar?.endTutorial(earnedHat ? tutorialHat : undefined);
  ({state, history, redo, tool, color, colorPosition, size, rainbow, patternCategory} = tutorial);
  tutorial = tutorialStep = undefined;
  updatePatternLocks();
  delete app.dataset.tutorial;
  unlockTutorialControls();
  tutorialTarget?.removeAttribute('data-tutorial-target');
  tutorialTarget = undefined;
  tutorialDialog?.removeAttribute('data-tutorial-dialog');
  tutorialDialog?.close();
  tutorialDialog = undefined;
  $('.tutorial-bar').append(tutorialHint, tutorialStop);
  app.append(tutorialSpotlight);
  tutorialSpotlight.setAttribute('hidden', '');
  tutorialStop.hidden = true;
  tutorialHint.hidden = true;
  tutorialHint.textContent = '';
  syncSize();
  syncColorSwatch();
  syncPaper();
  fit();
  rewards?.sync();
  $('#parent').focus({preventScroll: true});
  if (completed) speakTutorial('complete');
  else stopTutorialVoice();
}

tutorialOpen.onclick = startTutorial;
$('#tutorial-start').onclick = startTutorial;
function skipTutorialIntro() {
  rememberTutorialChoice();
  stopTutorialVoice();
}
$('#tutorial-later').onclick = () => {
  skipTutorialIntro();
  tutorialIntro.close();
};
tutorialIntro.addEventListener('cancel', skipTutorialIntro);
tutorialStop.onclick = () => endTutorial(false);
document.addEventListener('scroll', positionTutorialSpotlight, true);
document.addEventListener('cancel', event => {
  if (tutorial && event.target === tutorialDialog) event.preventDefault();
}, true);

if (document.createElementNS) {
  if (nativeApp) {
    app.classList.add('is-native');
    avatar = createGameAvatar({board, canInteract: () => pointer === null, onEditorChange(editing) {
      finish();
      rewards.stop(true);
      app.classList.toggle('avatar-editing',editing);
      board.inert = editing;
      $('.toolbar-paint').hidden = editing;
      for (const id of ['avatar-tools','avatar-open','avatar-undo']) $(`#${id}`).hidden = !editing;
      for (const id of ['undo','redo']) $(`#${id}`).hidden = editing;
      syncTool();
      document.querySelectorAll('.pattern').forEach(b=>b.setAttribute('aria-pressed',String(!editing && b.dataset.id===state.pattern)));
      fit();
      rewards.sync();
      if (editing && tutorialStep === 'avatar-choice') showTutorialStep('closet');
      if (!editing && !tutorial) offerTutorial();
    }, onAvatarChoice(firstChoice) {
      if (!hasSeenTutorial()) startTutorial();
      else if (firstChoice) avatar.showDrawing();
    }, onTutorialAction(action, element) {
      if (tutorialStep === 'closet' && action === 'closet') showTutorialStep('hat', element);
      if (tutorialStep === 'hat' && action === 'item') showTutorialStep('equip', tutorialDialog);
      if (tutorialStep === 'equip' && action === 'equip') showTutorialStep('close-closet', tutorialDialog);
      if (tutorialStep === 'close-closet' && action === 'close') showTutorialStep('avatar-decorations');
      if (tutorialStep === 'avatar-stroke' && action === 'stroke') showTutorialStep('drawing-picker');
    }});
  }
  const testTools = nativeApp && window.Capacitor.isPluginAvailable?.('LocalTestTools') === true;
  rewards = createRewards({board, ink: canvas, getState: () => state, canCelebrate: () => !tutorial && pointer === null && !avatar?.editing,
    onArtworkCompleted: adultActions.completedArtwork,
    motionArtwork, save, avatar, testTools, confirm: adultActions.confirm,
    canRemoveAvatarSticker: () => tutorialStep !== 'avatar-move-star',
    onTutorialAction(action, id) {
      if (tutorialStep === 'avatar-decorations' && action === 'tray') showTutorialStep('avatar-star');
      if (tutorialStep === 'avatar-star' && action === 'placed' && id === tutorialSticker) showTutorialStep('avatar-move-star');
      if (tutorialStep === 'avatar-move-star' && action === 'dragging') positionTutorialSpotlight();
      if (tutorialStep === 'avatar-move-star' && action === 'moved' && id === tutorialSticker) showTutorialStep('avatar-stroke');
    }
  });
  rewards.resize(view);
  rewards.sync();
  avatar?.start();
  offerTutorial();
}
