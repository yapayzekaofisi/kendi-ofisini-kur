// Kütüphane: API anahtarlarının kasası. Anahtarlar SADECE bu bilgisayarda, %LOCALAPPDATA%\yz-ofisi\ altında durur;
// depoya, tarayıcıya ve çalışanlara (alt programlara) gitmez. Panel anahtarın kendisini asla görmez,
// sadece "kayıtlı mı" ve son 4 karakterini görür.
import fs from 'node:fs';
import path from 'node:path';
import { idUret } from './ayar.mjs';

// Bilinen anahtarlar. "kullanilan" true olanı ofis şu an kullanıyor; diğerleri ileride bağlanacak işler için saklanır.
export const BILINEN_ANAHTARLAR = [
  { id: 'gemini', ad: 'Gemini (Google AI Studio)', aciklama: 'Çalışanların sesleri için. Anahtar: aistudio.google.com/apikey', kullanilan: true, dosya: 'gemini-anahtar.txt' },
  { id: 'google-ads', ad: 'Google Ads geliştirici anahtarı', aciklama: 'İleride Google Ads verilerini doğrudan okumak için saklanır.', kullanilan: false },
  { id: 'openai', ad: 'OpenAI', aciklama: 'İleride OpenAI bağlantıları için saklanır.', kullanilan: false },
  { id: 'elevenlabs', ad: 'ElevenLabs', aciklama: 'İleride daha doğal sesler için saklanır.', kullanilan: false },
];

const temiz = v => (typeof v === 'string' ? v.trim() : '');

export class Anahtarlar {
  constructor({ klasor = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'yz-ofisi') : null } = {}) {
    this.klasor = klasor;
    this.dosya = klasor ? path.join(klasor, 'anahtarlar.json') : null;
  }

  _kasa() {
    try { const o = JSON.parse(fs.readFileSync(this.dosya, 'utf8')); return o && typeof o === 'object' ? o : {}; } catch { return {}; }
  }

  _kasaYaz(kasa) {
    fs.mkdirSync(this.klasor, { recursive: true });
    fs.writeFileSync(this.dosya, JSON.stringify(kasa, null, 1), 'utf8');
  }

  oku(id) {
    const b = BILINEN_ANAHTARLAR.find(x => x.id === id);
    if (b?.dosya) { try { return fs.readFileSync(path.join(this.klasor, b.dosya), 'utf8').trim() || null; } catch { return null; } }
    return temiz(this._kasa()[id]?.deger) || null;
  }

  // Panelin gördüğü liste: değer yok, sadece durum ve son 4 karakter.
  liste() {
    if (!this.klasor) return [];
    const kasa = this._kasa();
    const satir = (id, ad, aciklama, kullanilan, ozel) => {
      const d = this.oku(id);
      return { id, ad, aciklama, kullanilan, ozel, kayitli: !!d, son4: d && d.length > 8 ? d.slice(-4) : '' };
    };
    return [
      ...BILINEN_ANAHTARLAR.map(b => satir(b.id, b.ad, b.aciklama, b.kullanilan, false)),
      ...Object.entries(kasa).filter(([id]) => !BILINEN_ANAHTARLAR.some(b => b.id === id))
        .map(([id, v]) => satir(id, temiz(v?.ad) || id, 'Senin eklediğin anahtar; ileride bağlanacak işler için saklanır.', false, true)),
    ];
  }

  kaydet({ id, ad, deger }) {
    if (!this.klasor) throw new Error('Anahtar klasörü bulunamadı.');
    const d = temiz(deger);
    if (d.length < 8 || d.length > 4096 || /\s/.test(d)) throw new Error('Bu bir API anahtarına benzemiyor (boşluksuz, en az 8 karakter olmalı).');
    const bilinen = BILINEN_ANAHTARLAR.find(x => x.id === id);
    const kimlik = bilinen ? bilinen.id : idUret(temiz(ad) || temiz(id));
    if (!bilinen && !temiz(ad) && !temiz(id)) throw new Error('Anahtara bir ad ver.');
    fs.mkdirSync(this.klasor, { recursive: true });
    if (bilinen?.dosya) fs.writeFileSync(path.join(this.klasor, bilinen.dosya), d, 'utf8');
    else {
      const kasa = this._kasa();
      kasa[kimlik] = { ad: bilinen?.ad ?? temiz(ad).slice(0, 60), deger: d };
      this._kasaYaz(kasa);
    }
    return kimlik;
  }

  sil(id) {
    const b = BILINEN_ANAHTARLAR.find(x => x.id === id);
    if (b?.dosya) { fs.rmSync(path.join(this.klasor, b.dosya), { force: true }); return; }
    const kasa = this._kasa();
    if (!(id in kasa)) throw new Error('Anahtar bulunamadı.');
    delete kasa[id];
    this._kasaYaz(kasa);
  }
}
