'use strict';
// Icons from Lucide (https://lucide.dev), ISC License, Copyright (c) Lucide Icons and Contributors.
(function (root) {
  const line = (d, w = 1.8) => [['path', { d, 'stroke-width': w }]];
  const shapes = {
    infinity: line('M12 12c-2.5-3-4-5-6-5a5 5 0 0 0 0 10c2 0 3.5-2 6-5 2.5-3 4-5 6-5a5 5 0 0 1 0 10c-2 0-3.5-2-6-5Z',2.1),
    ask: line('M8 18H3V4h18v14h-8l-5 4ZM8 9h8m-8 4h5'),
    Track: line('M3 6h4m4 0h10M3 12h11m4 0h3M3 18h6m4 0h8M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M14 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M9 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0'),
    History: line('M3 4v5h5M3.5 8A9 9 0 1 1 3 15m9-8v5l3 2'),
    Settings: line('M9 4l.6-2h4.8l.6 2 2 1.3 2.4-.4 2.2 4-1.6 1.7v2.8l1.6 1.7-2.2 4-2.4-.4-2 1.3-.6 2H9.6L9 20l-2-1.3-2.4.4-2.2-4L4 13.4v-2.8L2.4 8.9l2.2-4 2.4.4zM8.4 12a3.6 3.6 0 1 0 7.2 0 3.6 3.6 0 1 0-7.2 0'),
    arrow: line('M5 12h14m-6-6 6 6-6 6'), right: line('m9 6 6 6-6 6'), down: line('m6 9 6 6 6-6'),
    external: line('M14 3h7v7m0-7L10 14M9 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4'),
    clock: line('M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0m9-5v5l3 2'),
    copy: line('M9 8h10q2 0 2 2v9q0 2-2 2H10q-2 0-2-2v-9q0-2 2-2M15 5q0-2-2-2H5Q3 3 3 5v8q0 2 2 2'),
    search: line('M3 10.5a7.5 7.5 0 1 0 15 0 7.5 7.5 0 1 0-15 0M16 16l5 5'),
    download: line('M12 3v12m-5-5 5 5 5-5M3 15v4q0 2 2 2h14q2 0 2-2v-4'),
    apps: line('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'),
    bell: line('M12 3a7 7 0 0 0-7 7v3l-2 4h18l-2-4v-3a7 7 0 0 0-7-7M10 20q2 2 4 0'),
    folder: line('M3 5h6l2 2h10v12H3z'), eyeOff: line('M3 3l18 18M9 5q8-2 13 7l-3 4M6 6l-4 6q5 9 14 6'),
    codex: line('M6 18Q2 18 2 13Q2 9 6 8Q7 3 12 3Q17 3 18 8Q22 9 22 13Q22 18 18 18H6ZM8 10l3 3-3 2m5 0h3',1.9),
    claude: Array.from({length:12},(_,i)=>['path',{d:'M12 12L11 2l2-.5L12 12',fill:'currentColor',transform:'rotate('+(i*30)+' 12 12)','stroke-width':.6}]),
    antigravity: line('M2.8 18C8 18 7 5 12 5s4 13 9.2 13',3.6),
    workbuddy: line('M2 7l4 10q1 2 2 0l4-10 4 10q1 2 2 0l4-10M7 6l1 2m8 0 1-2',2.8),
    pause: [['rect', { x: 14, y: 4, width: 4, height: 16, rx: 1 }], ['rect', { x: 6, y: 4, width: 4, height: 16, rx: 1 }]],
    timerReset: [['path', { d: 'M10 2h4' }], ['path', { d: 'M12 14v-4' }], ['path', { d: 'M4 13a8 8 0 0 1 8-7 8 8 0 1 1-5.3 14L4 17.6' }], ['path', { d: 'M9 17H4v5' }]],
    play: [['path', { d: 'M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z' }]],
    check: [['path', { d: 'M20 6 9 17l-5-5' }]],
    x: [['path', { d: 'M18 6 6 18' }], ['path', { d: 'm6 6 12 12' }]],
    ban: [['circle', { cx: 12, cy: 12, r: 10 }], ['path', { d: 'M4.929 4.929 19.07 19.071' }]],
    hourglass: [['path', { d: 'M5 22h14' }], ['path', { d: 'M5 2h14' }], ['path', { d: 'M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22' }], ['path', { d: 'M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2' }]],
    refresh: [['path', { d: 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8' }], ['path', { d: 'M21 3v5h-5' }], ['path', { d: 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16' }], ['path', { d: 'M8 16H3v5' }]],
    circleCheck: [['circle', { cx: 12, cy: 12, r: 10 }], ['path', { d: 'm16 9-5.5 5.5L8 12' }]],
    circleAlert: [['circle', { cx: 12, cy: 12, r: 10 }], ['path', { d: 'M12 8v4' }], ['path', { d: 'M12 16h.01' }]],
    circleDashed: [['path', { d: 'M10.1 2.182a10 10 0 0 1 3.8 0' }], ['path', { d: 'M13.9 21.818a10 10 0 0 1-3.8 0' }], ['path', { d: 'M17.609 3.721a10 10 0 0 1 2.69 2.7' }], ['path', { d: 'M2.182 13.9a10 10 0 0 1 0-3.8' }], ['path', { d: 'M20.279 17.609a10 10 0 0 1-2.7 2.69' }], ['path', { d: 'M21.818 10.1a10 10 0 0 1 0 3.8' }], ['path', { d: 'M3.721 6.391a10 10 0 0 1 2.7-2.69' }], ['path', { d: 'M6.391 20.279a10 10 0 0 1-2.69-2.7' }]],
    keyOff: [['circle', { cx: 12, cy: 12, r: 10 }], ['path', { d: 'm15 9-6 6' }], ['path', { d: 'm9 9 6 6' }]],
  };
  const NS = 'http://www.w3.org/2000/svg';
  function icon(name, size = 16) {
    const svg = document.createElementNS(NS, 'svg');
    for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'icon' })) svg.setAttribute(key, value);
    if (name === 'pause' || name === 'play') { svg.setAttribute('fill', 'currentColor'); svg.setAttribute('stroke-width', '1.5'); }
    for (const [tag, attrs] of shapes[name] || []) {
      const part = document.createElementNS(NS, tag);
      for (const [key, value] of Object.entries(attrs)) part.setAttribute(key, value);
      svg.append(part);
    }
    return svg;
  }
  root.icon = icon;
})(window);
