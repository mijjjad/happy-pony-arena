import type { SettlementView, Selection, ArmyView } from './worldMap.ts';
import { FACTIONS, WorldMap } from './worldMap.ts';

/**
 * Campaign shell — the war-table interface.
 *
 * The duel HUD belongs to the arena. Once you open the world map the game is a
 * different genre, so it gets a different face: a dark leather-and-gold command
 * bar, a running chronicle, a lord's selection card, and modal sheets for
 * encounters, settlements and diplomacy. Everything is built here in code so
 * index.html stays the arena's document.
 */

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  parent?: HTMLElement
): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (parent) parent.appendChild(n);
  return n;
};

export interface CampaignHooks {
  onBattle: (enemyId: string) => void;
  onRetreat: () => void;
  onOpenBattlefield: () => void;
}

type Lang = 'zh' | 'en';

const T = {
  zh: {
    day: '日',
    gold: '金币',
    supply: '补给',
    troops: '兵力',
    speed: '流速',
    paused: '暂停',
    chronicle: '战 报',
    encounter: '遭 遇 战',
    battle: '开战',
    talk: '谈判',
    flee: '撤退',
    close: '离开',
    recruit: '征兵',
    build: '营建',
    barracks: '兵营',
    market: '市集',
    walls: '城墙',
    supplyUp: '补给',
    garrison: '守军',
    income: '税收',
    yours: '你的封地',
    enemy: '敌对',
    neutral: '中立',
    allied: '同盟',
    march: '进军',
    enterTown: '进入',
    diplo: '邦 交',
    war: '交战中',
    peace: '和平',
    alliance: '同盟',
    fiefs: '封地',
    advantage: '优势',
    hint: '左键行军 · 点城镇选中 · 空格暂停 · 1/2/3 调速 · M 返回战场',
    noGold: '金币不足',
    sacked: '城破',
  },
  en: {
    day: 'DAY',
    gold: 'GOLD',
    supply: 'SUPPLY',
    troops: 'MEN',
    speed: 'SPEED',
    paused: 'PAUSED',
    chronicle: 'CHRONICLE',
    encounter: 'ENCOUNTER',
    battle: 'FIGHT',
    talk: 'PARLEY',
    flee: 'WITHDRAW',
    close: 'LEAVE',
    recruit: 'RECRUIT',
    build: 'BUILD',
    barracks: 'BARRACKS',
    market: 'MARKET',
    walls: 'WALLS',
    supplyUp: 'SUPPLY',
    garrison: 'GARRISON',
    income: 'TAX',
    yours: 'YOUR HOLDING',
    enemy: 'HOSTILE',
    neutral: 'NEUTRAL',
    allied: 'ALLIED',
    march: 'MARCH',
    enterTown: 'ENTER',
    diplo: 'DIPLOMACY',
    war: 'AT WAR',
    peace: 'PEACE',
    alliance: 'ALLIANCE',
    fiefs: 'FIEFS',
    advantage: 'ADVANTAGE',
    hint: 'LMB march · click a settlement · space pause · 1/2/3 speed · M battlefield',
    noGold: 'NOT ENOUGH GOLD',
    sacked: 'SACKED',
  },
};

/** Pick the name the player can read; the data keeps both for the toggle. */
const pick = (zh: string, en: string, lang: Lang): string => (lang === 'en' ? en : zh);

export class CampaignUI {
  private map: WorldMap;
  private hooks: CampaignHooks;
  private root: HTMLDivElement;
  private topbar: HTMLDivElement;
  private logBox: HTMLDivElement;
  private side: HTMLDivElement;
  private modal: HTMLDivElement;
  private sheet: HTMLDivElement;
  private active = false;
  private lang: Lang = 'en';
  private logs: string[] = [];
  private refreshAcc = 0;
  private pausedBySheet = false;
  private statVals: HTMLSpanElement[] = [];
  private speedBtns: HTMLButtonElement[] = [];
  private dateEl!: HTMLDivElement;
  private diploRows: { fill: HTMLDivElement; tag: HTMLDivElement }[] = [];
  private lastKey = '';

  /** Follow the game's language switch; the board is part of the same UI. */
  setLanguage(lang: Lang): void {
    if (this.lang === lang) return;
    this.lang = lang;
    this.map.useEnglish = lang === 'en';
    if (this.active) this.render();
  }

