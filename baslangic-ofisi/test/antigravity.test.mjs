import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ayarDenetle } from '../lib/ayar.mjs';
import { GorevKutusu } from '../lib/gorevler.mjs';
import { agyArgs, agySonucu, agyBul, agyResimleriniKopyala, AGY_AYAR, AGY_EN_COK_GIRDI } from '../lib/motor.mjs';

const burada = path.dirname(fileURLToPath(import.meta.url));
const SAHTE_AGY = path.join(burada, '..', 'test-sahte', 'sahte-agy.mjs');
const gecici = ad => fs.mkdtempSync(path.join(os.tmpdir(), ad));

async function ortamla(degisken, fn) {
  const eski = {};
  for (const [k, v] of Object.entries(degisken)) { eski[k] = process.env[k]; process.env[k] = v; }
  try { return await fn(); } finally {
    for (const k of Object.keys(degisken)) { if (eski[k] === undefined) delete process.env[k]; else process.env[k] = eski[k]; }
  }
}

function ofis({ agyYolu = SAHTE_AGY, agyEv } = {}) {
  const kok = gecici('ofis-agy-');
  const { ayar, hatalar } = ayarDenetle({ ofisAdi: 'Deneme Ofisi', patron: 'Ali', calisanlar: [{ ad: 'Reklamcı', rol: 'Google Ads Uzmanı', is: 'reklam metni yazar', motor: 'antigravity' }] });
  assert.deepEqual(hatalar, []);
  const kutu = new GorevKutusu({ kok, ayar, claudeYolu: null, agyYolu, agyEv, veriDosyasi: path.join(kok, 'veri', 'gorevler.json') });
  return { kok, kutu };
}
const bitir = (kutu, metin) => new Promise(ok => {
  const bak = g => { if (['bitti', 'hata', 'durduruldu'].includes(g.durum)) { kutu.off('gorev', bak); ok(structuredClone(g)); } };
  kutu.on('gorev', bak);
  kutu.olustur({ metin, hedef: 'reklamci' });
});

test('agyArgs plan modunda, yazma/komut/MCP kapalı çalıştırır ve girdiyi sınırlar', () => {
  const a = agyArgs('x'.repeat(AGY_EN_COK_GIRDI + 500), 60);
  assert.deepEqual(a.slice(0, 6), ['--output-format', 'json', '--mode', 'plan', '--print-timeout', '60s']);
  assert.equal(a[6], '--settings');
  const ayar = JSON.parse(a[7]);
  assert.equal(a[7], AGY_AYAR);
  for (const k of ['command', 'mcp', 'write_file', 'execute_url', 'download_url']) assert.ok(ayar.permissions.deny.includes(k), k);
  assert.equal(ayar.allowNonWorkspaceAccess, false);
  assert.ok(!a.includes('--dangerously-skip-permissions'));
  assert.equal(a.at(-1).length, AGY_EN_COK_GIRDI + 3, '-p= + kırpılmış girdi');
});

test('agySonucu json ve stream-json sonucunu okur', () => {
  assert.deepEqual(agySonucu('{"conversation_id":"abc12345","status":"SUCCESS","response":"Merhaba\\n","denied_actions":[{"action":"command","display_name":"Bash"}]}'),
    { tamam: true, metin: 'Merhaba', durum: 'SUCCESS', konusma: 'abc12345', engellenen: ['Bash'] });
  const akis = '{"event":"init"}\n{"event":"result","result":{"status":"SUCCESS","response":"x"}}';
  assert.equal(agySonucu(akis).metin, 'x');
  assert.equal(agySonucu('bozuk'), null);
});

