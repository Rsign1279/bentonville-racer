type Direction = 'up' | 'down' | 'left' | 'right';

export const PAD_BUTTONS: Record<string, number> = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  lb: 4,
  rb: 5,
  lt: 6,
  rt: 7,
  view: 8,
  menu: 9,
  ls: 10,
  rs: 11,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
  guide: 16,
};

const NAMES = Object.keys(PAD_BUTTONS);
const ALIASES: Record<string, string> = {
  start: 'menu',
  back: 'view',
  select: 'view',
  l3: 'ls',
  r3: 'rs',
  dpadup: 'up',
  dpaddown: 'down',
  dpadleft: 'left',
  dpadright: 'right',
  stickup: 'up',
  stickdown: 'down',
};
const GLYPHS: Record<string, string> = {
  a: 'A',
  b: 'B',
  x: 'X',
  y: 'Y',
  lb: 'LB',
  rb: 'RB',
  lt: 'LT',
  rt: 'RT',
  view: 'View',
  menu: 'Menu',
  ls: 'LS',
  rs: 'RS',
  up: 'D↑',
  down: 'D↓',
  left: 'D←',
  right: 'D→',
  guide: 'Xbox',
};

export function glyph(button: number | string): string {
  if (typeof button === 'number') {
    const name = NAMES[button];
    return name ? GLYPHS[name] : `#${button}`;
  }
  const key = button.trim().toLowerCase().replace(/[\s_-]/g, '');
  const name = PAD_BUTTONS[key] === undefined ? ALIASES[key] : key;
  return name ? GLYPHS[name] ?? '?' : '?';
}

export type PadPoll = (() => void) & { detach(): void };

const FOCUSABLE = 'button, a[href], select, textarea, input, [tabindex]:not([tabindex="-1"])';
const STICK_IN = 0.62;
const STICK_OUT = 0.42;
const REPEAT_FIRST = 340;
const REPEAT_NEXT = 110;

const shown = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLElement && !el.hidden && el.getClientRects().length > 0 && !el.closest('[inert]');

const held = (pad: Gamepad, index: number): boolean => {
  const button = pad.buttons[index];
  return !!button && (button.pressed || button.value > 0.5);
};

const firstPad = (): Gamepad | undefined => {
  try {
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (pad?.connected && pad.mapping === 'standard') return pad;
    }
  } catch {}
  return undefined;
};

const stickDirection = (pad: Gamepad, current: Direction | ''): Direction | '' => {
  const limit = current ? STICK_OUT : STICK_IN;
  const x = pad.axes[0] ?? 0;
  const y = pad.axes[1] ?? 0;
  if (Math.abs(y) >= Math.abs(x) && Math.abs(y) > limit) return y < 0 ? 'up' : 'down';
  if (Math.abs(x) > limit) return x < 0 ? 'left' : 'right';
  return '';
};

const direction = (pad: Gamepad, current: Direction | ''): Direction | '' => {
  if (held(pad, 12)) return 'up';
  if (held(pad, 13)) return 'down';
  if (held(pad, 14)) return 'left';
  if (held(pad, 15)) return 'right';
  return stickDirection(pad, current);
};

const surfaceOf = (root: HTMLElement): HTMLElement | undefined => {
  const overlays: HTMLElement[] = [];
  const covers: HTMLElement[] = [];
  const collect = (scope: ParentNode) => {
    for (const el of scope.querySelectorAll<HTMLElement>('.overlay')) {
      if (shown(el) && !overlays.includes(el)) overlays.push(el);
    }
    for (const el of scope.querySelectorAll<HTMLElement>('.cover')) {
      if (shown(el) && !covers.includes(el)) covers.push(el);
    }
  };
  collect(root);
  collect(document);
  if (root.matches('.overlay') && shown(root) && !overlays.includes(root)) overlays.push(root);
  if (root.matches('.cover') && shown(root) && !covers.includes(root)) covers.push(root);
  return overlays[overlays.length - 1] ?? covers[covers.length - 1];
};

