import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { piperBul, Seslendirici } from '../lib/ses.mjs';
import { sesParcala } from '../public/panel.js';

const gecici = ad => fs.mkdtempSync(path.join(os.tmpdir(), ad));

test('piperBul varsayılan kurulum yerini, modeli ve hızı bulur; eksikse null', () => {
  const yerel = gecici('piper-');
  const kok = path.join(yerel, 'yz-ofisi', 'piper');
  assert.equal(piperBul({ yerelKlasor: yerel, platform: 'win32' }), null, 'kurulu değil');
  fs.mkdirSync(path.join(kok, 'program', 'piper'), { recursive: true });
  fs.mkdirSync(path.join(kok, 'sesler'), { recursive: true });
  fs.writeFileSync(path.join(kok, 'program', 'piper', 'piper.exe'), '');
  assert.equal(piperBul({ yerelKlasor: yerel, platform: 'win32' }), null, 'ses modeli yok');
  fs.writeFileSync(path.join(kok, 'sesler', 'tr_TR-dfki-medium.onnx'), '');
  fs.writeFileSync(path.join(kok, 'sesler', 'tr_TR-dfki-medium.onnx.json'), '{}');
  const p = piperBul({ yerelKlasor: yerel, platform: 'win32', ayar: { ses: { hiz: 1.25 } } });
  assert.equal(p.exe, path.join(kok, 'program', 'piper', 'piper.exe'));
  assert.equal(p.model, path.join(kok, 'sesler', 'tr_TR-dfki-medium.onnx'));
  assert.equal(p.uzunluk, 0.8, 'hız 1.25 => length_scale 0.8');
  assert.equal(piperBul({ yerelKlasor: yerel, platform: 'win32', ayar: { ses: { hiz: 9 } } }).uzunluk, 1, 'saçma hız yok sayılır');
});

test('Seslendirici: Piper yoksa ya da metin boşsa anlaşılır hata', async () => {
  await assert.rejects(new Seslendirici(null).seslendir('merhaba'), /Piper kurulu değil/);
  await assert.rejects(new Seslendirici({ exe: 'x', model: 'y', uzunluk: 1 }).seslendir('  '), /boş/);
});

test('sesParcala cümle sınırından böler, çok uzun cümleyi de keser', () => {
  assert.deepEqual(sesParcala('Merhaba. Nasılsın? İyiyim!', 12), ['Merhaba.', 'Nasılsın?', 'İyiyim!']);
  assert.deepEqual(sesParcala('Bir. İki.', 220), ['Bir. İki.']);
  const uzun = 'kelime '.repeat(80).trim() + '.';
  const p = sesParcala(uzun, 100);
  assert.ok(p.length >= 5 && p.every(x => x.length <= 101), p.map(x => x.length).join(','));
  assert.equal(p.join(' ').replace(/\s+/g, ' '), uzun);
  assert.deepEqual(sesParcala(''), []);
});

import { GeminiSes, GEMINI_SESLERI, calisanSesi, sesDagit, geminiSesiniAyikla, wavYap, geminiAnahtari } from '../lib/ses.mjs';
import { temizOrtam } from '../lib/motor.mjs';

const sahteCevap = (veri, ek = {}) => ({ steps: [{ type: 'user_input' }, { type: 'model_output', content: [{ type: 'audio', data: veri.toString('base64'), ...ek }] }] });
const yanit = (durum, govde) => ({ ok: durum < 300, status: durum, json: async () => govde, text: async () => JSON.stringify(govde) });

test('ses dağıtımı: herkes bir Gemini sesi alır, elle seçilen korunur, aynı id hep aynı ses', () => {
  const kisiler = ['stratejist', 'arastirmaci', 'yazar', 'satisci', 'google-uzmani', 'tasarimci', 'mudur-a'].map(id => ({ id }));
  const h = sesDagit([...kisiler, { id: 'ozel', ses: 'Kore' }]);
  assert.equal(h.get('ozel'), 'Kore');
  assert.equal(new Set(h.values()).size, h.size, 'sesler birbirinden farklı');
  for (const s of h.values()) assert.ok(GEMINI_SESLERI.includes(s));
  assert.equal(calisanSesi({ id: 'yazar' }), calisanSesi({ id: 'yazar' }));
  assert.equal(calisanSesi({ id: 'x', ses: 'Uydurma' }), calisanSesi({ id: 'x' }), 'bilinmeyen ses yok sayılır');
});

