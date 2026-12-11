OmniBoard — DirectAdmin (HTML + PHP) Upload Guide
===================================================

This folder (`directadmin-php/`) is a standalone HTML + PHP build of OmniBoard
meant for standard DirectAdmin shared hosting (Apache/LiteSpeed + PHP 7.4+/8.x
with cURL enabled — no Node.js needed). The Node.js version in `client/` and
`server/` stays completely separate.

1. BUILD LATEST STATIC FILES (from project root)
------------------------------------------------
Run:
  npm run build:directadmin

This updates `directadmin-php/index.html` and `directadmin-php/assets/` cleanly
without touching `api.php`, `.htaccess`, `config.example.php`, or `config.php`.

2. UPLOAD TO DIRECTADMIN
------------------------
Upload ALL contents inside `directadmin-php/` (including hidden `.htaccess`)
into:
  public_html/omniboard/

Files that should be inside `public_html/omniboard/`:
  - index.html
  - assets/              (JS, CSS, fonts, PDF.js worker)
  - api.php              (PHP backend proxy for Gemini / OpenAI / Web Search)
  - .htaccess            (MIME type for .mjs, header forwarding, protects config.php)
  - config.example.php   (optional template)

Then open:
  https://your-domain.com/omniboard/

3. API KEYS (TWO OPTIONS)
-------------------------
- Option A (No server config needed): Users click the "API Key" button in the
  top bar and paste their own Gemini or OpenAI API key in the browser.
- Option B (Preconfigured server key): Copy `config.example.php` to
  `config.php` inside `public_html/omniboard/` and fill in `GEMINI_API_KEY`
  and/or `OPENAI_API_KEY`. `.htaccess` blocks direct web access to `config.php`.

4. GOOGLE DRIVE CLOUD SYNC (OPTIONAL)
-------------------------------------
If using Google Drive Sync:
1. Open Google Cloud Console -> APIs & Services -> Credentials.
2. Add your hosted origin (e.g. `https://your-domain.com`) to
   "Authorized JavaScript origins".
3. Put your `GOOGLE_CLIENT_ID` inside `config.php` (or enter it in the UI).
