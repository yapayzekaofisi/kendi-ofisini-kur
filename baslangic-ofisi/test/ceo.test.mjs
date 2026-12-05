import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ayarDenetle, ayarOku, ayarDosyasi } from '../lib/ayar.mjs';
import { GorevKutusu } from '../lib/gorevler.mjs';
import { CeoSohbeti, ceoCevabiCoz, ceoSistemi } from '../lib/ceo.mjs';
import { ofisSunucusu, ayarYenileyici } from '../sunucu.mjs';

const burada = path.dirname(fileURLToPath(import.meta.url));
const SAHTE_CLAUDE = path.join(burada, '..', 'test-sahte', 'sahte-claude.mjs');
const gecici = ad => fs.mkdtempSync(path.join(os.tmpdir(), ad));

async function ortamla(degisken, fn) {
  const eski = {};
  for (const [k, v] of Object.entries(degisken)) { eski[k] = process.env[k]; process.env[k] = v; }
  try { return await fn(); } finally {
    for (const k of Object.keys(degisken)) { if (eski[k] === undefined) delete process.env[k]; else process.env[k] = eski[k]; }
  }
}

const HAM = { ofisAdi: 'Deneme Ofisi', patron: 'Ali', calisanlar: [{ ad: 'Yazar', is: 'metin yazar' }] };

function ofis({ claudeYolu = SAHTE_CLAUDE } = {}) {
  const kok = gecici('ofis-ceo-');
  fs.writeFileSync(path.join(kok, 'ofis.ayar.json'), JSON.stringify(HAM));
  const ayar = ayarOku(path.join(kok, 'ofis.ayar.json'));
  const kutu = new GorevKutusu({ kok, ayar, claudeYolu, veriDosyasi: path.join(kok, 'veri', 'gorevler.json') });
  let yenilendi = 0;
  const ceo = new CeoSohbeti({ kok, ayar, kutu, claudeYolu, ayarYenile: ayarYenileyici({ kok, ayar, kutu, yenilendi: () => yenilendi++ }) });
  return { kok, ayar, kutu, ceo, yenilendi: () => yenilendi };
}

// CEO cevabı gelene (bekliyor=false olana) kadar bekler.
const cevapBekle = (ceo, ms = 10000) => new Promise((ok, red) => {
  const t = setTimeout(() => red(new Error('CEO cevap vermedi')), ms);
  const bak = d => { if (!d.bekliyor) { clearTimeout(t); ceo.off('degisti', bak); ok(ceo.mesajlar.at(-1)); } };
  ceo.on('degisti', bak);
});

const ceoJson = o => JSON.stringify(o);

test('ceoCevabiCoz: JSON cevabı, belleği ve öneriyi okur; bozuk alanları eler', () => {
  const c = ceoCevabiCoz('```json\n' + ceoJson({
    cevap: 'Anladım.', bellegeEkle: ['Firma A: Instagram var', '', 5],
    oneri: { ozet: 'Sosyal medya ekibi', ekle: [{ ad: 'Sosyalci', rol: 'Sosyal Medya', is: 'gönderi taslağı hazırlar', ekip: 'Firma A', web: true }, { ad: '', is: 'x' }],
      cikar: ['genel-mudur', 'Yazar'], gorevler: [{ hedef: 'yazar', metin: 'Tanıtım yaz' }, { metin: '' }] },
  }) + '\n```');
  assert.equal(c.cevap, 'Anladım.');
  assert.deepEqual(c.bellegeEkle, ['Firma A: Instagram var']);
  assert.equal(c.oneri.ekle.length, 1);
  assert.deepEqual(c.oneri.ekle[0], { ad: 'Sosyalci', rol: 'Sosyal Medya', is: 'gönderi taslağı hazırlar', kat: '', ekip: 'Firma A', web: true });
  assert.deepEqual(c.oneri.cikar, ['yazar'], 'genel müdür çıkarılamaz');
  assert.deepEqual(c.oneri.gorevler, [{ hedef: 'yazar', metin: 'Tanıtım yaz' }]);
});

