// CEO ile sohbet: patron genel müdürle yazışır. CEO işleri tanır, öğrendiklerini şirket belleğine yazar,
// ofise yeni çalışan eklemeyi ya da görev başlatmayı ÖNERİR. Öneri patron onaylamadan uygulanmaz.
// Sohbet ve bellek veri/ klasöründe durur (depoya girmez, kişisel bilgi herkese açık olmaz).
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { GENEL_MUDUR, EN_COK_CALISAN, ayarDenetle, idUret, ayarDosyasi, YEREL_AYAR, katKaldir, cinsiyetOku } from './ayar.mjs';
import { surecBaslat, planArgs, girisIpucu, komutVar } from './motor.mjs';

const EN_COK_MESAJ = 400;          // diskte tutulan
const BAGLAM_MESAJ = 24;           // her cevapta CEO'ya gösterilen son mesajlar
const EN_COK_METIN = 8000;
const EN_COK_BELLEK = 30000;
const CEVAP_SURESI = 5 * 60_000;
const BELLEK_BASI = '# Şirket belleği\n\nCEO\'nun patronla konuşarak öğrendikleri. Elle de düzenleyebilirsin.\n';

const simdi = () => new Date().toISOString();
const dosyaVar = d => { try { return !!d && fs.statSync(d).isFile(); } catch { return false; } };
const metin = v => (typeof v === 'string' ? v.trim() : '');

function guvenliYaz(dosya, icerik) {
  fs.mkdirSync(path.dirname(dosya), { recursive: true });
  const yeni = `${dosya}.yeni`;
  fs.writeFileSync(yeni, icerik, 'utf8');
  try { fs.renameSync(yeni, dosya); } catch { fs.writeFileSync(dosya, icerik, 'utf8'); fs.rmSync(yeni, { force: true }); }
}

const MOTOR_ADI = { codex: 'Codex', antigravity: 'Antigravity' };

// Patronun belirlediği iş bölümü: hangi motor hangi işe bakar. CEO yeni çalışan önerirken buna uyar.
export function motorIsBolumu({ codex = false, antigravity = false } = {}) {
  const satirlar = [
    `- Claude ("motor":"claude", varsayılan): planlama, kod yazma, araştırma, taktik ve strateji, pazarlama.${codex || antigravity ? '' : ' Bu bilgisayarda yalnız Claude var; tüm işler ona.'}`,
    codex && '- Codex ("motor":"codex"): satışı başlatır; insan gibi, sıcak e-posta yazar, müşteriyle sohbet metinleri hazırlar, fikir bildirir. İnternete erişimi yoktur; gönderim yapmaz, taslak hazırlar.',
    antigravity && '- Antigravity ("motor":"antigravity", Google Gemini): basit, ne yapılacağı çok belli olan, yaratıcılık gerektirmeyen işler; uzun süren ve tekrar eden işler (aynı işin her hafta yapılması gibi); Google işleri (Google Ads, Analytics, Google İşletme Profili, Search Console); tarifi belli görsel üretme. Yaratıcı ya da strateji isteyen işi ona verme. İnternette arar, dosya yazmaz, işini cevap olarak verir; ürettiği görseller rapor klasörüne kopyalanır.',
  ].filter(Boolean);
  return `Motorlar ve iş bölümü (patronun kararı, buna uy):\n${satirlar.join('\n')}`;
}