  constructor(map: WorldMap, hooks: CampaignHooks) {
    this.map = map;
    this.hooks = hooks;
    this.root = el('div', 'camp-ui hidden');
    document.body.appendChild(this.root);

    this.topbar = el('div', 'camp-topbar', this.root);
    this.logBox = el('div', 'camp-log', this.root);
    this.side = el('div', 'camp-side', this.root);
    const hint = el('div', 'camp-hint', this.root);
    hint.textContent = T.zh.hint;

    this.modal = el('div', 'camp-modal hidden', this.root);
    this.sheet = el('div', 'camp-sheet', this.modal);

    this.map.onLog = (zh) => this.log(zh);
    this.map.onSelect = (sel) => this.setSelection(sel);
    this.map.onArrive = (view) => this.openSettlement(view);
    this.map.onDipEvent = () => this.updateDiplomacy();
  }

  // ---------------------------------------------------------------------------
  // lifecycle
  // ---------------------------------------------------------------------------
  setActive(v: boolean): void {
    this.active = v;
    this.root.classList.toggle('hidden', !v);
    if (v) {
      this.render();
      this.setSelection(this.map.selected);
    } else {
      this.closeSheet();
    }
  }

  get busy(): boolean {
    return !this.modal.classList.contains('hidden');
  }

  private log(zh: string): void {
    this.logs.unshift(zh);
    if (this.logs.length > 7) this.logs.length = 7;
    this.renderLog();
  }

  /** Called from the render loop — cheap string refresh a few times a second. */
  tick(dt: number): void {
    if (!this.active) return;
    this.refreshAcc += dt;
    if (this.refreshAcc < 0.2) return;
    this.refreshAcc = 0;
    this.updateBar();
    this.updateDiplomacy();
  }

  // ---------------------------------------------------------------------------
  // top bar
  // ---------------------------------------------------------------------------
  private render(): void {
    this.buildBar();
    this.buildDiplomacy();
    this.updateBar();
    this.updateDiplomacy();
    this.renderLog();
    this.renderHint();
  }

  private crest(color: number): HTMLSpanElement {
    const c = el('span', 'camp-crest');
    c.style.setProperty('--fc', `#${color.toString(16).padStart(6, '0')}`);
    return c;
  }

  private buildBar(): void {
    const p = this.map.player;
    this.topbar.innerHTML = '';
    this.statVals = [];
    this.speedBtns = [];

    const left = el('div', 'camp-brand', this.topbar);
    left.appendChild(this.crest(FACTIONS[0].color));
    const names = el('div', 'camp-brand-text', left);
    const h = el('div', 'camp-brand-zh', names);
    h.textContent = this.lang === 'en' ? 'IRON VOW' : MODE_ZH_NAME;
    const sub = el('div', 'camp-brand-en', names);
    sub.textContent = 'THE IRON VOW';

    this.dateEl = el('div', 'camp-date', this.topbar);

    const stats = el('div', 'camp-stats', this.topbar);
    // geometric marks on purpose: an emoji here shows as a tofu box on any
    // machine without a colour-emoji font, which is most Linux/Windows installs
    stats.appendChild(this.stat('◆', T[this.lang].gold));
    stats.appendChild(this.stat('❖', T[this.lang].supply));
    stats.appendChild(this.stat('✕', T[this.lang].troops));
    stats.appendChild(this.stat('▲', T[this.lang].fiefs));

    const speed = el('div', 'camp-speed', this.topbar);
    const speeds = [
      { v: 0, label: '❚❚' },
      { v: 1, label: '▶' },
      { v: 2, label: '▶▶' },
      { v: 4, label: '▶▶▶' },
    ];
    for (const s of speeds) {
      const b = el('button', 'camp-speed-btn', speed);
      b.textContent = s.label;
      b.dataset.v = String(s.v);
      b.onclick = (e) => {
        e.stopPropagation();
        if (s.v === 0) this.map.paused = true;
        else this.map.setSpeed(s.v);
        this.updateBar();
      };
      this.speedBtns.push(b);
    }
    if (p.troops < 0) this.topbar.classList.add('empty');
  }