test('ceoCevabiCoz: JSON değilse metnin tamamı cevap olur, boş öneri yok sayılır', () => {
  assert.deepEqual(ceoCevabiCoz('Merhaba patron'), { cevap: 'Merhaba patron', bellegeEkle: [], oneri: null });
  assert.equal(ceoCevabiCoz(ceoJson({ cevap: 'x', oneri: { ozet: 'boş', ekle: [], cikar: [], gorevler: [] } })).oneri, null);
});

test('ceoSistemi çalışanları, belleği ve dürüstlük kuralını içerir', () => {
  const { ayar } = ayarDenetle({ ...HAM, calisanlar: [{ ad: 'Yazar', is: 'metin yazar', ekip: 'Firma A' }] });
  const s = ceoSistemi(ayar, '- Firma A: web sitesi var');
  assert.match(s, /yazar: Yazar \(Yazar\) \[kat: Genel \(ortak\)\] \[ekip: Firma A\]/);
  const katli = ceoSistemi(ayarDenetle({ ...HAM, katlar: ['Firma B'], calisanlar: [{ ad: 'Webci', is: 'site', kat: 'Firma B' }] }).ayar, '');
  assert.match(katli, /1\. kat: Firma B \(müdürü: Firma B Müdürü\)/);
  assert.match(katli, /webci: Webci \(Webci\) \[kat: Firma B\]/);
  assert.match(katli, /"yeniKatlar"/);
  assert.match(s, /Firma A: web sitesi var/);
  assert.match(s, /Sahte hesap/);
  assert.match(s, /SADECE şu biçimde JSON/);
});

test('mesaja CEO cevap verir; bellek ve sohbet diske yazılır, yeniden açılınca geri gelir', async () => {
  const { kok, ayar, kutu, ceo } = ofis();
  const cevap = ceoJson({ cevap: 'Firma A için not aldım. Kaç hesabın var?', bellegeEkle: ['Firma A: kafe işi'] });
  const son = await ortamla({ SAHTE_PLAN: cevap }, async () => {
    const bekle = cevapBekle(ceo);
    const m = ceo.mesajGonder('Firma A diye bir işim var');
    assert.equal(m.rol, 'patron');
    assert.equal(ceo.bekliyor, true);
    return bekle;
  });
  assert.equal(son.rol, 'ceo');
  assert.equal(son.metin, 'Firma A için not aldım. Kaç hesabın var?');
  assert.deepEqual(son.ogrendi, ['Firma A: kafe işi']);
  assert.match(ceo.bellek(), /Firma A: kafe işi/);
  assert.equal(kutu.durumlar()['genel-mudur'].durum, 'bosta');
  const yeni = new CeoSohbeti({ kok, ayar, kutu, claudeYolu: SAHTE_CLAUDE });
  assert.deepEqual(yeni.mesajlar.map(m => m.rol), ['patron', 'ceo']);
});

test('CEO cevap yazarken ikinci mesaj reddedilir; boş mesaj hata verir', async () => {
  const { ceo } = ofis();
  assert.throws(() => ceo.mesajGonder('   '), /boş/);
  await ortamla({ SAHTE_PLAN: ceoJson({ cevap: 'tamam' }), SAHTE_BEKLE: '1' }, async () => {
    const bekle = cevapBekle(ceo);
    ceo.mesajGonder('bir');
    assert.throws(() => ceo.mesajGonder('iki'), /düşünüyor/);
    await bekle;
  });
  assert.doesNotThrow(() => ceo.sifirla());
  assert.equal(ceo.mesajlar.length, 0);
});

