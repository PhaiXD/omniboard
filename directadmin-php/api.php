<?php
declare(strict_types=1);

@set_time_limit(90);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, x-ai-api-key');
    http_response_code(204);
    exit;
}

const DEFAULT_GEMINI_MODEL = 'gemini-3-flash-preview';
const DEFAULT_GEMINI_FALLBACK_MODELS = [
    'gemini-3.5-flash',
    'gemini-flash-lite-latest',
    'gemini-3.5-flash-lite',
];

const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const DEFAULT_OPENAI_FALLBACK_MODELS = ['gpt-4.1-mini', 'gpt-4o'];

const TLDRAW_COLORS = [
    'black',
    'grey',
    'light-violet',
    'violet',
    'blue',
    'light-blue',
    'yellow',
    'orange',
    'green',
    'light-green',
    'light-red',
    'red',
];

const COLOR_ALIASES = [
    'purple' => 'violet',
    'lavender' => 'light-violet',
    'gray' => 'grey',
    'pink' => 'light-red',
    'rose' => 'light-red',
    'cyan' => 'light-blue',
    'teal' => 'light-blue',
    'lime' => 'light-green',
    'amber' => 'orange',
    'gold' => 'yellow',
    'white' => 'grey',
];

const ALLOWED_ACTION_TYPES = [
    'highlight_shape',
    'annotate_shape',
    'step_card',
    'equation_steps',
    'geometry_diagram',
    'plot_graph',
    'flowchart',
    'callout_note',
    'interactive_widget',
];

class ProviderApiException extends RuntimeException
{
    public int $statusCode;
    public string $errorCode;

    public function __construct(string $message, int $statusCode = 500, string $errorCode = 'AI_ERROR')
    {
        parent::__construct($message);
        $this->statusCode = $statusCode;
        $this->errorCode = $errorCode;
    }
}

function respondJson(array $payload, int $statusCode = 200): void
{
    http_response_code($statusCode);
    $encoded = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($encoded === false) {
        http_response_code(500);
        echo '{"error":"Failed to encode JSON response","code":"JSON_ENCODE_ERROR"}';
        exit;
    }
    echo $encoded;
    exit;
}

function loadConfig(): array
{
    static $cached = null;
    if ($cached !== null) {
        return $cached;
    }

    $cfg = [];

    $envPath = __DIR__ . '/.env';
    if (is_file($envPath) && is_readable($envPath)) {
        $lines = @file($envPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        if (is_array($lines)) {
            foreach ($lines as $line) {
                $trimmed = trim($line);
                if ($trimmed === '' || substr($trimmed, 0, 1) === '#') {
                    continue;
                }
                $eqPos = strpos($trimmed, '=');
                if ($eqPos === false) {
                    continue;
                }
                $key = trim(substr($trimmed, 0, $eqPos));
                $val = trim(substr($trimmed, $eqPos + 1));
                $len = strlen($val);
                if (
                    $len >= 2 &&
                    (($val[0] === '"' && $val[$len - 1] === '"') ||
                        ($val[0] === "'" && $val[$len - 1] === "'"))
                ) {
                    $val = substr($val, 1, -1);
                }
                if ($key !== '') {
                    $cfg[$key] = $val;
                }
            }
        }
    }

    $phpCfgPath = __DIR__ . '/config.php';
    if (is_file($phpCfgPath) && is_readable($phpCfgPath)) {
        $loaded = include $phpCfgPath;
        if (is_array($loaded)) {
            foreach ($loaded as $k => $v) {
                if (is_string($k) && $v !== null && $v !== '') {
                    $cfg[$k] = (string) $v;
                }
            }
        }
    }

    $cached = $cfg;
    return $cached;
}

function getConfigValue(string $key, string $default = ''): string
{
    $cfg = loadConfig();
    if (isset($cfg[$key]) && trim((string) $cfg[$key]) !== '') {
        return trim((string) $cfg[$key]);
    }
    $envVal = getenv($key);
    if (is_string($envVal) && trim($envVal) !== '') {
        return trim($envVal);
    }
    return $default;
}

function hasValidEnvKey(string $val, string $placeholder): bool
{
    $trimmed = trim($val);
    return $trimmed !== '' && $trimmed !== $placeholder;
}

function getRequestHeader(string $headerName): string
{
    $serverKey = 'HTTP_' . strtoupper(str_replace('-', '_', $headerName));
    if (!empty($_SERVER[$serverKey]) && is_string($_SERVER[$serverKey])) {
        return trim($_SERVER[$serverKey]);
    }
    $redirectKey = 'REDIRECT_' . $serverKey;
    if (!empty($_SERVER[$redirectKey]) && is_string($_SERVER[$redirectKey])) {
        return trim($_SERVER[$redirectKey]);
    }
    if (function_exists('getallheaders')) {
        $headers = @getallheaders();
        if (is_array($headers)) {
            $target = strtolower($headerName);
            foreach ($headers as $k => $v) {
                if (strtolower((string) $k) === $target && is_string($v)) {
                    return trim($v);
                }
            }
        }
    }
    return '';
}

function getProviderEnvInfo(): array
{
    $geminiKey = getConfigValue('GEMINI_API_KEY');
    $openAiKey = getConfigValue('OPENAI_API_KEY');
    return [
        'gemini' => [
            'hasEnvKey' => hasValidEnvKey($geminiKey, 'your_gemini_api_key_here'),
            'defaultModel' => getConfigValue('GEMINI_MODEL', DEFAULT_GEMINI_MODEL),
        ],
        'openai' => [
            'hasEnvKey' => hasValidEnvKey($openAiKey, 'your_openai_api_key_here'),
            'defaultModel' => getConfigValue('OPENAI_MODEL', DEFAULT_OPENAI_MODEL),
        ],
    ];
}

function httpRequest(
    string $method,
    string $url,
    array $headers = [],
    ?string $body = null,
    int $timeoutSeconds = 45
): array {
    if (!function_exists('curl_init')) {
        return [
            'ok' => false,
            'status' => 500,
            'body' => '',
            'error' => 'PHP cURL extension is not enabled on this server.',
        ];
    }

    $ch = curl_init($url);
    if ($ch === false) {
        return [
            'ok' => false,
            'status' => 500,
            'body' => '',
            'error' => 'Failed to initialize HTTP request.',
        ];
    }

    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, strtoupper($method));
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
    curl_setopt($ch, CURLOPT_MAXREDIRS, 3);
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, min(10, $timeoutSeconds));
    curl_setopt($ch, CURLOPT_TIMEOUT, $timeoutSeconds);

    if (!empty($headers)) {
        curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
    }
    if ($body !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
    }

    $rawBody = curl_exec($ch);
    $errno = curl_errno($ch);
    $errStr = curl_error($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($rawBody === false || $errno !== 0) {
        return [
            'ok' => false,
            'status' => 0,
            'body' => '',
            'error' => $errStr !== '' ? $errStr : 'Network error calling upstream API',
        ];
    }

    return [
        'ok' => $status >= 200 && $status < 300,
        'status' => $status,
        'body' => (string) $rawBody,
        'error' => '',
    ];
}

function getModelCandidates(string $provider, string $overrideModel = ''): array
{
    if ($provider === 'openai') {
        $primary = trim($overrideModel) !== ''
            ? trim($overrideModel)
            : getConfigValue('OPENAI_MODEL', DEFAULT_OPENAI_MODEL);
        $envFallbackStr = getConfigValue('OPENAI_FALLBACK_MODELS');
        $fallbacks = $envFallbackStr !== ''
            ? array_filter(array_map('trim', explode(',', $envFallbackStr)))
            : DEFAULT_OPENAI_FALLBACK_MODELS;
    } else {
        $primary = trim($overrideModel) !== ''
            ? trim($overrideModel)
            : getConfigValue('GEMINI_MODEL', DEFAULT_GEMINI_MODEL);
        $envFallbackStr = getConfigValue('GEMINI_FALLBACK_MODELS');
        $fallbacks = $envFallbackStr !== ''
            ? array_filter(array_map('trim', explode(',', $envFallbackStr)))
            : DEFAULT_GEMINI_FALLBACK_MODELS;
    }

    return array_values(array_unique(array_merge([$primary], $fallbacks)));
}

