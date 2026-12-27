# UnderChess

Tarayıcıda çalışan, oda kodlu **1v1 satranç + refleks çatışması** prototipi.
Taşlar klasik kurallarla oynar; bir taş rakibin taşına saldırdığında maç kısa süreliğine kilitlenir ve
savunmacı `360×240` dikdörtgen kutu içinde kırmızı kalbi saldırılardan kaçırmaya çalışır. Oyunun tüm kritik kararları
(oda kodları, gizli mayınlar, hamle doğrulama, can/stun/geri sekme/saldırı kilidi, çatışma sonucu)
Node.js sunucusunda tutulur.

## Hızlı başlangıç

Gereksinim: **Node.js 20+** ve npm.

```bash
npm install
npm run dev
```

Tek komut iki süreci birlikte başlatır:

- Sunucu (Express + Socket.io): `http://127.0.0.1:3001`
- İstemci (Vite + React): **`http://127.0.0.1:5173`** ← oyunu bu adreste açın
- Aynı Wi-Fi/ağdaki başka bir bilgisayar: `http://<bilgisayarın-yerel-IP>:5173` (Vite başlarken `Network` adresini yazar).
  Windows güvenlik duvarı sorarsa Node.js için özel ağlara izin verin.

İki oyuncu için tarayıcıda iki sekme (biri normal, biri gizli pencerede) açın:

1. İlk sekmede **Oda Kur** → 6 haneli oda kodu ekranda görünür.
2. İkinci sekmede **Oda Katıl** → kodu girin; maç otomatik başlar (ilk oyuncu Beyaz, ikinci Siyah).

## Çalıştırma komutları

| Komut | Ne yapar |
| --- | --- |
| `npm run dev` | Tek komut: sunucu (`tsx watch`, 3001) + Vite istemcisi (5173) + `/socket.io` proxy. |
| `npm start` | Üretim: önce `npm run build`, sonra Express `dist/` klasörünü ve Socket.io'yu 3001'de sunar → `http://127.0.0.1:3001` |
| `npm run server` | Yalnızca sunucu (`dist/` mevcutsa onu sunar). |
| `npm run build` | Tip denetimi (`tsc --noEmit`) + Vite üretim derlemesi (`dist/`). |
| `npm run typecheck` | Yalnızca TypeScript denetimi. |
| `npm test` | Saldırı sistemi testleri (`tests/attacks.test.ts`). |
| `npm run gen:assets` | Yer tutucu PNG'leri (`public/assets/`) yeniden üretir. |

