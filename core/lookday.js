'use strict';
// Another colour theme every day, by itself: at four in the morning, or as soon as the hub runs after that. All of them have had their turn before one
// comes back. One that was picked by hand stays until the next morning. Settings, Home screen: "A different theme every day" (settings.lookDaily).
const looks = require('../public/looks');
const FROM = 4;
const day = (now) => { const d = new Date(now.getTime() - FROM * 3600000); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
// The first time it starts with the newer ones (the first ten have been there from the beginning).
// -> the new theme, or null when it isn't time for one
function next(settings, now, random) {
  if (settings.lookDaily === false || settings.lookDay === day(now)) return null;
  const all = looks.list.filter((l) => !l.only || l.only === now.getMonth() + 1).map((l) => l.id), is = settings.look || 'purple';
  const had = (settings.lookHad || looks.list.slice(0, 10).map((l) => l.id)).concat(is).filter((x, i, l) => l.lastIndexOf(x) === i); let free = all.filter((id) => !had.includes(id)), seen = had;
  if (!free.length) { free = all.filter((id) => id !== is); seen = [is]; }
  const look = free[Math.floor((random || Math.random)() * free.length)];
  settings.lookDay = day(now); settings.lookHad = seen; settings.look = look;
  return look;
}
module.exports = { next, day };
