'use strict';
const test = require('node:test'), assert = require('node:assert');
process.env.HUB_DATA_DIR = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'hub-cast-'));
const { Registry } = require('../core/registry');

test('a Google display found twice is one tile; groups and other speakers stay', () => {
  const r = new Registry({ chromecast: { name: 'chromecast' } });
  const add = (id, name, ip, port, md, room) => { const d = r.upsert({ id, adapter: 'chromecast', kind: 'speaker', ip, port, name, info: { model: md } }); d.room = room; return d; };
  const a = add('cast-aaaaaaaaaaaaaaaa', 'Front Lounge Hub', '10.0.0.5', 8009, 'Google Nest Hub', 'Front lounge'), b = add('cast-bbb', 'Front lounge hub', '10.0.0.5', 8009, 'Google Nest Hub', 'Front lounge');
  const mini = add('cast-ccc', 'Front lounge speaker', '10.0.0.6', 8009, 'Google Home Mini', 'Front lounge'), group = add('cast-ddd', 'Downstairs', '10.0.0.5', 32100, 'Google Cast Group', 'Front lounge');
  const shown = () => [a, b, mini, group].filter((d) => !r.publicView(d).hidden).map((d) => d.id);
  assert.deepStrictEqual(shown(), [a.id, mini.id, group.id]);
  a.online = false; // the old copy no longer answers, and the new one moved
  b.ip = '10.0.0.9';
  assert.deepStrictEqual(shown(), [b.id, mini.id, group.id]);
  a.hidden = true; assert.strictEqual(r.castTwin(b), null);
});
