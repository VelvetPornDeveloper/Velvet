// UI language: locale files in src/locales, system language detection, translation lookup.
const fs = require('fs');
const path = require('path');
const { app, nativeTheme } = require('electron');
const paths = require('./paths');
const { settings } = require('./settings');

const loadLocale = (code) => JSON.parse(fs.readFileSync(path.join(paths.locales, code + '.json'), 'utf8'));

const languages = fs.readdirSync(paths.locales)
  .filter((f) => f.endsWith('.json'))
  .map((f) => ({ code: f.slice(0, -5), name: loadLocale(f.slice(0, -5))._name }))
  .sort((a, b) => a.name.localeCompare(b.name));

const english = loadLocale('en');
let strings = english;

const isLanguage = (code) => languages.some((l) => l.code === code);

// Best language code for the system locale (e.g. "pt-BR" -> "pt", "zh-HK" -> "zh-TW")
function detectLanguage() {
  const loc = app.getLocale();
  if (isLanguage(loc)) return loc;
  if (loc.startsWith('zh')) return /TW|HK|MO|Hant/i.test(loc) ? 'zh-TW' : 'zh-CN';
  const base = loc.split('-')[0];
  return isLanguage(base) ? base : 'en';
}

// Load settings.language (detecting it if unset); missing keys fall back to English
function apply() {
  if (!settings.language || !isLanguage(settings.language)) settings.language = detectLanguage();
  strings = { ...english, ...loadLocale(settings.language) };
}

const t = (key) => strings[key] || english[key] || key;
const groupLabel = (id) => t('group_' + id);

// What renderer pages receive
// Theme as the pages should draw it ('system' resolved to dark / light)
const resolvedTheme = () => (nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
const applyTheme = () => { nativeTheme.themeSource = ['dark', 'light'].includes(settings.theme) ? settings.theme : 'system'; };

const payload = () => ({ strings, dir: strings._dir || 'ltr', lang: settings.language, theme: resolvedTheme() });

module.exports = { languages, isLanguage, apply, t, groupLabel, payload, applyTheme, resolvedTheme };
