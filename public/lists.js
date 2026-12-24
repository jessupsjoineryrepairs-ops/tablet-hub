/* The Lists page: named lists the family adds to over days or weeks. Kept by the hub (core/lists.js), so every screen shows the same. */
(function () {
  var U = window.HubUI, $ = U.$, esc = U.esc, S = U.state, cur = null, undoT = 0, fresh = null;
  function lists() { return S.lists || []; }
  function open() { return lists().filter(function (l) { return l.id === cur; })[0]; }
  function left(l) { return l.items.filter(function (x) { return !x.done; }); }
  function send(body) {
    return U.api('POST', '/api/lists', body).then(function (r) { S.lists = r.lists; draw(); if (window.HubUI.homeLists) HubUI.homeLists(); return r; }, function (e) { U.toast(e.message, true); throw e; });
  }
  function quiet() {}
  function draw() {
    if (S.page !== 'lists') return;
    var box = $('listsBody'), inp = $('listInput'), typing = inp && document.activeElement === inp, typed = inp && inp.getAttribute('data-for') === (cur || '') ? inp.value : '';
    var l = open(), h;
    if (cur && !l) cur = null;
    if (l) {
      var todo = left(l), done = l.items.filter(function (x) { return x.done; });
      h = '<div class="page-head ls-head"><button class="btn" data-ls-back>‹ Lists</button><h2>' + esc(l.name) + '</h2><button class="btn" data-ls-name>Rename</button></div>' +
        '<div class="shop-add"><input id="listInput" data-for="' + esc(l.id) + '" maxlength="200" placeholder="Add something…" autocomplete="off" enterkeyhint="done"><button class="btn primary big" data-ls-add>Add</button></div>' +
        '<div class="card shop-list">' + (l.items.length ? todo.concat(done).map(function (x) {
          return '<div class="shop-item' + (x.done ? ' done' : '') + '"><button class="tick" data-ls-tick="' + esc(x.id) + '" aria-label="Tick ' + esc(x.text) + '"><i></i></button><div class="title">' + esc(x.text) + '</div><button class="x" data-ls-take="' + esc(x.id) + '" aria-label="Remove ' + esc(x.text) + '">×</button></div>';
        }).join('') : '<div class="empty" style="padding:40px">Nothing on it yet. Type above, or say "Hey ' + esc((S.voice && S.voice.name) || 'Nova') + ', add … to the ' + esc(l.name.toLowerCase()) + ' list".</div>') + '</div>' +
        '<div class="ls-foot">' + (done.length ? '<button class="btn" data-ls-clear>Clear ticked (' + done.length + ')</button>' : '<span></span>') + '<button class="btn danger" data-ls-del="' + esc(l.id) + '">Delete list</button></div>';
    } else {
      h = '<div class="page-head"><h2>Lists</h2></div>' +
        '<div class="shop-add"><input id="listInput" data-for="" maxlength="40" placeholder="Name a new list… (e.g. Camping)" autocomplete="off" enterkeyhint="done"><button class="btn primary big" data-ls-new>Create</button></div>' +
        (lists().length ? '<div class="ls-grid">' + lists().map(function (x) {
          var t = left(x);
          return '<div class="card ls-card"><button class="ls-open" data-ls-open="' + esc(x.id) + '"><b>' + esc(x.name) + '</b><small>' + (t.length ? t.length + ' to go' : x.items.length ? 'All done' : 'Empty') + '</small><span>' + esc(t.slice(0, 4).map(function (y) { return y.text; }).join(', ')) + '</span></button>' +
            '<button class="x" data-ls-del="' + esc(x.id) + '" aria-label="Delete ' + esc(x.name) + '">×</button></div>';
        }).join('') + '</div>' : '<div class="card empty" style="padding:40px">No lists yet. Name one above, or say "Hey ' + esc((S.voice && S.voice.name) || 'Nova') + ', create a list called camping".</div>');
    }
    if (fresh) h += '<div class="ls-undo"><span>Deleted ' + esc(fresh.name) + '</span><button class="btn" data-ls-undo>Undo</button></div>';
    if (!U.put(box, h)) return;
    var ni = $('listInput'); ni.value = typed; if (typing) ni.focus();
  }
  function add() {
    var i = $('listInput'), v = i.value.trim(), l = open(); if (!v) return i.focus();
    i.value = ''; i.focus();
    if (l) send({ op: 'add', list: l.id, items: v.split(/\s*,\s*/).filter(Boolean) }).catch(function () { var n = $('listInput'); if (n && !n.value) n.value = v; });
    else send({ op: 'create', name: v }).then(function (r) { cur = r.id; draw(); $('listInput').focus(); }, quiet);
  }
  $('listsBody').addEventListener('keydown', function (e) { if (e.target.id === 'listInput' && e.keyCode === 13) add(); });
  $('listsBody').addEventListener('click', function (e) {
    var b, l = open(), at = function (n) { b = e.target.closest('[' + n + ']'); return b && (b.getAttribute(n) || true); }, v;
    if (at('data-ls-add') || at('data-ls-new')) return add();
    if (at('data-ls-back')) { cur = null; return draw(); }
    if ((v = at('data-ls-open'))) { cur = v; return draw(); }
    if (at('data-ls-undo')) { var g = fresh; fresh = null; return send({ op: 'restore', list: g.id }).then(function () { cur = g.id; draw(); }, quiet); }
    if ((v = at('data-ls-del'))) {
      var gone = lists().filter(function (x) { return x.id === v; })[0]; if (!gone) return;
      return send({ op: 'delete', list: v }).then(function () {
        cur = null; fresh = gone; clearTimeout(undoT); undoT = setTimeout(function () { fresh = null; draw(); }, 10000); draw();
      }, quiet);
    }
    if (!l) return;
    if ((v = at('data-ls-tick'))) {
      var it = l.items.filter(function (x) { return x.id === v; })[0]; if (!it) return;
      it.done = !it.done; draw(); // straight away; the hub confirms a moment later
      return send({ op: 'tick', list: l.id, item: v, done: it.done }).catch(function () { it.done = !it.done; draw(); });
    }
    if ((v = at('data-ls-take'))) return send({ op: 'take', list: l.id, item: v }).catch(quiet);
    if (at('data-ls-clear')) return send({ op: 'clear', list: l.id }).catch(quiet);
    if (at('data-ls-name')) {
      var h = $('listsBody').querySelector('h2');
      h.outerHTML = '<input id="listName" maxlength="40" value="' + esc(l.name) + '" autocomplete="off" enterkeyhint="done">';
      b.outerHTML = '<button class="btn primary" data-ls-save>Save</button>';
      var n = $('listName'), save = function () { n.onblur = null; if (n.value.trim() && n.value.trim() !== l.name) send({ op: 'rename', list: l.id, name: n.value }).catch(draw); else draw(); };
      n.focus(); n.select(); n.onblur = function () { setTimeout(save, 150); }; n.onkeydown = function (ev) { if (ev.keyCode === 13) n.blur(); };
    }
  });
  U.addPage('lists', 'Lists', function () { if (!$('listName')) draw(); });
  // Opened by Nova ("show the camping list"), the home screen or a link; no id = all the lists.
  window.HubLists = { open: function (id) { cur = id || null; if (S.page === 'lists') draw(); else U.go('lists'); } };
})();
