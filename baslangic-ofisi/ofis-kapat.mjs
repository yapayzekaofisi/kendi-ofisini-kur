// Arka planda çalışan ofisi kapatır (ofis-baslat.mjs'in yazdığı süreç numarasıyla).
// Süren görevler yarıda kalır; ofis yeniden açılınca "Yarıda kaldı" olarak görünür.
// Kullanım: node ofis-kapat.mjs
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ayarOku, ayarDosyasi } from './lib/ayar.mjs';
import { PID_DOSYASI, portAcikMi } from './ofis-baslat.mjs';

const KOK = path.dirname(fileURLToPath(import.meta.url));

// Süreç numarası başka bir programa geçmiş olabilir: sadece hâlâ bir node süreciyse kapat.
function nodeMu(pid) {
  if (process.platform !== 'win32') {
    try { return /node/.test(fs.readFileSync(`/proc/${pid}/comm`, 'utf8')); } catch { return true; } // macOS'ta /proc yok
  }
  const r = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
  return /"node\.exe"/i.test(r.stdout ?? '');
}

const ayar = ayarOku(ayarDosyasi(KOK));
const host = ayar.host === '0.0.0.0' || ayar.host === '::' ? '127.0.0.1' : ayar.host;
let pid = 0;
try { pid = Number(fs.readFileSync(PID_DOSYASI, 'utf8').trim()); } catch {}

if (!(await portAcikMi(ayar.port, host))) {
  fs.rmSync(PID_DOSYASI, { force: true });
  console.log('Ofis zaten kapalı.');
  process.exit(0);
}
if (!pid || !nodeMu(pid)) {
  console.error('Ofis açık ama arka planda başlatılmamış (örneğin bir terminalde npm start ile açılmış). O pencereyi kapatarak ya da Ctrl+C ile kapat.');
  process.exit(2);
}
if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
else { try { process.kill(pid, 'SIGTERM'); } catch {} }
fs.rmSync(PID_DOSYASI, { force: true });
console.log('Ofis kapatıldı.');
