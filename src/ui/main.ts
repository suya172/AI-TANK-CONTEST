import './style.css';
import { getLocale, type Locale, onLocaleChange, setLocale, t } from '../i18n/index.ts';
import { AIManagerView } from './components/AIManagerView.ts';
import { ArenaView } from './components/ArenaView.ts';
import { LogViewer } from './components/LogViewer.ts';
import { PromptManagerView } from './components/PromptManagerView.ts';
import { TournamentView } from './components/TournamentView.ts';
import { AppStore, type AppTab } from './state.ts';

const root = document.getElementById('app');
if (!root) {
  throw new Error('#app not found');
}

const store = new AppStore();

const topbar = document.createElement('header');
topbar.className = 'topbar';
topbar.innerHTML = `<div class="brand"><img src="${import.meta.env.BASE_URL}logo.svg" alt="" class="brand-logo" width="22" height="22" /><span>AI TANK CONTEST</span><span class="version-pill mono">v1</span></div>`;

const topbarRight = document.createElement('div');
topbarRight.className = 'topbar-right';

const tabsNav = document.createElement('nav');
tabsNav.className = 'tabs';
tabsNav.setAttribute('role', 'tablist');
tabsNav.setAttribute('aria-label', t('nav.ariaLabel'));

// 言語切替セグメントトグル（JA | EN | 简 | 繁 テキストのみ）
const langToggle = document.createElement('div');
langToggle.className = 'segmented lang-toggle';
langToggle.setAttribute('role', 'group');
langToggle.setAttribute('aria-label', t('nav.langAriaLabel'));

const langButtons = new Map<Locale, HTMLButtonElement>();
const langDefs: ReadonlyArray<{ locale: Locale; label: string; title: string }> = [
  { locale: 'ja', label: 'JA', title: '日本語' },
  { locale: 'en', label: 'EN', title: 'English' },
  { locale: 'zh-CN', label: '简', title: '简体中文' },
  { locale: 'zh-TW', label: '繁', title: '繁體中文' },
];
for (const def of langDefs) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mono';
  btn.textContent = def.label;
  btn.title = def.title;
  btn.setAttribute('aria-label', def.title);
  btn.addEventListener('click', () => setLocale(def.locale));
  langButtons.set(def.locale, btn);
  langToggle.appendChild(btn);
}

const main = document.createElement('main');
main.className = 'main-container';

const arenaView = new ArenaView(store);
const tournamentView = new TournamentView(store);
const aiManagerView = new AIManagerView(store);
const promptManagerView = new PromptManagerView(store);
const logViewer = new LogViewer(store);

const panels: Record<AppTab, HTMLElement> = {
  arena: arenaView.element,
  tournament: tournamentView.element,
  ais: aiManagerView.element,
  prompts: promptManagerView.element,
  logs: logViewer.element,
};

for (const [id, el] of Object.entries(panels)) {
  el.id = `panel-${id}`;
  el.setAttribute('role', 'tabpanel');
  el.setAttribute('aria-labelledby', `tab-${id}`);
  main.appendChild(el);
}

const tabButtons = new Map<AppTab, HTMLButtonElement>();
const tabDefs: Array<{
  id: AppTab;
  labelKey: 'nav.arena' | 'nav.tournament' | 'nav.ais' | 'nav.prompts' | 'nav.logs';
}> = [
  { id: 'arena', labelKey: 'nav.arena' },
  { id: 'tournament', labelKey: 'nav.tournament' },
  { id: 'ais', labelKey: 'nav.ais' },
  { id: 'prompts', labelKey: 'nav.prompts' },
  { id: 'logs', labelKey: 'nav.logs' },
];

function switchTab(tab: AppTab): void {
  for (const [id, btn] of tabButtons) {
    const active = id === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
    btn.tabIndex = active ? 0 : -1;
  }
  for (const [id, el] of Object.entries(panels) as Array<[AppTab, HTMLElement]>) {
    el.classList.toggle('hidden', id !== tab);
  }
  if (tab === 'arena') {
    arenaView.redraw();
  }
}

tabDefs.forEach((def, idx) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = `tab-${def.id}`;
  btn.className = 'tab-btn';
  btn.setAttribute('role', 'tab');
  btn.setAttribute('aria-controls', `panel-${def.id}`);
  btn.setAttribute('aria-selected', 'false');
  btn.textContent = t(def.labelKey);
  btn.addEventListener('click', () => switchTab(def.id));
  btn.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const nextIdx =
      e.key === 'ArrowRight'
        ? (idx + 1) % tabDefs.length
        : (idx - 1 + tabDefs.length) % tabDefs.length;
    const nextDef = tabDefs[nextIdx];
    switchTab(nextDef.id);
    tabButtons.get(nextDef.id)?.focus();
  });
  tabButtons.set(def.id, btn);
  tabsNav.appendChild(btn);
});

topbarRight.append(tabsNav, langToggle);
topbar.appendChild(topbarRight);
root.append(topbar, main);

function syncNavLocale(): void {
  const cur = getLocale();
  tabsNav.setAttribute('aria-label', t('nav.ariaLabel'));
  langToggle.setAttribute('aria-label', t('nav.langAriaLabel'));
  for (const [loc, btn] of langButtons) {
    const active = loc === cur;
    btn.classList.toggle('active-toggle', active);
    btn.setAttribute('aria-pressed', String(active));
  }
  for (const def of tabDefs) {
    const btn = tabButtons.get(def.id);
    if (btn) btn.textContent = t(def.labelKey);
  }
}

onLocaleChange(() => {
  syncNavLocale();
  arenaView.applyLocale();
  tournamentView.applyLocale();
  aiManagerView.applyLocale();
  promptManagerView.applyLocale();
  logViewer.applyLocale();
});

store.setReplayHandler((record) => {
  switchTab('arena');
  arenaView.loadReplay(record, true);
});

store.setOpenAIDraftHandler((draft) => {
  aiManagerView.loadDraft(draft);
  switchTab('ais');
});

store.setOpenPromptForAiHandler((ai) => {
  promptManagerView.loadForExistingAI(ai);
  switchTab('prompts');
});

syncNavLocale();
switchTab('arena');
