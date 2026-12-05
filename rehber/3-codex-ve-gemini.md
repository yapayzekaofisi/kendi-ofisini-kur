# Codex ve Gemini

Başlangıç ofisinde bütün çalışanlar Claude Code ile çalışır. İstersen bir çalışanı OpenAI'ın Codex'i ile çalıştırabilirsin. Gemini için durum farklı; aşağıda dürüstçe anlattım.

## Bir çalışanı Codex ile çalıştırmak

Codex, ChatGPT aboneliğinle çalışan bir kodlama ajanıdır. Kod yazdıran işlerde iyi sonuç verir.

1. Kur ve giriş yap:

   ```bash
   npm install -g @openai/codex
   codex login
   ```

   `codex login` tarayıcıda ChatGPT hesabınla giriş yapmanı ister.

2. `ofis.ayar.json` içinde Codex'in yerini ve o çalışanın motorunu yaz:

   ```json
   "codexYolu": "codex",
   "calisanlar": [
     { "ad": "Kodcu", "rol": "Yazılımcı", "is": "Küçük betikler ve hesap tabloları için formüller yazar.", "motor": "codex" }
   ]
   ```

   `codexYolu` yazmasan da olur: varsayılanı `codex`, ofis onu PATH'te bulur (Windows'taki `codex.cmd` kısayolu dahil). Bulamazsa tam yolunu yaz. Codex kuruluysa CEO sohbetinde CEO da web sitesi ve kod işleri için Codex çalışanı önerebilir.

3. Ofisi yeniden başlat. Codex çalışanı kendi klasöründe, klasör dışına yazamayan modda (`--sandbox workspace-write`) çalışır; iş tanımı ve ofis kuralları her göreve eklenir.

Genel müdür her zaman Claude'dur; planı o yapar, Codex çalışanına adım verebilir.

## Antigravity (Gemini ile görsel ve reklam işleri)

Google'ın Antigravity uygulamasını kurduysan, onun komut satırı aracı `agy` ile bir çalışanı Gemini'yle çalıştırabilirsin. Ne yapılacağı belli olan, yaratıcılık istemeyen, uzun ya da tekrar eden işler, Google işleri (Ads, Analytics, İşletme Profili, Search Console) ve tarifi belli **görsel üretme** için uygundur.

Önerilen iş bölümü (CEO ve genel müdür buna göre dağıtır):

| Motor | İşleri |
|---|---|
| Claude | Planlama, kod, araştırma, taktik ve strateji, pazarlama |
| Codex | Satışı başlatmak, insan gibi e-posta, müşteriyle sohbet metinleri, fikir bildirmek |
| Antigravity | Basit ve tarifi belli işler, tekrar eden işler, Google işleri, görsel üretme |

1. Antigravity'yi kur, bir kez açıp Google hesabınla giriş yap. Ofis `agy`'yi PATH'te ya da Windows'taki varsayılan yerinde kendisi bulur; bulamazsa ayara `"agyYolu"` yaz.
2. Çalışanın motorunu yaz:

   ```json
   { "ad": "Tasarımcı", "rol": "Görsel Tasarımcı", "is": "Instagram ve Facebook için gönderi görselleri üretir.", "motor": "antigravity" }
   ```

3. Ofisi yeniden başlat. CEO sohbetinde CEO da uygun işler için Antigravity çalışanı önerebilir.

Güvenlik: Antigravity çalışanı **plan modunda** çalışır; hiçbir dosya yazmaz, komut çalıştırmaz, MCP bağlantılarını ve link açmayı kullanamaz. İşini cevap olarak verir, raporu ofis yazar; ürettiği görselleri ofis Antigravity'nin kendi klasöründen alıp çalışanın rapor klasörüne kopyalar. Bu kısıtlar, Antigravity'nin kendi ayarı "Turbo" olsa bile geçerlidir. İnternette arama yapabilir.

## Gemini

Başlangıç ofisi görevleri otomatik olarak Gemini CLI'ye yönlendirmez. Gemini CLI'nin bayrakları ve giriş akışı sık değiştiği için onu ofisin içine, deneyip doğrulayamadığım bir şekilde koymadım; çalışmayan bir kılavuz vermektense bunu açıkça söylemek istedim.

Gemini'yi ofisin yanında ayrı bir yardımcı olarak kullanabilirsin:

```bash
npm install -g @google/gemini-cli
gemini
```

Örneğin bir çalışanın hazırladığı raporu ya da video metnini Gemini'ye okutup ikinci bir göz olarak yazım hatası, eksik bilgi ya da paylaşmaman gereken kişisel bir bilgi var mı diye kontrol ettirebilirsin. Ben kendi ofisimde Gemini'yi böyle bir kontrol için kullanıyorum.