  private updateBar(): void {
    const day = Math.floor(this.map.day);
    const phase = (this.lang === 'en'
      ? ['DAWN', 'AFTERNOON', 'DUSK', 'MIDNIGHT']
      : ['破晓', '午后', '黄昏', '子夜'])[day % 4];
    if (this.dateEl) {
      this.dateEl.innerHTML = `<b>${T[this.lang].day} ${day}</b><span>${phase}</span>`;
    }
    const vals = [
      String(this.map.gold),
      String(Math.round(this.map.supply)),
      String(Math.round(this.map.player.troops)),
      String(this.map.fiefs(0).length),
    ];
    for (let i = 0; i < this.statVals.length; i++) {
      if (this.statVals[i].textContent !== vals[i]) this.statVals[i].textContent = vals[i];
    }
    for (const b of this.speedBtns) {
      const v = Number(b.dataset.v);
      const on = v === 0 ? this.map.paused : !this.map.paused && this.map.timeScale === v;
      b.classList.toggle('on', on);
    }
  }

  private stat(icon: string, label: string): HTMLDivElement {
    const d = el('div', 'camp-stat');
    const i = el('span', 'camp-stat-icon', d);
    i.textContent = icon;
    const v = el('span', 'camp-stat-val', d);
    v.textContent = '0';
    this.statVals.push(v);
    const l = el('span', 'camp-stat-lbl', d);
    l.textContent = label;
    return d;
  }

  private renderHint(): void {
    const hint = this.root.querySelector('.camp-hint') as HTMLDivElement | null;
    if (hint) hint.textContent = T[this.lang].hint;
  }

  // ---------------------------------------------------------------------------
  // chronicle
  // ---------------------------------------------------------------------------
  private renderLog(): void {
    this.logBox.innerHTML = '';
    const head = el('div', 'camp-log-head', this.logBox);
    head.textContent = T[this.lang].chronicle;
    const list = el('div', 'camp-log-list', this.logBox);
    if (this.logs.length === 0) {
      const e = el('div', 'camp-log-empty', list);
      e.textContent = '——';
    }
    for (const line of this.logs) {
      const row = el('div', 'camp-log-row', list);
      row.textContent = line;
    }
  }

  // ---------------------------------------------------------------------------
  // diplomacy strip
  // ---------------------------------------------------------------------------
  private buildDiplomacy(): void {
    let strip = this.root.querySelector('.camp-diplo') as HTMLDivElement | null;
    if (strip) strip.remove();
    strip = el('div', 'camp-diplo', this.root);
    this.diploRows = [];
    const head = el('div', 'camp-diplo-head', strip);
    head.textContent = T[this.lang].diplo;
    for (const f of FACTIONS) {
      if (f.id === 0) continue;
      const row = el('div', 'camp-diplo-row', strip);
      row.appendChild(this.crest(f.color));
      const name = el('div', 'camp-diplo-name', row);
      name.innerHTML = this.lang === 'en'
        ? `<b>${f.nameEn}</b><span>${f.mottoEn ?? ''}</span>`
        : `<b>${f.nameZh}</b><span>${f.nameEn}</span>`;
      const meter = el('div', 'camp-diplo-meter', row);
      const fill = el('div', 'camp-diplo-fill', meter);
      const tag = el('div', 'camp-diplo-tag', row);
      this.diploRows.push({ fill, tag });
      row.onclick = (e) => {
        e.stopPropagation();
        this.openDiplomacy(f.id);
      };
    }
  }

  private updateDiplomacy(): void {
    let k = 0;
    for (const f of FACTIONS) {
      if (f.id === 0) continue;
      const rec = this.diploRows[k++];
      if (!rec) continue;
      const state = this.map.dipState(0, f.id);
      const rel = Math.round(this.map.relation(0, f.id));
      rec.fill.style.width = `${(rel + 100) / 2}%`;
      rec.fill.className = `camp-diplo-fill ${state === 'war' ? 'war' : state === 'alliance' ? 'ally' : 'peace'}`;
      rec.tag.className = `camp-diplo-tag ${state}`;
      rec.tag.textContent =
        state === 'war' ? T[this.lang].war : state === 'alliance' ? T[this.lang].alliance : T[this.lang].peace;
    }
  }

