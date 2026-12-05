// Panel: durumu sunucudan alır, 3D ofisi çizer; görev formunu, görev listesini ve canlı günlüğü yönetir.

// 3D motorun beklediği çalışan biçimi: { id, rol, kisa, ekip }. İlk sıradaki genel müdürdür.
export function sahneCalisanlari(durum) {
  return durum.calisanlar.map(c => ({
    id: c.id,
    rol: c.rol === c.ad ? c.ad : `${c.ad} (${c.rol})`,
    kisa: c.ad,
    ekip: c.ekip || '',
    ...(c.yonetici ? { yonetici: true } : {}),
    cinsiyet: varsayilanCinsiyet(c),
  }));
}

// Cinsiyet ayarda yazılı değilse: genel müdür erkek, diğerleri id'den hep aynı çıkan (yaklaşık yarı yarıya) bir değer.
// Gerçek tercih ayara "cinsiyet": "kadın" / "erkek" yazılarak verilir.
export function varsayilanCinsiyet(c) {
  if (c.cinsiyet === 'kadin' || c.cinsiyet === 'erkek') return c.cinsiyet;
  if (c.id === 'genel-mudur') return 'erkek';
  let h = 7;
  for (const ch of String(c.id ?? '')) h = (h * 33 + ch.codePointAt(0)) >>> 0;
  return h % 2 ? 'kadin' : 'erkek';
}

// Ekipler ajanların "ekip" alanından çıkar; hiç ekip yoksa motor herkesi tek odaya dizer.
export function sahneEkipleri(durum) {
  return [...new Set(durum.calisanlar.map(c => c.ekip).filter(Boolean))].map(ad => ({ id: ad, ad }));
}

// Bir katın sahnesi: zemin katta (katAdi boş) genel müdür + ortak çalışanlar; iş katında o katın müdürü + o katın çalışanları.
// Kat yoksa (tek katlı ofis) herkes.
export function katSahnesi(durum, katAdi = '') {
  const katlar = durum.katlar ?? [];
  if (!katlar.length) return { calisanlar: durum.calisanlar, ofisAdi: durum.ofisAdi };
  if (!katAdi) return { calisanlar: durum.calisanlar.filter(c => c.id === 'genel-mudur' || (!c.yonetici && !c.kat)), ofisAdi: durum.ofisAdi };
  const kat = katlar.find(k => k.ad === katAdi);
  return { calisanlar: durum.calisanlar.filter(c => c.id === kat?.mudurId || (!c.yonetici && c.kat === katAdi)), ofisAdi: katAdi };
}