test('Claude Code yoksa ya da giriş yapılmamışsa sohbete anlaşılır hata düşer', async () => {
  const yok = ofis({ claudeYolu: path.join(os.tmpdir(), 'olmayan-claude.exe') }).ceo;
  const b1 = cevapBekle(yok);
  yok.mesajGonder('merhaba');
  assert.match((await b1).metin, /Claude Code bulunamadı/);

  const { ceo } = ofis();
  const m = await ortamla({ SAHTE_HATA: 'giris' }, () => { const b = cevapBekle(ceo); ceo.mesajGonder('merhaba'); return b; });
  assert.equal(m.rol, 'sistem');
  assert.match(m.metin, /giriş yap/);
});

test('onaylanan öneri çalışanı ayara ekler, ofisi yeniler ve görevi başlatır', async () => {
  const { kok, ayar, kutu, ceo, yenilendi } = ofis();
  const oneri = {
    ozet: 'Firma A sosyal medya', ekle: [{ ad: 'Sosyalci', rol: 'Sosyal Medya Uzmanı', is: 'Instagram gönderi taslakları hazırlar', ekip: 'Firma A', web: true }],
    cikar: [], gorevler: [{ hedef: 'sosyalci', metin: 'Bu hafta için 3 gönderi taslağı hazırla' }],
  };
  const m = await ortamla({ SAHTE_PLAN: ceoJson({ cevap: 'Bir sosyal medya uzmanı öneriyorum.', oneri }) }, () => {
    const b = cevapBekle(ceo); ceo.mesajGonder('Instagram için yardım lazım'); return b;
  });
  assert.equal(m.oneri.ozet, 'Firma A sosyal medya');
  const sonuc = await ortamla({ SAHTE_RAPOR: 'taslaklar hazır' }, () => ceo.oneriKarari(m.id, true));
  assert.equal(sonuc.gorevler.length, 1);
  assert.equal(yenilendi(), 1);
  const dosya = JSON.parse(fs.readFileSync(ayarDosyasi(kok), 'utf8'));
  assert.deepEqual(dosya.calisanlar.map(c => c.ad), ['Yazar', 'Sosyalci']);
  assert.equal(dosya.calisanlar[1].ekip, 'Firma A');
  assert.deepEqual(ayar.calisanlar.map(c => c.id), ['yazar', 'sosyalci'], 'çalışan ofis güncellendi');
  assert.ok(fs.existsSync(path.join(kok, 'calisanlar', 'sosyalci', 'CLAUDE.md')), 'iş tanımı yazıldı');
  assert.equal(kutu.durumlar().sosyalci.durum, 'bosta');
  assert.equal(kutu.bul(sonuc.gorevler[0]).hedef, 'sosyalci');
  assert.throws(() => ceo.oneriKarari(m.id, true), /zaten karar/);
  assert.equal(ceo.mesajlar.find(x => x.id === m.id).oneri.karar, 'onaylandi');
});

test('CEO Codex çalışanı önerebilir; Codex varsa motor ayara yazılır, yoksa Claude ile eklenir', async () => {
  const SAHTE_CODEX = path.join(burada, '..', 'test-sahte', 'sahte-codex.mjs');
  for (const [codexYolu, beklenen] of [[SAHTE_CODEX, 'codex'], [path.join(os.tmpdir(), 'olmayan-codex.exe'), undefined]]) {
    const { kok, ayar, ceo } = ofis();
    ayar.codexYolu = codexYolu;
    const oneri = { ozet: 'site', ekle: [{ ad: 'Webci', rol: 'Web Uzmanı', is: 'site düzeltir', web: true, motor: 'codex' }], cikar: [], gorevler: [] };
    const m = await ortamla({ SAHTE_PLAN: ceoJson({ cevap: 'öneri', oneri }) }, () => { const b = cevapBekle(ceo); ceo.mesajGonder('site'); return b; });
    assert.equal(m.oneri.ekle[0].motor, 'codex');
    ceo.oneriKarari(m.id, true);
    const eklenen = JSON.parse(fs.readFileSync(ayarDosyasi(kok), 'utf8')).calisanlar[1];
    assert.equal(eklenen.motor, beklenen);
    assert.equal(eklenen.web, beklenen ? undefined : true, 'Codex çalışanında internet işareti yok');
  }
  assert.match(ceoSistemi({ ...ayarDenetle(HAM).ayar }, '', { codex: true }), /"motor":"codex"/);
  assert.match(ceoSistemi({ ...ayarDenetle(HAM).ayar }, '', { codex: false }), /yalnız Claude var/);
  const agy = ceoSistemi({ ...ayarDenetle(HAM).ayar }, '', { antigravity: true });
  assert.match(agy, /"motor":"antigravity"/);
  assert.match(agy, /Google Ads[\s\S]*görsel üretme/);
  assert.match(agy, /uzun süren ve tekrar eden/);
  assert.doesNotMatch(agy, /"motor":"codex"/);
  assert.equal(ceoCevabiCoz(ceoJson({ cevap: 'x', oneri: { ekle: [{ ad: 'A', is: 'b', motor: 'antigravity' }, { ad: 'B', is: 'c', motor: 'uydurma' }] } })).oneri.ekle.map(c => c.motor).join(','), 'antigravity,');
});