  // ---------------------------------------------------------------------------
  // selection card
  // ---------------------------------------------------------------------------
  private setSelection(sel: Selection, quiet = false): void {
    if (!this.active) return;
    const key = sel ? `${sel.kind}:${sel.id}` : '';
    if (quiet && key === this.lastKey) return;
    this.lastKey = key;
    if (!sel) {
      this.side.classList.add('empty');
      this.side.innerHTML = '';
      return;
    }
    if (sel.kind === 'settlement') {
      const v = this.map.settlementView(sel.id);
      if (!v) {
        this.side.classList.add('empty');
        return;
      }
      this.side.classList.remove('empty');
      this.renderSettlementCard(v);
      return;
    }
    const a = this.map.armyView(sel.id);
    if (!a) {
      if (!quiet) this.side.classList.add('empty');
      return;
    }
    this.side.classList.remove('empty');
    this.renderArmyCard(a);
  }

  private renderSettlementCard(v: SettlementView): void {
    const f = FACTIONS[v.owner];
    const mine = v.owner === 0;
    const state = this.map.dipState(0, v.owner);
    this.side.innerHTML = '';
    const head = el('div', 'camp-card-head', this.side);
    head.appendChild(this.crest(f.color));
    const t = el('div', 'camp-card-title', head);
    t.innerHTML = this.lang === 'en'
      ? `<b>${v.nameEn}</b><span>${f.nameEn.toUpperCase()} HOLDING</span>`
      : `<b>${v.nameZh}</b><span>${v.nameEn.toUpperCase()}</span>`;

    const rows = el('div', 'camp-card-rows', this.side);
    const add = (k: string, val: string, cls = '') => {
      const r = el('div', `camp-card-row ${cls}`, rows);
      r.innerHTML = `<span>${k}</span><b>${val}</b>`;
    };
    add(this.lang === 'en' ? 'LIEGE' : '宗主', pick(f.nameZh, f.nameEn, this.lang), mine ? 'good' : state === 'war' ? 'bad' : '');
    add(T[this.lang].garrison, String(v.garrison));
    add(T[this.lang].income, this.lang === 'en' ? `${v.income}/day` : `${v.income}/日`);
    add(
      this.lang === 'en' ? 'WORKS' : '营建',
      this.lang === 'en'
        ? `BAR ${v.buildings.barracks} · MKT ${v.buildings.market} · WALL ${v.buildings.walls}`
        : `兵${v.buildings.barracks} 市${v.buildings.market} 墙${v.buildings.walls}`
    );

    const acts = el('div', 'camp-card-acts', this.side);
    const march = el('button', 'camp-btn', acts);
    march.textContent = T[this.lang].march;
    march.onclick = (e) => {
      e.stopPropagation();
      this.map.marchOnSettlement(v.id);
    };
    if (mine) {
      const enter = el('button', 'camp-btn primary', acts);
      enter.textContent = T[this.lang].enterTown;
      enter.onclick = (e) => {
        e.stopPropagation();
        this.openSettlement(v);
      };
    }
  }

  private renderArmyCard(a: ArmyView): void {
    const f = FACTIONS[a.faction];
    const state = a.isPlayer ? 'peace' : this.map.dipState(0, a.faction);
    this.side.innerHTML = '';
    const head = el('div', 'camp-card-head', this.side);
    head.appendChild(this.crest(f.color));
    const t = el('div', 'camp-card-title', head);
    t.innerHTML = this.lang === 'en'
      ? `<b>${a.isPlayer ? 'YOUR WARBAND' : a.lordEn}</b><span>${a.isPlayer ? 'IRON VOW' : `${f.nameEn.toUpperCase()} WARBAND`}</span>`
      : `<b>${a.isPlayer ? '你的部队' : a.lordZh}</b><span>${a.isPlayer ? 'YOUR WARBAND' : `${f.nameZh} · ${a.lordEn.toUpperCase()}`}</span>`;

    const rows = el('div', 'camp-card-rows', this.side);
    const add = (k: string, val: string, cls = '') => {
      const r = el('div', `camp-card-row ${cls}`, rows);
      r.innerHTML = `<span>${k}</span><b>${val}</b>`;
    };
    add(T[this.lang].troops, String(a.troops));
    add('态度', state === 'war' ? T[this.lang].war : state === 'alliance' ? T[this.lang].alliance : T[this.lang].neutral,
      state === 'war' ? 'bad' : state === 'alliance' ? 'good' : '');

    if (a.isPlayer) return;
    const acts = el('div', 'camp-card-acts', this.side);
    const chase = el('button', 'camp-btn', acts);
    chase.textContent = T[this.lang].march;
    chase.onclick = (e) => {
      e.stopPropagation();
      this.map.marchOnArmy(a.id);
    };
  }

