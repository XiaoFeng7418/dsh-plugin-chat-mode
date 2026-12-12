import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Script } from 'node:vm'

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const pkg = JSON.parse(read('package.json'))
const client = read('client.js').replace(/\r\n/g, '\n')
const patch = read('cordis.patch.yml')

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
  assert.match(client, /conversation\.input\.right/)
  assert.match(client, /preset !== CHAT_PRESET\) return null/)
  assert.match(client, /const CHAT_PRESET = 'chat-mode'/)
  assert.match(client, /directoryStore: directory\.store/)
  assert.match(client, /select: \(selection\) => directory\.select\(selection\)/)
  assert.match(client, /remote\.commands\.execute\(sessionId, line, \[\]\)/)
  assert.match(client, /ctx\.on\('command\/executed', handler\)/)
  assert.match(client, /deepseek-ai\/chat-demo/)
})

test('the pills use restrained neutral hover and separate selected border and halo', () => {
  const normal = cssBlock('.chat-mode-toggles button.chat-mode-toggle')
  for (const value of ['height: 34px', 'border-radius: 18px', 'font-size: 13px',
    'appearance: none', 'outline: none', 'border-style: solid', 'border-width: 1px',
    'background-color: transparent', 'cursor: pointer']) assert.ok(normal.includes(value), value)
  assert.match(client, /--cm-border: rgba\(0, 0, 0, 0\.12\)/)
  assert.match(client, /--cm-hover: rgba\(0, 0, 0, 0\.035\)/)
  assert.match(client, /--cm-selected-border: rgba\(77, 107, 254, 0\.32\)/)
  assert.match(client, /--cm-label: #4d6bfe/)
  assert.match(client, /--cm-soft: rgba\(77, 107, 254, 0\.12\)/)
  const selected = cssBlock(".chat-mode-toggles button.chat-mode-toggle[aria-pressed='true']")
  assert.match(selected, /background-color: var\(--cm-soft\)/)
  assert.match(selected, /border-color: var\(--cm-selected-border\)/)
  assert.match(selected, /box-shadow: none/)
  const hover = cssBlock(".chat-mode-toggles button.chat-mode-toggle[aria-pressed='true']:hover")
  assert.match(hover, /border-color: var\(--cm-accent\)/)
  assert.match(hover, /box-shadow: 0 0 0 2px var\(--cm-glow\)/)
  assert.match(client, /--cm-glow: rgba\(77, 107, 254, 0\.14\)/)
  assert.match(cssBlock(".chat-mode-toggles[data-theme='dark']"), /--cm-label: #a0b4ff/)
  for (const prefix of ['', "[aria-pressed='true']"]) {
    assert.match(cssBlock('.chat-mode-toggles button.chat-mode-toggle' + prefix + ':focus-visible'),
      /box-shadow: 0 0 0 2px var\(--cm-focus\)/)
  }
  assert.doesNotMatch(client, /\bdisabled:|aria-disabled|cursor: not-allowed/)
})

test('the atom layers sweep equal angles in opposite on/off directions', () => {
  assert.match(client, /className: 'cm-think-orbits'/)
  assert.match(client, /transform: 'rotate\(45 7 7\)'/)
  assert.match(client, /transform: 'rotate\(-45 7 7\)'/)
  const orbits = cssBlock('.cm-think-orbits')
  assert.match(orbits, /transform-box: view-box/)
  assert.match(orbits, /transform-origin: 7px 7px/)
  for (const [direction, sign] of [['on', ''], ['off', '-']]) {
    const frames = cssBlock('@keyframes cm-think-turn-' + direction)
    assert.match(frames, /from \{ transform: rotate\(0deg\); \}/)
    assert.ok(frames.includes('to { transform: rotate(' + sign + '180deg); }'))
    assert.doesNotMatch(frames, /scale|translate|opacity|stroke-dash/)
  }
  assert.doesNotMatch(client, /\.cm-think-core\s*\{|cm-think-core-pulse/)
  assert.doesNotMatch(client, /stroke-dash|strokeDash|fill-box/)
  assert.doesNotMatch(client, /animation:[^;]*infinite|animation-fill-mode/)
  assert.doesNotMatch(cssBlock('.chat-mode-icon svg'), /animation|transform:/)
})

test('globe rests on two curved longitudes and fades flattened arcs without a centre line', () => {
  assert.doesNotMatch(client, /clipPath|cm-globe-clip|translateX/)
  const meridian = cssBlock('.cm-globe-meridian')
  assert.match(meridian, /transform-box: view-box/)
  assert.match(meridian, /transform-origin: 7px 7px/)
  const parts = [0, 1, 2, 3]
  const pose = (text) => {
    const scale = /scaleX\(([-.\d]+)\)/.exec(text)
    assert.ok(scale, 'each meridian must use horizontal projection')
    return { scale: Number(scale[1]), opacity: Number(/opacity: ([.\d]+)/.exec(text)?.[1] ?? 1) }
  }
  const visible = (poses) => poses.filter((part) => part.opacity > 0)
    .map((part) => [part.scale, part.opacity]).sort((a, b) => a[0] - b[0])
  const restOff = parts.map((part) => pose(cssBlock('.cm-globe-meridian-' + part)))
  const restOn = restOff
  // The reference glyph has two curved longitudes, with no vertical centre line.
  assert.deepEqual(visible(restOff), [[-0.5, 1], [0.5, 1]])
  assert.equal(restOff[2].opacity, 0)
  assert.doesNotMatch(client, /aria-pressed='true'] \.cm-globe-meridian/)
  assert.doesNotMatch(client, /cm-globe-axis/)
  const rightward = [[-1, -0.5], [-0.5, -0.001], [0.001, 0.5], [0.5, 1]]
  for (const direction of ['on', 'off']) {
    const sweeps = parts.map((part) => {
      const frames = cssBlock('@keyframes cm-globe-turn-' + direction + '-' + part)
      assert.doesNotMatch(frames, /translate|rotate|scale\(|opacity|\d+%/)
      const start = /from \{([^}]+)\}/.exec(frames)
      const end = /to \{([^}]+)\}/.exec(frames)
      assert.ok(start && end)
      const sweep = { start: pose(start[1]), end: pose(end[1]) }
      assert.deepEqual([sweep.start.scale, sweep.end.scale],
        rightward[part].map((scale) => direction === 'on' ? scale : -scale))
      // Edge opacity runs separately, preserving the shared projection easing.
      sweep.start.opacity = part === 0 || part === 2 ? 0 : 1
      sweep.end.opacity = part === 1 || part === 3 ? 0 : 1
      const rule = cssBlock(".chat-mode-toggle[data-turn='" + direction + "'] .cm-globe-meridian-" + part)
      if (part === 0) assert.match(rule, /cm-globe-enter/)
      else if (part === 1) assert.match(rule, /cm-globe-approach-axis/)
      else if (part === 2) assert.match(rule, /cm-globe-leave-axis/)
      else if (part === 3) assert.match(rule, /cm-globe-exit/)
      return sweep
    })
    assert.deepEqual(visible(sweeps.map((sweep) => sweep.start)),
      visible(direction === 'on' ? restOff : restOn), 'no initial jump')
    assert.deepEqual(visible(sweeps.map((sweep) => sweep.end)),
      visible(direction === 'on' ? restOn : restOff), 'no jump when data-turn clears')
    for (const sweep of sweeps) {
      // The right semicircle has x > 7, so increasing scale moves it rightward.
      assert.ok(direction === 'on' ? sweep.end.scale > sweep.start.scale : sweep.end.scale < sweep.start.scale)
      assert.ok(Math.abs(sweep.start.scale) <= 1 && Math.abs(sweep.end.scale) <= 1)
      assert.ok(sweep.start.scale * sweep.end.scale > 0, 'no scale may cross the singular zero projection')
    }
    // All curves share an easing function; sample its interpolation fraction.
    for (let step = 0; step <= 100; step++) {
      const progress = step / 100
      const scales = sweeps.map(({ start, end }) => start.scale + (end.scale - start.scale) * progress)
        .sort((a, b) => a - b)
      for (const scale of scales) assert.ok(Math.abs(scale) >= 0.001 - 1e-12)
      for (let index = 1; index < scales.length; index++) {
        assert.ok(Math.abs(scales[index] - scales[index - 1] - 0.5) <= 0.001 + 1e-12,
          'half-radius spacing must hold to the specified 0.001 nonzero-centre tolerance')
      }
      assert.ok(scales.filter((scale) => Math.abs(scale) >= 0.25).length >= 2,
        'multiple curved meridians must survive throughout the turn; never collapse to a plus')
      // Projection and alpha use the same easing. As an inner arc flattens,
      // its alpha must approach zero instead of drawing a full-width bar.
      for (const part of [1, 2]) {
        const { start, end } = sweeps[part]
        const scale = start.scale + (end.scale - start.scale) * progress
        const opacity = start.opacity + (end.opacity - start.opacity) * progress
        assert.ok(Math.abs(opacity - (Math.abs(scale) - 0.001) / 0.499) < 1e-12,
          'moving central strokes must fade in proportion to their curvature')
        if (Math.abs(scale) <= 0.08) assert.ok(opacity < 0.16)
      }
    }
  }
  const enter = cssBlock('@keyframes cm-globe-enter')
  const exit = cssBlock('@keyframes cm-globe-exit')
  assert.match(enter, /from \{ opacity: 0; \}/)
  assert.match(enter, /20%, to \{ opacity: 1; \}/)
  assert.match(exit, /from, 80% \{ opacity: 1; \}/)
  assert.match(exit, /to \{ opacity: 0; \}/)
  assert.doesNotMatch(enter + exit, /transform/)
  const approach = cssBlock('@keyframes cm-globe-approach-axis')
  const leave = cssBlock('@keyframes cm-globe-leave-axis')
  assert.match(approach, /from \{ opacity: 1; \}/)
  assert.match(approach, /to \{ opacity: 0; \}/)
  assert.match(leave, /from \{ opacity: 0; \}/)
  assert.match(leave, /to \{ opacity: 1; \}/)
  assert.doesNotMatch(approach + leave, /transform|\d+%/)
})

test('button feedback, press, tooltip and SVG animations have separate timing contracts', () => {
  const button = cssBlock('.chat-mode-toggles button.chat-mode-toggle')
  for (const property of ['background-color', 'border-color', 'color', 'box-shadow']) {
    assert.ok(button.includes(property + ' 150ms cubic-bezier(0.4, 0, 0.2, 1)'))
  }
  assert.match(button, /transform 150ms ease-out/)
  assert.match(cssBlock('.chat-mode-toggles button.chat-mode-toggle:active'), /transform: scale\(0\.96\)/)
  assert.match(cssBlock('.chat-mode-tooltip'), /transition: opacity 150ms ease, transform 150ms ease/)
  const interactions = [button, cssBlock('.chat-mode-tooltip')].flatMap((block) => {
    const transition = /transition:([^;]+);/.exec(block)
    assert.ok(transition)
    return [...transition[1].matchAll(/(\d+)ms/g)].map((match) => Number(match[1]))
  })
  assert.equal(interactions.length, 7)
  for (const duration of interactions) assert.ok(duration >= 120 && duration <= 220)
  const animations = [...client.matchAll(/animation:\s*(cm-[^;]+);/g)]
  assert.equal(animations.length, 10)
  let tracks = 0
  for (const [, animation] of animations) {
    const timings = [...animation.matchAll(/cm-(?:think|globe)-[\w-]+ (\d+)ms cubic-bezier\(0\.22, 1, 0\.36, 1\)/g)]
    assert.ok(timings.length > 0)
    assert.equal(timings.length, (animation.match(/cm-/g) ?? []).length)
    for (const [, duration] of timings) assert.ok(Number(duration) >= 480 && Number(duration) <= 560)
    tracks += timings.length
  }
  assert.equal(tracks, 18, 'two orbit, eight projection, four edge and four curvature-opacity tracks')
  // Resting selection never restarts an icon animation; only a real turn does.
  for (const direction of ['on', 'off']) {
    for (const layer of ['think-orbits', 'globe-meridian-0', 'globe-meridian-1', 'globe-meridian-2', 'globe-meridian-3']) {
      assert.match(cssBlock(".chat-mode-toggle[data-turn='" + direction + "'] .cm-" + layer), /animation: cm-/)
    }
  }
})

test('reduced motion disables icons, tooltip movement and button press', () => {
  const reduced = cssBlock('@media (prefers-reduced-motion: reduce)')
  for (const selector of ['.chat-mode-tooltip', '.cm-think-orbits', '.cm-globe-meridian']) {
    assert.ok(reduced.includes(selector))
  }
  assert.match(reduced, /animation: none !important/)
  assert.match(reduced, /transition: none !important/)
  assert.match(reduced, /:active\s*\{\s*transform: none/)
})

test('tooltip styling escapes the composer and keeps the product copy', () => {
  const tip = cssBlock('.chat-mode-tooltip')
  assert.match(tip, /position: fixed/)
  assert.match(tip, /background-color: #1f2329/)
  assert.match(tip, /color: #ffffff/)
  assert.match(tip, /box-shadow:/)
  assert.match(tip, /pointer-events: none/)
  assert.doesNotMatch(client, /title:|chat-mode-toggle::after|innerHTML/)
  assert.match(client, /'aria-description': props\.tooltip/)
  assert.match(client, /先思考后回答，解决推理问题/)
  assert.match(client, /按需搜索网页/)
})