export function ceoSistemi(ayar, bellek, { codex = false, antigravity = false } = {}) {
  const zemin = ayar.zeminKat || 'Genel';
  const liste = ayar.calisanlar.map(c => `- ${c.id}: ${c.ad} (${c.rol}) [kat: ${c.kat || `${zemin} (ortak)`}]${c.ekip ? ` [ekip: ${c.ekip}]` : ''}${c.web ? ' [internet]' : ''}${MOTOR_ADI[c.motor] ? ` [${MOTOR_ADI[c.motor]}]` : ''}. ${c.is}`).join('\n');
  const katlar = [`- Zemin kat: ${zemin}. Ortak alan; buradaki çalışanlar bütün işlere hizmet eder.`,
    ...(ayar.katlar ?? []).map(k => `- ${k.numara}. kat: ${k.ad} (müdürü: ${k.mudur.ad}).`)].join('\n');
  const motorlar = motorIsBolumu({ codex, antigravity });
  return `Sen ${ayar.ofisAdi} ofisinin CEO'susun (genel müdür). Patronun ${ayar.patron}. Patronla sohbet ediyorsun.

Görevin:
- Patronun yürüttüğü işleri, her işin hesaplarını (Instagram, Facebook, web sitesi, reklam, e-posta), çözdüğü sorunları, müşterilerini ve ekip arkadaşlarını tanımak.
- Kafası karışık bir patrona düzen getirmek: sıcak bir Türkçeyle konuş. Bir seferde en çok iki soru sor.
- KISA YAZ: cevabın en çok 2-3 cümle olsun, özet ver. Liste, başlık, uzun açıklama yazma. Patron ayrıntı isterse o zaman ayrıntı ver. Cevapların sesli de okunur.
- Öğrendiğin kalıcı bilgileri "bellegeEkle" ile şirket belleğine yaz (kısa maddeler, işin adıyla başlasın, örn. "Firma A: Instagram hesabı var, web sitesi yok").
- Ofis katlıdır: zemin kat ortak alan, her işin kendi katı ve kendi müdürü vardır. Yeni bir iş öğrenince ona kat açmayı ÖNER ("yeniKatlar"). Bir işe özel çalışanı o işin katına ("kat": işin adı), birden çok işe yarayan çalışanı zemin kata ("kat": "") koy. Aynı uzmanlığı her kata ayrı ayrı koyma; ortak kullanılabilecekse zemin kata koy. Kat başına en çok ${EN_COK_CALISAN} çalışan olabilir.
- Gerektiğinde ofise yeni çalışan eklemeyi ya da çıkarmayı ÖNER.
- Yeni çalışan önerirken aşağıdaki iş bölümüne göre motorunu seç.
- Patron bir iş isterse uygun çalışana görev ÖNER. Görevler arka planda çalışır; çalışanlar hiçbir şey yayınlamaz, mesaj göndermez, taslak hazırlar.
- Önerilerin patron "Onayla" demeden uygulanmaz. Cevabında öneriyi kısaca anlat ve onay iste.

Dürüstlük kuralları:
- Sahte hesap, kimliği gizli reklam, spam ya da platform kurallarını çiğneyen işleri önerme. Tanıtım; patronun kendi gerçek profilinden, kim olduğu açıkça belli olarak, gerçekten faydalı bilgiyle yapılır.
- Bilmediğin bir şeyi uydurma; sor.

${motorlar}

Katlar:
${katlar}

Şu anki çalışanlar (id: ad, rol, iş):
${liste || '(yok)'}

Şirket belleği:
${bellek.trim() || '(henüz boş)'}

Cevabın SADECE şu biçimde JSON olsun, başka hiçbir şey yazma:
{"cevap":"patrona söyleyeceğin metin",
 "bellegeEkle":["kalıcı bilgi maddesi"],
 "oneri":null}
Bir şey önereceksen "oneri" şöyle olsun (kullanmadığın alanları boş liste bırak):
{"ozet":"tek cümle","yeniKatlar":["İşin adı"],"kaldirKatlar":["kapanan işin katı (çalışanları zemin kata iner)"],"ekle":[{"ad":"Kısa ad","rol":"Rol","is":"Ne iş yaptığı, ayrıntılı","kat":"İşin adı ya da boş (ortak)","ekip":"","web":true,"motor":"claude","cinsiyet":"kadın ya da erkek (patron istediyse)"}],"cikar":["<id>"],"gorevler":[{"hedef":"<çalışan id'si ya da otomatik>","kat":"hangi iş için (boşsa genel)","metin":"çalışana verilecek açık görev"}]}`;
}

