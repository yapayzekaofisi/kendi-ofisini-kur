import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { idUret, ayarDenetle, ayarOku, GENEL_MUDUR } from '../lib/ayar.mjs';
import { kur } from '../kur.mjs';

const c = (ad, ek = {}) => ({ ad, rol: ad, is: `${ad} işi`, ...ek });
const ornek = (ek = {}) => ({ ofisAdi: 'Deneme Ofisi', patron: 'Ali', calisanlar: [c('Yazar')], ...ek });

test('idUret Türkçe harfleri sadeleştirir', () => {
  assert.equal(idUret('Ayşe Hanım'), 'ayse-hanim');
  assert.equal(idUret('  Çağrı Öğüt '), 'cagri-ogut');
  assert.equal(idUret('İçerik Üreticisi'), 'icerik-ureticisi');
  assert.equal(idUret('***'), 'calisan');
});

test("aynı id'ye düşen adlar benzersiz olur", () => {
  const { ayar, hatalar } = ayarDenetle(ornek({ calisanlar: [c('Ayşe'), c('Ayse'), c('AYŞE')] }));
  assert.deepEqual(hatalar, []);
  assert.deepEqual(ayar.calisanlar.map(x => x.id), ['ayse', 'ayse-2', 'ayse-3']);
});

test('varsayılanlar doldurulur', () => {
  const { ayar, hatalar } = ayarDenetle(ornek({ calisanlar: [{ ad: 'Araştırmacı', is: 'araştırır' }] }));
  assert.deepEqual(hatalar, []);
  assert.equal(ayar.port, 4800);
  assert.equal(ayar.host, '127.0.0.1');
  assert.equal(ayar.model, 'sonnet');
  assert.equal(ayar.mesai, null);
  assert.deepEqual(ayar.calisanlar[0], { id: 'arastirmaci', ad: 'Araştırmacı', rol: 'Araştırmacı', is: 'araştırır', web: false, motor: 'claude', ekip: '', kat: '', cinsiyet: '' });
  assert.equal(ayar.zeminKat, 'Genel');
  assert.deepEqual(ayar.katlar, []);
});

test('katlar: her işin katı ve müdürü olur, çalışan katına bağlanır, kat başına sınır uygulanır', () => {
  const { ayar, hatalar } = ayarDenetle(ornek({
    zeminKat: 'Genel İşler', katlar: ['Firma A', { ad: 'Firma B', mudur: 'Ayşe' }],
    calisanlar: [c('Stratejist'), c('Sosyalci', { kat: 'firma a' }), c('Satışçı', { kat: 'Genel İşler' }), c('Webci', { kat: 'Firma B' })],
  }));
  assert.deepEqual(hatalar, []);
  assert.deepEqual(ayar.katlar.map(k => [k.numara, k.ad, k.mudur.id, k.mudur.ad]), [[1, 'Firma A', 'mudur-firma-a', 'Firma A Müdürü'], [2, 'Firma B', 'mudur-firma-b', 'Ayşe']]);
  assert.deepEqual(ayar.calisanlar.map(x => x.kat), ['', 'Firma A', '', 'Firma B'], 'yazılış ayardaki gibi; zemin kat adı = ortak');
  assert.ok(ayarDenetle(ornek({ katlar: ['A'], calisanlar: [c('X', { kat: 'Yok' })] })).hatalar.some(h => /"Yok" diye bir kat yok/.test(h)));
  assert.ok(ayarDenetle(ornek({ katlar: ['A', 'a'], calisanlar: [c('X')] })).hatalar.some(h => /iki kez/.test(h)));
  const kalabalik = Array.from({ length: 16 }, (_, i) => c(`K${i}`, { kat: 'A' }));
  assert.ok(ayarDenetle(ornek({ katlar: ['A'], calisanlar: kalabalik })).hatalar.some(h => /"A" katında en çok 15/.test(h)));
  const dagitik = [...Array.from({ length: 15 }, (_, i) => c(`Z${i}`)), ...Array.from({ length: 15 }, (_, i) => c(`A${i}`, { kat: 'A' }))];
  assert.deepEqual(ayarDenetle(ornek({ katlar: ['A'], calisanlar: dagitik })).hatalar, [], '30 çalışan, iki kata bölünmüş');
});

