// Ofisin sunucusu: paneli (3D ofis) sunar, görevleri alır, canlı akışla panele haber verir.
// Kullanım: npm start  (ya da node sunucu.mjs)
import http from 'node:http';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GENEL_MUDUR, ayarDenetle } from './lib/ayar.mjs';
import { claudeBul, komutVar } from './lib/motor.mjs';
import { GorevKutusu } from './lib/gorevler.mjs';
import { CeoSohbeti } from './lib/ceo.mjs';
import { piperBul, Seslendirici, GeminiSes, geminiAnahtari, sesDagit } from './lib/ses.mjs';
import { Anahtarlar } from './lib/anahtarlar.mjs';
import { ayarDosyasi, idUret, ayarGuncelle, katEkle, katKaldir } from './lib/ayar.mjs';

const metinYap = v => (typeof v === 'string' ? v.trim() : '');

// "ses" ayarı denetlenmiş ayara girmez (isteğe bağlı, sadece sunucu okur); dosyadan ham okunur.
const hamAyar = kok => { try { return JSON.parse(fs.readFileSync(ayarDosyasi(kok), 'utf8')); } catch { return {}; } };
import { kur } from './kur.mjs';

const BURADA = path.dirname(fileURLToPath(import.meta.url));
const EN_COK_GOVDE = 64 * 1024;
const CANLI_TUT_MS = 25_000;
const JS = 'text/javascript; charset=utf-8';

// Sadece bu adresler dosya olarak verilir. Listede olmayan her şey 404: ayar, veri ve kod dışarı açılmaz.
export const STATIK = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/panel.js': ['panel.js', JS],
  '/ofis3d.js': ['ofis3d.js', JS],
  '/ofis3d.css': ['ofis3d.css', 'text/css; charset=utf-8'],
  '/ofis-mesai.js': ['ofis-mesai.js', JS],
  '/vendor/three.module.min.js': ['vendor/three.module.min.js', JS],
  '/vendor/OrbitControls.js': ['vendor/OrbitControls.js', JS],
};

const dosyaVar = d => { try { return !!d && fs.statSync(d).isFile(); } catch { return false; } };
const yerelMi = h => h === 'localhost' || h === '127.0.0.1' || h === '::1' || h.endsWith('.localhost');

