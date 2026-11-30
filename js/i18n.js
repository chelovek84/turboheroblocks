'use strict';
/*
 * Languages: English and Armenian (js/lang/hy.js). The English text in the code is the key:
 *
 *   tr('🏠 Back home!')                        a text in the current language
 *   tr('⚡ Summoned a {car}!', { car: name })   with parts filled in
 *   <div data-t>text</div>                     HTML: translated as a whole (the key is its innerHTML)
 *
 * A text without a translation shows in English. The choice is kept in localStorage[LANG_KEY], apart from
 * worlds and progress; the first time it follows the browser's language. A language change emits 'language'.
 */

const LANG_KEY = SAVE_KEY + '-lang';
const LANGUAGES = ['en', 'hy'];
let language = 'en';

function tr(text, parts) {
  let out = language === 'hy' && Object.prototype.hasOwnProperty.call(LANG_HY, text) ? LANG_HY[text] : text;
  if (parts) for (const key in parts) out = out.split('{' + key + '}').join(parts[key]);
  return out;
}

/** The texts written in index.html. */
function translatePage() {
  document.documentElement.lang = language;
  document.querySelectorAll('[data-t]').forEach(el => {
    if (el._english === undefined) el._english = el.innerHTML.trim();
    el.innerHTML = tr(el._english);
  });
  // The switch shows what you get, in that language, so anyone can find the way back.
  document.querySelectorAll('.langBtn').forEach(el => { el.textContent = language === 'hy' ? '🌐 English' : '🌐 Հայերեն'; });
}

function setLanguage(lang) {
  language = LANGUAGES.includes(lang) ? lang : 'en';
  try {
    localStorage.setItem(LANG_KEY, language);
  } catch (e) {
    // storage blocked: the choice lasts until the page is closed
  }
  translatePage();
  events.emit('language', language);
}

function toggleLanguage() {
  setLanguage(language === 'hy' ? 'en' : 'hy');
}

function initI18n() {
  let saved = null;
  try {
    saved = localStorage.getItem(LANG_KEY);
  } catch (e) {
    // storage blocked
  }
  language = LANGUAGES.includes(saved) ? saved : /^hy\b/i.test(navigator.language || '') ? 'hy' : 'en';
  translatePage();
  document.querySelectorAll('.langBtn').forEach(el => el.addEventListener('click', toggleLanguage));
}
