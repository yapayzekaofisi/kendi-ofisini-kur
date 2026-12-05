// CEO'nun sesi: Piper (ücretsiz, açık kaynak, bilgisayarında çalışır; metin hiçbir yere gönderilmez).
// Piper kurulu değilse ofis tarayıcının kendi sesini kullanır.
// Kurulum yeri (Windows): %LOCALAPPDATA%\yz-ofisi\piper\program\piper\piper.exe ve ...\piper\sesler\*.onnx
// Başka yerdeyse ofis ayarına "ses": { "piperYolu": "...", "model": "...onnx" } yazılır.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { temizOrtam } from './motor.mjs';

export const EN_COK_SES_METNI = 600; // tek istekte seslendirilen en uzun parça (panel cümle cümle ister)
const SURE_MS = 30_000;

const dosyaVar = d => { try { return !!d && fs.statSync(d).isFile(); } catch { return false; } };

export function piperBul({ ayar = {}, yerelKlasor = process.env.LOCALAPPDATA, platform = process.platform } = {}) {
  const s = ayar.ses ?? {};
  const kok = yerelKlasor ? path.join(yerelKlasor, 'yz-ofisi', 'piper') : '';
  const exe = [s.piperYolu, kok && path.join(kok, 'program', 'piper', platform === 'win32' ? 'piper.exe' : 'piper')].find(dosyaVar);
  if (!exe) return null;
  let model = dosyaVar(s.model) ? s.model : null;
  if (!model && kok) {
    try { model = fs.readdirSync(path.join(kok, 'sesler')).filter(d => d.endsWith('.onnx')).sort().map(d => path.join(kok, 'sesler', d)).find(dosyaVar) ?? null; } catch {}
  }
  if (!model || !dosyaVar(`${model}.json`)) return null;
  const hiz = Number(s.hiz);
  // Piper'da length_scale küçüldükçe konuşma hızlanır.
  return { exe, model, uzunluk: Number.isFinite(hiz) && hiz >= 0.5 && hiz <= 2 ? +(1 / hiz).toFixed(3) : 1 };
}

// Metni WAV olarak döndürür. Aynı anda tek seslendirme yapılır (sıra), bilgisayar yorulmasın.
// kim verilirse (bir çalışanın id'si) o çalışanın Gemini sesiyle; verilmezse ya da Gemini olmazsa Piper'la okur.
// sesHaritasi(): id -> Gemini ses adı. Aynı cümle tekrar istenirse bellekten verilir (kota harcanmaz).
export class Seslendirici {
  constructor(piper, { gemini = null, sesHaritasi = () => new Map() } = {}) {
    this.piper = piper;
    this.gemini = gemini;
    this.sesHaritasi = sesHaritasi;
    this._sira = Promise.resolve();
    this._onbellek = new Map();
  }
  var() { return !!this.piper || !!this.gemini?.var(); }
  geminiVar() { return !!this.gemini?.var(); }
  async seslendir(metin, kim = '') {
    const m = String(metin ?? '').replace(/\s+/g, ' ').trim().slice(0, EN_COK_SES_METNI);
    if (!m) throw new Error('Seslendirilecek metin boş.');
    const ses = kim ? this.sesHaritasi().get(kim) : null;
    const anahtar = `${ses ?? 'piper'}|${m}`;
    if (this._onbellek.has(anahtar)) return this._onbellek.get(anahtar);
    let wav = null;
    if (ses && this.gemini?.var()) {
      try { wav = await this.gemini.seslendir(m, ses); } catch (e) { this.gemini.sonHata ||= e.message; }
    }
    if (!wav) {
      if (!this.piper) throw new Error(this.gemini?.sonHata || 'Piper kurulu değil.');
      const is = this._sira.then(() => this._calistir(m));
      this._sira = is.catch(() => {});
      wav = await is;
    }
    this._onbellek.set(anahtar, wav);
    if (this._onbellek.size > 60) this._onbellek.delete(this._onbellek.keys().next().value);
    return wav;
  }
  _calistir(metin) {
    const { exe, model, uzunluk } = this.piper;
    const dosya = path.join(os.tmpdir(), `ofis-ses-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`);
    return new Promise((ok, red) => {
      const c = spawn(exe, ['--model', model, '--output_file', dosya, '--length_scale', String(uzunluk)], { env: temizOrtam(), windowsHide: true });
      let hata = '';
      const t = setTimeout(() => { c.kill(); }, SURE_MS);
      c.stderr.on('data', d => { hata = (hata + d).slice(-2000); });
      c.on('error', e => { clearTimeout(t); red(new Error(`Piper başlatılamadı: ${e.message}`)); });
      c.on('close', kod => {
        clearTimeout(t);
        try {
          if (kod !== 0 || !dosyaVar(dosya)) return red(new Error(`Piper seslendiremedi (kod ${kod}). ${hata.trim().split('\n').pop() ?? ''}`));
          ok(fs.readFileSync(dosya));
        } finally { fs.rmSync(dosya, { force: true }); }
      });
      c.stdin.on('error', () => {});
      c.stdin.end(Buffer.from(metin, 'utf8'));
    });
  }
}