  // ---------------------------------------------------------------------------
  // sheets
  // ---------------------------------------------------------------------------
  private openSheet(title: string, sub: string, blocks: HTMLElement[]): void {
    this.sheet.innerHTML = '';
    const head = el('div', 'camp-sheet-head', this.sheet);
    const h = el('div', 'camp-sheet-title', head);
    h.textContent = title;
    const s = el('div', 'camp-sheet-sub', head);
    s.textContent = sub;
    for (const b of blocks) this.sheet.appendChild(b);
    this.modal.classList.remove('hidden');
    if (!this.map.paused) {
      this.map.paused = true;
      this.pausedBySheet = true;
    }
  }

  closeSheet(): void {
    this.modal.classList.add('hidden');
    this.sheet.innerHTML = '';
    if (this.pausedBySheet) {
      this.map.paused = false;
      this.pausedBySheet = false;
    }
  }

  private actionBar(buttons: { label: string; primary?: boolean; onClick: () => void }[]): HTMLDivElement {
    const bar = el('div', 'camp-sheet-acts');
    for (const b of buttons) {
      const btn = el('button', `camp-btn${b.primary ? ' primary' : ''}`, bar);
      btn.textContent = b.label;
      btn.onclick = (e) => {
        e.stopPropagation();
        b.onClick();
      };
    }
    return bar;
  }

  /** M&B-style encounter card: banners, headcounts, three ways out. */
  showEncounter(enemy: ArmyView, onBattle: () => void, onParley: () => void, onWithdraw: () => void): void {
    const f = FACTIONS[enemy.faction];
    const mine = this.map.player.troops;
    const block = el('div', 'camp-versus');
    const a = el('div', 'camp-versus-side', block);
    a.appendChild(this.crest(FACTIONS[0].color));
    el('div', 'camp-versus-num', a).textContent = String(Math.round(mine));
    el('div', 'camp-versus-lbl', a).textContent = '铁 誓';
    const mid = el('div', 'camp-versus-mid', block);
    mid.textContent = 'VS';
    const b = el('div', 'camp-versus-side', block);
    b.appendChild(this.crest(f.color));
    el('div', 'camp-versus-num', b).textContent = String(enemy.troops);
    el('div', 'camp-versus-lbl', b).textContent =
      this.lang === 'en' ? `${f.nameEn.toUpperCase()} · ${enemy.lordEn.toUpperCase()}` : `${f.nameZh} · ${enemy.lordZh}`;

    const odds = mine / Math.max(1, enemy.troops);
    const note = el('div', 'camp-versus-odds');
    note.innerHTML = `${T[this.lang].advantage} <b>${odds >= 1 ? '+' : ''}${Math.round((odds - 1) * 100)}%</b>`;
    block.appendChild(note);

    const cost = 40 + Math.round(enemy.troops * 1.2);
    this.openSheet(T[this.lang].encounter, `${enemy.lordEn.toUpperCase()} · ${f.nameEn.toUpperCase()} WARBAND`, [
      block,
      this.actionBar([
        { label: `${T[this.lang].battle}`, primary: true, onClick: onBattle },
        {
          label: `${T[this.lang].talk} (${cost})`,
          onClick: () => {
            if (this.map.gold < cost) {
              this.log(T[this.lang].noGold);
              return;
            }
            this.map.gold -= cost;
            this.map.shiftRelation(0, enemy.faction, 30);
            this.log(
              this.lang === 'en'
                ? `${cost} gold sent to the ${f.nameEn}; their march halts.`
                : `向${f.nameZh}送上 ${cost} 金币，暂时化解兵锋`
            );
            onParley();
          },
        },
        { label: T[this.lang].flee, onClick: onWithdraw },
      ]),
    ]);
  }

