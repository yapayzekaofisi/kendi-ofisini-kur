// Ofisi arka planda (pencere açmadan) başlatır ve tarayıcıda açar. Ofis zaten açıksa sadece tarayıcıyı açar.
// Windows'ta masaüstündeki "Yapay Zeka Ofisi" kısayolu bunu "Ofisi Ac.vbs" üzerinden çalıştırır.
// Kullanım: node ofis-baslat.mjs   (kapatmak için: node ofis-kapat.mjs)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ayarOku, ayarDosyasi } from './lib/ayar.mjs';

const KOK = path.dirname(fileURLToPath(import.meta.url));
const VERI = path.join(KOK, 'veri');
export const PID_DOSYASI = path.join(VERI, 'sunucu.pid');
const GUNLUK = path.join(VERI, 'sunucu.log');

export function portAcikMi(port, host = '127.0.0.1', ms = 800) {
  return new Promise(ok => {
    const s = net.connect({ port, host });
    const bitir = v => { s.destroy(); ok(v); };
    s.setTimeout(ms, () => bitir(false));
    s.once('connect', () => bitir(true));
    s.once('error', () => bitir(false));
  });
}

function tarayicidaAc(adres) {
  if (process.platform === 'win32') {
    // "Uygulama penceresi" (adres çubuğu yok): önce Chrome, yoksa Edge, o da yoksa varsayılan tarayıcı.
    const yer = (kok, ...p) => process.env[kok] && path.join(process.env[kok], ...p);
    const tarayici = [
      yer('ProgramFiles', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      yer('ProgramFiles(x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      yer('LOCALAPPDATA', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      yer('ProgramFiles(x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      yer('ProgramFiles', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ].find(d => d && fs.existsSync(d));
    if (tarayici) spawn(tarayici, [`--app=${adres}`, '--start-maximized'], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
    else spawn('cmd', ['/c', 'start', '', adres], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } else {
    spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [adres], { detached: true, stdio: 'ignore' }).unref();
  }
}

async function main() {
  const ayar = ayarOku(ayarDosyasi(KOK));
  const host = ayar.host === '0.0.0.0' || ayar.host === '::' ? '127.0.0.1' : ayar.host;
  const adres = `http://${host}:${ayar.port}`;

  if (!(await portAcikMi(ayar.port, host))) {
    fs.mkdirSync(VERI, { recursive: true });
    const fd = fs.openSync(GUNLUK, 'a');
    fs.writeSync(fd, `\n--- ${new Date().toISOString()} ofis başlatılıyor ---\n`);
    const c = spawn(process.execPath, [path.join(KOK, 'sunucu.mjs')], { cwd: KOK, detached: true, windowsHide: true, stdio: ['ignore', fd, fd] });
    fs.writeFileSync(PID_DOSYASI, String(c.pid));
    c.unref();
    let acildi = false;
    for (let i = 0; i < 40 && !acildi; i++) {
      await new Promise(r => setTimeout(r, 250));
      acildi = await portAcikMi(ayar.port, host);
      if (c.exitCode !== null) break;
    }
    if (!acildi) {
      console.error(`Ofis açılamadı. Ayrıntı: ${GUNLUK}`);
      process.exit(1);
    }
  }
  if (!process.env.OFIS_TARAYICI_ACMA) tarayicidaAc(adres);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(e.message); process.exit(1); });
}
