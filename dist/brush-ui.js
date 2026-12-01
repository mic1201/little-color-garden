import {t, english} from './language.js';
// Tool names and icons for the picker.
export const brushes=[['marker','🖍️',t('彩色筆')],['crayon','✏️',t('蠟筆')],['soft','🖌️',t('水彩筆')],['spray','💨',t('噴漆')],['sand','🏖️',t('沙畫')],['stamp','⭐',t('蓋印章')],['ribbon','🎀',t('緞帶')],['eraser','▱',t('橡皮擦')],['fill','🪣',t('畫桶')]];
export const stamps=[['star','★',t('星星')],['heart','♥',t('愛心')],['flower','✿',t('小花')]];
export function updateBrushSummary(summary,label,tool,shape,...icons){
 const brush=brushes.find(b=>b[0]===tool)||brushes[0];
 const stamp=tool==='stamp'?(stamps.find(s=>s[0]===shape)||stamps[0]):null;
 for (const icon of icons) icon.textContent=stamp?.[1] ?? brush[1];
 label.textContent=stamp?(english ? stamp[2]+' stamp' : stamp[2]+'印章'):brush[2];
 summary.setAttribute('aria-label',english ? 'Current tool: '+label.textContent+'. Tap to choose a tool.' : '目前工具：'+label.textContent+'，點一下選擇工具');
}