// Sesli okumaya uygun metin: işaretleri, bağlantıları ve emojileri atar.
export function sesliMetin(metin) {
  return String(metin ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/g, ' bağlantı ')
    .replace(/[*_#>`|~]+/g, ' ')
    .replace(/\p{Extended_Pictographic}/gu, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '. ')
    .replace(/\.(\s*\.)+/g, '.')
    .trim();
}

// Seslendirme için metni cümle sınırlarından ~en çok parçalara böler: ilk parça hemen okunur, sonrakiler o sırada hazırlanır.
export function sesParcala(metin, en = 220) {
  const cumleler = String(metin ?? '').match(/[^.!?…]+[.!?…]*\s*/g) ?? [];
  const parcalar = [];
  let p = '';
  for (let c of cumleler) {
    c = c.trim();
    if (!c) continue;
    while (c.length > en) { // tek cümle çok uzunsa virgül ya da boşluktan böl
      const kes = Math.max(c.lastIndexOf(',', en), c.lastIndexOf(' ', en), Math.floor(en / 2));
      if (p) { parcalar.push(p); p = ''; }
      parcalar.push(c.slice(0, kes + 1).trim());
      c = c.slice(kes + 1).trim();
    }
    if (p && p.length + 1 + c.length > en) { parcalar.push(p); p = ''; }
    p = p ? `${p} ${c}` : c;
  }
  if (p) parcalar.push(p);
  return parcalar;
}

// Tarayıcının ses tanıma ve seslendirmesi (Chrome ve Edge'de var). Yoksa null.
// piper: true ise CEO cevapları bilgisayardaki Piper sesiyle okunur (sunucu /api/ses); olmazsa tarayıcının sesi.
function sesAraci({ piper = false, gemini = false } = {}) {
  const Tanima = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  if (!Tanima) return null;
  let sesler = [];
  const sesleriAl = () => { sesler = speechSynthesis.getVoices().filter(v => /^tr\b|^tr-/i.test(v.lang)); };
  if (globalThis.speechSynthesis) { sesleriAl(); speechSynthesis.addEventListener?.('voiceschanged', sesleriAl); }
  let aktif = null;
  let okuma = { iptal: false, ses: null };
  // Ses türü: 'erkek' = Piper (bilgisayarda), 'kadin' = tarayıcının Google Türkçe sesi.
  let tur = (() => { try { return localStorage.getItem('sesTuru') === 'kadin' ? 'kadin' : 'erkek'; } catch { return 'erkek'; } })();
  const kadinSesi = () => sesler.find(v => /google/i.test(v.name)) || sesler.find(v => /emel|seda|filiz|female|kad[ıi]n/i.test(v.name)) || null;
  return {
    tur: () => tur,
    turSec(t) { tur = t === 'kadin' ? 'kadin' : 'erkek'; try { localStorage.setItem('sesTuru', tur); } catch {} },
    kadinVar: () => !!kadinSesi(),
    // Dinler; konuştukça araKonusma(metin), bitince bitti(metin) çağrılır.
    // Bas-konuş için surekli: true; tuş bırakılınca dönen nesnenin bitir()'i çağrılır (söylenen kaybolmaz).
    dinle({ araKonusma, bitti, hata, surekli = false }) {
      aktif?.abort();
      const t = new Tanima();
      t.lang = 'tr-TR';
      t.interimResults = true;
      t.continuous = surekli;
      let son = '';
      t.onresult = e => {
        son = [...e.results].map(r => r[0].transcript).join(' ').trim();
        araKonusma?.(son);
      };
      t.onerror = e => { if (e.error !== 'aborted' && e.error !== 'no-speech') hata?.(e.error); };
      t.onend = () => { if (aktif === t) aktif = null; bitti?.(son); };
      aktif = t;
      t.start();
      return { bitir: () => t.stop(), iptal: () => t.abort() };
    },
    dinliyorMu: () => !!aktif,
    durdur() { aktif?.abort(); aktif = null; this.sus(); },
    // Okumayı keser.
    sus() { okuma.iptal = true; okuma.ses?.pause(); globalThis.speechSynthesis?.cancel(); },
    // Türkçe sesle okur; bitince bitti() çağrılır.
    // kim: bir çalışanın id'si verilirse o çalışanın sesiyle (Gemini; yoksa Piper) okunur.
    async oku(metin, bitti, { kim = '' } = {}) {
      this.sus();
      if (kim ? (piper || gemini) : (piper && tur === 'erkek')) {
        const o = okuma = { iptal: false, ses: null };
        const parcalar = sesParcala(sesliMetin(metin));
        const al = p => fetch('/api/ses', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ metin: p, ...(kim ? { kim } : {}) }) })
          .then(r => (r.ok ? r.blob() : Promise.reject(new Error(r.status))));
        try {
          let sonraki = parcalar.length ? al(parcalar[0]) : null;
          for (let i = 0; i < parcalar.length && !o.iptal; i++) {
            const blob = await sonraki;
            sonraki = i + 1 < parcalar.length ? al(parcalar[i + 1]) : null; // bu parça çalarken sonrakini hazırla
            if (o.iptal) break;
            const url = URL.createObjectURL(blob);
            o.ses = new Audio(url);
            await new Promise(ok => { o.ses.onended = o.ses.onerror = o.ses.onpause = ok; o.ses.play().catch(ok); });
            URL.revokeObjectURL(url);
          }
          sonraki?.catch(() => {});
          return bitti?.();
        } catch {
          if (o.iptal) return bitti?.();
          // Piper o an çalışmadıysa tarayıcının sesine düş.
        }
      }
      if (!globalThis.speechSynthesis) return bitti?.();
      speechSynthesis.cancel();
      const s = new SpeechSynthesisUtterance(sesliMetin(metin));
      s.lang = 'tr-TR';
      const ses = (tur === 'kadin' && kadinSesi()) || sesler.find(v => /google/i.test(v.name)) || sesler.find(v => /natural|online/i.test(v.name)) || sesler[0];
      if (ses) s.voice = ses;
      s.rate = 1.15;
      s.onend = s.onerror = () => bitti?.();
      speechSynthesis.speak(s);
    },
  };
}

// Bir kişinin bulunduğu kat ('' = zemin).
export const kisininKati = (durum, id) => durum.calisanlar.find(c => c.id === id)?.kat ?? '';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, h => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[h]));

const DURUM_YAZI = {
  sirada: 'Sırada', planlaniyor: 'Planlanıyor', calisiyor: 'Çalışıyor', bitti: 'Bitti', hata: 'Hata',
  durduruldu: 'Durduruldu', 'yarida-kaldi': 'Yarıda kaldı', atlandi: 'Atlandı',
};
const SURUYOR = new Set(['sirada', 'planlaniyor', 'calisiyor']);
const saat = iso => new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

if (typeof document !== 'undefined') baslat();

