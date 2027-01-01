// The hub on a phone: a row of buttons at the bottom, within reach of a thumb, and Android's Back gesture stepping back through the
// hub instead of leaving it. The look is in phone.css, all of it under body.phone.
// The wall tablet never gets any of this: its page is opened at localhost (or marked as the wall tablet in Settings).
(function () {
  'use strict';
  var U = window.HubUI, B = document.body, $ = function (id) { return document.getElementById(id); };
  function wall() {
    if (U.onTablet()) return true;
    try { return localStorage.getItem('hubWall') === '1'; } catch (e) { return false; }
  }
  if (wall()) return;

  var ICON = {
    lights: 'M9 21c0 .6.4 1 1 1h4c.6 0 1-.4 1-1v-1H9v1zm3-19a7 7 0 0 0-4 12.7V17c0 .6.4 1 1 1h6c.6 0 1-.4 1-1v-2.3A7 7 0 0 0 12 2z',
    menu: 'M3 6h18v2H3V6zm0 5h18v2H3v-2zm0 5h18v2H3v-2z'
  };
  function tab(name) { return document.querySelector('#tabs [data-tab="' + name + '"]'); }
  function svg(name) { return ICON[name] ? '<svg viewBox="0 0 24 24"><path d="' + ICON[name] + '"/></svg>' : tab(name).querySelector('svg').outerHTML; }
  var bar = document.createElement('nav');
  bar.className = 'phone-bar'; bar.id = 'phoneBar';
  bar.innerHTML = [['home', 'Home'], ['rooms', 'Rooms'], ['lights', 'Lights'], ['cameras', 'Cameras'], ['menu', 'Menu']].map(function (x) {
    return '<button data-ph="' + x[0] + '">' + svg(x[0]) + '<span>' + x[1] + '</span></button>';
  }).join('');
  bar.addEventListener('click', function (e) {
    var b = e.target.closest('[data-ph]'); if (!b) return;
    var k = b.getAttribute('data-ph'), L = $('lights'), up = !L.classList.contains('hidden'); if (up) L.querySelector('[data-lights-close]').click(); if (k === 'lights' && up) return;
    if (k === 'lights') $('lightsGrip').click();
    else if (k === 'menu') $('menuBtn').click();
    else {
      if (k === 'rooms' && U.state.page !== 'rooms') U.state.room = null; // always the list of rooms
      tab(k).click();
    }
  });
  B.appendChild(bar);

  // The swipe-up handle for the apps is a button in the menu here: a swipe up from the bottom of a phone belongs to Android.
  var apps = document.createElement('button');
  apps.className = 'ph-only'; apps.textContent = 'Apps';
  apps.addEventListener('click', function (e) { e.stopPropagation(); document.querySelector('#menu [data-menu-close]').click(); document.querySelector('.drawer-grip').click(); });
  var after = document.querySelector('#menu [data-menu="schedules"]'); after.parentNode.insertBefore(apps, after);
  // "In the phone I didn't want email, shopping list, calendar or the mic button at the top" (30 December 2026): phone.css hides them; talking or typing to Nova is in the menu.
  var ask = document.createElement('button'); ask.className = 'ph-only'; ask.textContent = 'Ask Nova';
  ask.addEventListener('click', function (e) { e.stopPropagation(); document.querySelector('#menu [data-menu-close]').click(); $('chatBtn').click(); });
  after.parentNode.insertBefore(ask, after);

  function size() { // folding and unfolding changes it
    var on = window.innerWidth <= 900;
    if (on === B.classList.contains('phone')) return;
    B.classList.toggle('phone', on); U.queueRender();
  }
  size(); window.addEventListener('resize', size);

  var shown = '';
  function mark() {
    var p = U.state.page, key = p + '/' + (U.state.room || ''), lit = !$('lights').classList.contains('hidden');
    bar.querySelectorAll('[data-ph]').forEach(function (b) { b.classList.toggle('cur', b.getAttribute('data-ph') === (lit ? 'lights' : p)); });
    if (key !== shown) { shown = key; var el = $('pg-' + p); if (el && B.classList.contains('phone')) el.scrollTop = 0; } // a new page starts at its top
  }
  new MutationObserver(mark).observe($('pageTitle'), { childList: true, characterData: true, subtree: true }); mark();
  new MutationObserver(mark).observe($('lights'), { attributes: true, attributeFilter: ['class'] });

  // ---------- Back ----------
  // What Back closes, the thing on top first.
  function shows(e) { return e && !e.classList.contains('hidden') && e.getClientRects().length > 0; }
  function onTop() {
    var q = function (s) { return document.querySelector(s); }, x;
    if (shows($('doorbell'))) return $('doorbellClose');
    if (shows($('nv'))) return q('#nv .nv-set:not(.hidden) .nv-x') || q('#nv .nv-x');
    if (shows(q('.app-view'))) return q('.app-view [data-app-close]');
    if (shows(q('.drawer'))) return q('.drawer [data-drawer-close]');
    if (shows($('wPop')) || shows($('cPop'))) return { click: function () { B.dispatchEvent(new Event('pointerdown', { bubbles: true })); } };
    if (shows($('menu'))) return q('#menu [data-menu-close]');
    if (shows($('lights'))) return q('#lights [data-lights-close]');
    if (shows($('pinPad'))) return $('pinPad'); // it has no ✕: a tap beside its keys closes it
    x = [].filter.call(document.querySelectorAll('.sheet'), function (s) { return shows(s) && s.querySelector('.close'); }).pop();
    if (x) return x.querySelector('.close');
    if (shows($('camFull'))) return $('camFullClose');
    if (U.state.page === 'mail' && q('.mail-wrap.open [data-mail-back]')) return q('.mail-wrap.open [data-mail-back]');
    if (U.state.page === 'rooms' && U.state.room) return bar.querySelector('[data-ph="rooms"]');
    if (U.state.page !== 'home') return bar.querySelector('[data-ph="home"]');
    return null;
  }
  var step = !!(history.state && history.state.hub); // there is a step of ours for Back to take
  function ready() { if (!step && B.classList.contains('phone') && onTop()) { step = true; history.pushState({ hub: 1 }, ''); } }
  document.addEventListener('click', function () { setTimeout(ready, 60); }, true);
  window.addEventListener('popstate', function () {
    step = false;
    var t = onTop(); if (t) t.click();
    setTimeout(ready, 60);
  });

  // A window slides up from the bottom; pulling its top edge down puts it away.
  var pull = null;
  document.addEventListener('touchstart', function (e) {
    var card = B.classList.contains('phone') && e.touches.length === 1 && e.target.closest && e.target.closest('.sheet:not(.wx-full):not(#settings) > .sheet-card'), t = e.touches[0];
    pull = card && !e.target.closest('input, button') && t.clientY - card.getBoundingClientRect().top < 64 ? { y: t.clientY, card: card } : null;
  }, { passive: true });
  document.addEventListener('touchend', function (e) {
    if (pull && e.changedTouches[0].clientY - pull.y > 70) { var c = pull.card.querySelector('.close') || (pull.card.parentNode === $('pinPad') && $('pinPad')); if (c) c.click(); }
    pull = null;
  }, { passive: true });
})();
