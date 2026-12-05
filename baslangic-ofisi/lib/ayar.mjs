// ofis.ayar.json'u okur ve denetler. Hataları Türkçe ve tek tek yazar ki kurulumda ne düzelteceğin belli olsun.
import fs from 'node:fs';
import path from 'node:path';

export const GENEL_MUDUR = Object.freeze({ id: 'genel-mudur', ad: 'Genel Müdür', rol: 'Genel Müdür' });
export const EN_COK_CALISAN = 15; // kat başına
export const EN_COK_KAT = 9;
export const MOTORLAR = ['claude', 'codex', 'antigravity'];

const TR = { ç: 'c', ğ: 'g', ı: 'i', i: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'c', Ğ: 'g', I: 'i', İ: 'i', Ö: 'o', Ş: 's', Ü: 'u' };
const SAAT = /^([01]\d|2[0-3]):[0-5]\d$/;

// "Ayşe Hanım" -> "ayse-hanim". Klasör adı ve adreslerde güvenle kullanılır.
export function idUret(ad) {
  const sade = String(ad ?? '')
    .replace(/[çğıiöşüÇĞIİÖŞÜ]/g, h => TR[h])
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return sade || 'calisan';
}

const metin = v => (typeof v === 'string' ? v.trim() : '');

// "kadın", "kadin", "k", "erkek", "e" -> 'kadin' | 'erkek'; bilinmiyorsa ''. 3D ofiste görünüş buna göre çizilir.
export function cinsiyetOku(v) {
  const s = metin(v).toLocaleLowerCase('tr-TR');
  if (['kadın', 'kadin', 'k', 'kız', 'kiz', 'female', 'f'].includes(s)) return 'kadin';
  if (['erkek', 'e', 'male', 'm'].includes(s)) return 'erkek';
  return '';
}