  /** M&B-style aftermath: loot, prisoners, and what you do with them. */
  showSpoils(
    loot: number,
    prisoners: number,
    factionZh: string,
    lordZh: string,
    onChoice: (c: 'recruit' | 'ransom' | 'free') => void
  ): void {
    const rows = el('div', 'camp-sheet-rows');
    const mk = (k: string, v: string, cls = '') => {
      const r = el('div', `camp-sheet-row ${cls}`, rows);
      r.innerHTML = `<span>${k}</span><b>${v}</b>`;
    };
    const en = this.lang === 'en';
    mk(en ? 'SPOILS' : '战利品', en ? `${loot} gold` : `${loot} 金币`, 'good');
    mk(en ? 'PRISONERS' : '俘虏', en ? `${prisoners}` : `${prisoners} 人`);
    mk(en ? 'ENEMY LORD' : '敌方领主', lordZh);

    this.openSheet(
      en ? 'AFTERMATH' : '战 后',
      `${factionZh.toUpperCase()} WARBAND BROKEN`,
      [
        rows,
        this.actionBar([
          {
            label: `收编 (${Math.round(prisoners * 0.8)} 人)`,
            primary: true,
            onClick: () => {
              onChoice('recruit');
              this.closeSheet();
            },
          },
          {
            label: `赎金 (${prisoners * 14} 金)`,
            onClick: () => {
              onChoice('ransom');
              this.closeSheet();
            },
          },
          {
            label: '释放',
            onClick: () => {
              onChoice('free');
              this.closeSheet();
            },
          },
        ]),
      ]
    );
  }

  /** An enemy host is at your walls: ride out or watch it burn. */
  showDefence(st: SettlementView, attackerTroops: number, onDefend: () => void, onIgnore: () => void): void {
    const rows = el('div', 'camp-sheet-rows');
    const mk = (k: string, v: string, cls = '') => {
      const r = el('div', `camp-sheet-row ${cls}`, rows);
      r.innerHTML = `<span>${k}</span><b>${v}</b>`;
    };
    const en = this.lang === 'en';
    mk(en ? 'GARRISON' : '守军', String(st.garrison));
    mk(en ? 'BESIEGERS' : '围城敌军', String(attackerTroops), 'bad');
    mk(en ? 'WALLS' : '墙防', `${st.buildings.walls}/3`);
    this.openSheet(
      en ? 'UNDER SIEGE' : '城 下',
      `${st.nameEn.toUpperCase()} UNDER SIEGE`,
      [
        rows,
        this.actionBar([
          { label: '迎战', primary: true, onClick: onDefend },
          { label: '坐视', onClick: onIgnore },
        ]),
      ]
    );
  }

