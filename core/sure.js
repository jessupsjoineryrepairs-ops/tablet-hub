'use strict';
// Switches something on or off and makes sure it happened: a light or plug that still says the opposite is asked once more, and if
// that doesn't help either, whoever asked is told. (TVs take their time and don't always say, so those are left out.)
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function sure(registry, id, action, value) {
  const out = await registry.action(id, action, value);
  const now = () => registry.get(id), d = now();
  if (action !== 'power' || !d || !registry.refresh || !['light', 'plug'].includes(d.kind) || typeof (d.state || {}).on !== 'boolean') return out;
  const right = () => !now() || !!now().state.on === !!value;
  const look = async () => { await wait(module.exports.WAIT_MS); await registry.refresh((d.parentId && registry.get(d.parentId)) || now(), true); };
  if (right()) return out;
  await look();
  if (right()) return out;
  await registry.action(id, action, value);
  await look();
  if (!right()) throw new Error('it still says it\'s ' + (value ? 'off' : 'on'));
  return out;
}
module.exports = { sure, WAIT_MS: 1200 };