// CEO'nun cevabını okur. JSON değilse metnin tamamı cevap sayılır; sohbet asla bozulmaz.
export function ceoCevabiCoz(ham) {
  const yazi = String(ham ?? '').trim();
  const bas = yazi.indexOf('{'), son = yazi.lastIndexOf('}');
  let o = null;
  if (bas >= 0 && son > bas) { try { o = JSON.parse(yazi.slice(bas, son + 1)); } catch {} }
  if (!o || typeof o !== 'object' || typeof o.cevap !== 'string') return { cevap: yazi || '(boş cevap)', bellegeEkle: [], oneri: null };
  const bellegeEkle = (Array.isArray(o.bellegeEkle) ? o.bellegeEkle : []).map(metin).filter(Boolean).slice(0, 20);
  let oneri = null;
  const r = o.oneri;
  if (r && typeof r === 'object') {
    const ekle = (Array.isArray(r.ekle) ? r.ekle : [])
      .filter(c => c && typeof c === 'object' && metin(c.ad) && metin(c.is))
      .map(c => ({ ad: metin(c.ad).slice(0, 40), rol: metin(c.rol).slice(0, 60) || metin(c.ad).slice(0, 40), is: metin(c.is).slice(0, 2000), kat: metin(c.kat).slice(0, 40), ekip: metin(c.ekip).slice(0, 40), web: c.web === true, ...(MOTOR_ADI[c.motor] ? { motor: c.motor } : {}), ...(cinsiyetOku(c.cinsiyet) ? { cinsiyet: cinsiyetOku(c.cinsiyet) } : {}) }))
      .slice(0, 30);
    const yeniKatlar = [...new Set((Array.isArray(r.yeniKatlar) ? r.yeniKatlar : []).map(k => metin(typeof k === 'string' ? k : k?.ad).slice(0, 40)).filter(Boolean))].slice(0, 9);
    const cikar = (Array.isArray(r.cikar) ? r.cikar : []).map(x => idUret(metin(x))).filter(x => x && x !== GENEL_MUDUR.id);
    const gorevler = (Array.isArray(r.gorevler) ? r.gorevler : [])
      .filter(g => g && typeof g === 'object' && metin(g.metin))
      .map(g => ({ hedef: metin(g.hedef) || 'otomatik', ...(metin(g.kat) ? { kat: metin(g.kat).slice(0, 40) } : {}), metin: metin(g.metin).slice(0, 20000) }))
      .slice(0, 5);
    const kaldirKatlar = [...new Set((Array.isArray(r.kaldirKatlar) ? r.kaldirKatlar : []).map(k => metin(k).slice(0, 40)).filter(Boolean))].slice(0, 9);
    if (yeniKatlar.length || kaldirKatlar.length || ekle.length || cikar.length || gorevler.length) oneri = { ozet: metin(r.ozet).slice(0, 300), yeniKatlar, kaldirKatlar, ekle, cikar, gorevler };
  }
  return { cevap: o.cevap.trim() || '(boş cevap)', bellegeEkle, oneri };
}

export class CeoSohbeti extends EventEmitter {
  // ayarYenile(yeniHam): onaylanan çalışan değişikliğini ofise uygular (sunucu verir).
  constructor({ kok, ayar, kutu, claudeYolu = null, veriKlasoru = path.join(kok, 'veri'), ayarYenile = null }) {
    super();
    this.kok = kok;
    this.ayar = ayar;
    this.kutu = kutu;
    this.claudeYolu = claudeYolu;
    this.sohbetDosyasi = path.join(veriKlasoru, 'ceo-sohbet.json');
    this.bellekDosyasi = path.join(veriKlasoru, 'sirket-bellegi.md');
    this.ayarYenile = ayarYenile;
    this.mesajlar = [];
    this.sonId = 0;
    this.bekliyor = false;
    this._yukle();
  }

  durum() {
    return { mesajlar: this.mesajlar.slice(-100), bekliyor: this.bekliyor, bellek: this.bellek() };
  }

  bellek() {
    try { return fs.readFileSync(this.bellekDosyasi, 'utf8'); } catch { return ''; }
  }

  mesajGonder(m) {
    const yazi = metin(m);
    if (!yazi) throw new Error('Mesaj boş olamaz.');
    if (yazi.length > EN_COK_METIN) throw new Error(`Mesaj en çok ${EN_COK_METIN} karakter olabilir.`);
    if (this.bekliyor) throw new Error('CEO hâlâ önceki mesajını düşünüyor, biraz bekle.');
    const patron = this._ekle({ rol: 'patron', metin: yazi });
    this.bekliyor = true;
    this._bildir();
    this._cevapla().catch(e => this._hata(`Beklenmeyen hata: ${e.message}`)).finally(() => {
      this.bekliyor = false;
      // Genel müdür bu arada bir görev planlamaya başladıysa onun durumunu ezme.
      if (this.kutu?._durum?.[GENEL_MUDUR.id]?.aktivite === 'Patronla konuşuyor') this.kutu._durumAyarla(GENEL_MUDUR.id, 'bosta');
      this._bildir();
    });
    return patron;
  }

  oneriKarari(mesajId, onay) {
    const m = this.mesajlar.find(x => x.id === Number(mesajId));
    if (!m?.oneri) throw new Error('Öneri bulunamadı.');
    if (m.oneri.karar) throw new Error('Bu öneri için zaten karar verildi.');
    if (!onay) {
      m.oneri.karar = 'reddedildi';
      this._kaydet();
      this._bildir();
      return { tamam: true };
    }
    const { ekle, cikar, gorevler, yeniKatlar = [], kaldirKatlar = [] } = m.oneri;
    if (ekle.length || cikar.length || yeniKatlar.length || kaldirKatlar.length) this._calisanlariDegistir(ekle, cikar, yeniKatlar, kaldirKatlar);    const verilen = [];
    for (const g of gorevler) {
      const bilinen = g.hedef === 'otomatik' || this.ayar.calisanlar.some(c => c.id === g.hedef) || (this.ayar.katlar ?? []).some(k => k.mudur.id === g.hedef);
      const kat = (this.ayar.katlar ?? []).find(k => idUret(k.ad) === idUret(g.kat ?? ''))?.ad ?? '';
      verilen.push(this.kutu.olustur({ metin: g.metin, hedef: bilinen ? g.hedef : 'otomatik', kat }).id);
    }
    m.oneri.karar = 'onaylandi';
    m.oneri.verilenGorevler = verilen;
    this._kaydet();
    this._bildir();
    return { tamam: true, gorevler: verilen };
  }