test('agyBul önce ayar yolunu, sonra varsayılan kurulum yerini bulur', () => {
  const yerel = gecici('agy-yerel-');
  fs.mkdirSync(path.join(yerel, 'agy', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(yerel, 'agy', 'bin', 'agy.exe'), '');
  assert.equal(agyBul({ ayarYolu: SAHTE_AGY, path: '', platform: 'win32', yerelKlasor: yerel }), SAHTE_AGY);
  assert.equal(agyBul({ path: '', platform: 'win32', yerelKlasor: yerel }), path.join(yerel, 'agy', 'bin', 'agy.exe'));
  assert.equal(agyBul({ path: '', platform: 'win32', yerelKlasor: gecici('agy-bos-') }), null);
});

test('Antigravity çalışanının cevabı rapor olur; istemde iş tanımı ve yasaklar var, klasörü kendi klasörü', async () => {
  const { kok, kutu } = ofis();
  const g = await ortamla({ ARGS_YAZ: '1' }, () => bitir(kutu, 'Üç reklam başlığı yaz'));
  assert.equal(g.durum, 'bitti', g.hata);
  const a = g.adimlar[0];
  const gelen = JSON.parse(a.rapor);
  assert.equal(path.resolve(gelen.cwd), path.resolve(kok, 'calisanlar', 'reklamci'));
  assert.ok(gelen.args.includes('plan'));
  assert.match(gelen.istem, /Dosya oluşturma/);
  assert.match(gelen.istem, /Reklamcı: iş tanımı/);
  assert.match(gelen.istem, /yayınlama/);
  assert.match(gelen.istem, /Görev: Üç reklam başlığı yaz/);
  assert.ok(fs.existsSync(path.join(kok, a.raporDosyasi)), 'raporu ofis yazdı');
});

test('Antigravity hatası, eksik kurulum ve engellenen işlem anlaşılır yazılır', async () => {
  const h = await ortamla({ SAHTE_AGY_HATA: '1' }, () => bitir(ofis().kutu, 'x'));
  assert.equal(h.durum, 'hata');
  assert.match(h.hata, /Antigravity: ERROR/);

  const yok = await bitir(ofis({ agyYolu: null }).kutu, 'x');
  assert.equal(yok.durum, 'hata');
  assert.match(yok.hata, /Antigravity \(agy\) bulunamadı/);

  const e = await ortamla({ SAHTE_AGY_CEVAP: 'Başlıklar hazır', SAHTE_AGY_ENGEL: '1' }, () => bitir(ofis().kutu, 'x'));
  assert.equal(e.durum, 'bitti');
  assert.match(e.adimlar[0].rapor, /Başlıklar hazır[\s\S]*engellenen işlemler: Bash/);
});

test('Antigravity\'nin ürettiği görseller rapor klasörüne kopyalanır', async () => {
  const ev = gecici('agy-ev-');
  const konusma = 'abcd1234-5678-90ef';
  const beyin = path.join(ev, '.gemini', 'antigravity-cli', 'brain', konusma);
  fs.mkdirSync(path.join(beyin, 'alt'), { recursive: true });
  fs.writeFileSync(path.join(beyin, 'kapak.png'), 'png');
  fs.writeFileSync(path.join(beyin, 'alt', 'ikinci.webp'), 'webp');
  fs.writeFileSync(path.join(beyin, 'plan.md'), 'plan');
  const { kok, kutu } = ofis({ agyEv: ev });
  const g = await ortamla({ SAHTE_AGY_CEVAP: 'Görseli ürettim', SAHTE_AGY_KONUSMA: konusma }, () => bitir(kutu, 'Instagram kapağı üret'));
  assert.equal(g.durum, 'bitti', g.hata);
  const klasor = path.dirname(path.join(kok, g.adimlar[0].raporDosyasi));
  assert.ok(fs.existsSync(path.join(klasor, 'kapak.png')));
  assert.ok(fs.existsSync(path.join(klasor, 'ikinci.webp')));
  assert.ok(!fs.existsSync(path.join(klasor, 'plan.md')), 'sadece görseller');
  assert.match(g.adimlar[0].rapor, /Üretilen görseller.*kapak\.png/);
  assert.deepEqual(agyResimleriniKopyala('../kacis', klasor, { ev }), [], 'geçersiz konuşma adı yok sayılır');
});
