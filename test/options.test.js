/**
 * Unit tests for the option layer and the request-shape helpers.
 *
 * Run with `npm test` (or `pnpm test`). The plugin itself is wired into DSH,
 * so these tests focus on the pure decisions: defaults, file precedence,
 * validation and the temperature gate.
 */

import assert from 'node:assert/strict'
import { lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  DEFAULTS,
  configFilePath,
  dshHome,
  loadOptions,
  readConfigFile,
  saveConfigFile,
  shouldSendTemperature,
  thinkingSupportOf,
} from '../src/options.js'
import {
  CONCISE_PROMPT,
  CREATIVE_PROMPT,
  WEB_TONE_PROMPT,
  localDate,
  promptFor,
  promptForTone,
} from '../src/prompts.js'

function withHome(fn) {
  const home = mkdtempSync(join(tmpdir(), 'chat-mode-test-'))
  try {
    return fn(home, { DSH_HOME: home })
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

test('defaults apply when neither the row nor the file configures anything', () => {
  withHome((home, env) => {
    const options = loadOptions(undefined, { env })
    assert.deepEqual(options, { ...DEFAULTS })
    assert.equal(options.promptMode, 'web-tone')
    assert.equal(options.temperature, 1)
    assert.equal(options.defaultThinking, 'off')
    assert.equal(options.traceFile, null)
  })
})

test('the user file overrides the row config', () => {
  withHome((home, env) => {
    writeFileSync(join(home, 'chat-mode.json'), JSON.stringify({
      promptMode: 'custom',
      customPrompt: 'Be brief.',
      temperature: 0.6,
    }))
    const options = loadOptions({ promptMode: 'web-tone', temperature: 1.2 }, { env })
    assert.equal(options.promptMode, 'custom')
    assert.equal(options.customPrompt, 'Be brief.')
    assert.equal(options.temperature, 0.6)
  })
})

test('invalid values are dropped with a warning instead of failing the preset', () => {
  withHome((home, env) => {
    writeFileSync(join(home, 'chat-mode.json'), JSON.stringify({
      promptMode: 'marketing',
      temperature: 9,
      defaultThinking: 'always',
      surprise: true,
    }))
    const warnings = []
    const options = loadOptions(undefined, { env, warn: message => warnings.push(message) })
    assert.equal(options.promptMode, 'web-tone')
    assert.equal(options.temperature, 1)
    assert.equal(options.defaultThinking, 'off')
    assert.equal(warnings.length, 4)
  })
})

test('a malformed override file is ignored, not fatal', () => {
  withHome((home, env) => {
    writeFileSync(join(home, 'chat-mode.json'), '{ not json')
    const warnings = []
    const options = loadOptions(undefined, { env, warn: message => warnings.push(message) })
    assert.equal(options.promptMode, 'web-tone')
    assert.match(warnings[0], /not valid JSON/)
  })
})

test('DSH_HOME wins over the default home for the override path', () => {
  withHome((home, env) => {
    assert.equal(dshHome(env), home)
    assert.equal(configFilePath(env), join(home, 'chat-mode.json'))
    assert.deepEqual(readConfigFile(join(home, 'missing.json'), () => {}), {})
  })
})

test('temperature is only sent for a non-thinking request it has not set itself', () => {
  assert.equal(shouldSendTemperature('off', 1, undefined), true)
  assert.equal(shouldSendTemperature('off', 0, undefined), true)
  assert.equal(shouldSendTemperature('high', 1, undefined), false)
  assert.equal(shouldSendTemperature(undefined, 1, undefined), false)
  assert.equal(shouldSendTemperature('off', null, undefined), false)
  assert.equal(shouldSendTemperature('off', 1, 0.7), false)
})

test('a model that states it cannot think gets the default temperature on auto', () => {
  // `/think auto` and "no effort chosen" are the adapter default. DeepSeek turns
  // thinking on there, so only an explicitly non-thinking model may receive one.
  assert.equal(shouldSendTemperature(undefined, 1, undefined, false), true)
  assert.equal(shouldSendTemperature('auto', 1, undefined, false), true)
  assert.equal(shouldSendTemperature(null, 1, undefined, false), true)
  assert.equal(shouldSendTemperature(undefined, 1, undefined, true), false)
  assert.equal(shouldSendTemperature(undefined, 1, undefined, undefined), false)
  assert.equal(shouldSendTemperature('auto', 1, undefined, undefined), false)
  assert.equal(shouldSendTemperature('high', 1, undefined, false), false)
  assert.equal(shouldSendTemperature('off', 1, undefined, true), true)
  assert.equal(shouldSendTemperature(undefined, 1, 0.3, false), false)
})

test('thinking capability is read from the model entry when it is stated', () => {
  assert.equal(thinkingSupportOf({ supportsThinking: true }), true)
  assert.equal(thinkingSupportOf({ supportsThinking: false }), false)
  assert.equal(thinkingSupportOf({ supportsReasoning: false }), false)
  assert.equal(thinkingSupportOf({ capabilities: { thinking: false } }), false)
  assert.equal(thinkingSupportOf({ capabilities: { reasoning: true } }), true)
  assert.equal(thinkingSupportOf({ reasoningEfforts: ['low', 'high'] }), true)
  assert.equal(thinkingSupportOf({ reasoningEfforts: [] }), false)
  assert.equal(thinkingSupportOf({ capabilities: { reasoningEfforts: [] } }), false)
  // Unknown shapes stay unknown instead of being read as "cannot think".
  assert.equal(thinkingSupportOf({ provider: 'deepseek', model: 'deepseek-flash' }), undefined)
  assert.equal(thinkingSupportOf(undefined), undefined)
  assert.equal(thinkingSupportOf(null), undefined)
})

test('prompt modes resolve to the tone prompt, the custom text or nothing', () => {
  const today = localDate()
  assert.equal(promptFor({ promptMode: 'web-tone', customPrompt: '' }), `今天是${today}。${WEB_TONE_PROMPT}`)
  assert.equal(promptFor({ promptMode: 'web-tone', customPrompt: '', includeDate: false }), WEB_TONE_PROMPT)
  assert.equal(promptFor({ promptMode: 'empty', customPrompt: 'ignored' }), '')
  assert.equal(promptFor({ promptMode: 'custom', customPrompt: '  Hi.  ' }), 'Hi.')
  assert.equal(promptFor({ promptMode: 'custom', customPrompt: '   ' }), '')
})

test('the date prefix is day-granular, local and never added to empty/custom', () => {
  assert.match(localDate(new Date(2026, 11, 10, 23, 59, 58)), /^2026-12-10$/)
  assert.equal(localDate(new Date(2026, 0, 1, 0, 0, 1)), '2026-01-01')
  assert.equal(
    promptForTone({ tone: 'web-tone', customPrompt: '', date: '2026-12-10' }),
    `今天是2026-12-10。${WEB_TONE_PROMPT}`,
  )
  assert.doesNotMatch(promptForTone({ tone: 'web-tone', customPrompt: '', date: '2026-12-10' }), /\d{2}:\d{2}/)
  assert.equal(promptForTone({ tone: 'empty', customPrompt: '', date: '2026-12-10' }), '')
  assert.equal(promptForTone({ tone: 'custom', customPrompt: 'Hi.', date: '2026-12-10' }), 'Hi.')
  assert.equal(
    promptForTone({ tone: 'concise', customPrompt: '', date: '2026-12-10' }),
    `今天是2026-12-10。${CONCISE_PROMPT}`,
  )
  assert.equal(
    promptForTone({ tone: 'creative', customPrompt: '', date: '2026-12-10' }),
    `今天是2026-12-10。${CREATIVE_PROMPT}`,
  )
  assert.equal(promptForTone({ tone: 'concise', customPrompt: '', includeDate: false }), CONCISE_PROMPT)
})

test('the shipped tone prompt stays short enough to be cheaper than one tool schema', () => {
  // 中文没有空格，按字符数做上限；DeepSeek 分词下 1 个常用汉字约 1 token，
  // 因此含日期前缀后 100 字仍落在 80 tokens 的目标附近，并留出标点余量。
  const composed = promptForTone({ tone: 'web-tone', customPrompt: '', date: '2026-12-10' })
  assert.ok(composed.length <= 100, `tone prompt has ${composed.length} characters`)
  assert.ok(!WEB_TONE_PROMPT.includes('\n'), 'tone prompt stays on one line')
  assert.match(WEB_TONE_PROMPT, /用用户提问的语言回答/, 'tone prompt follows the user language')
  assert.match(WEB_TONE_PROMPT, /客服腔/, 'tone prompt rules out canned service phrasing')
  assert.match(WEB_TONE_PROMPT, /复杂问题/, 'tone prompt leaves room for long answers')
})

test('web search provider defaults to the isolated official channel', () => {
  withHome((home, env) => {
    const options = loadOptions(undefined, { env })
    assert.equal(options.webSearchProvider, 'deepseek-official')
    assert.equal(DEFAULTS.webSearchProvider, 'deepseek-official')
    const inherited = loadOptions({ webSearchProvider: 'inherit' }, { env })
    assert.equal(inherited.webSearchProvider, 'inherit')
  })
})

test('an unknown web search provider is rejected with a warning', () => {
  withHome((home, env) => {
    const warnings = []
    const options = loadOptions({ webSearchProvider: 'deepseek-search-api' }, { env, warn: m => warnings.push(m) })
    assert.equal(options.webSearchProvider, 'deepseek-official')
    assert.equal(warnings.length, 1)
    assert.match(warnings[0], /webSearchProvider/)
  })
})

test('Windows BOM files load and retain unrelated keys on save', () => {
  withHome((home, env) => {
    const file = configFilePath(env)
    writeFileSync(file, '\uFEFF{"webSearch":true,"keepMe":12}')
    assert.equal(loadOptions(undefined, { env }).webSearch, true)
    assert.equal(saveConfigFile(file, { temperature: 0.6 }, assert.fail), true)
    assert.deepEqual(readConfigFile(file, assert.fail), { webSearch: true, keepMe: 12, temperature: 0.6 })
    assert.deepEqual(readdirSync(home), ['chat-mode.json'])
  })
})

test('the documented trace file path expands the home prefix', () => {
  withHome((home, env) => {
    const options = loadOptions({ traceFile: '~/.dsh/chat-mode-trace.jsonl' }, { env })
    assert.equal(options.traceFile, join(homedir(), '.dsh', 'chat-mode-trace.jsonl'))
    assert.equal(loadOptions({ traceFile: 'relative.jsonl' }, { env }).traceFile, 'relative.jsonl')
  })
})

test('saveConfigFile merges the patch and keeps unrelated keys', () => {
  withHome((home, env) => {
    const file = configFilePath(env)
    writeFileSync(file, JSON.stringify({ promptMode: 'empty', keepMe: 42 }))
    const warnings = []
    assert.equal(saveConfigFile(file, { temperature: null, webSearch: true }, m => warnings.push(m)), true)
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(saved.promptMode, 'empty')
    assert.equal(saved.keepMe, 42)
    assert.equal(saved.temperature, null)
    assert.equal(saved.webSearch, true)
    assert.deepEqual(warnings, [])
  })
})

test('saveConfigFile keeps a recoverable copy before replacing a corrupt file', () => {
  withHome((home, env) => {
    const file = configFilePath(env)
    writeFileSync(file, '{ broken')
    const warnings = []
    assert.equal(saveConfigFile(file, { promptMode: 'concise' }, m => warnings.push(m)), true)
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(saved.promptMode, 'concise')
    assert.match(warnings[0], /not valid JSON/)
    const backups = readdirSync(home).filter(name => name.endsWith('.bak'))
    assert.equal(backups.length, 1)
    assert.equal(readFileSync(join(home, backups[0]), 'utf8'), '{ broken')
  })
})

test('invalid UTF-8 inside JSON is backed up byte for byte, never silently normalized', () => {
  withHome((home, env) => {
    const file = configFilePath(env)
    const bytes = Buffer.from('{"customPrompt":"\xff"}', 'latin1')
    writeFileSync(file, bytes)
    assert.deepEqual(readConfigFile(file, () => {}), {})
    assert.equal(saveConfigFile(file, { promptMode: 'empty' }, () => {}), true)
    const [backup] = readdirSync(home).filter(name => name.endsWith('.bak'))
    assert.deepEqual(readFileSync(join(home, backup)), bytes)
  })
})

test('saving through a file symlink updates its target, not the link', t => {
  withHome((home, env) => {
    const file = configFilePath(env)
    const target = join(home, 'shared.json')
    writeFileSync(target, '{"keep":42}')
    try { symlinkSync(target, file, 'file') } catch (error) {
      if (process.platform === 'win32' && /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM') {
        return t.skip('File symlinks require Windows Developer Mode or privileges')
      }
      throw error
    }
    assert.equal(saveConfigFile(file, { webSearch: true }, assert.fail), true)
    assert.ok(lstatSync(file).isSymbolicLink())
    assert.deepEqual(readConfigFile(target, assert.fail), { keep: 42, webSearch: true })
  })
})

test('a non-object override file is ignored, not fatal', () => {
  withHome((home, env) => {
    const file = configFilePath(env)
    writeFileSync(file, '[1, 2, 3]')
    const warnings = []
    const options = loadOptions(undefined, { env, warn: m => warnings.push(m) })
    assert.equal(options.promptMode, 'web-tone')
    assert.match(warnings[0], /expected a JSON object/)
  })
})

test('webSearch defaults to off so the request carries no tool schemas', () => {
  withHome((home, env) => {
    assert.equal(loadOptions(undefined, { env }).webSearch, false)
    assert.equal(loadOptions({ webSearch: true }, { env }).webSearch, true)
  })
})