// ---------- Çalışan sesleri: Gemini (Google) ----------
// Her çalışana Gemini'nin hazır seslerinden biri verilir; aynı çalışan hep aynı sesle konuşur.
// Anahtar depoda ve ortam değişkeninde DEĞİL, sadece bu bilgisayardaki bir dosyada durur:
//   %LOCALAPPDATA%\yz-ofisi\gemini-anahtar.txt   (ayarla değiştirmek için "ses": { "geminiAnahtarDosyasi": "..." })
// Kota dolarsa ya da hata olursa ofis o cümleyi Piper'la okur.
export const GEMINI_SESLERI = [
  'Kore', 'Puck', 'Charon', 'Aoede', 'Fenrir', 'Leda', 'Orus', 'Zephyr', 'Callirrhoe', 'Autonoe', 'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina',
  'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar', 'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat',
];
export const GEMINI_MODELLERI = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts', 'gemini-3.1-flash-tts-preview'];
const GEMINI_ADRES = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_STIL = 'Türkçe konuş. Doğal, sıcak ve profesyonel bir iş arkadaşı gibi, biraz canlı ve akıcı bir hızda.';

// Çalışana ses: ayarda "ses" yazıyorsa o, yoksa id'den hep aynı çıkan bir ses (farklı çalışanlar çoğunlukla farklı ses alır).
export function calisanSesi(c, kullanilan = []) {
  if (c?.ses && GEMINI_SESLERI.includes(c.ses)) return c.ses;
  let h = 0;
  for (const ch of String(c?.id ?? '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  for (let i = 0; i < GEMINI_SESLERI.length; i++) {
    const s = GEMINI_SESLERI[(h + i) % GEMINI_SESLERI.length];
    if (!kullanilan.includes(s)) return s;
  }
  return GEMINI_SESLERI[h % GEMINI_SESLERI.length];
}

// Ofisteki herkese ses dağıtır: önce ayarda sesi yazılı olanlar, sonra diğerleri boştaki seslerden.
export function sesDagit(kisiler) {
  const harita = new Map(), kullanilan = [];
  for (const c of kisiler) if (c.ses && GEMINI_SESLERI.includes(c.ses)) { harita.set(c.id, c.ses); kullanilan.push(c.ses); }
  for (const c of kisiler) if (!harita.has(c.id)) { const s = calisanSesi({ id: c.id }, kullanilan); harita.set(c.id, s); kullanilan.push(s); }
  return harita;
}

export function geminiAnahtari({ ayar = {}, yerelKlasor = process.env.LOCALAPPDATA } = {}) {
  const dosya = ayar.ses?.geminiAnahtarDosyasi || (yerelKlasor ? path.join(yerelKlasor, 'yz-ofisi', 'gemini-anahtar.txt') : '');
  try { return fs.readFileSync(dosya, 'utf8').trim() || null; } catch { return null; }
}

// Ham 16 bit PCM'e WAV başlığı ekler (Gemini bazen başlıksız ses verir).
export function wavYap(pcm, ornek = 24000) {
  const b = Buffer.alloc(44);
  b.write('RIFF', 0); b.writeUInt32LE(36 + pcm.length, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(ornek, 24);
  b.writeUInt32LE(ornek * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([b, pcm]);
}

export function geminiSesiniAyikla(cevap) {
  const sesler = (cevap?.steps ?? []).filter(s => s?.type === 'model_output').flatMap(s => s.content ?? []).filter(c => c?.type === 'audio' && c.data);
  const son = sesler.at(-1);
  if (!son) return null;
  const veri = Buffer.from(son.data, 'base64');
  return veri.subarray(0, 4).toString('latin1') === 'RIFF' ? veri : wavYap(veri, Number(son.sample_rate) || 24000);
}

export class GeminiSes {
  constructor({ anahtar, modeller = GEMINI_MODELLERI, fetchFn = globalThis.fetch } = {}) {
    this.anahtar = anahtar;
    this.modeller = [...modeller];
    this.fetch = fetchFn;
    this.dinlenme = 0; // kota dolunca bir süre denemeyi bırak
    this.sonHata = '';
  }
  var() { return !!this.anahtar && Date.now() >= this.dinlenme; }
  async seslendir(metin, ses) {
    if (!this.var()) throw new Error(this.sonHata || 'Gemini anahtarı yok.');
    let sonHata = null;
    for (const model of [...this.modeller]) {
      const r = await this.fetch(GEMINI_ADRES, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.anahtar },
        body: JSON.stringify({
          model,
          input: [{ type: 'user_input', content: [{ type: 'text', text: metin, annotations: [{ type: 'speech_metadata', style: GEMINI_STIL }] }] }],
          response_format: { type: 'audio' },
          generation_config: { speech_config: [{ voice: ses }] },
        }),
        signal: AbortSignal.timeout(SURE_MS),
      });
      if (r.ok) {
        const wav = geminiSesiniAyikla(await r.json());
        if (!wav) throw new Error('Gemini ses döndürmedi.');
        if (this.modeller[0] !== model) this.modeller = [model, ...this.modeller.filter(m => m !== model)]; // çalışanı öne al
        return wav;
      }
      const yazi = (await r.text().catch(() => '')).slice(0, 300);
      sonHata = new Error(`Gemini ${r.status}: ${yazi}`);
      if (r.status === 429) { this.dinlenme = Date.now() + 10 * 60_000; this.sonHata = 'Gemini ücretsiz kotası doldu; bir süre Piper konuşacak.'; break; }
      if (r.status === 401 || r.status === 403) { this.sonHata = 'Gemini anahtarı geçersiz ya da yetkisiz.'; this.dinlenme = Date.now() + 60 * 60_000; break; }
      // 404/400: bu model yok ya da bu hesapta açık değil; sıradakini dene.
    }
    throw sonHata ?? new Error('Gemini seslendiremedi.');
  }
}