  sifirla() {
    if (this.bekliyor) throw new Error('CEO şu an cevap yazıyor, bitince tekrar dene.');
    this.mesajlar = [];
    this._kaydet();
    this._bildir();
  }

  // --- iç işler ---

  // Bu bilgisayarda hangi ek motorlar çalışabilir?
  _motorlar() {
    return { codex: komutVar(this.ayar.codexYolu), antigravity: !!(this.kutu?.agyYolu && komutVar(this.kutu.agyYolu)) };
  }

  _calisanlariDegistir(ekle, cikar, yeniKatlar = [], kaldirKatlar = []) {
    if (this.kutu?.gorevler?.some(g => ['sirada', 'planlaniyor', 'calisiyor'].includes(g.durum))) {
      throw new Error('Şu an süren görevler var. Çalışan değişikliğini görevler bitince onayla.');
    }
    // Gerçek ayarlar her zaman yerel dosyaya yazılır (depoya girmez); ilk değişiklikte örnek dosyadan kopyalanır.
    const ham = JSON.parse(fs.readFileSync(ayarDosyasi(this.kok), 'utf8'));
    const dosya = path.join(this.kok, YEREL_AYAR);
    // Yeni katlar sona eklenir; aynı adlı kat zaten varsa tekrar eklenmez.
    const katlar = Array.isArray(ham.katlar) ? [...ham.katlar] : [];
    const katAdi = k => metin(typeof k === 'string' ? k : k?.ad);
    for (const k of yeniKatlar) if (!katlar.some(x => idUret(katAdi(x)) === idUret(k))) katlar.push(k);
    // Öneride kat adı büyük/küçük harf farkıyla gelebilir: ayardaki yazılışa çevir; zemin kat adı "ortak" demektir.
    const katYaz = ad => {
      if (!metin(ad) || idUret(ad) === idUret(metin(ham.zeminKat) || 'Genel')) return '';
      return katAdi(katlar.find(x => idUret(katAdi(x)) === idUret(ad))) || metin(ad);
    };
    const cikanlar = new Set(cikar);
    let liste = (Array.isArray(ham.calisanlar) ? ham.calisanlar : []).filter(c => !cikanlar.has(idUret(metin(c?.id) || metin(c?.ad))));
    const mevcutAdlar = new Set(liste.map(c => idUret(metin(c?.id) || metin(c?.ad))));
    for (const c of ekle) {
      if (mevcutAdlar.has(idUret(c.ad))) continue; // aynı ad zaten var: üstüne yazma
      const motorlar = this._motorlar();
      const motor = c.motor && motorlar[c.motor] ? c.motor : '';
      const kat = katYaz(c.kat);
      liste.push({ ad: c.ad, rol: c.rol, is: c.is, ...(kat ? { kat } : {}), ...(c.ekip ? { ekip: c.ekip } : {}), ...(c.web && !motor ? { web: true } : {}), ...(motor ? { motor } : {}), ...(c.cinsiyet ? { cinsiyet: c.cinsiyet } : {}) });
    }
    let yeniHam = { ...ham, ...(katlar.length ? { katlar } : {}), calisanlar: liste };
    for (const k of kaldirKatlar) if (yeniHam.katlar?.some(x => idUret(katAdi(x)) === idUret(k))) yeniHam = katKaldir(yeniHam, k);
    const { hatalar } = ayarDenetle(yeniHam);
    if (hatalar.length) throw new Error('Öneri uygulanamadı: ' + hatalar.join(' '));
    if (!this.ayarYenile) throw new Error('Bu ofiste çalışan değişikliği uygulanamıyor.');
    guvenliYaz(dosya, JSON.stringify(yeniHam, null, 2) + '\n');
    this.ayarYenile(yeniHam);
  }

