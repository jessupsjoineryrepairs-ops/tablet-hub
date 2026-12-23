'use strict';
// Nanoleaf Shapes: four rings of six hexagons, a small triangle inside each and two between neighbours. Panel 0 is the controller.
const HEX = [[382, 608], [480, 548], [477, 432], [378, 378], [279, 436], [280, 552], [746, 658], [844, 598], [843, 483], [741, 429], [644, 488], [645, 603], [608, 316], [706, 258], [705, 142], [604, 88], [506, 147], [508, 261], [970, 254], [1068, 195], [1066, 80], [966, 24], [867, 82], [870, 198]];
const TRI = [[382, 530], [776, 524], [608, 164], [938, 160], [444, 339], [446, 302], [678, 392], [676, 352], [776, 222], [806, 237]];
const at = (list, type, from) => list.map((p, i) => ({ panelId: from + i * 37, x: p[0], y: p[1], o: 0, shapeType: type }));
module.exports = at(HEX, 7, 1001).concat(at(TRI, 9, 5001), [{ panelId: 0, x: 640, y: 60, o: 0, shapeType: 12 }]);
