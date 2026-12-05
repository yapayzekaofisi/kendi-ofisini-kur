import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Anahtarlar } from '../lib/anahtarlar.mjs';
import { ayarDenetle } from '../lib/ayar.mjs';
import { GorevKutusu } from '../lib/gorevler.mjs';
import { ofisSunucusu } from '../sunucu.mjs';

const gecici = ad => fs.mkdtempSync(path.join(os.tmpdir(), ad));

test('kütüphane: anahtar kaydedilir, liste değeri göstermez, silinir; Gemini ses dosyasına yazılır', () => {
  const klasor = gecici('kasa-');
  const k = new Anahtarlar({ klasor });
  assert.ok(k.liste().every(a => !a.kayitli));
  k.kaydet({ id: 'gemini', deger: 'deneme-gizli-anahtar-1234' });
  assert.equal(fs.readFileSync(path.join(klasor, 'gemini-anahtar.txt'), 'utf8'), 'deneme-gizli-anahtar-1234');
  const id = k.kaydet({ ad: 'Meta Business', deger: 'meta-token-abcdefgh' });
  assert.equal(id, 'meta-business');
  const liste = k.liste();
  assert.equal(JSON.stringify(liste).includes('gizli-anahtar'), false, 'değer listede yok');
  assert.deepEqual(liste.find(a => a.id === 'gemini'), { id: 'gemini', ad: 'Gemini (Google AI Studio)', aciklama: liste[0].aciklama, kullanilan: true, ozel: false, kayitli: true, son4: '1234' });
  assert.equal(liste.find(a => a.id === 'meta-business').ad, 'Meta Business');
  assert.equal(k.oku('meta-business'), 'meta-token-abcdefgh');
  assert.throws(() => k.kaydet({ id: 'openai', deger: 'kısa' }), /benzemiyor/);
  assert.throws(() => k.kaydet({ id: 'openai', deger: 'boşluklu anahtar 123' }), /benzemiyor/);
  k.sil('meta-business');
  k.sil('gemini');
  assert.ok(k.liste().every(a => !a.kayitli));
  assert.throws(() => k.sil('yok'), /bulunamadı/);
});

test('sunucu: anahtar uçları değeri hiç geri vermez, değişince haber verir, başka siteden istek reddedilir', async () => {
  const kok = gecici('ofis-kasa-');
  const { ayar } = ayarDenetle({ ofisAdi: 'Deneme', calisanlar: [{ ad: 'Yazar', is: 'yazar' }] });
  const kutu = new GorevKutusu({ kok, ayar, claudeYolu: null, veriDosyasi: path.join(kok, 'veri', 'g.json') });
  const degisen = [];
  const sunucu = ofisSunucusu({ kok, ayar, kutu, anahtarlar: new Anahtarlar({ klasor: gecici('kasa2-') }), anahtarDegisti: id => degisen.push(id), publicKlasoru: kok });
  await new Promise(ok => sunucu.listen(0, '127.0.0.1', ok));
  const u = `http://127.0.0.1:${sunucu.address().port}`;
  const post = (y, g, ek = {}) => fetch(u + y, { method: 'POST', headers: { 'content-type': 'application/json', ...ek }, body: JSON.stringify(g) });
  try {
    const r = await post('/api/anahtarlar/kaydet', { id: 'gemini', deger: 'deneme-cok-gizli-5678' });
    assert.equal(r.status, 200);
    assert.equal((await r.text()).includes('cok-gizli'), false);
    assert.deepEqual(degisen, ['gemini']);
    const liste = await (await fetch(u + '/api/anahtarlar')).json();
    assert.equal(liste.find(a => a.id === 'gemini').son4, '5678');
    assert.equal((await post('/api/anahtarlar/kaydet', { id: 'gemini', deger: 'x' })).status, 400);
    assert.equal((await post('/api/anahtarlar/kaydet', { id: 'openai', deger: 'sk-kotu-site-123' }, { origin: 'http://kotu.example' })).status, 403);
    assert.equal((await post('/api/anahtarlar/sil', { id: 'gemini' })).status, 200);
  } finally { sunucu.closeAllConnections?.(); sunucu.close(); }
});