const focusable = (surface: HTMLElement): HTMLElement[] =>
  Array.from(surface.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) =>
    shown(el) && !el.matches('[disabled], [aria-disabled="true"]'));

export function attachPadMenus(root: HTMLElement): PadPoll {
  let surface: HTMLElement | undefined;
  let items: HTMLElement[] = [];
  let styled: HTMLElement | undefined;
  let styledOutline = '';
  let styledOffset = '';
  let previousA = false;
  let previousB = false;
  let repeatKey: Direction | '' = '';
  let repeatCount = 0;
  let repeatAt = 0;
  let disposed = false;

  function paint(el: HTMLElement): void {
    if (styled !== el) {
      clearPaint();
      styled = el;
      styledOutline = el.style.outline;
      styledOffset = el.style.outlineOffset;
      el.style.outline = '2px solid #e5ff72';
      el.style.outlineOffset = '3px';
    }
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function clearPaint(): void {
    if (!styled) return;
    styled.style.outline = styledOutline;
    styled.style.outlineOffset = styledOffset;
    styled = undefined;
  }

  function cycle(el: HTMLSelectElement, delta: number): void {
    const size = el.options.length;
    if (size < 2) return;
    el.selectedIndex = (el.selectedIndex + delta + size) % size;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function adjust(el: HTMLElement, delta: number): boolean {
    if (el instanceof HTMLSelectElement) {
      cycle(el, delta);
      return true;
    }
    if (el instanceof HTMLInputElement && el.type === 'range') {
      el.stepUp(delta);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    return false;
  }

  function step(dir: Direction): void {
    const index = items.indexOf(document.activeElement as HTMLElement);
    const current = index >= 0 ? items[index] : undefined;
    if (current && (dir === 'left' || dir === 'right') && adjust(current, dir === 'right' ? 1 : -1)) return;
    const delta = dir === 'up' || dir === 'left' ? -1 : 1;
    const from = index >= 0 ? index : delta > 0 ? -1 : 0;
    const target = items[(from + delta + items.length) % items.length];
    if (target) paint(target);
  }

  function activate(): void {
    const index = items.indexOf(document.activeElement as HTMLElement);
    const item = index >= 0 ? items[index] : items[0];
    if (!item) return;
    if (index < 0) paint(item);
    if (item instanceof HTMLSelectElement) {
      cycle(item, 1);
      paint(item);
      return;
    }
    item.click();
  }

  function close(): void {
    if (!surface?.classList.contains('overlay')) return;
    const resume = surface.querySelector<HTMLElement>('[data-ui="resume"]');
    if (resume && shown(resume)) resume.click();
  }

  function poll(): void {
    if (disposed) return;
    const next = surfaceOf(root);
    const pad = firstPad();
    if (!pad || !next) {
      surface = undefined;
      items = [];
      previousA = previousB = false;
      repeatKey = '';
      repeatCount = 0;
      clearPaint();
      return;
    }
    items = focusable(next);
    if (!items.length) return;
    const now = performance.now();
    const a = held(pad, 0);
    const b = held(pad, 1);
    if (next !== surface) {
      surface = next;
      previousA = a;
      previousB = b;
      repeatKey = '';
      repeatCount = 0;
      const current = next.contains(document.activeElement) ? document.activeElement as HTMLElement : items[0];
      paint(current);
      return;
    }
    const dir = direction(pad, repeatKey);
    if (dir) {
      if (dir !== repeatKey) {
        repeatKey = dir;
        repeatCount = 0;
        repeatAt = now;
      }
      if (now >= repeatAt) {
        step(dir);
        repeatCount += 1;
        repeatAt = now + (repeatCount === 1 ? REPEAT_FIRST : REPEAT_NEXT);
      }
    } else {
      repeatKey = '';
      repeatCount = 0;
    }
    if (a && !previousA) activate();
    if (b && !previousB) close();
    previousA = a;
    previousB = b;
  }

  poll.detach = () => {
    if (disposed) return;
    disposed = true;
    clearPaint();
  };
  return poll;
}
