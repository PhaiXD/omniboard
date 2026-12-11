<?php
/**
 * Optional server-side configuration for OmniBoard on DirectAdmin.
 *
 * Usage (OPTIONAL):
 * 1. Copy/rename this file to "config.php" in the same folder as api.php.
 * 2. Fill in any API keys or Google Drive Client ID you want preloaded for visitors.
 * 3. Direct HTTP access to config.php is blocked by .htaccess.
 *
 * NOTE: You can skip creating config.php altogether if you prefer users to
 * enter their own Gemini/OpenAI key inside the OmniBoard "API Key" button.
 */

return [
    // Google Gemini API Key (optional if users enter their own key in the UI)
    'GEMINI_API_KEY' => '',
    'GEMINI_MODEL' => 'gemini-3-flash-preview',

    // OpenAI API Key (optional)
    'OPENAI_API_KEY' => '',
    'OPENAI_MODEL' => 'gpt-4o-mini',

    // Optional Tavily key for enhanced web search (falls back to Wikipedia + DuckDuckGo)
    'TAVILY_API_KEY' => '',

    // Optional Google OAuth 2.0 Web Client ID for Google Drive cloud sync
    // Remember to add your https://yourdomain.com origin in Google Cloud Console!
    'GOOGLE_CLIENT_ID' => '',
];