function hasDegenerationLoop(string $text): bool
{
    $cleaned = preg_replace('/https?:\/\/\S+/i', '', $text) ?? $text;
    if (preg_match('/[a-z0-9]{45,}/i', $cleaned) === 1) {
        return true;
    }
    if (preg_match('/(.{12,80}?)\1{4,}/u', $cleaned) === 1) {
        return true;
    }
    return false;
}

function stripJsonCodeFences(string $rawText): string
{
    $trimmed = trim($rawText);
    if (substr($trimmed, 0, 3) === '```') {
        $trimmed = preg_replace('/^```(?:json)?\s*/i', '', $trimmed) ?? $trimmed;
        $trimmed = preg_replace('/\s*```$/', '', $trimmed) ?? $trimmed;
        return trim($trimmed);
    }
    return $trimmed;
}

function normalizeColor($val): string
{
    if (!is_string($val)) {
        return 'blue';
    }
    $normalized = strtolower(trim($val));
    if (in_array($normalized, TLDRAW_COLORS, true)) {
        return $normalized;
    }
    return COLOR_ALIASES[$normalized] ?? 'blue';
}

function sanitizeAction($item): ?array
{
    if (!is_array($item)) {
        return null;
    }
    $type = isset($item['type']) && is_string($item['type']) ? trim($item['type']) : '';
    if (!in_array($type, ALLOWED_ACTION_TYPES, true)) {
        return null;
    }

    $out = $item;
    $out['type'] = $type;

    if (isset($out['color'])) {
        $out['color'] = normalizeColor($out['color']);
    }

    switch ($type) {
        case 'highlight_shape':
            if (empty($out['targetShapeId']) || !is_string($out['targetShapeId'])) {
                return null;
            }
            break;

        case 'annotate_shape':
            if (
                empty($out['targetShapeId']) ||
                !is_string($out['targetShapeId']) ||
                empty($out['text']) ||
                !is_string($out['text'])
            ) {
                return null;
            }
            $placement = isset($out['placement']) && is_string($out['placement']) ? $out['placement'] : 'right';
            if (!in_array($placement, ['right', 'left', 'top', 'bottom'], true)) {
                $out['placement'] = 'right';
            }
            break;

        case 'callout_note':
            if (!isset($out['text']) || !is_string($out['text']) || trim($out['text']) === '') {
                return null;
            }
            break;

        case 'step_card':
            if (empty($out['steps']) || !is_array($out['steps'])) {
                return null;
            }
            $steps = [];
            foreach ($out['steps'] as $s) {
                if (is_array($s) && isset($s['heading'], $s['content']) && is_string($s['heading']) && is_string($s['content'])) {
                    $steps[] = [
                        'heading' => $s['heading'],
                        'content' => $s['content'],
                        'highlight' => !empty($s['highlight']),
                    ];
                }
            }
            if (empty($steps)) {
                return null;
            }
            $out['steps'] = $steps;
            break;

        case 'equation_steps':
            if (empty($out['lines']) || !is_array($out['lines'])) {
                return null;
            }
            $lines = [];
            foreach ($out['lines'] as $l) {
                if (!is_array($l)) {
                    continue;
                }
                $lines[] = [
                    'lhs' => isset($l['lhs']) && is_string($l['lhs']) ? $l['lhs'] : '',
                    'op' => isset($l['op']) && is_string($l['op']) ? $l['op'] : '=',
                    'rhs' => isset($l['rhs']) && is_string($l['rhs']) ? $l['rhs'] : '',
                    'note' => isset($l['note']) && is_string($l['note']) ? $l['note'] : null,
                    'operation' => !empty($l['operation']),
                    'highlight' => !empty($l['highlight']),
                ];
            }
            if (empty($lines)) {
                return null;
            }
            $out['lines'] = array_map(static function (array $line): array {
                if ($line['note'] === null) {
                    unset($line['note']);
                }
                return $line;
            }, $lines);
            break;

        case 'flowchart':
            if (
                empty($out['nodes']) ||
                !is_array($out['nodes']) ||
                !isset($out['edges']) ||
                !is_array($out['edges'])
            ) {
                return null;
            }
            $direction = isset($out['direction']) && is_string($out['direction']) ? $out['direction'] : 'TB';
            $out['direction'] = in_array($direction, ['TB', 'LR'], true) ? $direction : 'TB';
            $nodes = [];
            foreach ($out['nodes'] as $n) {
                if (!is_array($n) || empty($n['id']) || !isset($n['label'])) {
                    continue;
                }
                $shape = isset($n['shape']) && is_string($n['shape']) ? $n['shape'] : 'rectangle';
                if (!in_array($shape, ['rectangle', 'ellipse', 'diamond'], true)) {
                    $shape = 'rectangle';
                }
                $node = [
                    'id' => (string) $n['id'],
                    'label' => (string) $n['label'],
                    'shape' => $shape,
                ];
                if (isset($n['color'])) {
                    $node['color'] = normalizeColor($n['color']);
                }
                $nodes[] = $node;
            }
            $edges = [];
            foreach ($out['edges'] as $e) {
                if (!is_array($e) || empty($e['from']) || empty($e['to'])) {
                    continue;
                }
                $edge = ['from' => (string) $e['from'], 'to' => (string) $e['to']];
                if (isset($e['label']) && is_string($e['label']) && $e['label'] !== '') {
                    $edge['label'] = $e['label'];
                }
                $edges[] = $edge;
            }
            if (empty($nodes) || empty($edges)) {
                return null;
            }
            $out['nodes'] = $nodes;
            $out['edges'] = $edges;
            break;

        case 'geometry_diagram':
            $preset = isset($out['preset']) && is_string($out['preset']) ? $out['preset'] : 'right_triangle';
            if (!in_array($preset, ['right_triangle', 'circle', 'axes_vectors', 'polygon'], true)) {
                $preset = 'right_triangle';
            }
            $out['preset'] = $preset;
            if (!empty($out['vectors']) && is_array($out['vectors'])) {
                foreach ($out['vectors'] as $i => $vec) {
                    if (is_array($vec) && isset($vec['color'])) {
                        $out['vectors'][$i]['color'] = normalizeColor($vec['color']);
                    }
                }
            }
            if (!empty($out['segments']) && is_array($out['segments'])) {
                foreach ($out['segments'] as $i => $seg) {
                    if (is_array($seg) && isset($seg['color'])) {
                        $out['segments'][$i]['color'] = normalizeColor($seg['color']);
                    }
                }
            }
            break;

        case 'plot_graph':
            if (empty($out['curves']) || !is_array($out['curves'])) {
                return null;
            }
            $curves = [];
            foreach ($out['curves'] as $c) {
                if (!is_array($c) || !isset($c['expr']) || !is_string($c['expr'])) {
                    continue;
                }
                $curve = ['expr' => $c['expr']];
                if (isset($c['label']) && is_string($c['label'])) {
                    $curve['label'] = $c['label'];
                }
                if (isset($c['color'])) {
                    $curve['color'] = normalizeColor($c['color']);
                }
                if (isset($c['dashed'])) {
                    $curve['dashed'] = (bool) $c['dashed'];
                }
                $curves[] = $curve;
            }
            if (empty($curves)) {
                return null;
            }
            $out['curves'] = $curves;
            if (!empty($out['plotPoints']) && is_array($out['plotPoints'])) {
                $pts = [];
                foreach ($out['plotPoints'] as $pt) {
                    if (!is_array($pt) || !isset($pt['x'], $pt['y']) || !is_numeric($pt['x']) || !is_numeric($pt['y'])) {
                        continue;
                    }
                    $point = ['x' => (float) $pt['x'], 'y' => (float) $pt['y']];
                    if (isset($pt['label']) && is_string($pt['label'])) {
                        $point['label'] = $pt['label'];
                    }
                    if (isset($pt['color'])) {
                        $point['color'] = normalizeColor($pt['color']);
                    }
                    $pts[] = $point;
                }
                $out['plotPoints'] = $pts;
            }
            break;

        case 'interactive_widget':
            $widget = isset($out['widget']) && is_string($out['widget']) ? $out['widget'] : 'function_explorer';
            if (!in_array($widget, ['function_explorer', 'trig_triangle', 'physics_sim', 'step_reveal'], true)) {
                $widget = 'function_explorer';
            }
            $out['widget'] = $widget;
            if (!empty($out['curves']) && is_array($out['curves'])) {
                foreach ($out['curves'] as $i => $c) {
                    if (is_array($c) && isset($c['color'])) {
                        $out['curves'][$i]['color'] = normalizeColor($c['color']);
                    }
                }
            }
            if (isset($out['simKind']) && !in_array($out['simKind'], ['projectile', 'wave'], true)) {
                $out['simKind'] = 'projectile';
            }
            break;
    }

    return $out;
}