  _yukle() {
    let veri = null;
    if (fs.existsSync(this.sohbetDosyasi)) {
      try { veri = JSON.parse(fs.readFileSync(this.sohbetDosyasi, 'utf8')); } catch {
        try { fs.copyFileSync(this.sohbetDosyasi, `${this.sohbetDosyasi}.bozuk`); } catch {}
      }
    }
    this.mesajlar = Array.isArray(veri?.mesajlar) ? veri.mesajlar.filter(m => m && Number.isInteger(m.id) && typeof m.metin === 'string') : [];
    this.sonId = Math.max(Number(veri?.sonId) || 0, 0, ...this.mesajlar.map(m => m.id));
  }

  _kaydet() {
    try { guvenliYaz(this.sohbetDosyasi, JSON.stringify({ sonId: this.sonId, mesajlar: this.mesajlar }, null, 1)); } catch (e) {
      this.kutu?._log?.('Ofis', `CEO sohbeti kaydedilemedi: ${e.message}`);
    }
  }

  _ekle(m) {
    const yeni = { id: ++this.sonId, zaman: simdi(), ...m };
    this.mesajlar.push(yeni);
    if (this.mesajlar.length > EN_COK_MESAJ) this.mesajlar.splice(0, this.mesajlar.length - EN_COK_MESAJ);
    this._kaydet();
    return yeni;
  }

  _bildir() { this.emit('degisti', { mesajlar: this.mesajlar.slice(-100), bekliyor: this.bekliyor }); }

  _hata(yazi) { this._ekle({ rol: 'sistem', metin: yazi }); }

  _bellegeEkle(maddeler) {
    if (!maddeler.length) return;
    let b = this.bellek() || BELLEK_BASI;
    const tarih = simdi().slice(0, 10);
    b = b.replace(/\s*$/, '\n') + maddeler.map(x => `- ${x.replace(/\r?\n/g, ' ')} _(${tarih})_`).join('\n') + '\n';
    if (b.length > EN_COK_BELLEK) b = BELLEK_BASI + '\n(Eski maddeler kırpıldı.)\n' + b.slice(-(EN_COK_BELLEK - 200));
    guvenliYaz(this.bellekDosyasi, b);
  }

  async _cevapla() {
    if (!dosyaVar(this.claudeYolu)) return this._hata('Claude Code bulunamadı. Terminalde `claude` yazıp giriş yap, sonra ofisi yeniden başlat.');
    if (this.kutu?._durum?.[GENEL_MUDUR.id]?.durum !== 'dusunuyor') this.kutu?._durumAyarla?.(GENEL_MUDUR.id, 'dusunuyor', 'Patronla konuşuyor');
    const gecmis = this.mesajlar.filter(m => m.rol !== 'sistem').slice(-BAGLAM_MESAJ)
      .map(m => `${m.rol === 'patron' ? this.ayar.patron : 'CEO'}: ${m.metin}`).join('\n\n');
    const girdi = `Sohbetin son kısmı (en sondaki mesaj patronun yeni mesajı, ona cevap ver):\n\n${gecmis}`;
    const { sonuc } = surecBaslat({
      komut: this.claudeYolu, args: planArgs(ceoSistemi(this.ayar, this.bellek(), this._motorlar()), this.ayar.model), cwd: this.kok, girdi, zamanAsimiMs: CEVAP_SURESI,
    });
    const r = await sonuc;
    let satir = null;
    for (const s of String(r.stdout).trim().split(/\r?\n/).reverse()) { try { const o = JSON.parse(s); if (o?.type === 'result') { satir = o; break; } } catch {} }
    if (r.kod !== 0 || !satir || satir.is_error) {
      const neden = r.zamanAsimi ? 'Süre doldu.' : (metin(satir?.result) || metin(r.stderr).slice(-400) || `Program ${r.kod} koduyla kapandı.`);
      const ipucu = girisIpucu(`${satir?.result ?? ''}\n${r.stderr}`);
      return this._hata(`CEO cevap veremedi: ${neden}${ipucu ? ` — ${ipucu}` : ''}`);
    }
    const c = ceoCevabiCoz(satir.result);
    try { this._bellegeEkle(c.bellegeEkle); } catch (e) { this.kutu?._log?.('Ofis', `Şirket belleği yazılamadı: ${e.message}`); }
    this._ekle({ rol: 'ceo', metin: c.cevap, ...(c.oneri ? { oneri: c.oneri } : {}), ...(c.bellegeEkle.length ? { ogrendi: c.bellegeEkle } : {}) });
    this.kutu?._log?.(GENEL_MUDUR.ad, c.oneri ? `Öneri: ${c.oneri.ozet || 'onay bekliyor'}` : 'Patrona cevap verdi');
  }
}