test('kattakiler: iş katının çalışanları + ortaklar; genel işte herkes', async () => {
  const { kattakiler } = await import('../lib/ayar.mjs');
  const { ayar } = ayarDenetle(ornek({ katlar: ['A', 'B'], calisanlar: [c('Ortak'), c('Ali', { kat: 'A' }), c('Bora', { kat: 'B' })] }));
  assert.deepEqual(kattakiler(ayar, 'A').map(x => x.id), ['ortak', 'ali']);
  assert.deepEqual(kattakiler(ayar, '').map(x => x.id), ['ortak', 'ali', 'bora']);
});

test('ayarDosyasi önce yerel (depoya girmeyen) dosyayı seçer', async () => {
  const { ayarDosyasi, YEREL_AYAR } = await import('../lib/ayar.mjs');
  const k = fs.mkdtempSync(path.join(os.tmpdir(), 'ayar-yerel-'));
  assert.equal(ayarDosyasi(k), path.join(k, 'ofis.ayar.json'));
  fs.writeFileSync(path.join(k, YEREL_AYAR), '{}');
  assert.equal(ayarDosyasi(k), path.join(k, YEREL_AYAR));
});

test('eksik ve hatalı alanlar tek tek yazılır', () => {
  const { hatalar } = ayarDenetle({ ofisAdi: '', calisanlar: [{ ad: '', is: '' }], port: 80 });
  assert.ok(hatalar.some(h => /ofisAdi/.test(h)), hatalar.join('\n'));
  assert.ok(hatalar.some(h => /1\. çalışan.*ad/.test(h)), hatalar.join('\n'));
  assert.ok(hatalar.some(h => /1\. çalışan.*iş/.test(h)), hatalar.join('\n'));
  assert.ok(hatalar.some(h => /port/.test(h)), hatalar.join('\n'));
});

test('1-15 çalışan sınırı', () => {
  assert.ok(ayarDenetle(ornek({ calisanlar: [] })).hatalar.some(h => /en az 1/.test(h)));
  const on6 = Array.from({ length: 16 }, (_, i) => c(`Ajan ${i + 1}`));
  assert.ok(ayarDenetle(ornek({ calisanlar: on6 })).hatalar.some(h => /en çok 15/.test(h)));
  assert.deepEqual(ayarDenetle(ornek({ calisanlar: on6.slice(0, 15) })).hatalar, []);
});

test("genel-mudur id'si ayrılmıştır", () => {
  const { hatalar } = ayarDenetle(ornek({ calisanlar: [c('Genel Müdür')] }));
  assert.ok(hatalar.some(h => /genel-mudur/.test(h)), hatalar.join('\n'));
  assert.equal(GENEL_MUDUR.id, 'genel-mudur');
});

test('codex motoru: codexYolu yazılmazsa PATH\'teki "codex" kullanılır', () => {
  const v = ayarDenetle(ornek({ calisanlar: [c('Kodcu', { motor: 'codex' })] }));
  assert.deepEqual(v.hatalar, []);
  assert.equal(v.ayar.codexYolu, 'codex');
  assert.equal(ayarDenetle(ornek({ codexYolu: '/bin/codex', calisanlar: [c('Kodcu', { motor: 'codex' })] })).ayar.codexYolu, '/bin/codex');
  assert.ok(ayarDenetle(ornek({ calisanlar: [c('X', { motor: 'gpt' })] })).hatalar.some(h => /motor/.test(h)));
});

test('mesai biçimi HH:MM ya da null', () => {
  assert.ok(ayarDenetle(ornek({ mesai: { baslangic: '9', bitis: '18:00' } })).hatalar.some(h => /mesai/.test(h)));
  assert.deepEqual(ayarDenetle(ornek({ mesai: { baslangic: '09:00', bitis: '18:00' } })).ayar.mesai, { baslangic: '09:00', bitis: '18:00' });
});