  openSettlement(v: SettlementView): void {
    // the sheet is also the build console, so it owns the "you are here" flag
    this.map.atSettlement = v.id;
    const mine = v.owner === 0;
    const rows = el('div', 'camp-sheet-rows');
    const add = (k: string, val: string, cls = '') => {
      const r = el('div', `camp-sheet-row ${cls}`, rows);
      r.innerHTML = `<span>${k}</span><b>${val}</b>`;
    };
    add(this.lang === 'en' ? 'LIEGE' : '宗主', pick(FACTIONS[v.owner].nameZh, FACTIONS[v.owner].nameEn, this.lang), mine ? 'good' : 'bad');
    add(T[this.lang].garrison, String(v.garrison));
    add(T[this.lang].income, this.lang === 'en' ? `${v.income}/day` : `${v.income}/日`);

    if (!mine) {
      const atWar = this.map.dipState(0, v.owner) === 'war';
      this.openSheet(pick(v.nameZh, v.nameEn, this.lang), (this.lang === 'en' ? 'ENEMY SETTLEMENT' : v.nameEn.toUpperCase()), [
        rows,
        this.actionBar([
          atWar
            ? {
                label: this.lang === 'en' ? `STORM THE WALLS (${v.garrison})` : `强攻 (守军 ${v.garrison})`,
                primary: true,
                onClick: () => {
                  this.closeSheet();
                  this.map.assaultSettlement(v.id);
                },
              }
            : { label: '遣使 (90)', onClick: () => this.openDiplomacy(v.owner) },
          { label: T[this.lang].march, onClick: () => this.closeSheet() },
          { label: T[this.lang].close, onClick: () => this.closeSheet() },
        ]),
      ]);
      return;
    }

    const build = el('div', 'camp-build-grid');
    const en = this.lang === 'en';
    const kinds: { key: 'barracks' | 'market' | 'walls'; zh: string; desc: string }[] = [
      { key: 'barracks', zh: T[this.lang].barracks, desc: en ? 'Recruit cap +5, garrison +4' : '征兵上限 +，守军 +4' },
      { key: 'market', zh: T[this.lang].market, desc: en ? 'Tax +26/day' : '税 +26/日' },
      { key: 'walls', zh: T[this.lang].walls, desc: en ? 'Garrison +8, harder to storm' : '守军 +8，更难被攻陷' },
    ];
    for (const k of kinds) {
      const lvl = v.buildings[k.key];
      const card = el('div', `camp-build ${lvl >= 3 ? 'max' : ''}`, build);
      card.innerHTML = `<div class="camp-build-name">${k.zh} <b>${lvl}/3</b></div><div class="camp-build-desc">${k.desc}</div>`;
      const btn = el('button', 'camp-btn small', card);
      btn.textContent = lvl >= 3
      ? (this.lang === 'en' ? 'MAXED' : '已至顶')
      : (this.lang === 'en' ? `BUILD ${this.map.buildCost(k.key)}` : `营建 ${this.map.buildCost(k.key)}`);
      btn.disabled = lvl >= 3;
      btn.onclick = (e) => {
        e.stopPropagation();
        this.map.build(k.key);
        this.openSettlement(this.map.settlementView(v.id)!);
      };
    }

    this.openSheet(
      pick(v.nameZh, v.nameEn, this.lang),
      (this.lang === 'en' ? `${v.nameEn.toUpperCase()} · ${T[this.lang].yours}` : `${v.nameEn.toUpperCase()} · ${T[this.lang].yours}`),
      [
      rows,
      build,
      this.actionBar([
        {
          label: `${T[this.lang].recruit} 5 (${this.map.recruitCost() * 5})`,
          primary: true,
          onClick: () => {
            this.map.recruit(5);
            this.openSettlement(this.map.settlementView(v.id)!);
          },
        },
        {
          label: `${T[this.lang].supplyUp} +20 (60)`,
          onClick: () => {
            this.map.buySupply(20);
            this.openSettlement(this.map.settlementView(v.id)!);
          },
        },
        {
          label: T[this.lang].close,
          onClick: () => {
            this.closeSheet();
            this.map.atSettlement = null;
          },
        },
      ]),
    ]);
  }

  openDiplomacy(faction: number): void {
    const f = FACTIONS[faction];
    const state = this.map.dipState(0, faction);
    const rel = Math.round(this.map.relation(0, faction));
    const rows = el('div', 'camp-sheet-rows');
    const mk = (k: string, v: string, cls = '') => {
      const r = el('div', `camp-sheet-row ${cls}`, rows);
      r.innerHTML = `<span>${k}</span><b>${v}</b>`;
    };
    mk(this.lang === 'en' ? 'STANDING' : '现状', state === 'war' ? T[this.lang].war : state === 'alliance' ? T[this.lang].alliance : T[this.lang].peace,
      state === 'war' ? 'bad' : state === 'alliance' ? 'good' : '');
    mk(this.lang === 'en' ? 'RELATION' : '关系', `${rel}`);
    mk(this.lang === 'en' ? 'STRENGTH' : '实力', String(Math.round(this.map.factionStrength(faction))));
    mk(this.lang === 'en' ? 'FIEFS' : '封地', String(this.map.fiefs(faction).length));

    const envoy = 90;
    this.openSheet(pick(f.nameZh, f.nameEn, this.lang), (this.lang === 'en' ? 'THE IRON VOW · DIPLOMACY' : f.nameEn.toUpperCase()), [
      rows,
      this.actionBar([
        {
          label: this.lang === 'en' ? `SEND ENVOY (${envoy})` : `遣使议和 (${envoy})`,
          primary: true,
          onClick: () => {
            if (this.map.gold < envoy) {
              this.log(T[this.lang].noGold);
              return;
            }
            this.map.gold -= envoy;
            this.map.shiftRelation(0, faction, 45, true);
            this.log(
              this.lang === 'en'
                ? `An envoy returns with words from the ${f.nameEn}.`
                : `使者带回${f.nameZh}的回信`
            );
            this.closeSheet();
          },
        },
        { label: T[this.lang].close, onClick: () => this.closeSheet() },
      ]),
    ]);
  }
}

/** kingdom name shown in the command bar */
export const MODE_ZH_NAME = '烬铁王庭';