export function ayarDenetle(ham) {
  const hatalar = [];
  if (!ham || typeof ham !== 'object' || Array.isArray(ham)) return { ayar: null, hatalar: ['Ayar bir JSON nesnesi olmalı.'] };

  const ofisAdi = metin(ham.ofisAdi);
  if (!ofisAdi || ofisAdi.length > 40) hatalar.push('ofisAdi boş olamaz (en çok 40 harf).');

  const port = ham.port ?? 4800;
  if (!Number.isInteger(port) || port < 1024 || port > 65535) hatalar.push('port 1024 ile 65535 arasında bir sayı olmalı.');

  const host = metin(ham.host) || '127.0.0.1';
  const model = metin(ham.model) || 'sonnet';
  // Yazılmazsa "codex": ofis onu PATH'te arar (npm ile kurulduysa genelde oradadır).
  const codexYolu = metin(ham.codexYolu) || 'codex';
  const claudeYolu = metin(ham.claudeYolu);
  const agyYolu = metin(ham.agyYolu);
  // Ofise localhost ve IP dışında bir adla (ör. telefon için ayarlanmış bir makine adı) giriliyorsa o ad buraya yazılır.
  const izinliAdresler = (Array.isArray(ham.izinliAdresler) ? ham.izinliAdresler : []).map(a => metin(a).toLowerCase()).filter(Boolean);

  let mesai = null;
  if (ham.mesai != null) {
    const m = ham.mesai;
    if (typeof m === 'object' && SAAT.test(metin(m.baslangic)) && SAAT.test(metin(m.bitis))) mesai = { baslangic: metin(m.baslangic), bitis: metin(m.bitis) };
    else hatalar.push('mesai {"baslangic":"09:00","bitis":"18:00"} biçiminde olmalı ya da null.');
  }

  // Katlar: zemin kat ortak alandır (tüm işlere hizmet eden çalışanlar); her iş kendi katında, kendi müdürüyle.
  const zeminKat = metin(ham.zeminKat).slice(0, 40) || 'Genel';
  const katlar = [];
  for (const [i, k] of (Array.isArray(ham.katlar) ? ham.katlar : []).entries()) {
    const ad = metin(typeof k === 'string' ? k : k?.ad);
    if (!ad || ad.length > 40) { hatalar.push(`${i + 1}. kat: ad boş olamaz (en çok 40 harf).`); continue; }
    const id = idUret(ad);
    if (katlar.some(x => x.id === id) || idUret(zeminKat) === id) { hatalar.push(`"${ad}" katı iki kez yazılmış.`); continue; }
    const mudurAdi = metin(k?.mudur) || `${ad} Müdürü`;
    katlar.push({ id, ad, numara: katlar.length + 1, mudur: { id: `mudur-${id}`.slice(0, 48), ad: mudurAdi, rol: 'Birim Müdürü', kat: ad, yonetici: true, cinsiyet: cinsiyetOku(k?.mudurCinsiyet) } });
  }
  if (katlar.length > EN_COK_KAT) hatalar.push(`En çok ${EN_COK_KAT} kat olabilir.`);
  const katBul = ad => katlar.find(k => k.id === idUret(ad));

  const liste = Array.isArray(ham.calisanlar) ? ham.calisanlar : [];
  if (!liste.length) hatalar.push('calisanlar listesinde en az 1 çalışan olmalı.');
  const enCok = EN_COK_CALISAN * (katlar.length + 1);
  if (liste.length > enCok) hatalar.push(`calisanlar listesinde en çok ${enCok} çalışan olabilir (kat başına ${EN_COK_CALISAN}).`);

  const kullanilan = new Set(katlar.map(k => k.mudur.id));
  const calisanlar = liste.map((c, i) => {
    const n = i + 1;
    const x = c && typeof c === 'object' ? c : {};
    const ad = metin(x.ad);
    const is = metin(x.is);
    if (!ad) hatalar.push(`${n}. çalışan: ad boş olamaz.`);
    if (!is) hatalar.push(`${n}. çalışan: iş tanımı (is) boş olamaz.`);
    const kok = idUret(metin(x.id) || ad);
    if (kok === GENEL_MUDUR.id) hatalar.push(`${n}. çalışan: "${GENEL_MUDUR.id}" genel müdüre ayrılmış, başka bir ad seç.`);
    let id = kok;
    for (let k = 2; kullanilan.has(id); k++) id = `${kok}-${k}`;
    kullanilan.add(id);
    const motor = metin(x.motor) || 'claude';
    if (!MOTORLAR.includes(motor)) hatalar.push(`${n}. çalışan: motor "claude", "codex" ya da "antigravity" olmalı.`);
    // kat boşsa ya da zemin katın adıysa: ortak çalışan (zemin kat).
    let kat = '';
    const katYazi = metin(x.kat);
    if (katYazi && idUret(katYazi) !== idUret(zeminKat)) {
      const k = katBul(katYazi);
      if (k) kat = k.ad;
      else hatalar.push(`${n}. çalışan: "${katYazi}" diye bir kat yok. katlar listesine ekle ya da boş bırak (ortak çalışan).`);
    }
    return { id, ad, rol: metin(x.rol) || ad, is, web: x.web === true, motor, ekip: metin(x.ekip), kat, cinsiyet: cinsiyetOku(x.cinsiyet) };
  });
  for (const k of [{ ad: zeminKat, kat: '' }, ...katlar.map(k => ({ ad: k.ad, kat: k.ad }))]) {
    const n = calisanlar.filter(c => c.kat === k.kat).length;
    if (n > EN_COK_CALISAN) hatalar.push(`"${k.ad}" katında en çok ${EN_COK_CALISAN} çalışan olabilir (şu an ${n}).`);
  }

  return {
    ayar: { ofisAdi, patron: metin(ham.patron) || 'Patron', port, host, model, mesai, codexYolu, claudeYolu, agyYolu, izinliAdresler, zeminKat, katlar, calisanlar,
      genelMudurCinsiyet: cinsiyetOku(ham.genelMudurCinsiyet) },
    hatalar,
  };
}