test('reddedilen öneri hiçbir şeyi değiştirmez; süren görev varken çalışan değişikliği bekletilir', async () => {
  const { kok, ceo, kutu } = ofis();
  const oneri = { ozet: 'x', ekle: [{ ad: 'Reklamcı', rol: 'Ads', is: 'reklam önerir' }], cikar: [], gorevler: [] };
  const iste = () => ortamla({ SAHTE_PLAN: ceoJson({ cevap: 'öneri', oneri }) }, () => { const b = cevapBekle(ceo); ceo.mesajGonder('reklam'); return b; });
  const m1 = await iste();
  ceo.oneriKarari(m1.id, false);
  assert.equal(ceo.mesajlar.find(x => x.id === m1.id).oneri.karar, 'reddedildi');
  assert.deepEqual(JSON.parse(fs.readFileSync(ayarDosyasi(kok), 'utf8')).calisanlar.map(c => c.ad), ['Yazar']);

  const m2 = await iste();
  await ortamla({ SAHTE_RAPOR: 'ok', SAHTE_BEKLE: '1' }, async () => {
    const g = kutu.olustur({ metin: 'uzun iş', hedef: 'yazar' });
    assert.throws(() => ceo.oneriKarari(m2.id, true), /süren görevler/);
    await new Promise(ok => { const bak = x => { if (x.id === g.id && x.durum === 'bitti') { kutu.off('gorev', bak); ok(); } }; kutu.on('gorev', bak); });
  });
  assert.equal(ceo.mesajlar.find(x => x.id === m2.id).oneri.karar, undefined, 'karar verilmedi, sonra onaylanabilir');
  ceo.oneriKarari(m2.id, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(ayarDosyasi(kok), 'utf8')).calisanlar.map(c => c.ad), ['Yazar', 'Reklamcı']);
});

test('çalışanlar şirket belleğini görev girdisinde alır', async () => {
  const { kok, kutu } = ofis();
  fs.mkdirSync(path.join(kok, 'veri'), { recursive: true });
  fs.writeFileSync(path.join(kok, 'veri', 'sirket-bellegi.md'), '- Firma A: bahçe sulama sistemleri');
  const g = await ortamla({ SAHTE_RAPOR: 'ok', GIRDI_YAZ: '1' }, () => new Promise(ok => {
    const bak = x => { if (x.durum === 'bitti') { kutu.off('gorev', bak); ok(x); } };
    kutu.on('gorev', bak);
    kutu.olustur({ metin: 'Yaz', hedef: 'yazar' });
  }));
  assert.match(g.adimlar[0].rapor, /Şirket bilgisi[\s\S]*bahçe sulama/);
});