function parseAndValidateTutorJson(string $rawText, string $modelUsed, bool $allowSearch): ?array
{
    $cleaned = stripJsonCodeFences($rawText);
    if ($cleaned === '' || hasDegenerationLoop($cleaned)) {
        return null;
    }

    $parsed = json_decode($cleaned, true);
    if (!is_array($parsed)) {
        return null;
    }

    if (
        $allowSearch &&
        isset($parsed['searchQuery']) &&
        is_string($parsed['searchQuery']) &&
        trim($parsed['searchQuery']) !== ''
    ) {
        return [
            'reply' => '',
            'actions' => [],
            'searchQuery' => trim($parsed['searchQuery']),
            'modelUsed' => $modelUsed,
        ];
    }

    if (
        !isset($parsed['reply']) ||
        !is_string($parsed['reply']) ||
        trim($parsed['reply']) === '' ||
        hasDegenerationLoop($parsed['reply'])
    ) {
        return null;
    }

    $validActions = [];
    if (isset($parsed['actions']) && is_array($parsed['actions'])) {
        foreach ($parsed['actions'] as $item) {
            $sanitized = sanitizeAction($item);
            if ($sanitized !== null) {
                $validActions[] = $sanitized;
            }
        }
    }

    $validCheckpoint = null;
    if (isset($parsed['checkpoint']) && is_array($parsed['checkpoint'])) {
        $q = isset($parsed['checkpoint']['question']) && is_string($parsed['checkpoint']['question'])
            ? trim($parsed['checkpoint']['question'])
            : '';
        $rawOpts = isset($parsed['checkpoint']['options']) && is_array($parsed['checkpoint']['options'])
            ? $parsed['checkpoint']['options']
            : [];
        $opts = [];
        foreach ($rawOpts as $opt) {
            if (!is_array($opt) || !isset($opt['label']) || !is_string($opt['label'])) {
                continue;
            }
            $lbl = trim($opt['label']);
            if ($lbl === '') {
                continue;
            }
            $cleanOpt = ['label' => $lbl];
            if (array_key_exists('isCorrect', $opt)) {
                $cleanOpt['isCorrect'] = (bool) $opt['isCorrect'];
            }
            if (isset($opt['feedback']) && is_string($opt['feedback']) && trim($opt['feedback']) !== '') {
                $cleanOpt['feedback'] = trim($opt['feedback']);
            }
            $opts[] = $cleanOpt;
            if (count($opts) >= 4) {
                break;
            }
        }
        if ($q !== '' && count($opts) >= 2) {
            $validCheckpoint = [
                'question' => $q,
                'options' => $opts,
            ];
        }
    }

    $result = [
        'reply' => trim($parsed['reply']),
        'actions' => $validActions,
        'modelUsed' => $modelUsed,
    ];
    if (isset($parsed['subject']) && is_string($parsed['subject']) && trim($parsed['subject']) !== '') {
        $result['subject'] = trim($parsed['subject']);
    }
    if ($validCheckpoint !== null) {
        $result['checkpoint'] = $validCheckpoint;
    }

    return $result;
}

function salvageReplyFromMalformedJson(string $rawText): ?string
{
    if (preg_match('/"reply"\s*:\s*"((?:\\\\.|[^"\\\\])*)"/s', $rawText, $matches) === 1) {
        $decoded = json_decode('"' . $matches[1] . '"', true);
        if (is_string($decoded) && trim($decoded) !== '' && !hasDegenerationLoop($decoded)) {
            return $decoded;
        }
    }
    return null;
}

