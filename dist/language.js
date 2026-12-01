import {englishText} from './english.js';

const key = 'little-color-garden-language';
function getLanguage() {
  try {
    const saved = globalThis.window?.localStorage.getItem(key);
    if (saved === 'en' || saved === 'zh-TW') return saved;
  } catch {}
  return /^en\b/i.test(globalThis.window?.navigator.language ?? '') ? 'en' : 'zh-TW';
}

export const language = getLanguage();
export const english = language === 'en';

export function t(text) {
  return english && Object.hasOwn(englishText, text) ? englishText[text] : text;
}

export function setupLanguage(document) {
  document.documentElement.lang = language;
  if (english) {
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const original = node.data.trim();
      const translated = t(original);
      if (translated !== original) node.data = node.data.replace(original, translated);
    }
    for (const element of document.querySelectorAll('[aria-label], [title], meta[name="description"]')) {
      for (const name of ['aria-label', 'title', 'content']) {
        if (element.hasAttribute(name)) element.setAttribute(name, t(element.getAttribute(name)));
      }
    }
  }
  const next = english ? 'zh-TW' : 'en';
  for (const button of document.querySelectorAll('.language-switch')) {
    button.textContent = english ? '🌐 繁體中文' : '🌐 English';
    button.lang = next;
    button.onclick = () => {
      try { window.localStorage.setItem(key, next); } catch { return; }
      window.location.reload();
    };
  }
}