test('sunucu CEO uçları: durum, mesaj, öneri kararı, sıfırlama', async () => {
  const { kok, ayar, kutu, ceo } = ofis();
  const sunucu = ofisSunucusu({ kok, ayar, kutu, ceo, publicKlasoru: kok });
  await new Promise(ok => sunucu.listen(0, '127.0.0.1', ok));
  const u = `http://127.0.0.1:${sunucu.address().port}`;
  const post = (yol, govde) => fetch(u + yol, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(govde) });
  try {
    assert.equal((await (await fetch(u + '/api/durum')).json()).ceo, true);
    assert.deepEqual((await (await fetch(u + '/api/ceo')).json()).mesajlar, []);
    assert.equal((await post('/api/ceo/mesaj', { metin: ' ' })).status, 400);
    const m = await ortamla({ SAHTE_PLAN: ceoJson({ cevap: 'Selam', oneri: { ozet: 'g', ekle: [], cikar: [], gorevler: [{ hedef: 'yazar', metin: 'yaz' }] } }) }, async () => {
      const b = cevapBekle(ceo);
      const r = await post('/api/ceo/mesaj', { metin: 'Merhaba' });
      assert.equal(r.status, 202);
      return b;
    });
    assert.equal((await post(`/api/ceo/oneri/${m.id}/reddet`, {})).status, 200);
    assert.equal((await post(`/api/ceo/oneri/${m.id}/onayla`, {})).status, 400, 'ikinci karar');
    assert.equal((await post('/api/ceo/oneri/999/onayla', {})).status, 400);
    assert.equal((await post('/api/ceo/sifirla', {})).status, 200);
    assert.deepEqual((await (await fetch(u + '/api/ceo')).json()).mesajlar, []);
  } finally {
    sunucu.closeAllConnections?.();
    sunucu.close();
  }
  const ceosuz = ofisSunucusu({ kok, ayar, kutu, publicKlasoru: kok });
  await new Promise(ok => ceosuz.listen(0, '127.0.0.1', ok));
  try {
    assert.equal((await fetch(`http://127.0.0.1:${ceosuz.address().port}/api/ceo`)).status, 404);
  } finally { ceosuz.close(); }
});

test('iş bölümü: Claude strateji ve kod, Codex satış ve e-posta, Antigravity uzun/tekrar eden ve Google işleri', async () => {
  const { motorIsBolumu } = await import('../lib/ceo.mjs');
  const t = motorIsBolumu({ codex: true, antigravity: true });
  assert.match(t, /Claude[^\n]*planlama, kod yazma, araştırma, taktik ve strateji, pazarlama/);
  assert.match(t, /Codex[^\n]*satışı başlatır[^\n]*e-posta/);
  assert.match(t, /Antigravity[^\n]*yaratıcılık gerektirmeyen[^\n]*tekrar eden[^\n]*Google Ads/);
  assert.match(t, /Yaratıcı ya da strateji isteyen işi ona verme/);
});

test('genel müdürün planında çalışanların motoru ve iş bölümü yer alır', async () => {
  const { planSistemi } = await import('../lib/gorevler.mjs');
  const { ayar } = ayarDenetle({ ...HAM, calisanlar: [{ ad: 'Stratejist', is: 'strateji' }, { ad: 'Satışçı', is: 'e-posta', motor: 'codex' }, { ad: 'Googlecı', is: 'ads', motor: 'antigravity' }] });
  const s = planSistemi(ayar, '', { codex: true, antigravity: true });
  assert.match(s, /satisci: Satışçı \(Satışçı\) \[Codex\]/);
  assert.match(s, /googleci: Googlecı \(Googlecı\) \[Antigravity\]/);
  assert.match(s, /iş bölümü/);
  assert.doesNotMatch(planSistemi(ayarDenetle(HAM).ayar), /iş bölümü/, 'tek motorlu ofiste gereksiz');
});