function gonder(res, kod, govde, tur = 'application/json; charset=utf-8') {
  const veri = typeof govde === 'string' || Buffer.isBuffer(govde) ? govde : JSON.stringify(govde);
  res.writeHead(kod, { 'content-type': tur, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(veri);
}
const hata = (res, kod, metin) => gonder(res, kod, { hata: metin });

function adAyikla(hostBasligi) {
  const h = String(hostBasligi ?? '').trim().toLowerCase();
  if (h.startsWith('[')) return h.slice(1, h.indexOf(']'));
  return h.replace(/:\d+$/, '');
}

// Başka bir web sitesi tarayıcın üzerinden ofisine görev gönderemesin (CSRF ve DNS rebinding koruması).
function izinliMi(req, ayar) {
  const ad = adAyikla(req.headers.host);
  const adOk = net.isIP(ad) || yerelMi(ad) || ayar.izinliAdresler?.includes(ad) || (!yerelMi(ayar.host) && ad === String(ayar.host).toLowerCase());
  if (!adOk) return `Bu adres izinli değil: ${ad}. Gerekirse ofis.ayar.json içindeki "izinliAdresler" listesine ekle.`;
  if (req.headers.origin) {
    let kaynak = '';
    try { kaynak = new URL(req.headers.origin).host.toLowerCase(); } catch {}
    if (kaynak !== String(req.headers.host ?? '').toLowerCase()) return 'Başka bir siteden gelen istek kabul edilmez.';
  }
  return '';
}

function govdeOku(req) {
  return new Promise(ok => {
    let boyut = 0, buyuk = false;
    const parcalar = [];
    req.on('data', p => {
      boyut += p.length;
      if (boyut > EN_COK_GOVDE) buyuk = true;
      else parcalar.push(p);
    });
    req.on('end', () => ok(buyuk ? { buyuk } : { metin: Buffer.concat(parcalar).toString('utf8') }));
    req.on('error', () => ok({ buyuk: false, metin: '' }));
  });
}

// Onaylanan çalışan değişikliğini çalışan ofise uygular: aynı ayar nesnesi güncellenir (kutu ve sunucu onu paylaşır),
// yeni çalışanların klasörleri açılır ve panele "yenile" denir.
export function ayarYenileyici({ kok, ayar, kutu, yenilendi }) {
  return yeniHam => {
    const { ayar: yeni, hatalar } = ayarDenetle(yeniHam);
    if (hatalar.length) throw new Error(hatalar.join(' '));
    ayar.calisanlar = yeni.calisanlar;
    ayar.katlar = yeni.katlar;
    ayar.zeminKat = yeni.zeminKat;
    kur(kok);
    kutu.calisanlarDegisti();
    yenilendi?.();
  };
}

export function ofisSunucusu({ kok, ayar, kutu, ceo = null, ses = null, ayarYenile = null, anahtarlar = null, anahtarDegisti = null, publicKlasoru = path.join(BURADA, 'public') }) {
  const akislar = new Set();
  const yayinla = (olay, veri) => {
    const satir = `event: ${olay}\ndata: ${JSON.stringify(veri)}\n\n`;
    for (const res of akislar) res.write(satir);
  };
  kutu.on('gorev', g => yayinla('gorev', g));
  kutu.on('durum', (id, durum, aktivite) => yayinla('durum', { id, durum, aktivite }));
  kutu.on('log', l => yayinla('log', l));
  kutu.on('yenile', () => yayinla('yenile', {}));
  ceo?.on('degisti', d => yayinla('ceo', d));
  const calisanlarKlasoru = path.resolve(kok, 'calisanlar') + path.sep;

  const sunucu = http.createServer(async (req, res) => {
    try {
      const engel = izinliMi(req, ayar);
      if (engel) return hata(res, 403, engel);
      const yol = new URL(req.url, 'http://ofis').pathname;

      if (req.method === 'GET' && yol === '/api/durum') {
        return gonder(res, 200, {
          ofisAdi: ayar.ofisAdi, patron: ayar.patron, mesai: ayar.mesai,
          calisanlar: [{ ...GENEL_MUDUR, cinsiyet: ayar.genelMudurCinsiyet ?? '' }, ...(ayar.katlar ?? []).map(k => k.mudur), ...ayar.calisanlar],
          zeminKat: ayar.zeminKat, katlar: (ayar.katlar ?? []).map(({ id, ad, numara, mudur }) => ({ id, ad, numara, mudurId: mudur.id })),
          durumlar: kutu.durumlar(),
          gorevler: kutu.liste().slice(0, 50),
          loglar: kutu.loglar.slice(-30),
          claude: { bulundu: dosyaVar(kutu.claudeYolu) },
          codex: { bulundu: komutVar(ayar.codexYolu) },
          antigravity: { bulundu: !!kutu.agyYolu && komutVar(kutu.agyYolu) },
          ceo: !!ceo,
          ses: { piper: !!ses?.piper, gemini: !!ses?.geminiVar() },
        });
      }

      // Kütüphane: anahtar listesi (değerler asla gönderilmez).
      if (req.method === 'GET' && yol === '/api/anahtarlar') {
        if (!anahtarlar) return hata(res, 404, 'Kütüphane bu ofiste açık değil.');
        return gonder(res, 200, anahtarlar.liste());
      }

      if (req.method === 'GET' && yol === '/api/ceo') {
        if (!ceo) return hata(res, 404, 'CEO sohbeti bu ofiste açık değil.');
        return gonder(res, 200, ceo.durum());
      }

      if (req.method === 'GET' && yol === '/api/akis') {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-content-type-options': 'nosniff' });
        res.write('retry: 3000\n\n');
        akislar.add(res);
        const canli = setInterval(() => res.write(': canli\n\n'), CANLI_TUT_MS);
        req.on('close', () => { clearInterval(canli); akislar.delete(res); });
        return;
      }

      if (req.method === 'POST' && yol.startsWith('/api/')) {
        if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return hata(res, 415, 'İstek application/json olmalı.');
        const govde = await govdeOku(req);
        if (govde.buyuk) return hata(res, 413, `İstek en çok ${EN_COK_GOVDE / 1024} KB olabilir.`);
        let veri = {};
        if (govde.metin.trim()) { try { veri = JSON.parse(govde.metin); } catch { return hata(res, 400, 'İstek gövdesi geçerli JSON değil.'); } }

        if (yol === '/api/gorev') {
          try { return gonder(res, 201, kutu.olustur({ metin: veri?.metin, hedef: veri?.hedef, kat: veri?.kat })); } catch (e) { return hata(res, 400, e.message); }
        }
        // Kat ekle / kaldır: ayar yerel dosyaya yazılır, ofis yeniden çizilir. Süren görev varken yapılmaz.
        const katIs = yol.match(/^\/api\/kat\/(ekle|kaldir)$/);
        if (katIs) {
          if (!ayarYenile) return hata(res, 404, 'Bu ofiste kat değiştirilemiyor.');
          if (kutu.gorevler.some(g => ['sirada', 'planlaniyor', 'calisiyor'].includes(g.durum))) return hata(res, 409, 'Şu an süren görevler var. Kat değişikliğini görevler bitince yap.');
          try {
            const yeni = ayarGuncelle(kok, ham => (katIs[1] === 'ekle' ? katEkle : katKaldir)(ham, veri?.ad));
            ayarYenile(yeni);
            return gonder(res, 200, { tamam: true, katlar: ayar.katlar.map(k => k.ad) });
          } catch (e) { return hata(res, 400, e.message); }
        }
        const an = anahtarlar && yol.match(/^\/api\/anahtarlar\/(kaydet|sil)$/);
        if (an) {
          try {
            const id = an[1] === 'kaydet' ? anahtarlar.kaydet({ id: veri?.id, ad: veri?.ad, deger: veri?.deger }) : (anahtarlar.sil(String(veri?.id ?? '')), String(veri?.id ?? ''));
            anahtarDegisti?.(id);
            return gonder(res, 200, { tamam: true, liste: anahtarlar.liste() });
          } catch (e) { return hata(res, 400, e.message); }
        }
        if (yol === '/api/ses') {
          if (!ses?.var()) return hata(res, 404, 'Piper kurulu değil; tarayıcının sesi kullanılır.');
          try {
            const wav = await ses.seslendir(veri?.metin, typeof veri?.kim === 'string' ? veri.kim : '');
            res.writeHead(200, { 'content-type': 'audio/wav', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
            return res.end(wav);
          } catch (e) { return hata(res, 400, e.message); }
        }
        if (ceo && yol === '/api/ceo/mesaj') {
          try { return gonder(res, 202, ceo.mesajGonder(veri?.metin)); } catch (e) { return hata(res, ceo.bekliyor ? 409 : 400, e.message); }
        }
        if (ceo && yol === '/api/ceo/sifirla') {
          try { ceo.sifirla(); return gonder(res, 200, { tamam: true }); } catch (e) { return hata(res, 409, e.message); }
        }
        const o = ceo && yol.match(/^\/api\/ceo\/oneri\/(\d+)\/(onayla|reddet)$/);
        if (o) {
          try { return gonder(res, 200, ceo.oneriKarari(o[1], o[2] === 'onayla')); } catch (e) { return hata(res, 400, e.message); }
        }
        const d = yol.match(/^\/api\/gorev\/(\d+)\/durdur$/);
        if (d) {
          if (!kutu.bul(d[1])) return hata(res, 404, 'Görev bulunamadı.');
          return gonder(res, 200, { tamam: kutu.durdur(d[1]) });
        }
        return hata(res, 404, 'Bulunamadı.');
      }

      if (req.method === 'GET') {
        const g = yol.match(/^\/api\/gorev\/(\d+)$/);
        if (g) {
          const gorev = kutu.bul(g[1]);
          return gorev ? gonder(res, 200, gorev) : hata(res, 404, 'Görev bulunamadı.');
        }
        const r = yol.match(/^\/api\/gorev\/(\d+)\/rapor\/(\d+)$/);
        if (r) {
          const adim = kutu.bul(r[1])?.adimlar?.[Number(r[2])];
          const tam = adim?.raporDosyasi ? path.resolve(kok, adim.raporDosyasi) : '';
          if (!tam.startsWith(calisanlarKlasoru) || !dosyaVar(tam)) return hata(res, 404, 'Rapor bulunamadı.');
          return gonder(res, 200, fs.readFileSync(tam), 'text/plain; charset=utf-8');
        }
        const s = STATIK[yol];
        if (s && dosyaVar(path.join(publicKlasoru, s[0]))) {
          res.writeHead(200, { 'content-type': s[1], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
          return fs.createReadStream(path.join(publicKlasoru, s[0])).pipe(res);
        }
      }
      return hata(res, 404, 'Bulunamadı.');
    } catch (e) {
      if (!res.headersSent) hata(res, 500, `Sunucu hatası: ${e.message}`);
      else res.end();
    }
  });

  sunucu.on('close', () => { for (const res of akislar) res.end(); akislar.clear(); });
  return sunucu;
}

function baslat() {
  const kok = process.env.OFIS_KOK ? path.resolve(process.env.OFIS_KOK) : BURADA;
  let ayar, olusan;
  try { ({ ayar, olusan } = kur(kok)); } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  if (process.env.OFIS_PORT) ayar.port = Number(process.env.OFIS_PORT);
  if (olusan.length) console.log(`Yeni çalışan klasörleri açıldı: ${olusan.join(', ')}`);

  const claudeYolu = claudeBul({ ayarYolu: ayar.claudeYolu });
  if (!claudeYolu) console.warn('UYARI: Claude Code bulunamadı. Ofis açılıyor ama görevler çalışmaz. Claude Code\'u kur, terminalde `claude` yazıp giriş yap, sonra ofisi yeniden başlat.');

  const kutu = new GorevKutusu({ kok, ayar, claudeYolu, veriDosyasi: path.join(kok, 'veri', 'gorevler.json') });
  const ayarYenile = ayarYenileyici({ kok, ayar, kutu, yenilendi: () => kutu.emit('yenile') });
  const ceo = new CeoSohbeti({ kok, ayar, kutu, claudeYolu, ayarYenile });
  const ham = hamAyar(kok);
  const piper = piperBul({ ayar: ham });
  if (piper) console.log(`CEO sesi: Piper (${path.basename(piper.model, '.onnx')})`);
  const anahtar = geminiAnahtari({ ayar: ham });
  if (anahtar) console.log('Çalışan sesleri: Gemini');
  // Ham ayardaki "ses" alanı (çalışana elle ses seçimi) denetlenmiş ayarda yok; id'ye göre ham listeden alınır.
  const elleSes = new Map((ham.calisanlar ?? []).map(c => [idUret(metinYap(c?.id) || metinYap(c?.ad)), c?.ses]));
  const sesHaritasi = () => sesDagit([...(ayar.katlar ?? []).map(k => k.mudur), ...ayar.calisanlar].map(c => ({ id: c.id, ses: elleSes.get(c.id) })));
  const ses = new Seslendirici(piper, { gemini: anahtar ? new GeminiSes({ anahtar, ...(ham.ses?.geminiModel ? { modeller: [ham.ses.geminiModel] } : {}) }) : null, sesHaritasi });
  const anahtarlar = new Anahtarlar();
  // Gemini anahtarı kütüphaneden değişince çalışan sesleri yeniden başlatmadan güncellenir.
  const anahtarDegisti = id => {
    if (id !== 'gemini') return;
    const a = anahtarlar.oku('gemini');
    ses.gemini = a ? new GeminiSes({ anahtar: a, ...(ham.ses?.geminiModel ? { modeller: [ham.ses.geminiModel] } : {}) }) : null;
    console.log(a ? 'Çalışan sesleri: Gemini (anahtar güncellendi)' : 'Gemini anahtarı silindi; çalışanlar Piper sesiyle konuşur.');
  };
  const sunucu = ofisSunucusu({ kok, ayar, kutu, ceo, ses, ayarYenile, anahtarlar, anahtarDegisti });
  sunucu.on('error', e => {
    if (e.code === 'EADDRINUSE') console.error(`${ayar.port} portu dolu: ofis.ayar.json'da port'u değiştir ya da açık olan ofisi kapat.`);
    else console.error(`Sunucu açılamadı: ${e.message}`);
    process.exit(1);
  });
  sunucu.listen(ayar.port, ayar.host, () => {
    const ad = ayar.host === '0.0.0.0' || ayar.host === '::' ? '127.0.0.1' : ayar.host;
    console.log(`${ayar.ofisAdi} açıldı: http://${ad}:${ayar.port}`);
    console.log(`${ayar.calisanlar.length} çalışan + genel müdür hazır. Kapatmak için Ctrl+C.`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) baslat();