Ortam değişkenleri: `PORT` (varsayılan `3001`; `0` veya geçersizse 3001'e düşer), `HOST` (varsayılan `0.0.0.0`; sunucu tüm ağ arayüzlerini dinler). Üretim modunda (`npm start`) başka bir bilgisayar `http://<yerel-IP>:3001` adresini açar; sunucu açılışta yerel ağ adresini yazar. Farklı ağlardan (internet üzerinden) oynamak için projeyi bir sunucuya ya da tünele (ör. Cloudflare Tunnel) yayınlamak gerekir.
`npm run dev` içindeki Vite proxy'si 3001'e bağlıdır; sunucuyu farklı bir portta çalıştıracaksanız `vite.config.ts` içindeki proxy hedefini de güncelleyin.

### İnternete yayınlama

Oyun WebSocket sunucusu ister; Netlify yalnızca statik dosyaları (`dist/`) barındırır. İki yol var:

1. **Tek servis (en kolay):** Projeyi Render/Railway gibi Node çalıştıran bir servise `render.yaml` ile yayınla. Sunucu hem `dist/` hem Socket.io'yu aynı adreste sunar; `VITE_SERVER_URL` gerekmez.
2. **Netlify + ayrı sunucu:** Sunucuyu Render'a yayınla, Netlify'da `VITE_SERVER_URL=https://<sunucu-adresi>` ortam değişkenini gir ve yeniden deploy et. Sunucuda `CLIENT_ORIGIN` boş ya da `*` olmalı (varsayılan).

## Oynanış özeti

- **Giriş:** Açılışta yalnızca **Oda Kur** ve **Oda Katıl** butonları vardır. Bağlantı koparsa sekme kapanmadığı sürece
  `sessionStorage` oturumu ve `sessionKey` ile aynı odaya otomatik geri dönülür.
- **Tahtada seçim:** Önce kendi taşına, sonra hedef kareye tıkla. Yeşil nokta boş kare, halka saldırılabilir hedef,
  kilit simgesi saldırı kilidi demektir.
- **Yan paneller:** Sol panel rakip, sağ panel sizsiniz. Her panelde **Şah canı** ve yalnızca o tarafın o an seçili
  **tek taş kartı** bulunur: taş adı, kalp göstergesi, aktif durum rozetleri (`Stun`, `Geri Sekme`,
  `Aynı Hedefe Saldırı Kilidi`). Tüm taşların listesi gösterilmez; kart yalnızca seçili taşı anlatır.
- **Mayınlar:** İki oyuncu da maç başında orta dört sıraya (32 kare) kendi 3 gizli mayınını yerleştirir ve hazır olur.
  Kendi mayınınız güvenlidir; rakibin mayınına basan taş patlar ve düşer. Rakip mayınları istemciye hiçbir zaman gönderilmez.
- **Taş canları:** Piyon 1, Fil 2, At 3, Kale 3, Vezir 4, Şah 5. Şah çekme/mat kuralı yoktur; Şah'a saldırmak normal
  çatışma başlatır. Piyon son sıraya ulaşınca otomatik Vezir olur.
- **Çatışma (piyon 6.2 sn, fil 6.4 sn, at 6.6 sn, kale 6.2 sn, vezir 6.8 sn, şah 13 sn):** Çatışma başlamadan önce
  3 saniyelik geri sayım (3-2-1) gösterilir; saldırılar ve süre bu sayımdan sonra başlar. Savunmacı masaüstünde `WASD`
  veya ok tuşlarıyla, telefonda yalnızca parmağıyla sürükleyerek kalbi hareket ettirir (ekran yön tuşları kaldırıldı;
  vuruş sonrası ~0.45 sn dokunulmazlık ve yanıp sönme). Vezir saldırısında savunmacının 3 vuruş hakkı vardır.
  Saldırılar `PieceAttackController` sistemiyle taş başına üretilir; her saldırı telegraph → (lock) → active → recovery
  fazlarından geçer: piyon ve fil aynı anda en az 4 saldırı üretir (piyonlar farklı sütunlardan inip çapraz kayar, filler
  çapraz girip kırılma noktasından yön değiştirir); at üç atla aynı anda iner ve iç içe geçen en fazla 3x3 L hedefi gösterir
  (iniş karesinde hitbox açılır), ardından oyuncunun telegraph başındaki karesine en fazla 3 sıçrama dener (sıçramalar arası
  380 ms, canlı takip yok); kale aynı anda 6 kale ile saldırır, her biri küçük kale görseli boyutunda kare hitbox ile kendi
  çizgisinden (3 satır + 3 sütun) geçip 2 sn sonra "!" olmadan aynı çizgiden döner; vezir rastgele bir kenardan "!" ile
  ekrana girip ortaya geçer, ortadan yukarı/aşağı/sağa/sola ve dört çapraza soluk kırmızı yollar işaretler (oyuncu için
  boşluklar kalır), tüm yollar aynı anda parlak kırmızı parlar ve vezir ekrandan hızlıca çıkar; ardından oyuncunun o anki
  konumuna göre seçilen 4 yatay/dikey hareket (her biri ekran dışından girip çıkar), 8 hızlı çapraz atak, son bir çapraz
  geçiş ve başta aralarında boşluk olmayan, ilerledikçe açılan yuvarlak piyon halkası gelir; her hareket bir öncekinden
  hızlıdır. Şah aynı diziyi kullanır ve süresi kadar iki kez tekrarlar ("!" yalnızca ilk girişte görünür). Saldırılar
  tohumludur; aynı tohum mini izlemede de aynı sahneyi üretir. Görsel uyarı katmanı hitbox katmanından ayrıdır.
- **Odadan çıkma:** Maç sırasında üst çubuktaki **Odadan Çık** butonu odayı hemen kapatır ve ana ekrana döner. Rakip, "Rakip odadan ayrıldı. Oda kapatıldı." mesajıyla lobiye döner; 15 dakikalık bekleme olmaz.
- **Sonuçlar:**
  - Savunmacı vurulursa: Piyon/Fil/At/Kale/Vezir tekte düşer, saldıran hedef kareye yerleşir (hedef karede
    savunmacının mayını varsa saldıran da patlar). Şah 1 can kaybeder, düşmez; 0 cana inince maç biter.
  - Savunmacı kaçarsa: saldıran 1 can kaybeder (0'a inerse düşer). At 1 tur **stun** olur; piyonun canı 1 olduğu için
    kaçışta düşer ve stun uygulanacak taş kalmaz. Kale/Vezir/Şah **geri sekme** yapar. Ayrıca başarısız saldırgan,
    sonraki kendi turunda aynı hedefe (`attackerId + targetId + square + expiresTurn`) saldıramaz.
- **Geri sekme yönü:** Saldıran taşın hedefe bakış yönünün bir kare arkası (ör. e4'teki kale e2'ye saldırıp kaçışla
  karşılaşırsa e5'e seker). O kare tahtada yoksa veya doluysa taş eski karesinde kalır.
- **Kilit süresi:** `expiresTurn = ply + 3`. Kilit, saldırganın bir sonraki turu boyunca etkindir; tur ilerleyince temizlenir.
- **Rozetler:** Stun (sarhoş yıldız), Geri Sekme (çift ok), Aynı Hedefe Saldırı Kilidi (kilit) ve canlar PNG'lerin
  içine gömülü değildir; manifestten gelen görsellerin üzerine ayrı katman olarak çizilir.

## Proje yapısı

```text
.
├─ server/
│  ├─ index.ts          # Express + Socket.io olayları, oda yaşam döngüsü, çatışma zamanlayıcısı
│  └─ game.ts           # Sunucu otoritesi: oda, mayın dağıtımı, hamle/çatışma/sonuç motoru
├─ shared/
│  ├─ types.ts          # İstemci/sunucu ortak tipleri ve Socket.io olay sözleşmeleri
│  └─ rules.ts          # Canlar, süreler, taş hareket kuralları, kilit/stun yardımcıları
├─ src/
│  ├─ App.tsx           # Lobi → bekleme → maç ekranı akışı
│  ├─ main.tsx
│  ├─ index.css         # Tailwind v4 + tema, animasyonlar
│  ├─ components/       # Lobby, WaitingRoom, GameScreen, Board, SidePanel, CombatOverlay, CombatArena, telegraphVisuals
│  ├─ game/attacks/     # PieceAttackController tabanı, taş başına saldırılar, doluluk haritası, RNG, dodgeability doğrulayıcısı
│  ├─ game/patterns.ts  # Dışa açık saldırı API'si (buildScene, sceneHitsCircle)
│  └─ lib/              # assets (manifest), sound (Web Audio), useGameSocket (oturum + socket)
├─ tests/attacks.test.ts # Saldırı fazları, sınırlar, sıçrama sınırı, güvenli alan testleri
├─ public/assets/
│  ├─ manifest.json     # Tek asset manifesti
│  ├─ pieces/…          # w_/b_ × pawn, rook, knight, bishop, queen, king
│  ├─ effects/mine_explode.png
│  └─ ui/               # heart_full, heart_empty, badge_stun, badge_lock, badge_recoil
├─ scripts/generate-assets.mjs  # Yer tutucu PNG üretici (sharp + SVG)
├─ vite.config.ts       # React + Tailwind, 5173, /socket.io → 3001 proxy
└─ package.json
```

## PNG asset katmanı ve manifest

Tüm görseller `public/assets/manifest.json` üzerinden okunur. Bir görseli değiştirmek için aynı yola şeffaf arka planlı,
eşit kare tuval (tercihen `256×256`) PNG koymak yeterlidir; farklı dosya adı kullanacaksanız manifestteki yolu güncelleyin.

| Manifest anahtarı | Dosya |
| --- | --- |
| `piece.{w\|b}_{pawn\|rook\|knight\|bishop\|queen\|king}` | `pieces/{w\|b}_{pawn\|rook\|knight\|bishop\|queen\|king}.png` |
| `effect.mine_explode` | `effects/mine_explode.png` |
| `ui.heart_full`, `ui.heart_empty` | `ui/heart_full.png`, `ui/heart_empty.png` |
| `ui.badge_stun`, `ui.badge_lock` | `ui/badge_stun.png`, `ui/badge_lock.png` |
| `ui.badge_recoil` (ek) | `ui/badge_recoil.png` |

- İstemci manifesti `src/lib/assets.tsx` içinde okur; dosya okunamazsa yerleşik varsayılan yolları kullanır.
- Canlar, HP noktaları ve rozetler taş görsellerine gömülmez; ayrı HTML/CSS katmanı olarak çizilir.
- Mevcut PNG'ler `npm run gen:assets` fonksiyonuyla üretilen yer tutuculardır. `manifest.json` içindeki `canvas` alanı
  beklenen tuval boyutunu belgeler.

## Sunucu otoritesi ve güvenlik notları

- Oda kodları 6 haneli ve benzersizdir; her koltuk rastgele `sessionKey` ile eşlenir. Aynı oturumla ikinci bir bağlantı
  gelirse eski soket `session:replaced` ile düşürülür.
- `serializeFor` yalnızca taşları, kilitleri, çatışma anlık görüntüsünü ve bağlantı durumlarını içerir; `mines` alanı hiç
  serileştirilmez. Çatışma sırasında kalp konumu istemciden yalnızca savunmacı için kabul edilir ve yalnızca saldırgana
  yansıtılır.
- Vuruş bildirimi (`combat:hit`) yalnızca savunmacıdan ve süre toleransı içinde kabul edilir. Sonuç, sürenin bitiminden
  `COMBAT_GRACE_MS` (140 ms) sonra sunucuda `resolveCombat` ile hesaplanır.
- Mayın seçimi ağırlıklıdır: kare başına kullanım sayacı, önceki maçta seçilen karelere ek ceza ve maç içinde tekrar yasağı
  uygulanır; böylece aynı kareler sürekli tekrarlanmaz.
- Sıradaki tarafın oynanabilir taşı kalmazsa (ör. tek taş sersemken) tur otomatik atlanır.

## Bilinen sınırlar (prototip)

- Odalar bellek içinde tutulur; sunucu yeniden başlarsa açık odalar ve maçlar kaybolur. Çoklu sunucu/ölçekleme yoktur.
- Oturum `sessionStorage` içindedir: sekmeyi kapatmak oturumu bitirir, sayfayı yenilemek veya bağlantı kopup yeniden
  bağlanmak odaya geri döndürür. Aynı tarayıcıda aynı oturum anahtarını paylaşan iki sekme birbirini devralır.
- Şah çekme/mat, rok ve en passant uygulanmaz. Terfi otomatik Vezir'dir.
- Maç sırasında seyirci, sohbet, ELO/skor veya kalıcı istatistik yoktur.
- Sesler Web Audio ile anında sentezlenir; tarayıcı politikası gereği ilk etkileşimden sonra duyulur (`Ses Açık` düğmesiyle kapatılabilir).