test('onaylanan öneri yeni kat açar, çalışanı katına koyar, görevi o katın müdürüne verir; ayar yerel dosyaya yazılır', async () => {
  const { kok, ayar, kutu, ceo } = ofis();
  const oneri = {
    ozet: 'Firma B katı', yeniKatlar: ['Firma B'],
    ekle: [{ ad: 'Webci', rol: 'Web', is: 'site', kat: 'firma b' }, { ad: 'Grafikçi', rol: 'Tasarım', is: 'görsel', kat: 'Genel' }],
    cikar: [], gorevler: [{ hedef: 'otomatik', kat: 'Firma B', metin: 'Siteyi incele' }],
  };
  const m = await ortamla({ SAHTE_PLAN: ceoJson({ cevap: 'Kat öneriyorum', oneri }) }, () => { const b = cevapBekle(ceo); ceo.mesajGonder('Firma B diye işim var'); return b; });
  assert.deepEqual(m.oneri.yeniKatlar, ['Firma B']);
  const sonuc = await ortamla({ SAHTE_PLAN: '{"ozet":"x","adimlar":[{"birim":"webci","gorev":"incele"}]}', SAHTE_RAPOR: 'ok' }, () => ceo.oneriKarari(m.id, true));
  assert.ok(fs.existsSync(path.join(kok, 'ofis.ayar.yerel.json')), 'yerel dosya');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(kok, 'ofis.ayar.json'), 'utf8')), HAM, 'örnek ayar değişmedi');
  const yerel = JSON.parse(fs.readFileSync(path.join(kok, 'ofis.ayar.yerel.json'), 'utf8'));
  assert.deepEqual(yerel.katlar, ['Firma B']);
  assert.deepEqual(yerel.calisanlar.map(c => [c.ad, c.kat ?? '']), [['Yazar', ''], ['Webci', 'Firma B'], ['Grafikçi', '']]);
  assert.deepEqual(ayar.katlar.map(k => k.ad), ['Firma B']);
  assert.equal(kutu.durumlar()['mudur-firma-b'].durum, 'bosta', 'müdürün masası var');
  const g = kutu.bul(sonuc.gorevler[0]);
  assert.equal(g.kat, 'Firma B');
  assert.equal(g.planlayan, 'mudur-firma-b');
});

test('kat görevi: müdür sadece o katın ve ortak çalışanların listesini görür; ortak çalışan işin adını bilir', async () => {
  const { kutu, ayar } = ofis();
  ayar.katlar = ayarDenetle({ ...HAM, katlar: ['A', 'B'] }).ayar.katlar;
  ayar.calisanlar = ayarDenetle({ ...HAM, katlar: ['A', 'B'], calisanlar: [{ ad: 'Ortak', is: 'x' }, { ad: 'Ali', is: 'x', kat: 'A' }, { ad: 'Bora', is: 'x', kat: 'B' }] }).ayar.calisanlar;
  kutu.calisanlarDegisti();
  const bitir = metin => new Promise(ok => {
    const bak = g => { if (['bitti', 'hata'].includes(g.durum)) { kutu.off('gorev', bak); ok(structuredClone(g)); } };
    kutu.on('gorev', bak);
    kutu.olustur(metin);
  });
  // Müdür, başka katın çalışanını (bora) seçse bile plan o adımı atar.
  const g = await ortamla({ SAHTE_PLAN: '{"ozet":"p","adimlar":[{"birim":"bora","gorev":"x"},{"birim":"ortak","gorev":"ortak iş"}]}', SAHTE_RAPOR: 'ok', GIRDI_YAZ: '1' },
    () => bitir({ metin: 'A işi', hedef: 'mudur-a' }));
  assert.equal(g.durum, 'bitti', g.hata);
  assert.equal(g.kat, 'A');
  assert.deepEqual(g.adimlar.map(a => a.birim), ['ortak']);
  assert.match(g.adimlar[0].rapor, /Bu görev "A" işi için/);
  assert.throws(() => kutu.olustur({ metin: 'x', kat: 'Olmayan' }), /Bilinmeyen kat/);
  const d = kutu.olustur({ metin: 'doğrudan', hedef: 'ali' });
  assert.equal(d.kat, 'A', 'çalışana doğrudan verilen görev onun katına yazılır');
});
