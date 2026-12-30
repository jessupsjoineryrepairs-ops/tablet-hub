// The hub's own drawn icons (LED strips, Nanoleaf panels, lamps…) for widgets and devices, and the outlines a widget can have.
// An icon is a list of parts: [path, colour, line width (0 = filled)]. In colour on widgets, in one colour on device tiles.
(function () {
  'use strict';
  function r(n) { return Math.round(n * 100) / 100; }
  function poly(cx, cy, rad, n, turn) {
    var d = '';
    for (var i = 0; i < n; i++) { var a = (turn + i * 360 / n) * Math.PI / 180; d += (i ? 'L' : 'M') + r(cx + rad * Math.cos(a)) + ' ' + r(cy + rad * Math.sin(a)); }
    return d + 'Z';
  }
  function hex(cx, cy, rad) { return poly(cx, cy, rad, 6, 0); }
  function up(cx, cy, rad) { return poly(cx, cy, rad, 3, -90); }
  function down(cx, cy, rad) { return poly(cx, cy, rad, 3, 90); }
  function dot(cx, cy, rad) { return 'M' + r(cx - rad) + ' ' + cy + 'a' + rad + ' ' + rad + ' 0 1 0 ' + 2 * rad + ' 0a' + rad + ' ' + rad + ' 0 1 0 ' + -2 * rad + ' 0Z'; }
  function box(x, y, w, h) { return 'M' + x + ' ' + y + 'h' + w + 'v' + h + 'h' + -w + 'Z'; }
  var P = '#ff5fa8', V = '#a78bff', B = '#4db8ff', T = '#3ee0c0', G = '#6fe06a', Y = '#ffd34d', O = '#ff9a3d', R = '#ff5a5a', W = '#e8ecff', S = '#8f9ac4';
  var coil = 'M12 12a2 2 0 0 1 4 0a4 4 0 0 1-8 0a6 6 0 0 1 12 0a8 8 0 0 1-16 0a8.6 8.6 0 0 1 3-6.4';
  var ART = {
    strip: ['LED strip', [['M2.5 7.5H17a4.2 4.2 0 0 1 0 8.4H2.5', S, 5.4], [dot(4.5, 7.5, 1.35), P, 0], [dot(9, 7.5, 1.35), O, 0], [dot(13.5, 7.5, 1.35), Y, 0], [dot(19.4, 9.3, 1.35), G, 0], [dot(18.6, 15, 1.35), T, 0], [dot(13.5, 15.9, 1.35), B, 0], [dot(9, 15.9, 1.35), V, 0], [dot(4.5, 15.9, 1.35), P, 0]]],
    coil: ['Strip roll', [[coil, S, 2.4], [dot(16, 12, 1), P, 0], [dot(8, 12, 1), Y, 0], [dot(20, 12, 1), T, 0], [dot(12, 20, 1), B, 0], [dot(14, 6.1, 1), G, 0], [dot(4, 12, 1), V, 0]]],
    shelf: ['Under shelf', [[box(2, 4, 20, 3.2), W, 0], ['M4.5 10v4M12 10v6.5M19.500 10v4M8.200 10v8.500M15.800 10v8.500', Y, 1.9]]],
    tvglow: ['Behind the TV', [['M5 6h14v10H5Z', W, 2], ['M9 19.500h6', W, 2], ['M2 5v3M2 14v3', P, 2], ['M22 5v3M22 14v3', B, 2], ['M8 2.500h3', V, 2], ['M13.500 2.500h3', T, 2]]],
    bed: ['Under the bed', [['M4 5v11M4 12h16v4M20 12v-1a3 3 0 0 0-3-3h-7v4', W, 2], ['M3 20h3M8 20h3M13 20h3M18 20h3', V, 2.2]]],
    hex: ['Hexagon', [[hex(12, 12, 10), V, 0], [hex(12, 12, 6), P, 0]]],
    hexes: ['Hexagons', [[hex(7, 6.6, 5), P, 0], [hex(7, 16.2, 5), V, 0], [hex(15.700, 11.4, 5), B, 0]]],
    comb: ['Honeycomb', [[hex(12, 4.700, 3.7), Y, 0], [hex(5.700, 8.3, 3.7), O, 0], [hex(18.3, 8.3, 3.7), G, 0], [hex(12, 12, 3.7), P, 0], [hex(5.700, 15.7, 3.7), V, 0], [hex(18.3, 15.7, 3.7), T, 0], [hex(12, 19.3, 3.7), B, 0]]],
    tri: ['Triangle', [[up(12, 14.500, 12), B, 0], [up(12, 14.500, 6.5), T, 0]]],
    tris: ['Triangles', [[up(12, 7, 5.6), P, 0], [up(6.6, 16.5, 5.6), V, 0], [down(12, 13.6, 5.6), O, 0], [up(17.4, 16.5, 5.6), B, 0]]],
    tririse: ['Triangle row', [[up(5.4, 13.6, 5.5), T, 0], [down(12, 10.800, 5.5), B, 0], [up(18.6, 13.6, 5.5), V, 0]]],
    mix: ['Mixed panels', [[hex(8, 12, 6.2), V, 0], [up(17.8, 6.6, 4.6), P, 0], [down(17.8, 17.4, 4.6), T, 0]]],
    canvas: ['Squares', [[box(2.500, 6.500, 6, 6), O, 0], [box(9.200, 6.500, 6, 6), P, 0], [box(9.200, 13.200, 6, 6), V, 0], [box(15.900, 13.200, 6, 6), B, 0]]],
    lines: ['Light lines', [['M12 12L5 4M12 12l9-2.500', P, 2.3], ['M12 12l-9 3', V, 2.3], ['M12 12l4.500 8.500', T, 2.3], [dot(12, 12, 2.2), W, 0], [dot(5, 4, 1.7), W, 0], [dot(21, 9.500, 1.7), W, 0], [dot(3, 15, 1.7), W, 0], [dot(16.500, 20.500, 1.7), W, 0]]],
    bulb: ['Bulb', [['M12 2a7 7 0 0 0-4 12.740V17h8v-2.260A7 7 0 0 0 12 2Z', Y, 0], ['M9 18.500h6v1.500a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2Z', S, 0]]],
    spot: ['Downlight', [['M6 3h12v2.500a6 6 0 0 1-12 0Z', W, 0], ['M8 13l-3.500 7M12 13.500V21M16 13l3.500 7', Y, 2]]],
    pendant: ['Hanging light', [['M12 1.500V8', W, 1.8], ['M4 16a8 8 0 0 1 16 0Z', O, 0], ['M9 17.500a3 3 0 0 0 6 0Z', Y, 0]]],
    lamp: ['Lamp', [['M8 3h8l4 9H4Z', O, 0], ['M12 12v8M8 21h8', W, 2]]],
    bar: ['Light bar', [['M6.500 3v18', P, 4], ['M12 3v18', V, 4], ['M17.500 3v18', B, 4]]],
    fairy: ['Fairy lights', [['M1.500 5c3 6 7 6 10.500 1.500C15.500 11 19.500 11 22.500 5', S, 1.6], [dot(5, 11.500, 2.2), R, 0], [dot(10, 11.800, 2.2), Y, 0], [dot(14.700, 12, 2.2), G, 0], [dot(19.500, 11.500, 2.2), B, 0]]],
    tree: ['Christmas tree', [['M12 1.500l5 6.500h-2.500l4 5.500H16l4 5.500H4l4-5.500H5.500l4-5.500H7Z', G, 0], [box(10.500, 19, 3, 3.500), O, 0], [dot(12, 8, 1.1), Y, 0], [dot(9.500, 13, 1.1), R, 0], [dot(14.500, 15.500, 1.1), P, 0]]],
    towerfan: ['Tower fan', [['M9 2h6a1.500 1.500 0 0 1 1.500 1.500V18h-9V3.500A1.500 1.500 0 0 1 9 2Z', W, 0], ['M10 6h4M10 9h4M10 12h4', B, 1.5], ['M6 20.500h12', S, 2.6]]],
    heatpump: ['Heat pump', [['M3 4h18a1 1 0 0 1 1 1v7H2V5a1 1 0 0 1 1-1Z', W, 0], ['M5 9.500h14', S, 1.4], ['M7 15c-1.500 2 1.500 3 0 5.500M17 15c-1.500 2 1.500 3 0 5.500', O, 1.9], ['M12 15c-1.500 2 1.500 3 0 5.500', B, 1.9]]],
    pad: ['Game controller', [['M7.500 6h9a5 5 0 0 1 4.900 4l1.100 6a2.900 2.900 0 0 1-5.200 2L15.500 15.500h-7L6.700 18a2.900 2.900 0 0 1-5.200-2l1.100-6a5 5 0 0 1 4.900-4Z', V, 0], ['M8 9v4M6 11h4', W, 1.6], [dot(15.300, 12, 1.1), W, 0], [dot(17.500, 9.800, 1.1), W, 0]]],
    wifi: ['Internet', [['M2.500 9.300a14 14 0 0 1 19 0', B, 2.4], ['M5.900 13a9 9 0 0 1 12.200 0', V, 2.4], ['M9 16.500a4.500 4.500 0 0 1 6 0', P, 2.4], [dot(12, 20, 1.5), W, 0]]],
    outlet: ['Smart plug', [['M7 8h10v4a5 5 0 0 1-10 0Z', T, 0], ['M9.500 3v5M14.500 3v5', W, 2.2], ['M12 17v5', S, 2.2]]],
  };
  // Panels touch each other in the drawings; a thin gap keeps them apart in one colour too.
  function draw(id, mono) {
    var a = ART[id]; if (!a) return '';
    return '<svg class="art" viewBox="0 0 24 24" aria-hidden="true">' + a[1].map(function (p, i) {
      var c = mono ? 'currentColor' : p[1];
      return '<path d="' + p[0] + '" style="' + (p[2] ? 'fill:none;stroke:' + c + ';stroke-width:' + p[2] + ';stroke-linecap:round;stroke-linejoin:round' : 'fill:' + c) + (mono && p[1] === S ? ';opacity:.4' : mono && i && /^(hex|tri)$/.test(id) ? ';opacity:.35;fill:#000' : '') + '"/>';
    }).join('') + '</svg>';
  }
  // The same things as thin lines in one colour, for widgets and their menus: the emoji a widget can have, and the drawn icons that are too full for that.
  // Anything that isn't here stays as it was picked.
  var L = {
    sofa: 'M3 13.5V18h12v-4.5M3 13.5a1.7 1.7 0 0 1 3.4 0V15h5.2v-1.5a1.7 1.7 0 0 1 3.4 0M4.8 11.5V9.8A1.8 1.8 0 0 1 6.6 8h4.8a1.8 1.8 0 0 1 1.8 1.8v1.7M4.5 18v1.7M13.5 18v1.7M19.5 9v10.7M17.7 19.7h3.6M17.9 4H21l1.5 5h-6Z',
    heat: 'M4.7 4h14.6a2.2 2.2 0 0 1 2.2 2.2v3.6a2.2 2.2 0 0 1-2.2 2.2H4.7a2.2 2.2 0 0 1-2.2-2.2V6.2A2.2 2.2 0 0 1 4.7 4ZM6 9.2h12M7.5 15c-1.3 1.7 1.3 2.8 0 4.8M12 15c-1.3 1.7 1.3 2.8 0 4.8M16.5 15c-1.3 1.7 1.3 2.8 0 4.8',
    wifi: 'M2.5 9.3a14 14 0 0 1 19 0M5.7 12.8a9.2 9.2 0 0 1 12.6 0M8.9 16.2a4.5 4.5 0 0 1 6.2 0M12 19.3v.01',
    nowifi: 'M2.5 9.3a14 14 0 0 1 5.3-3.2M12.5 5.3a14 14 0 0 1 9 4M5.7 12.8A9.2 9.2 0 0 1 10 10.5M15.5 11a9 9 0 0 1 2.8 1.8M8.9 16.2a4.5 4.5 0 0 1 4.6-1.1M12 19.3v.01M4 3l16 18',
    lock: 'M7.5 10.5h9a2.5 2.5 0 0 1 2.5 2.5v4.5a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 17.5V13a2.5 2.5 0 0 1 2.5-2.5ZM8 10.5V8a4 4 0 0 1 8 0v2.5',
    unlock: 'M7.5 10.5h9a2.5 2.5 0 0 1 2.5 2.5v4.5a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 17.5V13a2.5 2.5 0 0 1 2.5-2.5ZM8 10.5V7a4 4 0 0 1 7.7-1.5',
    bulb: 'M9 17.5v-2.3a6.5 6.5 0 1 1 6 0v2.3ZM9.5 20.5h5',
    bed: 'M3 18.5V6M3 15.5h18M21 18.5V13a3 3 0 0 0-3-3h-7v5.5M7 12.5a1.8 1.8 0 1 0 0-3.6a1.8 1.8 0 0 0 0 3.6',
    pan: 'M9 18.5a6.5 6.5 0 1 0 0-13a6.5 6.5 0 0 0 0 13ZM15.5 12h6M9 14.5a2.5 2.5 0 1 0 0-5a2.5 2.5 0 0 0 0 5',
    shower: 'M4 21V6.5a3.5 3.5 0 0 1 7 0M7.5 10.5a3.5 3.5 0 0 1 7 0ZM8 13.5v1.5M11 13.5v1.5M14 13.5v1.5M8 18v1.5M11 18v1.5M14 18v1.5',
    tree: 'M12 21v-8M12 16l3-2.5M8 17.5a4.5 4.5 0 0 1-2-8.3a6 6 0 0 1 12 0a4.5 4.5 0 0 1-2 8.3Z',
    car: 'M3 16.5v-3.2a2 2 0 0 1 1.5-1.9L6 11l1.7-3.8A2 2 0 0 1 9.5 6h5a2 2 0 0 1 1.8 1.2L18 11l1.5.4a2 2 0 0 1 1.5 1.9v3.2ZM6 11h12M7 18.5a1.5 1.5 0 1 0 0-3a1.5 1.5 0 0 0 0 3M17 18.5a1.5 1.5 0 1 0 0-3a1.5 1.5 0 0 0 0 3',
    house: 'M3.5 11L12 4l8.5 7M5.5 9.5V20h13V9.5M10 20v-5.5h4V20',
    torch: 'M7 3.5h10V7l-2.5 3v10.5h-5V10L7 7ZM7 7h10M12 13v2',
    candle: 'M8.5 11h7v9.5h-7ZM12 11V9M12 9a2.2 2.2 0 0 1-2-2.3C10 5 12 3 12 3s2 2 2 3.7A2.2 2.2 0 0 1 12 9',
    spark: 'M11 4l1.8 5.2L18 11l-5.2 1.8L11 18l-1.8-5.2L4 11l5.2-1.8ZM18.5 15.5v5M16 18h5',
    moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z',
    sun: 'M12 16.2a4.2 4.2 0 1 0 0-8.4a4.2 4.2 0 0 0 0 8.4M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.5 1.5M17.2 17.2l1.5 1.5M18.7 5.3l-1.5 1.5M6.8 17.2l-1.5 1.5',
    dawn: 'M2.5 18.5h19M7 15.5a5 5 0 0 1 10 0M12 4.5V7M4.8 8.3l1.7 1.7M19.2 8.3L17.5 10M6 21.5h12',
    film: 'M3.5 9.5h17V20h-17ZM3.5 9.5l-.7-3.2L19.5 3l.7 3.2ZM8 5.3l2 3.2M13 4.3l2 3.2',
    tv: 'M4.5 4.5h15a2 2 0 0 1 2 2V15a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2ZM8.5 20.5h7',
    note: 'M9 17.5V5.5l10-2v12M6.5 20a2.5 2.5 0 1 0 0-5a2.5 2.5 0 0 0 0 5M16.5 18a2.5 2.5 0 1 0 0-5a2.5 2.5 0 0 0 0 5',
    speaker: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5ZM15.5 9a4.3 4.3 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
    pad: 'M7.5 7h9a5 5 0 0 1 4.9 4l.9 4.5a2.5 2.5 0 0 1-4.5 2L16 15H8l-1.8 2.5a2.5 2.5 0 0 1-4.5-2L2.6 11a5 5 0 0 1 4.9-4ZM8 9.5v3M6.5 11h3M15.5 11.5v.01M17.5 9.8v.01',
    plug: 'M7 9h10v3a5 5 0 0 1-10 0ZM9.5 4v5M14.5 4v5M12 17v4',
    fan: 'M12 13.8a1.8 1.8 0 1 0 0-3.6a1.8 1.8 0 0 0 0 3.6M12 10.2C10 5 13 2.5 15.5 3.5S16 8 13.6 11.2M13.6 12.8c5.4.7 6.5 4 4.7 5.8s-5-1.3-5.2-5.3M10.5 13C6.5 16.5 3 15 3 12.3S7 9 10.4 11.2',
    snow: 'M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2L3.8 16.8M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5M3.5 11l3.3-.8L6 7M20.5 13l-3.3.8L18 17M3.5 13l3.3.8L6 17M20.5 11l-3.3-.8L18 7',
    flame: 'M12 21a6.5 6.5 0 0 1-6.5-6.5C5.5 10 10 8.5 10.5 3c4 2 8 6.5 8 11.5A6.5 6.5 0 0 1 12 21ZM12 21a3 3 0 0 1-3-3c0-2 2-2.7 2.5-5c2 1.2 3.5 3 3.5 5a3 3 0 0 1-3 3',
    thermo: 'M14.5 13.5V5.5a2.5 2.5 0 0 0-5 0v8a4.5 4.5 0 1 0 5 0ZM12 9v8M12 17.5v.01',
    door: 'M6 21V4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21M3.5 21h17M14.5 12v1',
    camera: 'M4.5 7.5H8L9.5 5h5L16 7.5h3.5a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2ZM12 16.5a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7',
    bell: 'M5 17.5h14M6.5 17.5V11a5.5 5.5 0 0 1 11 0v6.5M10 20.5a2.2 2.2 0 0 0 4 0M12 5.5V3.5',
    pine: 'M12 2.5l5 6h-2.5l4 5H16l3.5 4.5h-15L8 13.5H5.5l4-5H7ZM12 18v3.5',
    cup: 'M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4ZM16 10.5h1.5a2.5 2.5 0 0 1 0 5H16M8.5 3.5v2.5M12.5 3.5v2.5',
    fork: 'M7 3v18M4.5 3v4.5a2.5 2.5 0 0 0 5 0V3M17 21v-7M17 14h-3V7.5C14 5 15.5 3 17 3Z',
    basket: 'M3.5 10h17L19 19.5H5ZM8 10l3-6M16 10l-3-6M9.5 13.5V16M14.5 13.5V16',
    bath: 'M2.5 12.5h19v1a5 5 0 0 1-5 5h-9a5 5 0 0 1-5-5ZM5 12.5V6a2.5 2.5 0 0 1 5 0M7 18.5L6 21M17 18.5l1 2.5',
    child: 'M12 20.5a8.5 8.5 0 1 0 0-17a8.5 8.5 0 0 0 0 17ZM9 11v.01M15 11v.01M9 15a4.3 4.3 0 0 0 6 0M12 3.5c-1.5 1.5 0 3.5 1.5 2.5',
    paw: 'M12 12c2.8 0 5 3 5 5.2s-2.5 2.3-5 2.3s-5 0-5-2.3S9.2 12 12 12ZM5 12.5a1.5 2 0 1 0 0-4a1.5 2 0 0 0 0 4M9.3 9a1.5 2.2 0 1 0 0-4.4a1.5 2.2 0 0 0 0 4.4M14.7 9a1.5 2.2 0 1 0 0-4.4a1.5 2.2 0 0 0 0 4.4M19 12.5a1.5 2 0 1 0 0-4a1.5 2 0 0 0 0 4',
    leaf: 'M5 19C3 10 9 4.5 20 4.5C20 15 14.5 21 6.5 17.5M4 21c2-5 5-8 10-10.5',
    drop: 'M12 3s6.5 6.8 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 9.8 12 3 12 3Z',
    bolt: 'M13.5 2.5L5 13.5h6L10 21.5l9-11.5h-6Z',
    star: 'M12 3l2.7 5.8l6.3.8l-4.6 4.3l1.2 6.3L12 17.1l-5.6 3.1l1.2-6.3L3 9.6l6.3-.8Z',
    heart: 'M12 20C6 15.5 3 12.5 3 9a4.6 4.6 0 0 1 9-1.5A4.6 4.6 0 0 1 21 9c0 3.5-3 6.5-9 11Z',
    bow: 'M2.5 18a9.5 9.5 0 0 1 19 0M6 18a6 6 0 0 1 12 0M9.5 18a2.5 2.5 0 0 1 5 0',
    book: 'M12 6.5C10 5 7 4.5 3.5 5v13.5c3.5-.5 6.5 0 8.5 1.5c2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5ZM12 6.5V20',
    laptop: 'M5 5.5h14V16H5ZM2.5 19h19',
    phone: 'M8.5 2.5h7a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2ZM11 18.5h2',
    ears: 'M4 17v-4a8 8 0 0 1 16 0v4M4 14.5h3V20H5.5A1.5 1.5 0 0 1 4 18.5ZM20 14.5h-3V20h1.5a1.5 1.5 0 0 0 1.5-1.5Z',
    broom: 'M20 3.5l-8 8M9.5 9.5l5 5L10 20.5c-3 .5-5-.5-6.5-3ZM6.5 15.5l3 3',
    bin: 'M4.5 6.5h15M9 6.5V4h6v2.5M6.5 6.5l1 14h9l1-14M10 10.5v6M14 10.5v6',
    cart: 'M2.5 4h3l2.5 11h10l2.5-8H6.5M9 19.7v.01M17 19.7v.01',
    timer: 'M12 21.5a8 8 0 1 0 0-16a8 8 0 0 0 0 16ZM12 9.5v4l2.5 1.5M9.8 2.5h4.4M12 2.5v3',
    clock: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18ZM12 7v5l3.5 2',
  };
  var AS = { '💡': 'bulb', '🛋️': 'sofa', '🛏️': 'bed', '🍳': 'pan', '🚿': 'shower', '🌳': 'tree', '🚗': 'car', '🏠': 'house', '🏡': 'house', '🔦': 'torch', '🕯️': 'candle', '✨': 'spark', '🌙': 'moon', '😴': 'moon', '☀️': 'sun', '🔆': 'sun', '🌅': 'dawn', '🎬': 'film', '📺': 'tv', '🖥️': 'tv', '🎵': 'note', '🔊': 'speaker', '🎮': 'pad', '🔌': 'plug', '🌀': 'fan', '❄️': 'snow', '🔥': 'flame', '🌡️': 'thermo', '🔒': 'lock', '🔓': 'unlock', '🚪': 'door', '📷': 'camera', '🔔': 'bell', '🎄': 'pine', '☕': 'cup', '🍽️': 'fork', '🧺': 'basket', '🛁': 'bath', '👶': 'child', '🐶': 'paw', '🐱': 'paw', '🌿': 'leaf', '💧': 'drop', '⚡': 'bolt', '⭐': 'star', '❤️': 'heart', '🌈': 'bow', '📚': 'book', '💻': 'laptop', '📱': 'phone', '🎧': 'ears', '🧹': 'broom', '🗑️': 'bin', '🛒': 'cart', '⏰': 'clock',
    'i:bulb': 'bulb', 'i:heatpump': 'heat', 'i:pad': 'pad', 'i:outlet': 'plug', 'i:tree': 'pine', 'i:wifi': 'wifi', 'i:bed': 'bed' };
  function line(v) {
    var d = L[AS[v] || v];
    return d ? '<svg class="art line" viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>' : /^i:/.test(v) ? draw(v.slice(2), true) : '';
  }
  // The icon a device gets by itself, from what it says it is. null = the ordinary one for its kind.
  function guess(d) {
    var m = String((d.info && d.info.model) || '').toUpperCase(), t = (d.name || '') + ' ' + (d.defaultName || '');
    if (d.kind === 'light') {
      if (/christmas|xmas/i.test(t)) return 'tree';
      if (d.adapter === 'nanoleaf' || /nanoleaf/i.test(t)) {
        if (/hexagon/i.test(t)) return 'hexes';
        if (/triangle/i.test(t)) return 'tris';
        if (/lines/i.test(t) || /^NL59/.test(m)) return 'lines';
        if (/canvas|square/i.test(t) || /^NL29/.test(m)) return 'canvas';
        if (/^NL(22|47|48)/.test(m)) return 'tris';
        if (/^NL(42|52)/.test(m)) return 'hexes';
      }
      if (/strip|led tape/i.test(t) || /^L9\d\d/.test(m) || /^KL4\d\d/.test(m)) return 'strip';
      if (/light ?bar/i.test(t)) return 'bar';
      if (d.adapter === 'twinkly') return 'fairy';
    }
    return null;
  }
  // Outlines a widget can have. The first four are ordinary corners; the rest are drawn, and look right on a square.
  var SHAPES = [['md', 'Rounded'], ['sq', 'Square'], ['full', 'Very round'], ['leaf', 'Leaf'], ['circle', 'Circle'], ['hex', 'Hexagon'], ['tri', 'Triangle'], ['trid', 'Triangle, point down'], ['dia', 'Diamond'], ['heart', 'Heart']];
  var OUT = {
    circle: 'M50 2a48 48 0 1 0 0 96a48 48 0 1 0 0-96Z', hex: 'M26 5h48L98 50L74 95H26L2 50Z', tri: 'M50 6L96 92H4Z', trid: 'M4 8h92L50 94Z', dia: 'M50 3L97 50L50 97L3 50Z',
    heart: 'M50 94C20 70 3 52 3 30A24 24 0 0 1 50 20A24 24 0 0 1 97 30C97 52 80 70 50 94Z',
  };
  function outline(id, fill, edge, glow) {
    return OUT[id] ? '<svg class="wout" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"' + (glow ? ' style="filter:drop-shadow(0 0 7px ' + glow + ')"' : '') + '><path d="' + OUT[id] + '" vector-effect="non-scaling-stroke" style="fill:' + fill + ';stroke:' + edge + ';stroke-width:1.6;stroke-linejoin:round"/></svg>' : '';
  }
  window.HubArt = { list: Object.keys(ART), label: function (id) { return (ART[id] || [''])[0]; }, draw: draw, line: line, guess: guess, shapes: SHAPES, drawn: function (s) { return !!OUT[s]; }, outline: outline };
})();
