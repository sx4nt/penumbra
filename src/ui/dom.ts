type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown> & { class?: string; html?: string };

/** Creates an element. `on*` becomes a listener; booleans become present or absent attributes. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'html') el.innerHTML = v as string;
    else if (k === 'class') el.className = v as string;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'style') el.style.cssText = v as string;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return el;
}

export const icon = {
  undo: '<svg viewBox="0 0 24 24"><path d="M9 5 4 10l5 5"/><path d="M4.5 10H14a5.5 5.5 0 0 1 0 11h-3"/></svg>',
  flip: '<svg viewBox="0 0 24 24"><path d="M8 4v15M8 4 4.5 7.5M8 4l3.5 3.5"/><path d="M16 20V5M16 20l-3.5-3.5M16 20l3.5-3.5"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M8.5 5v14M15.5 5v14"/></svg>',
  menu: '<svg viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h14"/></svg>',
};

const minus = '−';
export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? minus + Math.abs(n) : '0');

/** Group of exclusive options, with arrow-key navigation like a radio group. */
export function choice<T>(label: string, options: { value: T; content: Child | Child[]; name: string }[], value: T, onPick: (v: T) => void, className = 'choice') {
  const buttons = options.map((o) => h('button', {
    type: 'button', role: 'radio', 'aria-label': o.name, 'data-sound': 'click', onclick: () => pick(o.value),
  }, ...(Array.isArray(o.content) ? o.content : [o.content])));
  const paint = (v: T) => buttons.forEach((b, i) => {
    const on = options[i].value === v;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  });
  const pick = (v: T) => { paint(v); onPick(v); };
  paint(value);
  return h('div', {
    class: className, role: 'radiogroup', 'aria-label': label,
    onkeydown: (e: KeyboardEvent) => {
      const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (!d || i < 0) return;
      e.preventDefault();
      const next = (i + d + buttons.length) % buttons.length;
      buttons[next].focus();
      pick(options[next].value);
    },
  }, ...buttons);
}

export function toggle(label: string, note: string, value: boolean, onChange: (v: boolean) => void) {
  const b = h('button', {
    type: 'button', class: 'toggle', role: 'switch', 'aria-checked': String(value), 'data-sound': 'click',
    onclick: () => { value = !value; b.setAttribute('aria-checked', String(value)); onChange(value); },
  }, h('span', { class: 'toggle-text' }, h('b', {}, label), note ? h('small', {}, note) : null), h('i', { class: 'slit' }));
  return b;
}

export function slider(label: string, value: number, onInput: (v: number) => void, onDone?: () => void) {
  const out = h('output', {}, String(Math.round(value * 100)));
  const input = h('input', {
    type: 'range', min: 0, max: 100, step: 1, value: Math.round(value * 100), 'aria-label': label, style: `--v:${value * 100}%`,
    oninput: () => { out.textContent = input.value; input.style.setProperty('--v', `${input.value}%`); onInput(Number(input.value) / 100); },
    onchange: () => onDone?.(),
  });
  return h('label', { class: 'slider' }, h('span', {}, label), input, out);
}
