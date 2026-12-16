# Perfusion iOS — Screenshots, Icons & Visual Assets Inventory

**Audit Date:** 2026-12-16  
**Audit Mode:** Read-only repository scan (exact pixel dimensions verified via `file` binary header inspection; zero images generated or modified)  

---

## 1. Verified Mobile App Icons & Launch Screen Assets (`artifacts/perfusion-mobile/assets/images/`)

| File Path | Dimensions (px) | Format / Color | Size | Role in `app.json` / App |
| :--- | :--- | :--- | :---: | :--- |
| `artifacts/perfusion-mobile/assets/images/icon.png` | **1024 × 1024** | PNG, 8-bit RGB (no alpha) | 901,717 B | Primary iOS & Expo app icon (`app.json` line 7: `"icon"`) — meets Apple's 1024×1024 opaque PNG requirement |
| `artifacts/perfusion-mobile/assets/images/perfusion-splash-mark.png` | **1024 × 1024** | PNG, 8-bit RGBA | 29,821 B | `expo-splash-screen` plugin image (`app.json` line 92) & `expo-notifications` icon (`app.json` line 106) |
| `artifacts/perfusion-mobile/assets/images/splash.png` | **1024 × 1024** | PNG, 16-bit RGB | 499,388 B | Legacy/alternate splash asset |
| `artifacts/perfusion-mobile/assets/images/adaptive-icon-foreground.png` | **1024 × 1024** | PNG, 8-bit RGBA | 22,660 B | Android adaptive icon foreground (`app.json` line 52) |
| `artifacts/perfusion-mobile/assets/images/adaptive-icon-background.png` | **1024 × 1024** | PNG, 8-bit RGB | 7,275 B | Android adaptive icon background (`app.json` line 53) |
| `artifacts/perfusion-mobile/assets/images/icon-rounded.png` | **256 × 256** | PNG, 8-bit RGBA | 58,060 B | Expo web favicon (`app.json` line 78) |
| `artifacts/perfusion-mobile/assets/images/perfusion-logo-welcome.png` | **557 × 283** | PNG, 8-bit RGBA | 8,007 B | In-app welcome/branded loading logo |
| `artifacts/perfusion-mobile/assets/images/perfusion-logo-white-launch.png` | **846 × 254** | PNG, 8-bit gray+alpha | 41,122 B | Launch screen white wordmark |
| `artifacts/perfusion-mobile/assets/images/perfusion-logo-white.png` | **1536 × 1024** | PNG, 8-bit RGBA | 74,295 B | All-white Perfusion logo |

---

## 2. Verified High-Res Brand, Store & Promotional Assets (`attached_assets/` & `artifacts/perfusion-web/public/`)

| File Path | Dimensions (px) | Format | Size | Notes |
| :--- | :--- | :--- | :---: | :--- |
| `attached_assets/perfusion-app-icon-2048-HD_1791146224543.png` | **2048 × 2048** | PNG RGBA | 95,784 B | High-res master app icon (contains alpha — flatten before App Store use) |
| `attached_assets/perfusion-app-icon-1024-HD_1791146224562.png` | **1024 × 1024** | PNG RGBA | 41,071 B | 1024×1024 HD icon variant |
| `attached_assets/perfusion-app-icon-1024_1790702603037.png` | **1024 × 1024** | PNG RGBA | 105,172 B | Earlier 1024×1024 icon variant |
| `attached_assets/perfusion-splash-screen-FINAL_1790799662463.png` | **1170 × 2532** | PNG RGB | 632,954 B | iPhone 12/13/14 portrait splash graphic (1170×2532) |
| `attached_assets/perfusion-google-play-feature-graphic-1024x500.png` | **1024 × 500** | PNG RGB | 356,756 B | Google Play Store feature graphic (Android) |
| `attached_assets/perfusion-google-play-icon-512.png` | **512 × 512** | PNG RGBA | 23,329 B | Google Play Store 512×512 icon (Android) |
| `attached_assets/generated_images/perfusion-feature-background.png` | **1024 × 1024** | PNG RGB | 1,027,402 B | Generated promotional background |
| `artifacts/perfusion-web/public/apple-touch-icon.png` | **180 × 180** | PNG RGBA | 7,106 B | Web iOS home-screen touch icon |
| `artifacts/perfusion-web/public/brand/perfusion-app-icon.png` | **1024 × 1024** | PNG RGBA | 41,071 B | Web brand copy of app icon |
| `artifacts/perfusion-web/public/opengraph.jpg` | **1280 × 720** | JPEG | 74,290 B | Social / OpenGraph preview image |

---

## 3. Verified Screenshots & Videos Found in Repository

### Mobile Audit Preview Screenshot
- `artifacts/perfusion-mobile/audit/login-preview.jpg` — **402 × 874** (JPEG, 23,751 B) — automated mobile web preview capture of login screen (not App Store resolution).

### Attached Mobile / Device Screenshots (`attached_assets/`)
None of the screenshots in `attached_assets/` are packaged as formal App Store Connect promotional screenshots (e.g., 1290×2796 for iPhone 6.7" or 1320×2868 for iPhone 6.9"). Verified mobile-proportioned captures present are:
- `attached_assets/perfusion-splash-screen-FINAL_1790799662463.png` — **1170 × 2532** (PNG RGB) — iPhone splash design
- `attached_assets/Screenshot_20260520_174049_Expo_Go_1779279124521.jpg` — **1080 × 2340** (Android Expo Go screenshot)
- `attached_assets/Screenshot_20260405_235838_Chrome_1775413741755.jpg` — **1080 × 2340** (Android Chrome screenshot)
- `attached_assets/Screenshot_20260516_191339_Chrome_1778939643259.jpg` — **1080 × 2340** (Android Chrome screenshot)
- `attached_assets/Screenshot_2026-10-03_130111_1791015831593.png` — **720 × 1600** (Android screenshot)
- `attached_assets/preview_1778502182962.webp` — **724 × 1568** (WebP mobile preview)
- Additional desktop/web/reference screenshots exist in `attached_assets/` (e.g., `1920×1140`, `2880×1800`, `1366×768`) used during development and design review.

### Video Files Found in Repository (`attached_assets/`)
- `attached_assets/perfusion_video_h264.mp4` (2,389,288 B, MP4)
- `attached_assets/perfusion_video_h264_silent.mp4` (2,208,057 B, MP4)
- `attached_assets/perfusion_video-1_1769634211154.mp4` (3,796,045 B, MP4)
- `attached_assets/perfusion_video-1_1769634248549.mp4` (3,796,045 B, MP4)
- Several `WhatsApp_Video_*.mp4` files (internal bug/feature screen recordings from development, **not** formatted App Store App Previews).

---

## 4. Information Unavailable from the Repository

- **Official App Store Connect iPhone Screenshots** (6.9" / 6.7" / 6.5" / 5.5" display sets) actually uploaded to App Store Connect for Version 1.0.0 — **none exist in this repository**.
- **Official App Store Preview Videos** (if any were uploaded to App Store Connect).
- **Marketing / framed store graphics** for iOS (only Android Google Play feature graphic `1024×500` and `512×512` icon are present in `attached_assets/`).
