// Testler için sahte Antigravity (agy): gerçek modeli çağırmadan "--output-format json" çıktısını taklit eder.
//   SAHTE_AGY_CEVAP     cevap metni (varsayılan "tamam")
//   SAHTE_AGY_HATA=1    status ERROR döner
//   SAHTE_AGY_KONUSMA   conversation_id (resim kopyalama testi için)
//   SAHTE_AGY_ENGEL=1   denied_actions içine bir komut ekler
//   ARGS_YAZ            aldığı argümanları ve klasörü cevaba JSON olarak yazar
const args = process.argv.slice(2);
const e = process.env;
const istem = args.find(a => a.startsWith('-p='))?.slice(3) ?? '';
const cevap = e.ARGS_YAZ ? JSON.stringify({ args, cwd: process.cwd(), istem }) : (e.SAHTE_AGY_CEVAP ?? 'tamam');
process.stdout.write(JSON.stringify({
  conversation_id: e.SAHTE_AGY_KONUSMA ?? 'sahte-konusma-0001',
  status: e.SAHTE_AGY_HATA ? 'ERROR' : 'SUCCESS',
  response: e.SAHTE_AGY_HATA ? '' : cevap + '\n',
  num_turns: 1,
  ...(e.SAHTE_AGY_ENGEL ? { denied_actions: [{ action: 'command', display_name: 'Bash' }] } : {}),
}) + '\n');
process.exit(e.SAHTE_AGY_HATA ? 1 : 0);