async function baslat() {
  const $ = s => document.querySelector(s);
  const hedef = $('#hedef');
  const gorevler = new Map();
  let adlar = new Map();
  let sahne = null;

  const rozet = (yazi, hal) => { $('#baglanti').textContent = yazi; $('#baglanti').dataset.hal = hal; };

  async function durumuAl() {
    const r = await fetch('/api/durum');
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).hata || `Sunucu ${r.status} döndü`);
    return r.json();
  }

  let D;
  try { D = await durumuAl(); } catch (e) {
    rozet(`Sunucuya ulaşılamadı: ${e.message}`, 'kopuk');
    return;
  }
  adlar = new Map(D.calisanlar.map(c => [c.id, c.ad]));
  for (const g of D.gorevler) gorevler.set(g.id, g);
  document.title = D.ofisAdi;
  $('#ofisAdi').textContent = D.ofisAdi;
  $('#uyari').hidden = D.claude.bulundu;
  // Raporları sesli dinlemek için: sunucuda Piper/Gemini ya da tarayıcıda Türkçe ses olmalı.
  const sesVar = !!(D.ses?.piper || D.ses?.gemini || globalThis.speechSynthesis);
  let sesAraciHazir = null; // aşağıda ses aracı kurulunca dolar
  const katlar = D.katlar ?? [];
  const isKat = $('#isKat');
  const katYazisi = ad => ad || D.zeminKat || 'Genel';

  // "Kim yapsın": müdürler planlasın seçenekleri, sonra kat kat çalışanlar.
  const etiket = c => (c.rol === c.ad ? c.ad : `${c.ad} (${c.rol})`);
  if (katlar.length) {
    hedef.options[0].textContent = 'Genel müdür planlasın';
    for (const k of katlar) hedef.add(new Option(`${adlar.get(k.mudurId)} planlasın`, k.mudurId));
    for (const ad of ['', ...katlar.map(k => k.ad)]) {
      const uyeler = D.calisanlar.filter(c => c.id !== 'genel-mudur' && !c.yonetici && (c.kat || '') === ad);
      if (!uyeler.length) continue;
      const grup = document.createElement('optgroup');
      grup.label = ad ? `${ad} katı` : `${katYazisi('')} (ortak)`;
      for (const c of uyeler) grup.append(new Option(etiket(c), c.id));
      hedef.append(grup);
    }
    for (const ad of ['', ...katlar.map(k => k.ad)]) isKat.add(new Option(ad || `${katYazisi('')} (tüm işler)`, ad));
    $('#isKatSatir').hidden = false;
    // Müdür seçilince iş otomatik onun katı olur; çalışan seçilince onun katı önerilir.
    hedef.addEventListener('change', () => {
      const k = katlar.find(x => x.mudurId === hedef.value);
      if (k) isKat.value = k.ad;
      else if (hedef.value !== 'otomatik') isKat.value = kisininKati(D, hedef.value);
    });
  } else {
    for (const c of D.calisanlar.slice(1)) hedef.add(new Option(etiket(c), c.id));
  }
  for (const l of D.loglar || []) gunlugeEkle(l);
  listeyiCiz();

  // --- Katlar ---
  let aktifKat = sessionStorageOku('kat') ?? '';
  if (aktifKat && !katlar.some(k => k.ad === aktifKat)) aktifKat = '';
  const durumlar = new Map(Object.entries(D.durumlar).map(([id, d]) => [id, d]));
  let OfisSahnesi = null;
  try { ({ OfisSahnesi } = await import('/ofis3d.js')); } catch (e) {
    console.error('3D görünüm açılamadı', e);
    $('#sahneHata').hidden = false;
  }

  function katCubugunuCiz() {
    const cubuk = $('#katlar');
    // Katsız ofiste de "kat ekle" görünsün ki ilk kat açılabilsin.
    cubuk.hidden = false;
    cubuk.replaceChildren();
    const ekle = document.createElement('button');
    ekle.type = 'button';
    ekle.className = 'kat kat-ekle';
    ekle.title = 'Yeni kat ekle (yeni bir iş için)';
    ekle.innerHTML = '<b>＋</b><span>Kat ekle</span>';
    cubuk.append(ekle);
    if (!katlar.length) return;
    // Kat kaldır hep "kat ekle"nin altında: seçili iş katını, zemin kattaysa sorduğu katı kaldırır.
    const sil = document.createElement('button');
    sil.type = 'button';
    sil.className = 'kat kat-kaldir';
    sil.title = aktifKat ? `"${aktifKat}" katını kaldır (çalışanları zemin kata iner)` : 'Bir katı kaldır (çalışanları zemin kata iner)';
    sil.innerHTML = '<b>−</b><span>Kat kaldır</span>';
    cubuk.append(sil);
    const mesgul = new Set(['calisiyor', 'dusunuyor']);
    // En üst kat üstte: bina gibi.
    for (const ad of [...katlar.map(k => k.ad)].reverse().concat([''])) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'kat' + (ad === aktifKat ? ' secili' : '');
      b.dataset.kat = ad;
      const no = ad ? katlar.find(k => k.ad === ad).numara : 'Z';
      const n = document.createElement('b');
      n.textContent = no;
      const y = document.createElement('span');
      y.textContent = katYazisi(ad);
      b.append(n, y);
      const kisiler = katSahnesi(D, ad).calisanlar;
      if (kisiler.some(c => mesgul.has(durumlar.get(c.id)?.durum))) b.classList.add('calisiyor');
      b.title = `${ad ? `${no}. kat` : 'Zemin kat'}: ${katYazisi(ad)} · ${kisiler.length} kişi`;
      b.setAttribute('aria-pressed', String(ad === aktifKat));
      cubuk.append(b);
    }
  }

  // --- Kütüphane: API anahtarları (değerler sunucuda kalır, panel sadece durumu görür) ---
  const kutMesaj = (yazi, hata = false) => { $('#kutuphaneMesaj').textContent = yazi; $('#kutuphaneMesaj').classList.toggle('hata', hata); };
  async function anahtarIstegi(is, govde) {
    const r = await fetch(`/api/anahtarlar/${is}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(govde) });
    const v = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(v.hata || `İstek başarısız (${r.status}).`);
    return v.liste;
  }
  function anahtarlariCiz(liste) {
    const ul = $('#anahtarListe');
    ul.replaceChildren();
    for (const a of liste) {
      const li = document.createElement('li');
      li.className = 'anahtar';
      const ust = document.createElement('div'); ust.className = 'anahtar-ust';
      const ad = document.createElement('b'); ad.textContent = a.ad + (a.kullanilan ? ' · kullanılıyor' : '');
      const durum = document.createElement('span');
      durum.className = 'anahtar-durum' + (a.kayitli ? ' var' : '');
      durum.textContent = a.kayitli ? `✓ Kayıtlı${a.son4 ? ` (…${a.son4})` : ''}` : 'Kayıtlı değil';
      ust.append(ad, durum);
      const acik = document.createElement('p'); acik.textContent = a.aciklama;
      const satir = document.createElement('form'); satir.className = 'anahtar-satir';
      const girdi = document.createElement('input');
      Object.assign(girdi, { type: 'password', placeholder: a.kayitli ? 'Yeni anahtarla değiştir' : 'Anahtarı yapıştır', autocomplete: 'off', maxLength: 4096 });
      const kaydet = document.createElement('button'); kaydet.type = 'submit'; kaydet.className = 'ana'; kaydet.textContent = 'Kaydet';
      satir.append(girdi, kaydet);
      if (a.kayitli) {
        const sil = document.createElement('button'); sil.type = 'button'; sil.className = 'kucuk-dugme'; sil.textContent = 'Sil';
        sil.addEventListener('click', async () => {
          if (!confirm(`"${a.ad}" anahtarı bu bilgisayardan silinsin mi?`)) return;
          try { anahtarlariCiz(await anahtarIstegi('sil', { id: a.id })); kutMesaj('Silindi.'); } catch (e) { kutMesaj(e.message, true); }
        });
        satir.append(sil);
      }
      satir.addEventListener('submit', async e => {
        e.preventDefault();
        if (!girdi.value.trim()) return;
        try { anahtarlariCiz(await anahtarIstegi('kaydet', { id: a.id, deger: girdi.value })); kutMesaj(`${a.ad} kaydedildi.`); } catch (err) { kutMesaj(err.message, true); }
      });
      li.append(ust, acik, satir);
      ul.append(li);
    }
  }
  async function kutuphaneAc() {
    kutMesaj('');
    try {
      const r = await fetch('/api/anahtarlar');
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).hata || 'Kütüphane açılamadı.');
      anahtarlariCiz(await r.json());
    } catch (e) { kutMesaj(e.message, true); }
    $('#kutuphane').showModal();
  }
  $('#kutuphaneKapat').addEventListener('click', () => $('#kutuphane').close());
  $('#kutuphaneAc').addEventListener('click', kutuphaneAc);
  $('#yeniAnahtar').addEventListener('submit', async e => {
    e.preventDefault();
    const ad = $('#yeniAnahtarAd').value.trim(), deger = $('#yeniAnahtarDeger').value;
    try {
      anahtarlariCiz(await anahtarIstegi('kaydet', { ad, deger }));
      $('#yeniAnahtarAd').value = ''; $('#yeniAnahtarDeger').value = '';
      kutMesaj(`${ad} eklendi.`);
    } catch (err) { kutMesaj(err.message, true); }
  });

  async function katIstegi(is, ad) {
    const r = await fetch(`/api/kat/${is}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ad }) });
    const v = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(v.hata || `İstek başarısız (${r.status}).`);
    return v;
  }

  function sahneyiKur() {
    if (!OfisSahnesi) return;
    sahne?.yokEt();
    sahne = null;
    const k = katSahnesi(D, aktifKat);
    const alt = { ...D, calisanlar: k.calisanlar };
    try {
      sahne = new OfisSahnesi($('#ofis3d'), {
        calisanlar: sahneCalisanlari(alt), ekipler: sahneEkipleri(alt), ofisAdi: k.ofisAdi, mesai: D.mesai, logo: null,
        secildi: id => {
          if (id === 'kutuphane') return kutuphaneAc();
          if (id === 'genel-mudur' && D.ceo) return ceoAc();
          hedef.value = id === 'genel-mudur' ? 'otomatik' : id;
          hedef.dispatchEvent(new Event('change'));
          if (katlar.length) isKat.value = katlar.find(x => x.mudurId === id)?.ad ?? kisininKati(D, id);
          $('#metin').focus();
        },
      });
      sahne.gecmis([...gorevler.values()]);
      globalThis.ofisSahnesi = sahne; // deneme ve video çekimi için: ofisSahnesi.saatAyarla(11) gibi
      for (const [id, d] of durumlar) sahne.durum(id, d.durum, d.aktivite);
    } catch (e) {
      console.error('3D görünüm açılamadı', e);
      $('#sahneHata').hidden = false;
    }
  }

  $('#katlar').addEventListener('click', async e => {
    if (e.target.closest('button.kat-ekle')) {
      const ad = prompt('Yeni katın adı (örneğin işin adı):', '')?.trim();
      if (!ad) return;
      try { await katIstegi('ekle', ad); sessionStorageYaz('kat', ad); } catch (err) { alert(err.message); }
      return; // sunucu "yenile" der, sayfa yeni katla açılır
    }
    if (e.target.closest('button.kat-kaldir')) {
      let hedefKat = aktifKat;
      if (!hedefKat) {
        const liste = katlar.map(k => `${k.numara}. ${k.ad}`).join('\n');
        const no = Number(prompt(`Hangi katı kaldıralım? Numarasını yaz:\n\n${liste}`, '')?.trim());
        hedefKat = katlar.find(k => k.numara === no)?.ad;
        if (!hedefKat) return;
      }
      const n = katSahnesi(D, hedefKat).calisanlar.filter(c => !c.yonetici).length;
      const uyari = `"${hedefKat}" katı kaldırılsın mı?\n\n${n ? `Bu kattaki ${n} çalışan silinmez, zemin kata (${katYazisi('')}) iner.` : 'Bu katta çalışan yok.'} Katın müdürü kalkar. Geçmiş görevler ve raporlar silinmez.`;
      if (!confirm(uyari)) return;
      try { await katIstegi('kaldir', hedefKat); sessionStorageYaz('kat', ''); } catch (err) { alert(err.message); }
      return;
    }
    const b = e.target.closest('button.kat');
    if (!b || b.dataset.kat === aktifKat) return;
    aktifKat = b.dataset.kat;
    sessionStorageYaz('kat', aktifKat || '');
    if (katlar.length && !$('#metin').value.trim()) { isKat.value = aktifKat; hedef.value = katlar.find(k => k.ad === aktifKat)?.mudurId ?? 'otomatik'; }
    katCubugunuCiz();
    sahneyiKur();
  });
  katCubugunuCiz();
  sahneyiKur();

  function gorevHtml(g) {
    const planlayan = g.planlayan ? adlar.get(g.planlayan) ?? g.planlayan : 'Genel müdür';
    const kim = g.hedef === 'otomatik' ? `${planlayan} planlıyor` : (adlar.get(g.hedef) ?? g.hedef);
    const isAdi = g.kat ? ` · ${g.kat}` : '';
    const adimlar = (g.adimlar || []).map((a, i) => `<li><span class="nokta ${esc(a.durum)}"></span>`
      + `<span>${esc(adlar.get(a.birim) ?? a.birim)}: ${esc(DURUM_YAZI[a.durum] ?? a.durum)}</span>`
      + (a.raporDosyasi ? ` <a href="/api/gorev/${esc(g.id)}/rapor/${esc(i)}" target="_blank" rel="noopener">Raporu aç</a>` : '')
      + (a.raporDosyasi && a.rapor && sesVar ? ` <button type="button" class="dinle" data-gorev="${esc(g.id)}" data-adim="${esc(i)}" title="${esc(adlar.get(a.birim) ?? a.birim)} kendi sesiyle anlatsın">🔊 Dinle</button>` : '')
      + '</li>').join('');
    return `<li class="gorev">
      <div class="gorev-ust"><span>#${esc(g.id)}${esc(isAdi)} · ${esc(kim)} · ${esc(saat(g.olustu))}</span><span class="durum ${esc(g.durum)}">${esc(DURUM_YAZI[g.durum] ?? g.durum)}</span></div>
      <p class="gorev-metin">${esc(g.metin)}</p>
      ${g.plan?.ozet ? `<p class="plan">Plan: ${esc(g.plan.ozet)}</p>` : ''}
      ${adimlar ? `<ol class="adimlar">${adimlar}</ol>` : ''}
      ${g.hata ? `<p class="gorev-hata">${esc(g.hata)}</p>` : ''}
      ${SURUYOR.has(g.durum) ? `<button type="button" class="durdur" data-id="${esc(g.id)}">Durdur</button>` : ''}
    </li>`;
  }

  function listeyiCiz() {
    const liste = [...gorevler.values()].sort((a, b) => b.id - a.id).slice(0, 30);
    $('#gorevYok').hidden = liste.length > 0;
    $('#gorevler').innerHTML = liste.map(gorevHtml).join('');
  }

  function gunlugeEkle(l) {
    const li = document.createElement('li');
    const t = document.createElement('time');
    t.textContent = saat(l.zaman);
    const b = document.createElement('b');
    b.textContent = `${l.kim}: `;
    li.append(t, b, document.createTextNode(l.metin));
    $('#gunluk').prepend(li);
    while ($('#gunluk').children.length > 40) $('#gunluk').lastElementChild.remove();
  }

  $('#gorevler').addEventListener('click', async e => {
    // 🔊 Dinle: çalışan raporunu kendi sesiyle anlatır; çalarken tekrar basınca susar.
    const d = e.target.closest('button.dinle');
    if (d) {
      const g = gorevler.get(Number(d.dataset.gorev));
      const a = g?.adimlar?.[Number(d.dataset.adim)];
      if (!a || !sesAraciHazir) return;
      if (d.classList.contains('caliyor')) { sesAraciHazir.sus(); return; }
      document.querySelectorAll('button.dinle.caliyor').forEach(x => x.classList.remove('caliyor'));
      d.classList.add('caliyor');
      const metin = `${D.patron}, ${g.kat ? `${g.kat} için ` : ''}görevi bitirdim. ${a.rapor}`.slice(0, 900);
      sesAraciHazir.oku(metin, () => d.classList.remove('caliyor'), { kim: a.birim });
      return;
    }
    const b = e.target.closest('button.durdur');
    if (!b) return;
    b.disabled = true;
    await fetch(`/api/gorev/${b.dataset.id}/durdur`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {});
  });

  const mesaj = (yazi, hata = false) => { $('#formMesaj').textContent = yazi; $('#formMesaj').classList.toggle('hata', hata); };
  $('#gorevFormu').addEventListener('submit', async e => {
    e.preventDefault();
    const metin = $('#metin').value.trim();
    if (!metin) return;
    $('#gonder').disabled = true;
    mesaj('');
    try {
      const r = await fetch('/api/gorev', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ metin, hedef: hedef.value, ...(katlar.length ? { kat: isKat.value } : {}) }) });
      const v = await r.json();
      if (!r.ok) throw new Error(v.hata || 'Görev verilemedi.');
      gorevler.set(v.id, v);
      listeyiCiz();
      $('#metin').value = '';
      mesaj(`Görev ${v.id} sıraya alındı.`);
    } catch (err) {
      mesaj(err.message, true);
    } finally {
      $('#gonder').disabled = false;
    }
  });
  $('#metin').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('#gorevFormu').requestSubmit(); });

  // Canlı akış: kopup geri gelince kaçan değişiklikler için durumu baştan alırız.
  let kopmustu = false;
  const akis = new EventSource('/api/akis');
  akis.onopen = async () => {
    rozet('Canlı', 'canli');
    if (!kopmustu) return;
    kopmustu = false;
    try {
      const yeni = await durumuAl();
      for (const g of yeni.gorevler) { gorevler.set(g.id, g); sahne?.gorev(g); }
      for (const [id, d] of Object.entries(yeni.durumlar)) { durumlar.set(id, d); sahne?.durum(id, d.durum, d.aktivite); }
      katCubugunuCiz();
      listeyiCiz();
    } catch {}
  };
  akis.onerror = () => { kopmustu = true; rozet('Bağlantı koptu, yeniden deneniyor…', 'kopuk'); };
  akis.addEventListener('gorev', e => { const g = JSON.parse(e.data); gorevler.set(g.id, g); sahne?.gorev(g); listeyiCiz(); });
  akis.addEventListener('durum', e => {
    const d = JSON.parse(e.data);
    const once = durumlar.get(d.id)?.durum;
    durumlar.set(d.id, { durum: d.durum, aktivite: d.aktivite });
    sahne?.durum(d.id, d.durum, d.aktivite);
    if (once !== d.durum) katCubugunuCiz(); // başka katta biri çalışmaya başladıysa kat düğmesi yansın
  });
  akis.addEventListener('log', e => gunlugeEkle(JSON.parse(e.data)));
  // CEO onaylı bir çalışan değişikliği yaptı: 3D ofis yeni masalarla baştan çizilsin.
  akis.addEventListener('yenile', () => { sessionStorageYaz('ceoAcik', document.body.classList.contains('ceo-acik') ? '1' : ''); location.reload(); });

  // --- CEO sohbeti ---
  let ceo = { mesajlar: [], bekliyor: false, bellek: '' };
  let ceoAcikMi = false;
  function ceoAc() {
    ceoAcikMi = true;
    document.body.classList.add('ceo-acik');
    $('#ceoCekmece').setAttribute('aria-hidden', 'false');
    $('#ceoAc').querySelector('.yeni-nokta')?.remove();
    sohbetiCiz();
    setTimeout(() => $('#sohbetMetin').focus(), 50);
  }
  function ceoKapat() {
    sesliSohbet = false;
    ceoKonusma?.iptal();
    ceoKonusma = null;
    ses?.durdur();
    mikrofonGoster($('#sohbetMikrofon'), false);
    ceoAcikMi = false;
    document.body.classList.remove('ceo-acik');
    $('#ceoCekmece').setAttribute('aria-hidden', 'true');
  }

  function oneriKarti(m) {
    const o = m.oneri;
    const kart = document.createElement('div');
    kart.className = 'oneri';
    const h = document.createElement('h3');
    h.textContent = 'Öneri' + (o.ozet ? `: ${o.ozet}` : '');
    kart.append(h);
    const liste = (baslik, maddeler) => {
      if (!maddeler.length) return;
      const p = document.createElement('div');
      p.textContent = baslik;
      const ul = document.createElement('ul');
      for (const yazi of maddeler) { const li = document.createElement('li'); li.textContent = yazi; ul.append(li); }
      kart.append(p, ul);
    };
    liste('Yeni çalışanlar:', o.ekle.map(c => `${c.ad} (${c.rol})${c.ekip ? ` · ${c.ekip}` : ''}${c.web ? ' · internet' : ''}${c.motor === 'codex' ? ' · Codex' : c.motor === 'antigravity' ? ' · Antigravity' : ''}: ${c.is}`));
    liste('Çıkacak çalışanlar:', o.cikar.map(id => adlar.get(id) ?? id));
    liste('Başlatılacak görevler:', o.gorevler.map(g => `${g.hedef === 'otomatik' ? 'Genel müdür planlasın' : (adlar.get(g.hedef) ?? g.hedef)}: ${g.metin}`));
    if (o.karar) {
      const k = document.createElement('p');
      k.className = `karar ${o.karar}`;
      k.textContent = o.karar === 'onaylandi'
        ? `✓ Onaylandı${o.verilenGorevler?.length ? ` · görev ${o.verilenGorevler.map(x => '#' + x).join(', ')} başladı` : ''}`
        : 'Vazgeçildi';
      kart.append(k);
    } else {
      const eylem = document.createElement('div');
      eylem.className = 'eylem';
      const onay = document.createElement('button');
      onay.type = 'button'; onay.className = 'onay'; onay.textContent = 'Onayla'; onay.dataset.karar = 'onayla'; onay.dataset.id = m.id;
      const red = document.createElement('button');
      red.type = 'button'; red.textContent = 'Vazgeç'; red.dataset.karar = 'reddet'; red.dataset.id = m.id;
      eylem.append(onay, red);
      kart.append(eylem);
    }
    return kart;
  }

  function balon(m) {
    const b = document.createElement('div');
    b.className = `balon ${m.rol}`;
    if (m.rol !== 'sistem') {
      const kim = document.createElement('span');
      kim.className = 'kim';
      kim.textContent = m.rol === 'ceo' ? 'CEO' : (D.patron || 'Sen');
      b.append(kim);
    }
    b.append(document.createTextNode(m.metin));
    if (m.ogrendi?.length) {
      const o = document.createElement('div');
      o.className = 'ogrendi';
      const bb = document.createElement('b');
      bb.textContent = '✓ Belleğe yazdı: ';
      o.append(bb, document.createTextNode(m.ogrendi.join(' · ')));
      b.append(o);
    }
    if (m.oneri) b.append(oneriKarti(m));
    return b;
  }

  function sohbetiCiz() {
    const kutu = $('#sohbet');
    const altta = kutu.scrollHeight - kutu.scrollTop - kutu.clientHeight < 80;
    kutu.replaceChildren();
    if (!ceo.mesajlar.length) {
      kutu.append(balon({ rol: 'ceo', metin: `Merhaba ${D.patron}! Ben bu ofisin CEO'suyum.\n\nBana yürüttüğün işleri anlat: her birinin adı, ne iş yaptığı, hangi hesapları olduğu (Instagram, Facebook, web sitesi, reklam) ve seni en çok ne yoruyor. Ben öğrendiklerimi not alır, her iş için doğru çalışanları önerir, sen onaylayınca ofise eklerim.\n\nİstersen tek bir işle başlayalım.` }));
    }
    for (const m of ceo.mesajlar) kutu.append(balon(m));
    if (ceo.bekliyor) {
      const y = document.createElement('div');
      y.className = 'yaziyor';
      y.textContent = 'CEO düşünüyor';
      kutu.append(y);
    }
    if (altta || ceo.bekliyor) kutu.scrollTop = kutu.scrollHeight;
    $('#sohbetGonder').disabled = ceo.bekliyor;
    $('#ceoBellek').textContent = ceo.bellek?.trim() || 'Henüz boş. CEO sohbet ettikçe burayı doldurur.';
  }

  async function ceoDurumuAl() {
    try {
      const r = await fetch('/api/ceo');
      if (r.ok) ceo = await r.json();
    } catch {}
    sohbetiCiz();
  }

  const sohbetHata = yazi => { $('#sohbetHata').textContent = yazi; };
  async function ceoPost(yol, govde = {}) {
    const r = await fetch(yol, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(govde) });
    const v = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(v.hata || `İstek başarısız (${r.status}).`);
    return v;
  }

  // --- Sesli konuşma (bas-konuş) ---
  // Sağ Ctrl ya da F2'yi (veya 🎤 düğmesini) basılı tut ve konuş; bırakınca söylediğin CEO'ya gider.
  // Sesle konuştuysan CEO cevabını sesli okur. Görev formundaki 🎤 de basılı tutulunca görev metnini yazdırır.
  const ses = sesAraci({ piper: !!D.ses?.piper, gemini: !!D.ses?.gemini });
  sesAraciHazir = ses;
  const BAS_KONUS = new Set(['ControlRight', 'F2']);
  let sesliSohbet = false, sesleGeldi = false, ceoKonusma = null;
  let sesliCevap = (() => { try { return localStorage.getItem('sesliCevap') === '1'; } catch { return false; } })();
  const SES_HATA = {
    'not-allowed': 'Mikrofon izni verilmedi. Pencerenin sol üstündeki kilit simgesinden mikrofona izin ver.',
    'service-not-allowed': 'Mikrofon izni verilmedi. Pencerenin sol üstündeki kilit simgesinden mikrofona izin ver.',
    'audio-capture': 'Mikrofon bulunamadı. Bilgisayarına bir mikrofon bağlı mı?',
    network: 'Ses tanıma için internet bağlantısı gerekiyor.',
  };
  function mikrofonGoster(b, dinliyor) {
    if (!b) return;
    b.classList.toggle('dinliyor', dinliyor);
    b.setAttribute('aria-pressed', String(dinliyor));
    b.title = dinliyor ? 'Dinliyorum… bırakınca gönderilir' : 'Basılı tut ve konuş (ya da Sağ Ctrl / F2)';
  }
  // Basılı tutunca başlar, bırakınca biter (fare, dokunmatik ve klavyeyle).
  function basiliTut(b, { basla, birak }) {
    b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture?.(e.pointerId); basla(); });
    for (const o of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(o, () => birak());
    b.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); basla(); } });
    b.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') birak(); });
    b.addEventListener('contextmenu', e => e.preventDefault());
  }
  function ceoKonusBasla() {
    if (!ses || ceoKonusma) return;
    if (!ceoAcikMi) ceoAc();
    ses.sus();
    const b = $('#sohbetMikrofon'), alan = $('#sohbetMetin');
    const onceki = alan.value.trim();
    mikrofonGoster(b, true);
    sohbetHata('');
    ceoKonusma = ses.dinle({
      surekli: true,
      araKonusma: t => { alan.value = (onceki ? onceki + ' ' : '') + t; },
      bitti: t => {
        ceoKonusma = null;
        mikrofonGoster(b, false);
        if (!t.trim()) return;
        if (ceo.bekliyor) { sohbetHata('CEO önceki mesajını düşünüyor; konuşman kutuda, cevabı gelince gönder.'); return; }
        sesleGeldi = true;
        $('#sohbetFormu').requestSubmit();
      },
      hata: h => { sohbetHata(SES_HATA[h] || `Ses tanıma hatası: ${h}`); },
    });
  }
  const ceoKonusBitir = () => ceoKonusma?.bitir();
  function cevabiSeslendir(m) {
    if (!ses || m?.rol !== 'ceo' || !(sesliSohbet || sesliCevap)) return;
    ses.oku(m.metin);
  }

  if (D.ceo) {
    $('#ceoAc').hidden = false;
    await ceoDurumuAl();
    if (ses) {
      $('#sohbetMikrofon').hidden = false;
      $('#sesliCevap').hidden = false;
      const sc = $('#sesliCevap');
      const scGoster = () => { sc.setAttribute('aria-pressed', String(sesliCevap)); sc.textContent = sesliCevap ? '🔊 Sesli cevap' : '🔇 Sessiz'; };
      scGoster();
      // Erkek (Piper) / Kadın (Google Türkçe) ses seçimi.
      const st = $('#sesTuru');
      st.hidden = false;
      const stGoster = () => { st.textContent = ses.tur() === 'kadin' ? '👩 Kadın ses' : '👨 Erkek ses'; st.setAttribute('aria-pressed', String(ses.tur() === 'kadin')); };
      stGoster();
      st.addEventListener('click', () => {
        const yeni = ses.tur() === 'kadin' ? 'erkek' : 'kadin';
        if (yeni === 'kadin' && !ses.kadinVar()) { sohbetHata('Bu tarayıcıda Türkçe kadın sesi yok. Chrome\'da "Google Türkçe" sesi bulunur.'); return; }
        sohbetHata('');
        ses.turSec(yeni);
        stGoster();
        ses.oku('Merhaba, bundan sonra ben konuşacağım.'); // yeni sesi hemen duy
      });
      sc.addEventListener('click', () => {
        sesliCevap = !sesliCevap;
        try { localStorage.setItem('sesliCevap', sesliCevap ? '1' : '0'); } catch {}
        if (!sesliCevap) ses.sus();
        scGoster();
      });
      basiliTut($('#sohbetMikrofon'), { basla: ceoKonusBasla, birak: ceoKonusBitir });
      // Klavyeden bas-konuş: sayfanın neresinde olursan ol, CEO'yla konuşur.
      document.addEventListener('keydown', e => {
        if (!BAS_KONUS.has(e.code) || e.repeat) return;
        e.preventDefault();
        ceoKonusBasla();
      });
      document.addEventListener('keyup', e => { if (BAS_KONUS.has(e.code)) ceoKonusBitir(); });
      window.addEventListener('blur', ceoKonusBitir); // tuş basılıyken pencere değişirse takılı kalmasın
      $('#sesIpucu').hidden = false;
    }
    $('#ceoAc').addEventListener('click', ceoAc);
    $('#ceoKapat').addEventListener('click', ceoKapat);
    $('#ceoPerde').addEventListener('click', ceoKapat);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && ceoAcikMi) ceoKapat(); });
    $('#sohbetFormu').addEventListener('submit', async e => {
      e.preventDefault();
      const metin = $('#sohbetMetin').value.trim();
      if (!metin || ceo.bekliyor) return;
      sesliSohbet = sesleGeldi; // yazarak gönderdiysen sesli sohbet durur
      sesleGeldi = false;
      sohbetHata('');
      $('#sohbetGonder').disabled = true;
      try {
        await ceoPost('/api/ceo/mesaj', { metin });
        $('#sohbetMetin').value = '';
      } catch (err) {
        sohbetHata(err.message);
        $('#sohbetGonder').disabled = false;
      }
    });
    $('#sohbetMetin').addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#sohbetFormu').requestSubmit(); }
    });
    $('#sohbet').addEventListener('click', async e => {
      const b = e.target.closest('button[data-karar]');
      if (!b) return;
      b.parentElement.querySelectorAll('button').forEach(x => { x.disabled = true; });
      sohbetHata('');
      try { await ceoPost(`/api/ceo/oneri/${b.dataset.id}/${b.dataset.karar}`); await ceoDurumuAl(); } catch (err) {
        sohbetHata(err.message);
        b.parentElement.querySelectorAll('button').forEach(x => { x.disabled = false; });
      }
    });
    $('#ceoSifirla').addEventListener('click', async () => {
      if (!confirm('Sohbet temizlensin mi? CEO\'nun şirket belleği silinmez.')) return;
      try { await ceoPost('/api/ceo/sifirla'); await ceoDurumuAl(); } catch (err) { sohbetHata(err.message); }
    });
    akis.addEventListener('ceo', async e => {
      const d = JSON.parse(e.data);
      const yeniCevap = d.mesajlar.length > ceo.mesajlar.length && d.mesajlar.at(-1)?.rol !== 'patron';
      ceo = { ...ceo, ...d };
      if (yeniCevap) { await ceoDurumuAl(); cevabiSeslendir(ceo.mesajlar.at(-1)); } // belleği de tazele
      else sohbetiCiz();
      if (yeniCevap && !ceoAcikMi && !$('#ceoAc .yeni-nokta')) {
        const n = document.createElement('span');
        n.className = 'yeni-nokta';
        $('#ceoAc').prepend(n);
      }
    });
    if (sessionStorageOku('ceoAcik') === '1') { sessionStorageYaz('ceoAcik', ''); ceoAc(); }
  }

  // Görev formunda sesle yazdırma: basılı tutarken söylediğin görev kutusuna yazılır; göndermeden önce bakabilirsin.
  if (ses) {
    const b = $('#gorevMikrofon'), alan = $('#metin');
    let k = null;
    b.hidden = false;
    basiliTut(b, {
      basla: () => {
        if (k) return;
        const onceki = alan.value.trim();
        mikrofonGoster(b, true);
        mesaj('');
        k = ses.dinle({
          surekli: true,
          araKonusma: t => { alan.value = (onceki ? onceki + ' ' : '') + t; },
          bitti: () => { k = null; mikrofonGoster(b, false); alan.focus(); },
          hata: h => mesaj(SES_HATA[h] || `Ses tanıma hatası: ${h}`, true),
        });
      },
      birak: () => k?.bitir(),
    });
  }
}

function sessionStorageOku(k) { try { return sessionStorage.getItem(k); } catch { return null; } }
function sessionStorageYaz(k, v) { try { if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); } catch {} }
