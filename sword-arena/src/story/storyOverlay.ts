import type { Cue } from './cinematic.ts';

/**
 * The film layer: letterbox bars and subtitles. Deliberately thin — the
 * picture is the 3D scene, this only frames it and prints the words.
 */
export class StoryOverlay {
  private root: HTMLDivElement;
  private sub: HTMLDivElement;
  private who: HTMLDivElement;
  private text: HTMLDivElement;
  private titleCard: HTMLDivElement;
  private text2: HTMLDivElement;
  private skip: HTMLDivElement;
  private hideTimer = 0;

  constructor(private getLang: () => 'zh' | 'en' = () => 'zh') {
    this.root = document.createElement('div');
    this.root.className = 'story-cine hidden';

    const top = document.createElement('div');
    top.className = 'story-bar top';
    const bottom = document.createElement('div');
    bottom.className = 'story-bar bottom';
    this.root.appendChild(top);
    this.root.appendChild(bottom);

    this.sub = document.createElement('div');
    this.sub.className = 'story-sub hidden';
    this.who = document.createElement('div');
    this.who.className = 'story-who';
    this.text = document.createElement('div');
    this.text.className = 'story-text';
    this.text2 = document.createElement('div');
    this.text2.className = 'story-text alt';
    this.sub.appendChild(this.who);
    this.sub.appendChild(this.text);
    this.sub.appendChild(this.text2);
    this.root.appendChild(this.sub);

    this.skip = document.createElement('div');
    this.skip.className = 'story-skip';
    this.root.appendChild(this.skip);

    this.titleCard = document.createElement('div');
    this.titleCard.className = 'story-titlecard hidden';
    this.root.appendChild(this.titleCard);

    document.body.appendChild(this.root);
  }

  setActive(on: boolean): void {
    this.root.classList.toggle('hidden', !on);
    this.setSkipHint(on);
    if (!on) this.showCue(null);
  }

  setSkipHint(on: boolean): void {
    this.skip.textContent = on
      ? this.getLang() === 'zh'
        ? 'ESC / 点击 · 跳过'
        : 'ESC / CLICK · SKIP'
      : '';
  }

  showCue(cue: Cue | null): void {
    if (!cue) {
      this.sub.classList.add('hidden');
      return;
    }
    this.who.textContent = cue.who === '兄长' && this.getLang() === 'en' ? 'BROTHER' : (cue.who ?? '');
    this.who.style.display = cue.who ? 'block' : 'none';
    const zh = this.getLang() === 'zh';
    this.text.textContent = zh ? cue.zh : cue.en;
    this.text2.textContent = zh ? cue.en : '';
    this.sub.classList.remove('hidden');
    // restart the fade
    this.sub.classList.remove('in');
    void this.sub.offsetWidth;
    this.sub.classList.add('in');
  }

  showTitle(no: string, zh: string, en: string, sub: string, ms = 3800): void {
    this.titleCard.innerHTML = `
      <div class="tc-no">${no}</div>
      <div class="tc-zh${zh ? '' : ' is-empty'}">${zh}</div>
      <div class="tc-en">${en}</div>
      <div class="tc-sub">${sub}</div>`;
    this.titleCard.classList.remove('hidden');
    this.titleCard.classList.remove('in');
    void this.titleCard.offsetWidth;
    this.titleCard.classList.add('in');
    window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      this.titleCard.classList.add('hidden');
    }, ms);
  }
}
