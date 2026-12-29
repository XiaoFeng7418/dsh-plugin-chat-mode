import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Script } from 'node:vm'
import satisfies from 'semver/functions/satisfies.js'

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const pkg = JSON.parse(read('package.json'))
const client = read('client.js').replace(/\r\n/g, '\n')
const patch = read('cordis.patch.yml')

test('the bundle advertises its DSH range to both the loader and the marketplace', () => {
  // DSH includes prereleases when checking engines.dsh. Keep the old range
  // and opt into verified previews individually, not the entire next minor.
  const accepts = version => satisfies(version, pkg.engines.dsh, { includePrerelease: true })
  for (const version of [
    '0.2.2-rc.1', '0.2.2-rc.5', '0.3.0-rc.4', '0.3.0-rc.5', '0.3.0',
    '0.4.0-alpha.1', '0.4.0-alpha.2', '0.4.0-alpha.3', '0.4.0-rc.1',
    '0.4.0-rc.2', '0.4.1-alpha.1',
  ]) {
    assert.equal(accepts(version), true, version)
  }
  for (const version of [
    '0.2.1', '0.4.0-alpha.0', '0.4.0-alpha.1.1', '0.4.0-alpha.4',
    '0.4.0-beta.1', '0.4.0-rc.0', '0.4.0-rc.1.1', '0.4.0-rc.2.1', '0.4.0-rc.3', '0.4.0',
    '0.4.1-alpha.0', '0.4.1-alpha.1.1', '0.4.1-alpha.2', '0.4.1-beta.1', '0.4.1', '0.5.0',
  ]) {
    assert.equal(accepts(version), false, version)
  }
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.ok(pkg.files.includes('cordis.patch.yml'))
})

function cssBlock(selector) {
  const start = client.indexOf(selector + ' {')
  assert.ok(start >= 0, 'missing CSS rule: ' + selector)
  return client.slice(start, client.indexOf('\n}', start) + 2)
}

test('the browser entry remains a packaged, hand-written classic script', () => {
  assert.equal(pkg.exports['./client'], './client.js')
  assert.ok(pkg.files.includes('client.js'))
  assert.ok(pkg.files.includes('NOTICE'))
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.dsh.client.immediately, true)
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-conversation'))
  assert.doesNotMatch(client, /^\s*(?:import|export)\s/m)
  assert.doesNotThrow(() => new Script(client))
  assert.equal((client.match(/window\.__ModuleLoader__\.load\(/g) ?? []).length, 1)
  assert.match(client, /id: 'dsh-plugin-chat-mode'/)
  assert.match(client, /factory\(require\)/)
  assert.match(client, /require\('react'\)/)
  assert.match(client, /React\.createElement/)
  assert.match(client, /document\.createElement\('style'\)/)
  assert.match(client, /getElementById\(STYLE_ID\)/)
  assert.doesNotMatch(client, /require\('(?!react')[^']+'/)
  assert.doesNotMatch(client, /\b(?:fetch|XMLHttpRequest|sendBeacon)\s*\(/)
  assert.doesNotMatch(client, /(?<![a-zA-Z])[a-zA-Z]:[\\/]/)
})

test('registration, Chat gating and the existing state transports are preserved', () => {
  assert.match(patch, /id: chat-mode-client/)
  assert.match(patch, /clientOnly: true/)
  assert.match(read('src/index.js'), /clientOnly/)
  assert.match(client, /conversation\.input\.left/)
  assert.match(client, /preset !== CHAT_PRESET\) return null/)
  assert.match(client, /const CHAT_PRESET = 'chat-mode'/)
  assert.match(client, /directoryStore: directory\.store/)
  assert.match(client, /select: \(selection\) => directory\.select\(selection\)/)
  assert.match(client, /remote\.commands\.execute\(sessionId, line, \[\]\)/)
  assert.match(client, /ctx\.on\('command\/executed'/)
  assert.match(client, /deepseek-ai\/chat-demo/)
})

test('press and hover keep the 34px pills in place, with keyboard focus in both themes', () => {
  const normal = cssBlock('.chat-mode-toggles button.chat-mode-toggle')
  for (const value of ['height: 34px', 'padding: 0 10px', 'font-size: 13px', 'gap: 4px',
    'box-sizing: border-box', 'appearance: none', 'cursor: pointer']) assert.ok(normal.includes(value), value)
  assert.doesNotMatch(normal, /transform|\btransition: all/)
  assert.doesNotMatch(client, /scale\(|:active\s*\{|cursor: not-allowed/)
  const selected = cssBlock(".chat-mode-toggles button.chat-mode-toggle[aria-pressed='true']")
  assert.match(selected, /background-color: var\(--cm-soft\)/)
  assert.match(selected, /border-color: var\(--cm-selected-border\)/)
  assert.match(cssBlock(".chat-mode-toggles[data-theme='dark']"), /--cm-label:/)
  assert.match(cssBlock('.chat-mode-toggles button.chat-mode-toggle:focus-visible'), /var\(--cm-focus\)/)
})

test('reduced motion disables transitions and leaves the SVG in its resting pose', () => {
  const reduced = cssBlock('@media (prefers-reduced-motion: reduce)')
  assert.match(reduced, /\.chat-mode-tooltip/)
  assert.match(reduced, /transition: none/)
  assert.match(client, /matchMedia.*prefers-reduced-motion: reduce/)
})

test('tooltip styling escapes the composer and keeps the product copy', () => {
  const tip = cssBlock('.chat-mode-tooltip')
  assert.match(tip, /position: fixed/)
  assert.match(tip, /pointer-events: none/)
  assert.doesNotMatch(client, /title:|chat-mode-toggle::after|innerHTML/)
  assert.match(client, /'aria-description': props\.tooltip/)
  for (const text of ['先思考后回答，解决推理问题', '按需搜索网页', '深度思考', '智能搜索']) {
    assert.ok(client.includes(text))
  }
})
