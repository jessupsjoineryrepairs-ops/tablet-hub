// Settings → Nova: who is in the family and what she remembers (core/memory.js). Everything can be put right or taken away here.
(function () {
  'use strict';
  var U = window.HubUI, D = null, edit = null, asked = 0, WHO = ['Wife', 'Husband', 'Partner', 'Son', 'Daughter', 'Mum', 'Dad', 'Brother', 'Sister', 'Grandparent', 'Friend', 'Dog', 'Cat'];
  function draw() { if (U.state.setTab === 'assistant' && U.$('settings').className === 'sheet') U.renderSettings(); }
  function get(body) {
    asked = Date.now();
    return U.api(body ? 'POST' : 'GET', '/api/assistant/knows', body).then(function (r) { D = r; if (body || !U.settingsTyping()) draw(); return r; });
  }
  function form() {
    var p = edit || {}, who = p.me ? 'me' : p.who || '', known = !who || who === 'me' || WHO.some(function (w) { return w.toLowerCase() === who.toLowerCase(); });
    return '<div class="field-grid"><label>Name<input id="kName" maxlength="40" autocomplete="off" value="' + U.esc(p.name || '') + '"></label><label>Who is it?<select id="kWho"><option value="">Choose…</option><option value="me"' + (who === 'me' ? ' selected' : '') + '>Me</option>' +
      WHO.concat(known ? [] : [who]).map(function (w) { return '<option value="' + U.esc(w.toLowerCase()) + '"' + (w.toLowerCase() === who.toLowerCase() ? ' selected' : '') + '>' + U.esc(w) + '</option>'; }).join('') + '</select></label>' +
      '<label>Often misheard as <span class="muted">(optional)</span><input id="kAlso" maxlength="120" autocomplete="off" value="' + U.esc((p.also || []).join(', ')) + '"></label></div>' +
      '<div class="row"><button class="btn primary" data-k-save>' + (p.id ? 'Save' : 'Add') + '</button>' + (edit ? '<button class="btn" data-k-cancel>Cancel</button>' : '') + '</div>';
  }
  function html(name) {
    if (!D || Date.now() - asked > 15000) { asked = Date.now(); setTimeout(function () { get().catch(function () {}); }, 0); }
    if (!D) return '';
    var h = '<div class="knows"><h3>Your family</h3><div class="sub">So ' + name + ' always knows who is who.</div>' + D.people.map(function (p) {
      return '<div class="set-row"><div><b>' + U.esc(p.name) + '</b><small>' + U.esc(p.me ? 'Me' : p.who || 'Who is it?') + '</small></div><button class="btn" data-k-edit="' + U.esc(p.id) + '">Change</button><button class="btn danger" data-k-drop="' + U.esc(p.id) + '">Remove</button></div>';
    }).join('');
    if (D.guesses.length && !edit) h += '<div class="sub" style="margin-top:12px">Names on your phones and tablets. Tap one to add it:</div><div class="knows-guess">' + D.guesses.map(function (g) { return '<button data-k-guess="' + U.esc(g) + '">+ ' + U.esc(g) + '</button>'; }).join('') + '</div>';
    h += form() + '<h3>What ' + name + ' remembers</h3><div class="sub">Tell ' + name + ' anything: "Remember that…". What you talk about with her is kept too' + (D.since ? ', back to ' + U.esc(D.since) : '') + ', only on this tablet. Ask her "what did I say about…".</div>' +
      (D.facts.length ? D.facts.map(function (f) { return '<div class="set-row"><div>' + U.esc(f.fact) + (f.person ? '<small>' + U.esc(f.person) + '</small>' : '') + '</div><button class="btn danger" data-k-drop="' + U.esc(f.id) + '">Forget</button></div>'; }).join('') : '<div class="muted small">Nothing yet.</div>') +
      (D.since ? '<div class="row"><button class="btn" data-k-talk>Forget all conversations</button></div>' : '') + '</div>';
    return h;
  }
  U.$('setBody').addEventListener('click', function (e) {
    var b = e.target.closest('button'), v; if (!b) return;
    var no = function (er) { b.disabled = false; U.toast(er.message, true); }, focus = function () { var s = U.$('kWho'); if (s) s.scrollIntoView({ block: 'center' }); };
    if ((v = b.getAttribute('data-k-edit'))) { edit = D.people.filter(function (p) { return p.id === v; })[0]; draw(); focus(); }
    else if ((v = b.getAttribute('data-k-guess'))) { edit = { name: v }; draw(); focus(); }
    else if (b.hasAttribute('data-k-cancel')) { edit = null; draw(); }
    else if ((v = b.getAttribute('data-k-drop'))) { b.disabled = true; if (edit && edit.id === v) edit = null; get({ drop: v }).catch(no); }
    else if (b.hasAttribute('data-k-talk') && !b.sure) { b.sure = true; b.textContent = 'Tap again to forget them all'; b.className = 'btn danger'; }
    else if (b.hasAttribute('data-k-talk')) { b.disabled = true; get({ forgetTalk: true }).then(function () { U.toast('Forgotten.'); }).catch(no); }
    else if (b.hasAttribute('data-k-save')) {
      var who = U.$('kWho').value, name = U.$('kName').value.trim(); if (!name) return U.toast('Type a name first.', true);
      if (!who) return U.toast('Choose who it is.', true);
      var p = { name: name, who: who === 'me' ? '' : who, me: who === 'me', also: U.$('kAlso').value.split(',') }; if (edit && edit.id) p.id = edit.id;
      b.disabled = true; var was = edit; edit = null; get({ person: p }).then(function () { U.toast(name + ' saved.'); }).catch(function (er) { edit = was; no(er); });
    }
  });
  window.HubKnows = { html: html };
})();