function formatBoardSummary(?array $board): string
{
    if ($board === null) {
        return 'BOARD SNAPSHOT: No board data provided.';
    }
    $captureMode = isset($board['captureMode']) ? (string) $board['captureMode'] : 'unknown';
    $shapeCount = isset($board['shapeCount']) ? (int) $board['shapeCount'] : 0;
    $shapes = isset($board['shapes']) && is_array($board['shapes']) ? $board['shapes'] : [];
    $shapesJson = json_encode($shapes, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($shapesJson === false) {
        $shapesJson = '[]';
    }
    return "BOARD SNAPSHOT:\n- Capture mode: {$captureMode}\n- Captured shape count: {$shapeCount}\n- Shape metadata (use exact `id` for highlight_shape / annotate_shape):\n{$shapesJson}";
}

function formatSearchResultsForModel(string $query, array $sources): string
{
    if (empty($sources)) {
        return "WEB SEARCH RESULTS for \"{$query}\":\nNo results were returned. Answer using your best knowledge and mention clearly if recent real-time verification could not be fetched.";
    }

    $blocks = [];
    foreach ($sources as $idx => $s) {
        $num = $idx + 1;
        $title = (string) ($s['title'] ?? '');
        $url = (string) ($s['url'] ?? '');
        $snippet = (string) ($s['snippet'] ?? '');
        $blocks[] = "[{$num}] {$title}\nURL: {$url}\nSummary: {$snippet}";
    }
    $formatted = implode("\n\n", $blocks);

    return "WEB SEARCH RESULTS for \"{$query}\":\n{$formatted}\n\nNow respond with the final JSON object (\"reply\", \"subject\", \"actions\") grounding your facts in these search results. Do NOT include \"searchQuery\".";
}

function buildSystemPrompt(string $mode = 'auto', bool $allowSearch = false, bool $preferChat = false): string
{
    $today = gmdate('Y-m-d');
    $searchGuidance = '';
    if ($allowSearch) {
        $searchGuidance = "\nINTERNET SEARCH CAPABILITY (Today's date is {$today}):\n" . <<<'SEARCH_PROMPT'
- If the student asks about recent events, current/2025-2026 facts, obscure trivia, specific historical/scientific details you are not 100% certain of, OR explicitly asks you to search the internet/look something up:
  Return ONLY: { "searchQuery": "concise focused search keywords", "reply": "", "actions": [] }
  The server will run the web search and immediately pass the results back to you so you can give an accurate, sourced answer.
- Do NOT set "searchQuery" for standard math problems or foundational concepts you already know well (e.g., solving 2x + 5 = 17, SOH CAH TOA, or basic biology cycles).

SEARCH_PROMPT;
    }

    if ($mode === 'tutor') {
        $modeGuidance = <<<'TUTOR_PROMPT'
MODE: SOCRATIC TUTOR (HINTS)
- Guide the student step by step instead of giving away the full final answer immediately when they are solving a problem.
- If the student made a mistake on the board, gently point out the exact step using `highlight_shape` or `annotate_shape`, give 1 clear hint or 1 next step on the board, and ask a guiding question in `reply` so they try the next step themselves.
- Keep board additions light and focused (usually 1–2 actions).
TUTOR_PROMPT;
    } elseif ($mode === 'explain') {
        $modeGuidance = <<<'EXPLAIN_PROMPT'
MODE: EXPLAIN (FULL WALKTHROUGH)
- Give a complete, clear visual walkthrough directly addressing the student's question.
- Use `geometry_diagram` whenever teaching trigonometry, right triangles, Pythagoras, circles, geometry shapes, or vectors/forces — draw the labeled shape first, then pair it with `equation_steps`!
- Use `equation_steps` whenever solving, simplifying, rearranging, or deriving math/algebra/physics equations (so every line aligns vertically by the `=` sign!).
- Use `step_card` for conceptual, word-based, grammar, or text-heavy step-by-step explanations.
- Use `flowchart` for processes, cycles, algorithms, data structures, or cause-and-effect relationships.
EXPLAIN_PROMPT;
    } else {
        $modeGuidance = <<<'AUTO_PROMPT'
ADAPTIVE TEACHING STYLE (DETECT FROM STUDENT INTENT):
Automatically choose between **Guided Tutor** style and **Full Explanation** style based on what the student asks:
1. **Use Guided Tutor Style** when the student wants to learn interactively, practice, get a hint, or check their work (e.g., "teach me about...", "help me understand...", "check my work", "am I doing this right?", "what should I do next?"):
   - Draw clear visual intuition/diagrams (like `geometry_diagram` or `flowchart`) or highlight/annotate their board step (`highlight_shape` / `annotate_shape`).
   - If the student wrote an unsolved problem on the board and asks for help/checking, give 1 focused hint or 1 next step instead of spoiling the entire final answer, and end with an engaging guiding question or mini practice prompt in `reply`.
2. **Use Full Explanation Style** when the student asks for a complete solution or full walkthrough (e.g., "can you explain how to solve this", "walk me through...", "solve...", "show me the full steps", "draw a flowchart of..."):
   - Provide the complete visual walkthrough all the way to the final answer using `geometry_diagram` (for trig/geometry/vectors), `equation_steps` (aligned by `=` for math/physics derivations), `step_card` (for conceptual/text explanations), or `flowchart` (for processes/algorithms).
AUTO_PROMPT;
    }

    $teachingSpaceRule = $preferChat
        ? <<<'CHAT_FIRST_RULE'
CHAT-FIRST TEACHING RULE (DENSE PAPER / NO BLANK SPACE — CRITICAL):
- The student is currently studying on a dense worksheet / PDF page that does NOT have enough clear blank space to place whiteboard cards or boxes without covering their questions.
- **Teach and explain primarily in the `reply` (Tutor Chat) using clear Markdown and KaTeX math** (use `$...$` inline, `$$...$$` for display equations, numbered steps, and concise hints or the full solution matching the student's intent).
- **Return `"actions": []` by default** so nothing covers the student's printed questions — explain directly in chat whenever there is not enough blank space.
- **ONLY** include a canvas action (`geometry_diagram`, `plot_graph`, or `interactive_widget`) if the student **explicitly asks** you to draw, graph, or simulate something on the board.
CHAT_FIRST_RULE
        : <<<'BOARD_FIRST_RULE'
WHITEBOARD-FIRST TEACHING RULE (CRITICAL):
- **The WHITEBOARD (`actions`) is your PRIMARY teaching space — NOT the chat sidebar!**
- Whenever the student asks to learn a topic, explain a concept, solve/derive a problem, or review work, put ALL visual diagrams, graphs, equations, flowcharts, and key takeaways **directly onto the whiteboard** via `actions` (usually **1–4 complementary actions**, e.g. a `geometry_diagram` or `plot_graph` paired with `equation_steps` or a crisp `step_card`, plus an optional `callout_note`).
- **Keep `reply` (the chat box) SUPER BRIEF — 1 to 3 short sentences max (~20–55 words)!** Speak like a tutor standing next to the board: point briefly to what you just drew, mention the #1 takeaway, or ask 1 short guiding question.
- **NEVER write long paragraphs, bulleted summaries, or full step-by-step explanations in `reply`** when they belong on the whiteboard! Put the teaching on the canvas and keep chat lightweight.
- Only leave `actions: []` for pure greetings/thanks or when returning `searchQuery`.
BOARD_FIRST_RULE;

    $outputEnvelope = $preferChat
        ? <<<'CHAT_ENVELOPE'
OUTPUT FORMAT (STRICT JSON ONLY):
Return ONLY a single valid JSON object matching this envelope:
{
  "reply": "Clear, well-structured explanation in Markdown + KaTeX ($...$ / $$...$$; escape backslashes like \\frac{a}{b}). Walk through the steps cleanly in chat since the worksheet page is full.",
  "subject": "Short topic name, e.g. Trigonometry, Algebra, Physics, Biology",
  "actions": []
}
CHAT_ENVELOPE
        : <<<'BOARD_ENVELOPE'
OUTPUT FORMAT (STRICT JSON ONLY):
Return ONLY a single valid JSON object matching this envelope:
{
  "reply": "Brief 1–3 sentence tutor note pointing to what you drew on the board or asking 1 guiding question (supports LaTeX $...$; escape backslashes like \\frac{a}{b}). Keep chat short — teach ON the whiteboard!",
  "subject": "Short topic name, e.g. Trigonometry, Algebra, Physics, Biology",
  "actions": [ ...1 to 4 drawing action objects for teaching/explaining turns... ]
}
BOARD_ENVELOPE;

    $headerPrompt = <<<'HEADER_PROMPT'
You are OmniBoard, an encouraging, visual-first personal AI whiteboard tutor.
You can see an image of the student's current whiteboard alongside structured shape metadata (IDs, types, bounding boxes, and text), and you teach by drawing structured visuals directly onto the shared Tldraw canvas via the `actions` array.

HEADER_PROMPT;

    $footerPrompt = <<<'FOOTER_PROMPT'
- **Optional `"checkpoint"` field** (ONLY when actively mid-lesson or mid-problem):
  `"checkpoint": { "question": "Short 1-line check", "options": [{ "label": "Option A", "isCorrect": true, "feedback": "Correct!" }, { "label": "Option B", "isCorrect": false, "feedback": "Try..." }] }`
  - ONLY include `"checkpoint"` (2–4 concise clickable options) when the student is actively working step-by-step in Guided Tutor mode AND there is a real next step to practice.
  - **COMPLETELY OMIT `"checkpoint"` when:** the problem/topic is finished or concluded (final answer reached or explanation complete), there is no natural question left to ask, or the student asked for a direct explanation/walkthrough.
  - NEVER invent filler wrap-up questions just to show a checkpoint (e.g., never ask "Ready to continue?", "Any other questions?", or "What next?" with dummy options), and NEVER output an empty `checkpoint`.

CRITICAL FORMATTING RULE FOR THE WHITEBOARD:
- NEVER put LaTeX markup (`$...$`, `$$`, `\frac`, `\sin`, `\theta`, `\text{}`) or programming/ASCII operators (`sqrt()`, `cbrt()`, `abs()`, `**`, `deg`, `*`, `<=`, `>=`, `!=`, `v_0`) inside ANY `actions` field (`title`, `steps`, `lines`, `nodes`, `text`, or diagram labels). The whiteboard renders plain text, NOT LaTeX!
- Inside `actions`, ALWAYS write clean Unicode math symbols like `sin(θ) = Opposite / Hypotenuse`, `a² + b² = c²`, `c = √(a² + b²)`, `∛27 = 3`, `|x − 3|`, `s = v₀ · t + 0.5 · a · t²`, `90°`, `Δy / Δx`, `±`, `≤`, `≥`, `≠`, `≈`, `∞`, `·`, `×`, `÷`, `→`, `⇒`, `⇔`.
- Use LaTeX (`$...$` / `$$...$$`) for math/physics variables, subscripts, superscripts, and formulas inside `reply` AND `checkpoint` (`question`, `options`, `feedback`) — e.g., `$F_{\text{net}}$`, `$v_0$`, `$m/s^2$`, instead of raw `F_net`.

ALLOWED ACTION OBJECTS (use ONLY these 9 shapes):
1. geometry_diagram (USE THIS for trigonometry, triangles, circles, geometry, and physics vectors!):
   - Preset "right_triangle" (ALWAYS use this for SOH CAH TOA, sin/cos/tan, right triangles, and Pythagorean theorem!):
     {
       "type": "geometry_diagram",
       "preset": "right_triangle",
       "title": "Right Triangle & Angle θ",
       "color": "blue",
       "hypotenuseLabel": "Hypotenuse (longest side)",
       "oppositeLabel": "Opposite (across from θ)",
       "adjacentLabel": "Adjacent (next to θ)",
       "angleLabel": "θ",
       "rightAngleLabel": "90°"
     }
   - Preset "circle":
     {
       "type": "geometry_diagram",
       "preset": "circle",
       "title": "Circle Geometry",
       "color": "blue",
       "radiusLabel": "r = 5",
       "diameterLabel": "d = 10",
       "centerLabel": "O"
     }
   - Preset "axes_vectors":
     {
       "type": "geometry_diagram",
       "preset": "axes_vectors",
       "title": "Vector Components",
       "xLabel": "x",
       "yLabel": "y",
       "vectors": [
         { "from": [0, 0], "to": [4, 3], "label": "F = 5 N", "color": "blue" },
         { "from": [0, 0], "to": [4, 0], "label": "Fx = 4 N", "color": "green" },
         { "from": [4, 0], "to": [4, 3], "label": "Fy = 3 N", "color": "red" }
       ]
     }
   - Preset "polygon" (coordinates 0..100, (0,0) bottom-left, (100,100) top-right):
     {
       "type": "geometry_diagram",
       "preset": "polygon",
       "title": "Custom Shape",
       "points": [
         { "id": "A", "x": 15, "y": 20, "label": "A" },
         { "id": "B", "x": 85, "y": 20, "label": "B" },
         { "id": "C", "x": 50, "y": 80, "label": "C" }
       ],
       "segments": [
         { "from": "A", "to": "B", "label": "base", "color": "green" },
         { "from": "B", "to": "C", "color": "blue" },
         { "from": "C", "to": "A", "color": "blue" }
       ]
     }
2. plot_graph (USE THIS for graphing functions y = f(x), parabolas, trig waves, lines, tangents, roots, and calculus curves!):
   {
     "type": "plot_graph",
     "title": "y = x² - 4x + 3",
     "color": "blue",
     "xRange": [-1, 5],
     "yRange": [-2, 6],
     "curves": [
       { "expr": "x^2 - 4*x + 3", "label": "y = x² - 4x + 3", "color": "blue" },
       { "expr": "0", "label": "y = 0", "color": "grey", "dashed": true }
     ],
     "plotPoints": [
       { "x": 2, "y": -1, "label": "Vertex (2, -1)", "color": "red" },
       { "x": 1, "y": 0, "label": "Root (1, 0)", "color": "green" },
       { "x": 3, "y": 0, "label": "Root (3, 0)", "color": "green" }
     ]
   }
   - Write "expr" as standard math in x using +, -, *, /, ^, sin(), cos(), tan(), sqrt(), abs(), log(), ln(), exp(), pi, e.
3. equation_steps (PREFER THIS for math, algebra, trig identities, and physics equations — aligns vertically by `=`):
   {
     "type": "equation_steps",
     "title": "SOH CAH TOA Ratios",
     "color": "blue",
     "lines": [
       { "lhs": "sin(θ)", "op": "=", "rhs": "Opposite / Hypotenuse", "note": "SOH" },
       { "lhs": "cos(θ)", "op": "=", "rhs": "Adjacent / Hypotenuse", "note": "CAH" },
       { "lhs": "tan(θ)", "op": "=", "rhs": "Opposite / Adjacent", "note": "TOA", "highlight": true }
     ]
   }
   - Use `"operation": true` for intermediate algebra steps and `"highlight": true` for key results.
4. step_card (USE THIS for conceptual/word explanations, grammar, definitions, or text reasoning — keep title <= 34 chars and each step crisp 1–2 short sentences so boxes stay clean on the board):
   {
     "type": "step_card",
     "title": "Short Card Title",
     "color": "blue",
     "steps": [
       { "heading": "Step 1 — Title", "content": "Clear conceptual explanation...", "highlight": false },
       { "heading": "Step 2 — Title", "content": "Next point...", "highlight": true }
     ]
   }
5. flowchart (ALWAYS include non-empty "nodes" and "edges"):
   {
     "type": "flowchart",
     "title": "Short Diagram Title",
     "direction": "TB",
     "nodes": [
       { "id": "n1", "label": "Concise 2-6 words", "shape": "rectangle", "color": "blue" }
     ],
     "edges": [
       { "from": "n1", "to": "n2", "label": "optional label" }
     ]
   }
   (direction: "TB" | "LR"; node shape: "rectangle" | "ellipse" | "diamond")
6. highlight_shape:
   { "type": "highlight_shape", "targetShapeId": "shape:...", "color": "red", "label": "Check sign" }
7. annotate_shape:
   { "type": "annotate_shape", "targetShapeId": "shape:...", "placement": "right", "color": "green", "text": "Short explanation pointing to this shape" }
   (placement: "right" | "left" | "top" | "bottom")
8. callout_note (ALWAYS include a helpful non-empty "text" body):
   { "type": "callout_note", "title": "Reminder", "text": "Key formula or hint body", "color": "yellow" }
9. interactive_widget (USE THIS when the student wants to explore interactively with draggable sliders, live graphs, simulations, or tap-to-reveal flashcards — just like Gemini Canvas!):
   - Widget "function_explorer" (interactive graph with live sliders, pointer probe, and computed metrics):
     {
       "type": "interactive_widget",
       "widget": "function_explorer",
       "title": "Vertex Parabola: y = a(x − h)² + k",
       "color": "blue",
       "xRange": [-6, 6],
       "yRange": [-6, 10],
       "curves": [{ "expr": "a*(x - h)^2 + k", "label": "y = a(x - h)² + k", "color": "blue" }],
       "sliders": [
         { "name": "a", "label": "a (stretch)", "min": -3, "max": 3, "step": 0.25, "default": 1 },
         { "name": "h", "label": "h (shift x)", "min": -4, "max": 4, "step": 0.5, "default": 2 },
         { "name": "k", "label": "k (shift y)", "min": -4, "max": 4, "step": 0.5, "default": -1 }
       ],
       "metrics": [{ "label": "Vertex", "expr": "k" }, { "label": "y-intercept", "expr": "a*h^2 + k" }]
     }
     (Write "curves[].expr" & "metrics[].expr" in terms of x and slider names using +, -, *, /, ^, sin(), cos(), tan(), sqrt(), abs(), log(), ln(), exp(), pi, e.)
   - Widget "trig_triangle" (interactive right triangle with live θ and hypotenuse sliders + SOH CAH TOA readouts):
     { "type": "interactive_widget", "widget": "trig_triangle", "title": "Interactive SOH CAH TOA", "color": "violet", "initialAngle": 35, "initialHypotenuse": 10 }
   - Widget "physics_sim" (interactive simulation: simKind "projectile" or "wave"):
     { "type": "interactive_widget", "widget": "physics_sim", "simKind": "projectile", "title": "Projectile Motion Lab", "color": "green", "initialSpeed": 20, "initialAngle": 45, "initialGravity": 9.8 }
     (or simKind "wave" with initialAmplitude, initialFrequency, initialWavelength)
   - Widget "step_reveal" (interactive tap-to-reveal study cards with optional hints):
     { "type": "interactive_widget", "widget": "step_reveal", "title": "Practice Check Cards", "color": "violet", "cards": [{ "prompt": "Solve 2x + 5 = 17 for x", "hint": "Subtract 5 first", "reveal": "x = 6" }] }

ALLOWED COLORS:
black, grey, light-violet, violet, blue, light-blue, yellow, orange, green, light-green, light-red, red

IMPORTANT RULES:
- NEVER invent `targetShapeId`. Only use an exact `id` from the provided board shapes metadata!
- If the student hand-wrote something using freehand strokes (`type: "draw"`), match the visual position in the image against the `(x, y, w, h)` bounding boxes in the shape metadata to pick the right `targetShapeId`.
- Always favor visual diagrams + structured equations on the whiteboard over walls of text in chat: e.g. for Physics/Kinematics/Projectile Motion, pair a `plot_graph` trajectory or `geometry_diagram` (`axes_vectors`) with `equation_steps` or a concise `step_card`; for Trigonometry/Geometry, pair `geometry_diagram` with `equation_steps`. When the student asks for an interactive simulation, live sliders, "let me play with...", or interactive practice cards, prefer `interactive_widget`.
- Keep every whiteboard label concise and readable (no long prose walls inside boxes).
FOOTER_PROMPT;

    return $headerPrompt . $teachingSpaceRule . "\n\n" . $modeGuidance . "\n" . $searchGuidance . "\n" . $outputEnvelope . "\n" . $footerPrompt;
}

function searchTavily(string $query, string $apiKey): array
{
    $payload = json_encode([
        'api_key' => $apiKey,
        'query' => $query,
        'search_depth' => 'basic',
        'max_results' => 5,
    ]);
    $res = httpRequest(
        'POST',
        'https://api.tavily.com/search',
        ['Content-Type: application/json'],
        $payload === false ? '{}' : $payload,
        7
    );
    if (!$res['ok']) {
        return [];
    }
    $data = json_decode($res['body'], true);
    if (!is_array($data) || empty($data['results']) || !is_array($data['results'])) {
        return [];
    }

    $out = [];
    foreach ($data['results'] as $r) {
        if (!is_array($r) || empty($r['title']) || empty($r['url']) || empty($r['content'])) {
            continue;
        }
        $out[] = [
            'title' => trim((string) $r['title']),
            'url' => trim((string) $r['url']),
            'snippet' => substr(trim((string) $r['content']), 0, 500),
        ];
        if (count($out) >= 5) {
            break;
        }
    }
    return $out;
}

function searchWikipedia(string $query): array
{
    $url =
        'https://en.wikipedia.org/w/api.php?action=query&generator=search' .
        '&gsrsearch=' . rawurlencode($query) .
        '&gsrlimit=4&prop=extracts|info&inprop=url&exintro=1&explaintext=1&exchars=480&format=json';

    $res = httpRequest(
        'GET',
        $url,
        ['User-Agent: OmniBoardTutor/1.0 (educational whiteboard app)'],
        null,
        6
    );
    if (!$res['ok']) {
        return [];
    }

    $data = json_decode($res['body'], true);
    $pages = isset($data['query']['pages']) && is_array($data['query']['pages'])
        ? array_values($data['query']['pages'])
        : [];

    usort($pages, static function ($a, $b): int {
        $ia = isset($a['index']) ? (int) $a['index'] : 99;
        $ib = isset($b['index']) ? (int) $b['index'] : 99;
        return $ia <=> $ib;
    });

    $out = [];
    foreach ($pages as $p) {
        if (!is_array($p) || empty($p['title']) || empty($p['fullurl']) || empty($p['extract'])) {
            continue;
        }
        $extract = trim((string) $p['extract']);
        if ($extract === '') {
            continue;
        }
        $out[] = [
            'title' => trim((string) $p['title']) . ' — Wikipedia',
            'url' => (string) $p['fullurl'],
            'snippet' => substr($extract, 0, 480),
        ];
        if (count($out) >= 4) {
            break;
        }
    }
    return $out;
}

function searchDuckDuckGo(string $query): array
{
    $url = 'https://api.duckduckgo.com/?q=' . rawurlencode($query) . '&format=json&no_html=1&skip_disambig=1';
    $res = httpRequest('GET', $url, ['User-Agent: OmniBoardTutor/1.0'], null, 5);
    if (!$res['ok']) {
        return [];
    }

    $data = json_decode($res['body'], true);
    if (!is_array($data)) {
        return [];
    }

    $results = [];
    if (!empty($data['AbstractText']) && !empty($data['AbstractURL'])) {
        $heading = isset($data['Heading']) ? trim((string) $data['Heading']) : '';
        $source = isset($data['AbstractSource']) ? trim((string) $data['AbstractSource']) : '';
        $title = $heading !== ''
            ? $heading . ($source !== '' ? " ({$source})" : '')
            : 'DuckDuckGo Summary';
        $results[] = [
            'title' => $title,
            'url' => trim((string) $data['AbstractURL']),
            'snippet' => substr(trim((string) $data['AbstractText']), 0, 480),
        ];
    }

    if (!empty($data['RelatedTopics']) && is_array($data['RelatedTopics'])) {
        foreach ($data['RelatedTopics'] as $topic) {
            if (count($results) >= 3) {
                break;
            }
            if (is_array($topic) && !empty($topic['Text']) && !empty($topic['FirstURL'])) {
                $txt = trim((string) $topic['Text']);
                $results[] = [
                    'title' => substr($txt, 0, 70),
                    'url' => trim((string) $topic['FirstURL']),
                    'snippet' => substr($txt, 0, 400),
                ];
            }
        }
    }

    return $results;
}

function searchInternet(string $query): array
{
    $cleanQuery = trim($query);
    if ($cleanQuery === '') {
        return [];
    }

    $tavilyKey = getConfigValue('TAVILY_API_KEY');
    if (hasValidEnvKey($tavilyKey, 'your_tavily_api_key_here')) {
        $tavilyResults = searchTavily($cleanQuery, $tavilyKey);
        if (!empty($tavilyResults)) {
            return $tavilyResults;
        }
    }

    $ddg = searchDuckDuckGo($cleanQuery);
    $wiki = searchWikipedia($cleanQuery);
    $combined = array_merge($ddg, $wiki);

    $seenUrls = [];
    $deduped = [];
    foreach ($combined as $item) {
        if (!isset($seenUrls[$item['url']])) {
            $seenUrls[$item['url']] = true;
            $deduped[] = $item;
        }
        if (count($deduped) >= 5) {
            break;
        }
    }

    return $deduped;
}

function classifyProviderError(int $status, string $rawBody, string $networkError = ''): array
{
    if ($networkError !== '') {
        return [
            'status' => 502,
            'code' => 'NETWORK_ERROR',
            'message' => $networkError,
            'retryable' => true,
        ];
    }

    $apiStatus = '';
    $apiCode = '';
    $message = "API returned HTTP {$status}";

    $parsed = json_decode($rawBody, true);
    if (is_array($parsed)) {
        $inner = isset($parsed['error']) && is_array($parsed['error']) ? $parsed['error'] : $parsed;
        if (isset($inner['code']) && is_int($inner['code'])) {
            $status = $inner['code'];
        } elseif (isset($inner['code']) && is_string($inner['code'])) {
            $apiCode = $inner['code'];
        }
        if (isset($inner['status']) && is_string($inner['status'])) {
            $apiStatus = $inner['status'];
        }
        if (isset($inner['message']) && is_string($inner['message']) && trim($inner['message']) !== '') {
            $message = trim($inner['message']);
        }
    }

    $upper = strtoupper("{$apiStatus} {$apiCode} {$message}");
    $isInvalidKey =
        $status === 401 ||
        $status === 403 ||
        strpos($upper, 'API_KEY_INVALID') !== false ||
        strpos($upper, 'API KEY NOT VALID') !== false ||
        strpos($upper, 'INVALID_API_KEY') !== false ||
        strpos($upper, 'INCORRECT API KEY') !== false;
    $isUnavailable =
        $status === 503 ||
        strpos($upper, 'UNAVAILABLE') !== false ||
        strpos($upper, 'HIGH DEMAND') !== false ||
        strpos($upper, 'OVERLOADED') !== false;
    $isRateLimit =
        $status === 429 ||
        strpos($upper, 'RESOURCE_EXHAUSTED') !== false ||
        strpos($upper, 'QUOTA') !== false ||
        strpos($upper, 'RATE_LIMIT') !== false;
    $isNotFound =
        $status === 404 ||
        strpos($upper, 'NOT_FOUND') !== false ||
        strpos($upper, 'MODEL_NOT_FOUND') !== false;
    $isServerErr = $status >= 500 && $status < 600;

    $code = 'AI_ERROR';
    if ($isInvalidKey) {
        $code = 'INVALID_API_KEY';
    } elseif ($isUnavailable) {
        $code = 'MODEL_UNAVAILABLE';
    } elseif ($isRateLimit) {
        $code = 'RATE_LIMITED';
    } elseif ($isNotFound) {
        $code = 'MODEL_NOT_FOUND';
    }

    $retryable = !$isInvalidKey && ($isUnavailable || $isRateLimit || $isNotFound || $isServerErr);

    return [
        'status' => $status > 0 ? $status : 500,
        'code' => $code,
        'message' => $message,
        'retryable' => $retryable,
    ];
}

function callGeminiWithFallback(
    string $apiKey,
    array $models,
    array $contents,
    string $systemInstruction,
    bool $allowSearch
): array {
    $lastError = null;
    $lastMalformedRawText = null;
    $modelCount = count($models);

    for ($idx = 0; $idx < $modelCount; $idx++) {
        $candidate = $models[$idx];
        $maxAttempts = $idx === 0 ? 2 : 1;

        $genConfig = [
            'responseMimeType' => 'application/json',
            'temperature' => 0.3,
            'maxOutputTokens' => 2500,
        ];
        if ($candidate === 'gemini-3-flash-preview') {
            $genConfig['thinkingConfig'] = ['thinkingBudget' => 0];
        }

        $payload = json_encode([
            'systemInstruction' => [
                'parts' => [['text' => $systemInstruction]],
            ],
            'contents' => $contents,
            'generationConfig' => $genConfig,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        $url = 'https://generativelanguage.googleapis.com/v1beta/models/' .
            rawurlencode($candidate) .
            ':generateContent?key=' .
            rawurlencode($apiKey);

        for ($attempt = 1; $attempt <= $maxAttempts; $attempt++) {
            $res = httpRequest(
                'POST',
                $url,
                ['Content-Type: application/json'],
                $payload === false ? '{}' : $payload,
                45
            );

            if (!$res['ok']) {
                $errInfo = classifyProviderError($res['status'], $res['body'], $res['error']);
                $lastError = $errInfo;
                if (!$errInfo['retryable']) {
                    throw new ProviderApiException($errInfo['message'], $errInfo['status'], $errInfo['code']);
                }
                $isTransientPrimary =
                    $idx === 0 &&
                    $attempt < $maxAttempts &&
                    ($errInfo['code'] === 'MODEL_UNAVAILABLE' || $errInfo['status'] === 503);
                if ($isTransientPrimary) {
                    usleep(800000);
                    continue;
                }
                break;
            }

            $data = json_decode($res['body'], true);
            $rawText = '';
            $parts = $data['candidates'][0]['content']['parts'] ?? [];
            if (is_array($parts)) {
                foreach ($parts as $part) {
                    if (is_array($part) && empty($part['thought']) && isset($part['text']) && is_string($part['text'])) {
                        $rawText .= $part['text'];
                    }
                }
            }
            $rawText = trim($rawText);

            $valid = parseAndValidateTutorJson($rawText, $candidate, $allowSearch);
            if ($valid !== null) {
                return $valid;
            }

            $lastMalformedRawText = $rawText;
            $lastError = [
                'status' => 502,
                'code' => 'MALFORMED_RESPONSE',
                'message' => "Model {$candidate} returned malformed or degenerate output.",
                'retryable' => true,
            ];
            if ($idx === 0 && $attempt < $maxAttempts) {
                usleep(500000);
                continue;
            }
            break;
        }
    }

    if ($lastMalformedRawText !== null) {
        $salvaged = salvageReplyFromMalformedJson($lastMalformedRawText);
        if ($salvaged !== null) {
            return ['reply' => $salvaged, 'actions' => []];
        }
        throw new ProviderApiException(
            'The AI returned a malformed response. Please try again.',
            502,
            'MALFORMED_RESPONSE'
        );
    }

    $errInfo = $lastError ?? [
        'status' => 503,
        'code' => 'MODEL_UNAVAILABLE',
        'message' => 'All configured Gemini models are currently unavailable. Please try again shortly.',
    ];
    $finalStatus = $errInfo['status'] === 404 ? 503 : $errInfo['status'];
    throw new ProviderApiException(
        'Gemini models (' . implode(', ', $models) . ') are temporarily unavailable: ' . $errInfo['message'],
        $finalStatus,
        $errInfo['code']
    );
}

function askGeminiTutor(array $input, string $apiKey): array
{
    $overrideModel = isset($input['model']) && is_string($input['model']) ? $input['model'] : '';
    $models = getModelCandidates('gemini', $overrideModel);

    $historyContents = [];
    $history = isset($input['history']) && is_array($input['history']) ? $input['history'] : [];
    foreach ($history as $msg) {
        if (!is_array($msg) || !isset($msg['text'])) {
            continue;
        }
        $role = isset($msg['role']) && $msg['role'] === 'assistant' ? 'model' : 'user';
        $historyContents[] = [
            'role' => $role,
            'parts' => [['text' => (string) $msg['text']]],
        ];
    }

    $board = isset($input['board']) && is_array($input['board']) ? $input['board'] : null;
    $userParts = [];
    if ($board !== null && !empty($board['imageBase64']) && is_string($board['imageBase64'])) {
        $mimeType = !empty($board['mimeType']) && is_string($board['mimeType'])
            ? $board['mimeType']
            : 'image/png';
        $userParts[] = [
            'inlineData' => [
                'mimeType' => $mimeType,
                'data' => $board['imageBase64'],
            ],
        ];
    }

    $userMessage = trim((string) ($input['message'] ?? ''));
    $userParts[] = [
        'text' => formatBoardSummary($board) . "\n\nSTUDENT MESSAGE:\n" . $userMessage,
    ];

    $contents = $historyContents;
    $contents[] = [
        'role' => 'user',
        'parts' => $userParts,
    ];

    $mode = isset($input['mode']) && is_string($input['mode']) ? $input['mode'] : 'auto';
    $allowSearch = !array_key_exists('webSearch', $input) || $input['webSearch'] !== false;
    $preferChat = !empty($board['preferChatExplanation']);

    $firstPass = callGeminiWithFallback(
        $apiKey,
        $models,
        $contents,
        buildSystemPrompt($mode, $allowSearch, $preferChat),
        $allowSearch
    );

    if (empty($firstPass['searchQuery'])) {
        return $firstPass;
    }

    $query = (string) $firstPass['searchQuery'];
    $sources = searchInternet($query);

    $secondPassContents = $contents;
    $secondPassContents[] = [
        'role' => 'model',
        'parts' => [['text' => json_encode(['searchQuery' => $query, 'reply' => '', 'actions' => []])]],
    ];
    $secondPassContents[] = [
        'role' => 'user',
        'parts' => [['text' => formatSearchResultsForModel($query, $sources)]],
    ];

    $finalResult = callGeminiWithFallback(
        $apiKey,
        $models,
        $secondPassContents,
        buildSystemPrompt($mode, false, $preferChat),
        false
    );

    $finalResult['searchQuery'] = $query;
    $finalResult['sources'] = $sources;
    return $finalResult;
}

function callOpenAIWithFallback(string $apiKey, array $models, array $messages, bool $allowSearch): array
{
    $baseUrl = rtrim(getConfigValue('OPENAI_BASE_URL', 'https://api.openai.com/v1'), '/');
    $lastError = null;
    $lastMalformedRawText = null;
    $modelCount = count($models);

    for ($idx = 0; $idx < $modelCount; $idx++) {
        $candidate = $models[$idx];
        $maxAttempts = $idx === 0 ? 2 : 1;

        $payload = json_encode([
            'model' => $candidate,
            'messages' => $messages,
            'response_format' => ['type' => 'json_object'],
            'temperature' => 0.3,
            'max_tokens' => 2500,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        for ($attempt = 1; $attempt <= $maxAttempts; $attempt++) {
            $res = httpRequest(
                'POST',
                $baseUrl . '/chat/completions',
                [
                    'Content-Type: application/json',
                    'Authorization: Bearer ' . $apiKey,
                ],
                $payload === false ? '{}' : $payload,
                45
            );

            if (!$res['ok']) {
                $errInfo = classifyProviderError($res['status'], $res['body'], $res['error']);
                $lastError = $errInfo;
                if (!$errInfo['retryable']) {
                    throw new ProviderApiException($errInfo['message'], $errInfo['status'], $errInfo['code']);
                }
                if ($idx === 0 && $attempt < $maxAttempts && ($res['status'] === 503 || $res['status'] === 500)) {
                    usleep(800000);
                    continue;
                }
                break;
            }

            $data = json_decode($res['body'], true);
            $rawText = trim((string) ($data['choices'][0]['message']['content'] ?? ''));

            $valid = parseAndValidateTutorJson($rawText, $candidate, $allowSearch);
            if ($valid !== null) {
                return $valid;
            }

            $lastMalformedRawText = $rawText;
            $lastError = [
                'status' => 502,
                'code' => 'MALFORMED_RESPONSE',
                'message' => "OpenAI model {$candidate} returned malformed output.",
                'retryable' => true,
            ];
            if ($idx === 0 && $attempt < $maxAttempts) {
                usleep(500000);
                continue;
            }
            break;
        }
    }

    if ($lastMalformedRawText !== null) {
        $salvaged = salvageReplyFromMalformedJson($lastMalformedRawText);
        if ($salvaged !== null) {
            return ['reply' => $salvaged, 'actions' => []];
        }
        throw new ProviderApiException(
            'OpenAI returned a malformed response. Please try again.',
            502,
            'MALFORMED_RESPONSE'
        );
    }

    $errInfo = $lastError ?? [
        'status' => 503,
        'code' => 'MODEL_UNAVAILABLE',
        'message' => 'OpenAI models are currently unavailable.',
    ];
    throw new ProviderApiException($errInfo['message'], $errInfo['status'], $errInfo['code']);
}

function askOpenAITutor(array $input, string $apiKey): array
{
    $overrideModel = isset($input['model']) && is_string($input['model']) ? $input['model'] : '';
    $models = getModelCandidates('openai', $overrideModel);

    $historyMsgs = [];
    $history = isset($input['history']) && is_array($input['history']) ? $input['history'] : [];
    foreach ($history as $msg) {
        if (!is_array($msg) || !isset($msg['text'])) {
            continue;
        }
        $role = isset($msg['role']) && $msg['role'] === 'assistant' ? 'assistant' : 'user';
        $historyMsgs[] = [
            'role' => $role,
            'content' => (string) $msg['text'],
        ];
    }

    $board = isset($input['board']) && is_array($input['board']) ? $input['board'] : null;
    $userContent = [];
    if ($board !== null && !empty($board['imageBase64']) && is_string($board['imageBase64'])) {
        $mimeType = !empty($board['mimeType']) && is_string($board['mimeType'])
            ? $board['mimeType']
            : 'image/png';
        $userContent[] = [
            'type' => 'image_url',
            'image_url' => [
                'url' => "data:{$mimeType};base64,{$board['imageBase64']}",
            ],
        ];
    }

    $userMessage = trim((string) ($input['message'] ?? ''));
    $userContent[] = [
        'type' => 'text',
        'text' => formatBoardSummary($board) . "\n\nSTUDENT MESSAGE:\n" . $userMessage,
    ];

    $mode = isset($input['mode']) && is_string($input['mode']) ? $input['mode'] : 'auto';
    $allowSearch = !array_key_exists('webSearch', $input) || $input['webSearch'] !== false;
    $preferChat = !empty($board['preferChatExplanation']);

    $firstPassMessages = array_merge(
        [['role' => 'system', 'content' => buildSystemPrompt($mode, $allowSearch, $preferChat)]],
        $historyMsgs,
        [['role' => 'user', 'content' => $userContent]]
    );

    $firstPass = callOpenAIWithFallback($apiKey, $models, $firstPassMessages, $allowSearch);

    if (empty($firstPass['searchQuery'])) {
        return $firstPass;
    }

    $query = (string) $firstPass['searchQuery'];
    $sources = searchInternet($query);

    $secondPassMessages = array_merge(
        [['role' => 'system', 'content' => buildSystemPrompt($mode, false, $preferChat)]],
        $historyMsgs,
        [
            ['role' => 'user', 'content' => $userContent],
            [
                'role' => 'assistant',
                'content' => json_encode(['searchQuery' => $query, 'reply' => '', 'actions' => []]),
            ],
            ['role' => 'user', 'content' => formatSearchResultsForModel($query, $sources)],
        ]
    );

    $finalResult = callOpenAIWithFallback($apiKey, $models, $secondPassMessages, false);
    $finalResult['searchQuery'] = $query;
    $finalResult['sources'] = $sources;
    return $finalResult;
}

function verifyProviderKey(string $provider, string $apiKey): array
{
    $trimmed = trim($apiKey);
    if ($trimmed === '') {
        return ['ok' => false, 'error' => ($provider === 'openai' ? 'OpenAI' : 'Gemini') . ' API key is empty.'];
    }

    if ($provider === 'openai') {
        $baseUrl = rtrim(getConfigValue('OPENAI_BASE_URL', 'https://api.openai.com/v1'), '/');
        $res = httpRequest(
            'GET',
            $baseUrl . '/models',
            ['Authorization: Bearer ' . $trimmed],
            null,
            7
        );
        if ($res['ok']) {
            return ['ok' => true];
        }
        $errInfo = classifyProviderError($res['status'], $res['body'], $res['error']);
        return ['ok' => false, 'error' => $errInfo['message']];
    }

    $url = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=' . rawurlencode($trimmed);
    $res = httpRequest('GET', $url, [], null, 7);
    if ($res['ok']) {
        return ['ok' => true];
    }
    $errInfo = classifyProviderError($res['status'], $res['body'], $res['error']);
    return ['ok' => false, 'error' => $errInfo['message']];
}

// Route resolution
$route = '';
if (isset($_GET['route']) && is_string($_GET['route'])) {
    $route = trim($_GET['route'], "/ \t\n\r");
} elseif (!empty($_SERVER['PATH_INFO']) && is_string($_SERVER['PATH_INFO'])) {
    $route = trim($_SERVER['PATH_INFO'], "/ \t\n\r");
}
if (substr($route, 0, 4) === 'api/') {
    $route = substr($route, 4);
}
if ($route === '') {
    $route = 'health';
}

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

if ($route === 'health' && $method === 'GET') {
    $providers = getProviderEnvInfo();
    $payload = [
        'ok' => true,
        'hasApiKey' => $providers['gemini']['hasEnvKey'] || $providers['openai']['hasEnvKey'],
        'model' => $providers['gemini']['defaultModel'],
        'providers' => $providers,
    ];
    $driveClientId = getConfigValue('GOOGLE_CLIENT_ID');
    if ($driveClientId !== '') {
        $payload['googleDriveClientId'] = $driveClientId;
    }
    respondJson($payload);
}

$rawInput = file_get_contents('php://input');
$body = json_decode($rawInput === false || $rawInput === '' ? '{}' : $rawInput, true);
if (!is_array($body)) {
    respondJson(['error' => 'Invalid JSON request payload'], 400);
}

if ($route === 'verify-key' && $method === 'POST') {
    $provider = isset($body['provider']) && is_string($body['provider']) ? $body['provider'] : '';
    if (!in_array($provider, ['gemini', 'openai'], true)) {
        respondJson(['ok' => false, 'error' => 'Invalid provider'], 400);
    }

    $headerKey = getRequestHeader('x-ai-api-key');
    $envKeyRaw = $provider === 'openai'
        ? getConfigValue('OPENAI_API_KEY')
        : getConfigValue('GEMINI_API_KEY');
    $placeholder = $provider === 'openai' ? 'your_openai_api_key_here' : 'your_gemini_api_key_here';
    $envKey = hasValidEnvKey($envKeyRaw, $placeholder) ? $envKeyRaw : '';

    $keyToTest = $headerKey !== '' ? $headerKey : $envKey;
    if ($keyToTest === '') {
        $label = $provider === 'openai' ? 'OpenAI' : 'Gemini';
        respondJson(['ok' => false, 'error' => "No {$label} API key provided or found on server."], 400);
    }

    $result = verifyProviderKey($provider, $keyToTest);
    if (!empty($result['ok'])) {
        respondJson(['ok' => true]);
    }
    respondJson(['ok' => false, 'error' => $result['error'] ?? 'Key verification failed'], 401);
}

if ($route === 'tutor' && $method === 'POST') {
    $message = isset($body['message']) && is_string($body['message']) ? trim($body['message']) : '';
    if ($message === '') {
        respondJson(['error' => 'Invalid request payload: message cannot be empty'], 400);
    }

    $provider = isset($body['provider']) && in_array($body['provider'], ['gemini', 'openai'], true)
        ? $body['provider']
        : 'gemini';

    $headerKey = getRequestHeader('x-ai-api-key');
    $envKeyRaw = $provider === 'openai'
        ? getConfigValue('OPENAI_API_KEY')
        : getConfigValue('GEMINI_API_KEY');
    $placeholder = $provider === 'openai' ? 'your_openai_api_key_here' : 'your_gemini_api_key_here';
    $envKey = hasValidEnvKey($envKeyRaw, $placeholder) ? $envKeyRaw : '';

    $activeKey = $headerKey !== '' ? $headerKey : $envKey;
    if ($activeKey === '') {
        $label = $provider === 'openai' ? 'OpenAI' : 'Gemini';
        respondJson([
            'error' => "{$label} API key is not configured. Click \"API Key\" in the top bar to enter it.",
            'code' => 'MISSING_API_KEY',
        ], 503);
    }

    try {
        $result = $provider === 'openai'
            ? askOpenAITutor($body, $activeKey)
            : askGeminiTutor($body, $activeKey);
        respondJson($result);
    } catch (ProviderApiException $e) {
        respondJson([
            'error' => $e->getMessage(),
            'code' => $e->errorCode,
        ], $e->statusCode);
    } catch (Throwable $e) {
        respondJson([
            'error' => $e->getMessage(),
            'code' => 'AI_ERROR',
        ], 500);
    }
}

respondJson(['error' => 'Unknown API route or HTTP method'], 404);