// Bir kattaki iş için kullanılabilecek çalışanlar: o katın kendi çalışanları + zemin kattaki ortak çalışanlar.
// kat boşsa (genel iş) bütün çalışanlar.
export function kattakiler(ayar, katAdi = '') {
  if (!katAdi) return ayar.calisanlar;
  return ayar.calisanlar.filter(c => c.kat === katAdi || !c.kat);
}

// Ayar dosyası: kişisel/gerçek ayarlar depoya girmesin diye önce yerel dosya (ofis.ayar.yerel.json, .gitignore'da)
// okunur; yoksa depodaki örnek ofis.ayar.json.
export const YEREL_AYAR = 'ofis.ayar.yerel.json';
export function ayarDosyasi(kok) {
  const yerel = path.join(kok, YEREL_AYAR);
  return fs.existsSync(yerel) ? yerel : path.join(kok, 'ofis.ayar.json');
}

// Ayarı değiştirip yerel dosyaya yazar (önce denetler; hatalıysa hiçbir şey yazılmaz). Yeni ham ayarı döndürür.
export function ayarGuncelle(kok, degistir) {
  const ham = JSON.parse(fs.readFileSync(ayarDosyasi(kok), 'utf8'));
  const yeni = degistir(structuredClone(ham)) ?? ham;
  const { hatalar } = ayarDenetle(yeni);
  if (hatalar.length) throw new Error(hatalar.join(' '));
  const dosya = path.join(kok, YEREL_AYAR), gecici = `${dosya}.yeni`;
  fs.writeFileSync(gecici, JSON.stringify(yeni, null, 2) + '\n', 'utf8');
  try { fs.renameSync(gecici, dosya); } catch { fs.writeFileSync(dosya, JSON.stringify(yeni, null, 2) + '\n', 'utf8'); fs.rmSync(gecici, { force: true }); }
  return yeni;
}

const katAdiOku = k => metin(typeof k === 'string' ? k : k?.ad);

// Yeni kat ekler (en üste). Aynı adlı kat varsa hata.
export function katEkle(ham, ad) {
  const a = metin(ad);
  if (!a) throw new Error('Katın adı boş olamaz.');
  const katlar = Array.isArray(ham.katlar) ? ham.katlar : [];
  if (katlar.some(k => idUret(katAdiOku(k)) === idUret(a)) || idUret(metin(ham.zeminKat) || 'Genel') === idUret(a)) throw new Error(`"${a}" diye bir kat zaten var.`);
  return { ...ham, katlar: [...katlar, a] };
}

// Katı kaldırır. O kattaki çalışanlar silinmez, zemin kata (ortak alana) iner.
export function katKaldir(ham, ad) {
  const katlar = Array.isArray(ham.katlar) ? ham.katlar : [];
  const k = katlar.find(x => idUret(katAdiOku(x)) === idUret(metin(ad)));
  if (!k) throw new Error(`"${metin(ad)}" diye bir kat yok.`);
  const kid = idUret(katAdiOku(k));
  const calisanlar = (Array.isArray(ham.calisanlar) ? ham.calisanlar : []).map(c => {
    if (!c || idUret(metin(c.kat)) !== kid) return c;
    const { kat, ...gerisi } = c;
    return gerisi;
  });
  return { ...ham, katlar: katlar.filter(x => x !== k), calisanlar };
}

export function ayarOku(dosya) {
  let ham;
  try {
    ham = JSON.parse(fs.readFileSync(dosya, 'utf8'));
  } catch (e) {
    throw new Error(`${path.basename(dosya)} okunamadı (JSON hatası olabilir): ${e.message}`);
  }
  const { ayar, hatalar } = ayarDenetle(ham);
  if (hatalar.length) throw new Error(`${path.basename(dosya)} hatalı:\n- ` + hatalar.join('\n- '));
  return ayar;
}
