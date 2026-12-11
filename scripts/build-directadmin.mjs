import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const rootDir = path.resolve(__dirname, '..')
const clientDir = path.join(rootDir, 'client')
const tempDistDir = path.join(clientDir, 'dist-directadmin')
const targetDir = path.join(rootDir, 'directadmin-php')
const viteBin = path.join(clientDir, 'node_modules', 'vite', 'bin', 'vite.js')

if (!fs.existsSync(viteBin)) {
  console.error(`[build:directadmin] Could not find Vite at ${viteBin}. Run npm run install:all first.`)
  process.exit(1)
}

console.log('[build:directadmin] Building relative-path client bundle for DirectAdmin...')

execFileSync(process.execPath, [viteBin, 'build'], {
  cwd: clientDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_BASE_PATH: './',
    VITE_API_BASE: './api.php?route=',
    VITE_OUT_DIR: 'dist-directadmin',
    VITE_EMPTY_OUT_DIR: 'true',
  },
})

fs.mkdirSync(targetDir, { recursive: true })

// Clean previous static build outputs while preserving PHP & Apache files
const staleStaticAssets = path.join(targetDir, 'assets')
const staleIndex = path.join(targetDir, 'index.html')
if (fs.existsSync(staleStaticAssets)) {
  fs.rmSync(staleStaticAssets, { recursive: true, force: true })
}
if (fs.existsSync(staleIndex)) {
  fs.rmSync(staleIndex, { force: true })
}

// Copy built static assets into directadmin-php/
for (const entry of fs.readdirSync(tempDistDir, { withFileTypes: true })) {
  const src = path.join(tempDistDir, entry.name)
  const dest = path.join(targetDir, entry.name)
  fs.cpSync(src, dest, { recursive: true, force: true })
}

// Clean up temporary directory
fs.rmSync(tempDistDir, { recursive: true, force: true })

const files = fs.readdirSync(targetDir).sort()
console.log('[build:directadmin] Ready in directadmin-php/:', files.join(', '))