test('Gemini isteği doğru biçimde gider; WAV döner, başlıksız PCM başlık alır', async () => {
  const istekler = [];
  const g = new GeminiSes({ anahtar: 'deneme-anahtari', fetchFn: async (url, o) => { istekler.push({ url, o }); return yanit(200, sahteCevap(Buffer.from([1, 0, 2, 0]))); } });
  const wav = await g.seslendir('Merhaba Patron', 'Kore');
  assert.equal(wav.subarray(0, 4).toString(), 'RIFF');
  assert.equal(wav.length, 44 + 4);
  const { url, o } = istekler[0];
  assert.match(url, /\/v1beta\/interactions$/);
  assert.equal(o.headers['x-goog-api-key'], 'deneme-anahtari');
  const govde = JSON.parse(o.body);
  assert.equal(govde.input[0].content[0].text, 'Merhaba Patron');
  assert.deepEqual(govde.generation_config.speech_config, [{ voice: 'Kore' }]);
  assert.deepEqual(govde.response_format, { type: 'audio' });
  const hazir = wavYap(Buffer.alloc(10));
  assert.equal(geminiSesiniAyikla(sahteCevap(hazir)).length, hazir.length, 'RIFF ise dokunulmaz');
});

test('Gemini: olmayan modelde sıradakini dener; kota dolunca dinlenir; anahtar hatasında durur', async () => {
  const denenen = [];
  const g = new GeminiSes({ anahtar: 'a', modeller: ['yok-model', 'iyi-model'], fetchFn: async (u, o) => {
    const m = JSON.parse(o.body).model; denenen.push(m);
    return m === 'yok-model' ? yanit(404, { error: 'not found' }) : yanit(200, sahteCevap(Buffer.alloc(2)));
  } });
  await g.seslendir('x', 'Kore');
  assert.deepEqual(denenen, ['yok-model', 'iyi-model']);
  await g.seslendir('y', 'Kore');
  assert.equal(denenen.at(-1), 'iyi-model', 'çalışan model öne alındı');
  assert.equal(denenen.length, 3);

  const k = new GeminiSes({ anahtar: 'a', fetchFn: async () => yanit(429, { error: 'quota' }) });
  await assert.rejects(k.seslendir('x', 'Kore'), /429/);
  assert.equal(k.var(), false, 'kota dolunca bir süre denemez');
  assert.match(k.sonHata, /kota/);
});

test('Seslendirici: çalışan Gemini sesiyle konuşur; Gemini olmazsa Piper\'a düşer; aynı cümle bellekten gelir', async () => {
  let cagri = 0;
  const gemini = new GeminiSes({ anahtar: 'a', fetchFn: async () => { cagri++; return yanit(200, sahteCevap(Buffer.alloc(4))); } });
  const s = new Seslendirici(null, { gemini, sesHaritasi: () => new Map([['yazar', 'Puck']]) });
  assert.equal(s.var(), true);
  await s.seslendir('Bitti', 'yazar');
  await s.seslendir('Bitti', 'yazar');
  assert.equal(cagri, 1, 'tekrar istek kota harcamaz');
  await assert.rejects(s.seslendir('CEO konuşuyor'), /Piper kurulu değil/, 'kim yoksa Piper gerekir');
  const kapali = new Seslendirici(null, { gemini: new GeminiSes({ anahtar: 'a', fetchFn: async () => yanit(403, {}) }), sesHaritasi: () => new Map([['yazar', 'Puck']]) });
  await assert.rejects(kapali.seslendir('x', 'yazar'), /anahtarı geçersiz|403/);
});

test('Gemini anahtarı sadece dosyadan okunur ve alt programlara (Antigravity vb.) geçmez', () => {
  const yerel = gecici('anahtar-');
  assert.equal(geminiAnahtari({ yerelKlasor: yerel }), null);
  fs.mkdirSync(path.join(yerel, 'yz-ofisi'));
  fs.writeFileSync(path.join(yerel, 'yz-ofisi', 'gemini-anahtar.txt'), '  gizli-anahtar \n');
  assert.equal(geminiAnahtari({ yerelKlasor: yerel }), 'gizli-anahtar');
  const o = temizOrtam({ PATH: 'x', GEMINI_API_KEY: '1', GOOGLE_API_KEY: '2' });
  assert.deepEqual(Object.keys(o), ['PATH']);
});