test('ayarOku hataları listeleyen bir Error atar', () => {
  const k = fs.mkdtempSync(path.join(os.tmpdir(), 'ofis-ayar-'));
  const d = path.join(k, 'ofis.ayar.json');
  fs.writeFileSync(d, JSON.stringify({ ofisAdi: '', calisanlar: [] }));
  assert.throws(() => ayarOku(d), /ofisAdi[\s\S]*en az 1/);
  fs.writeFileSync(d, '{ bozuk');
  assert.throws(() => ayarOku(d), /JSON/);
});

test('kur klasörleri ve CLAUDE.md üretir, var olanı ezmez', () => {
  const k = fs.mkdtempSync(path.join(os.tmpdir(), 'ofis-kur-'));
  fs.writeFileSync(path.join(k, 'ofis.ayar.json'), JSON.stringify(ornek({ calisanlar: [c('Yazar', { rol: 'Metin Yazarı', is: 'Kısa tanıtım metinleri yazar' })] })));
  const ilk = kur(k);
  const md = path.join(k, 'calisanlar', 'yazar', 'CLAUDE.md');
  assert.ok(fs.existsSync(md));
  const metin = fs.readFileSync(md, 'utf8');
  for (const p of ['Yazar', 'Metin Yazarı', 'Kısa tanıtım metinleri yazar', 'YASAK']) assert.ok(metin.includes(p), p);
  assert.deepEqual(ilk.olusan, ['yazar']);
  assert.ok(fs.existsSync(path.join(k, 'veri')));
  fs.writeFileSync(md, metin + '\nELLE EKLENDİ\n');
  const ikinci = kur(k);
  assert.deepEqual(ikinci.korunan, ['yazar']);
  assert.ok(fs.readFileSync(md, 'utf8').includes('ELLE EKLENDİ'));
});

test('izinliAdresler küçük harfe çevrilir, boş ya da metin olmayanlar atılır', () => {
  assert.deepEqual(ayarDenetle(ornek()).ayar.izinliAdresler, []);
  assert.deepEqual(ayarDenetle(ornek({ izinliAdresler: [' Ofis.Local ', 5, ''] })).ayar.izinliAdresler, ['ofis.local']);
});

test('kat ekle / kaldır: kaldırılan katın çalışanları silinmez, zemin kata iner', async () => {
  const { katEkle, katKaldir, ayarGuncelle, ayarDosyasi } = await import('../lib/ayar.mjs');
  const ham = ornek({ katlar: ['A'], calisanlar: [c('Ali', { kat: 'A' }), c('Ortak')] });
  const eklendi = katEkle(ham, 'B');
  assert.deepEqual(eklendi.katlar, ['A', 'B']);
  assert.throws(() => katEkle(eklendi, 'a'), /zaten var/);
  assert.throws(() => katEkle(eklendi, 'Genel'), /zaten var/, 'zemin katla aynı ad olmaz');
  const kalkti = katKaldir(eklendi, 'A');
  assert.deepEqual(kalkti.katlar, ['B']);
  assert.deepEqual(kalkti.calisanlar.map(x => [x.ad, x.kat ?? '']), [['Ali', ''], ['Ortak', '']]);
  assert.throws(() => katKaldir(kalkti, 'Yok'), /diye bir kat yok/);
  const k = fs.mkdtempSync(path.join(os.tmpdir(), 'kat-'));
  fs.writeFileSync(path.join(k, 'ofis.ayar.json'), JSON.stringify(ham));
  ayarGuncelle(k, h => katEkle(h, 'Yeni İş'));
  assert.ok(ayarDosyasi(k).endsWith('ofis.ayar.yerel.json'));
  assert.deepEqual(JSON.parse(fs.readFileSync(ayarDosyasi(k), 'utf8')).katlar, ['A', 'Yeni İş']);
  assert.throws(() => ayarGuncelle(k, h => ({ ...h, calisanlar: [] })), /en az 1/, 'hatalı ayar yazılmaz');
  assert.deepEqual(JSON.parse(fs.readFileSync(ayarDosyasi(k), 'utf8')).katlar, ['A', 'Yeni İş']);
});
