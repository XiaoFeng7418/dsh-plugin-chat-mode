import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/** Execute the real factory with deterministic hooks, DOM and timers; no runtime dependency is added. */
function harness() {
  let now = 0
  let nextId = 0
  /** @type {Map<number, {at: number, callback: Function}>} */
  const timers = new Map()
  /** @type {Map<string, Set<Function>>} */
  const listeners = new Map()
  const clock = {
    setTimeout(callback, delay) {
      const id = ++nextId
      timers.set(id, { at: now + delay, callback })
      return id
    },
    clearTimeout(id) { timers.delete(id) },
    advance(delay) {
      const end = now + delay
      for (;;) {
        const entry = [...timers].sort((a, b) => a[1].at - b[1].at)[0]
        if (!entry || entry[1].at > end) break
        now = entry[1].at
        timers.delete(entry[0])
        entry[1].callback()
      }
      now = end
    },
    get size() { return timers.size },
  }
  function element(tag) {
    /** @type {any} */
    const node = {
      tag, style: {}, attributes: {}, children: [], parent: null, isConnected: false,
      rect: { left: 200, top: 150, bottom: 184, width: 100, height: 34 },
      appendChild(child) {
        child.parent = node
        child.isConnected = true
        node.children.push(child)
      },
      remove() {
        if (node.parent) node.parent.children = node.parent.children.filter((child) => child !== node)
        node.parent = null
        node.isConnected = false
      },
      setAttribute(name, value) { node.attributes[name] = value },
      getBoundingClientRect() {
        return node.className === 'chat-mode-tooltip'
          ? { width: 200, height: 32 } : node.rect
      },
    }
    return node
  }
  const document = {
    body: element('body'), head: element('head'), documentElement: element('html'),
    createElement: element,
    getElementById(id) { return document.head.children.find((node) => node.id === id) ?? null },
  }
  const window = {
    innerWidth: 640, innerHeight: 480,
    addEventListener(name, callback) {
      if (!listeners.has(name)) listeners.set(name, new Set())
      listeners.get(name)?.add(callback)
    },
    removeEventListener(name, callback) { listeners.get(name)?.delete(callback) },
    dispatch(name) { for (const callback of listeners.get(name) ?? []) callback() },
    __ModuleLoader__: { load: (definition) => definition.factory(() => React) },
  }
  /** @type {any} */
  let current
  /** @type {any} */
  const React = {
    createElement(type, props, ...children) { return { type, props: props ?? {}, children: children.flat(Infinity) } },
    useRef(initial) {
      const index = current.index++
      return current.slots[index] ??= { current: initial }
    },
    useState(initial) {
      const instance = current
      const index = instance.index++
      const slot = instance.slots[index] ??= { value: typeof initial === 'function' ? initial() : initial }
      return [slot.value, (next) => {
        const value = typeof next === 'function' ? next(slot.value) : next
        if (!Object.is(value, slot.value)) {
          slot.value = value
          instance.dirty = true
        }
      }]
    },
    useEffect(effect, deps) { queueEffect(effect, deps, 'passive') },
    useLayoutEffect(effect, deps) { queueEffect(effect, deps, 'layout') },
    useCallback(callback, deps) {
      const index = current.index++
      const old = current.slots[index]
      if (!old || changed(old.deps, deps)) current.slots[index] = { value: callback, deps }
      return current.slots[index].value
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      const [, update] = React.useState(0)
      React.useEffect(() => subscribe(() => update((count) => count + 1)), [subscribe])
      return getSnapshot()
    },
  }
  const changed = (before, after) => !before || before.length !== after.length
    || after.some((value, index) => !Object.is(value, before[index]))
  function queueEffect(effect, deps, phase) {
    const index = current.index++
    const slot = current.slots[index] ??= {}
    if (changed(slot.deps, deps)) {
      slot.deps = deps
      current[phase].push(() => {
        slot.cleanup?.()
        slot.cleanup = effect()
      })
    }
  }
  function mount(component, ...initialArgs) {
    /** @type {any} */
    const instance = { slots: [], index: 0, layout: [], passive: [], dirty: false }
    let args = initialArgs
    /** @type {any} */
    let output
    const view = {
      render(...nextArgs) {
        if (nextArgs.length) args = nextArgs
        for (let attempt = 0; attempt < 25; attempt++) {
          instance.index = 0
          instance.dirty = false
          current = instance
          output = component(...args)
          current = null
          for (const phase of ['layout', 'passive']) {
            const effects = instance[phase].splice(0)
            for (const effect of effects) effect()
          }
          if (!instance.dirty) return output
        }
        throw new Error('render did not settle')
      },
      get value() { return output },
      unmount() { for (const slot of instance.slots) slot.cleanup?.() },
    }
    view.render()
    return view
  }
  /** @type {any} */
  let api
  // Expose closure-local helpers only in the VM copy, leaving the shipped script classic and private.
  const marker = '    return {\n      inject:'
  assert.equal(source.split(marker).length, 2)
  const instrumented = source.replace(marker,
    '    capture({ useTurnAnimation, useBodyTooltip, ChatToggles, Toggle, ThinkIcon, GlobeIcon });\n' + marker)
  runInNewContext(instrumented, {
    window, document, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    getComputedStyle: () => ({ backgroundColor: 'rgb(255, 255, 255)' }),
    MutationObserver: class { observe() {} disconnect() {} },
    navigator: { language: 'zh-CN' },
    capture: (value) => { api = value },
  })
  return {
    api, mount, clock, document, window,
    tips: () => document.body.children.filter((node) => node.className === 'chat-mode-tooltip'),
    listenerCount: () => [...listeners.values()].reduce((count, set) => count + set.size, 0),
  }
}

function store(initial) {
  let snapshot = initial
  const listeners = new Set()
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    set(value) { snapshot = value; for (const listener of listeners) listener() },
  }
}

/** @param {() => boolean | undefined} [rememberedWeb] */
function fixture(rememberedWeb = () => undefined) {
  const runtime = harness()
  /** @type {any[]} */
  const commands = []
  /** @type {any[]} */
  const selections = []
  /** @type {Function} */
  let executed = () => {}
  const presetStore = store('chat-mode')
  const directoryStore = store({ current: { provider: 'provider', model: 'model', reasoningEffort: 'off' } })
  const webState = new Map()
  const props = {
    sessionId: 'session', presetStore, directoryStore, webState,
    rememberedWeb,
    rememberWeb: (id, value) => webState.set(id, value),
    subscribeExecuted(listener) { executed = listener; return () => { executed = () => {} } },
    select(selection) { selections.push(selection); directoryStore.set({ current: selection }) },
    runCommand(line) {
      return new Promise((resolve, reject) => commands.push({ line, resolve, reject }))
    },
  }
  const view = runtime.mount(runtime.api.ChatToggles, props)
  return { ...runtime, view, props, commands, selections, executed: (id) => executed(id) }
}

for (const kind of ['think', 'web']) {
  test(kind + ' only animates real visible changes and replays rapid reversals', () => {
    const { api, mount, clock } = harness()
    const view = mount(api.useTurnAnimation, false, kind, true)
    assert.equal(view.value.turn, null)
    const initialKey = view.value.iconKey
    view.render(false, kind, true)
    assert.equal(view.value.iconKey, initialKey)
    for (const [active, direction] of [[true, 'turn-on'], [false, 'turn-off'], [true, 'turn-on']]) {
      const key = view.value.iconKey
      view.render(active, kind, true)
      assert.equal(view.value.turn, direction)
      assert.notEqual(view.value.iconKey, key)
      clock.advance(100)
    }
    const lastKey = view.value.iconKey
    view.render(true, kind, true)
    assert.equal(view.value.iconKey, lastKey)
    clock.advance(409)
    view.render()
    assert.equal(view.value.turn, 'turn-on', 'old expiry must not cancel the latest animation')
    clock.advance(1)
    view.render()
    assert.equal(view.value.turn, null)
    view.render(false, kind, false)
    view.render(true, kind, false)
    view.render(true, kind, true)
    assert.equal(view.value.turn, null, 'returning to Chat is a fresh visual mount')
    view.unmount()
    assert.equal(clock.size, 0)
    const selected = mount(api.useTurnAnimation, true, kind, true)
    assert.equal(selected.value.turn, null, 'initially selected buttons do not animate')
    selected.unmount()
  })
}

test('tooltip waits 220ms, lives under body and stays suppressed through blur and rerenders', () => {
  const h = harness()
  const anchor = h.document.createElement('button')
  h.document.body.appendChild(anchor)
  const view = h.mount(h.api.useBodyTooltip, '<b>literal tooltip</b>')
  const event = { currentTarget: anchor, pointerType: 'mouse' }
  view.value.enter(event)
  h.clock.advance(219)
  assert.equal(h.tips().length, 0)
  h.clock.advance(1)
  assert.equal(h.tips().length, 1)
  const tip = h.tips()[0]
  assert.equal(tip.parent, h.document.body)
  assert.equal(tip.textContent, '<b>literal tooltip</b>')
  assert.equal(tip.attributes.role, 'tooltip')
  assert.equal(tip.attributes['data-visible'], 'true')
  assert.equal(tip.style.left, '150px')
  assert.equal(tip.style.top, '110px')
  view.render()
  assert.equal(h.tips()[0], tip, 'an unrelated render must not replace or hide a visible tooltip')
  view.value.suppress()
  view.value.blur()
  view.render()
  view.value.enter(event)
  h.clock.advance(1000)
  assert.equal(h.tips().length, 0)
  view.value.leave()
  view.value.enter(event)
  h.clock.advance(220)
  assert.equal(h.tips().length, 1)
  view.unmount()
  assert.equal(h.tips().length, 0)
  assert.equal(h.listenerCount(), 0)
  assert.equal(h.clock.size, 0)
})

test('tooltip cancels pending hover, ignores touch, clamps to viewport and cleans up on scroll/unmount', () => {
  const h = harness()
  const anchor = h.document.createElement('button')
  anchor.rect = { left: 0, top: 0, bottom: 34, width: 100, height: 34 }
  h.document.body.appendChild(anchor)
  const event = { currentTarget: anchor, pointerType: 'mouse' }
  const view = h.mount(h.api.useBodyTooltip, 'tooltip')
  view.value.enter({ ...event, pointerType: 'touch' })
  h.clock.advance(220)
  assert.equal(h.tips().length, 0)
  view.value.enter(event)
  view.value.leave()
  h.clock.advance(220)
  assert.equal(h.tips().length, 0)
  view.value.enter(event)
  h.clock.advance(220)
  assert.equal(h.tips()[0].style.left, '8px')
  assert.equal(h.tips()[0].style.top, '42px', 'flip below if there is no room above')
  anchor.rect.left = 620
  h.window.dispatch('resize')
  assert.equal(h.tips()[0].style.left, '432px')
  h.window.dispatch('scroll')
  assert.equal(h.tips().length, 0)
  view.value.enter(event)
  view.unmount()
  h.clock.advance(1000)
  assert.equal(h.tips().length, 0)
  assert.equal(h.listenerCount(), 0)
})

test('the atom has one centred anchored orbit group and a separate stationary core', () => {
  const h = harness()
  const icon = h.mount(h.api.ThinkIcon)
  assert.equal(icon.value.props.viewBox, '0 0 14 14')
  assert.equal(icon.value.children.length, 2)
  const [orbits, core] = icon.value.children
  assert.equal(orbits.type, 'g')
  assert.equal(orbits.props.className, 'cm-think-orbits')
  assert.equal(orbits.children.length, 3)
  const [anchor, ...ellipses] = orbits.children
  assert.equal(anchor.type, 'rect')
  assert.deepEqual({ ...anchor.props }, {
    x: 0, y: 0, width: 14, height: 14, fill: 'none', stroke: 'none', pointerEvents: 'none',
  })
  for (const [index, ellipse] of ellipses.entries()) {
    assert.equal(ellipse.type, 'ellipse')
    assert.deepEqual([ellipse.props.cx, ellipse.props.cy, ellipse.props.rx, ellipse.props.ry], [7, 7, 5.9, 2.85])
    assert.equal(ellipse.props.strokeWidth, 1.25)
    assert.equal(ellipse.props.transform, index === 0 ? 'rotate(45 7 7)' : 'rotate(-45 7 7)')
    assert.equal(ellipse.props.strokeDasharray, undefined)
  }
  assert.equal(core.type, 'circle')
  assert.equal(core.props.className, 'cm-think-core')
  assert.deepEqual([core.props.cx, core.props.cy, core.props.r], [7, 7, 1.15])
  assert.equal(core.props.transform, undefined)
  const before = JSON.stringify(icon.value)
  icon.render()
  assert.equal(JSON.stringify(icon.value), before)
  icon.unmount()
})

test('the globe has curved projected longitudes and only one horizontal equator line', () => {
  const h = harness()
  const first = h.mount(h.api.GlobeIcon)
  assert.equal(first.value.props.viewBox, '0 0 14 14')
  assert.equal(first.value.children.length, 3)
  const [meridians, ring, equator] = first.value.children
  assert.equal(meridians.type, 'g')
  assert.equal(meridians.props.className, 'cm-globe-meridians')
  assert.equal(meridians.props.transform, undefined)
  assert.equal(meridians.children.length, 4)
  assert.doesNotMatch(JSON.stringify(first.value), /clipPath|translate|cm-globe-axis/)
  for (const [index, curve] of meridians.children.entries()) {
    assert.equal(curve.type, 'path')
    assert.equal(curve.props.className, 'cm-globe-meridian cm-globe-meridian-' + index)
    assert.equal(curve.props.key, index)
    assert.equal(curve.props.transform, undefined)
    assert.equal(curve.props.vectorEffect, 'non-scaling-stroke')
    assert.equal(curve.props.strokeWidth, 1.25)
    assert.equal(curve.props.d, 'M 7 0.8 A 6.2 6.2 0 0 1 7 13.2')
    const arc = /^M ([\d.]+) ([\d.]+) A ([\d.]+) ([\d.]+) 0 0 1 ([\d.]+) ([\d.]+)$/.exec(curve.props.d)
    assert.ok(arc, 'a semicircle projects to a longitude curve without detached poles')
    const [northX, northY, radiusX, radiusY, southX, southY] = arc.slice(1).map(Number)
    assert.equal(radiusX, 6.2)
    assert.equal(radiusY, 6.2)
    // Any horizontal projection used by the animation must leave both poles fixed.
    for (const scale of [-1, -0.75, -0.5, -0.25, -0.001, 0.001, 0.25, 0.5, 0.75, 1]) {
      assert.deepEqual([7 + (northX - 7) * scale, northY], [7, 0.8])
      assert.deepEqual([7 + (southX - 7) * scale, southY], [7, 13.2])
    }
  }
  assert.equal(ring.type, 'circle')
  assert.deepEqual([ring.props.cx, ring.props.cy, ring.props.r], [7, 7, 6.2])
  assert.equal(ring.props.strokeWidth, 1.25)
  assert.equal(ring.props.transform, undefined)
  assert.equal(equator.type, 'line')
  assert.equal(first.value.children.filter((node) => node.type === 'line').length, 1,
    'the equator is the only straight line; never add a vertical centre stroke')
  assert.deepEqual([equator.props.x1, equator.props.y1, equator.props.x2, equator.props.y2], [0.8, 7, 13.2, 7])
  assert.equal(equator.props.strokeWidth, 1.25)
  assert.equal(equator.props.transform, undefined)
  assert.equal(ring.props.className, undefined)
  assert.equal(equator.props.className, undefined)
  const before = JSON.stringify(first.value)
  first.render()
  assert.equal(JSON.stringify(first.value), before, 'unrelated rerenders keep geometry stable')
  first.unmount()
})

test('host and store rerenders preserve button keys without restarting or extending motion', async () => {
  const h = fixture()
  const toggles = () => h.view.value.children.map((node) => node.props)
  const initialKeys = toggles().map((props) => props.iconKey)
  h.props.directoryStore.set({ current: { provider: 'other', model: 'model', reasoningEffort: 'off' } })
  h.view.render({ ...h.props })
  assert.deepEqual(toggles().map((props) => props.iconKey), initialKeys)
  for (const props of toggles()) assert.equal(props.turn, null)

  const pending = toggles()[1].onClick()
  h.commands[0].resolve()
  await pending
  h.view.render()
  const activeKey = toggles()[1].iconKey
  assert.notEqual(activeKey, initialKeys[1])
  h.clock.advance(200)
  h.view.render({ ...h.props })
  h.executed('session')
  h.view.render()
  assert.equal(toggles()[0].iconKey, initialKeys[0])
  assert.equal(toggles()[0].turn, null)
  assert.equal(toggles()[1].iconKey, activeKey)
  assert.equal(toggles()[1].turn, 'turn-on')
  h.clock.advance(300)
  h.view.render()
  assert.equal(toggles()[1].turn, 'turn-on', 'keep the marker through the full 500ms animation')
  h.clock.advance(9)
  h.view.render()
  assert.equal(toggles()[1].turn, 'turn-on')
  h.clock.advance(1)
  h.view.render()
  assert.equal(toggles()[1].turn, null, 'a host rerender must not extend the 510ms cleanup window')
  assert.equal(toggles()[1].iconKey, activeKey, 'ending the animation must not remount the icon')
  const button = h.mount(h.api.Toggle, toggles()[1])
  assert.equal(button.value.children[0].props.key, activeKey)
  assert.equal(button.value.props.disabled, undefined)
  assert.equal(button.value.props['data-turn'], undefined)
  button.unmount()
  h.view.unmount()
  assert.equal(h.clock.size, 0)
  assert.equal(h.listenerCount(), 0)
})

test('web clicks are optimistic, ref-locked, recover after failure and remember only success', async () => {
  const h = fixture()
  const web = () => h.view.value.children[1].props
  const initial = web()
  const first = initial.onClick()
  initial.onClick()
  h.view.render()
  assert.equal(web().active, true)
  assert.equal(h.commands.length, 1)
  assert.equal(h.commands[0].line, '/web on')
  assert.equal(web().disabled, undefined)
  assert.equal(h.props.webState.size, 0)
  h.commands[0].reject(new Error('command failed'))
  await first
  h.view.render()
  assert.equal(web().active, false)
  assert.equal(h.props.webState.size, 0)
  const second = web().onClick()
  h.commands[1].resolve()
  await second
  h.view.render()
  assert.equal(web().active, true)
  assert.equal(h.props.webState.get('session'), true)
  h.view.unmount()
  assert.equal(h.clock.size, 0)
})

test('remembered selection is present on the first render without an activation animation', () => {
  const h = fixture(() => true)
  const button = h.view.value.children[1].props
  assert.equal(button.active, true)
  assert.equal(button.turn, null)
  h.view.render()
  assert.equal(h.view.value.children[1].props.turn, null)
  h.view.unmount()
})

test('thinking uses an internal ref lock and unlocks after model selection failure', async () => {
  const h = fixture()
  /** @type {any[]} */
  const requests = []
  h.props.select = (selection) => new Promise((resolve, reject) => requests.push({ selection, resolve, reject }))
  h.view.render()
  const click = h.view.value.children[0].props.onClick
  const pending = click()
  click()
  assert.equal(requests.length, 1)
  requests[0].reject(new Error('selection failed'))
  await pending
  const retry = click()
  assert.equal(requests.length, 2)
  requests[1].resolve()
  await retry
  h.view.unmount()
})

test('model and command updates still synchronize, while non-Chat presets render nothing', async () => {
  const h = fixture()
  await h.view.value.children[0].props.onClick()
  h.view.render()
  assert.equal(h.selections[0].provider, 'provider')
  assert.equal(h.selections[0].model, 'model')
  assert.equal(h.selections[0].reasoningEffort, 'high')
  assert.equal(h.view.value.children[0].props.active, true)
  h.props.directoryStore.set({ current: { provider: 'provider', model: 'model', reasoningEffort: 'off' } })
  h.props.webState.set('session', true)
  h.executed('other-session')
  h.view.render()
  assert.equal(h.view.value.children[0].props.active, false)
  assert.equal(h.view.value.children[1].props.active, false)
  h.executed('session')
  h.view.render()
  assert.equal(h.view.value.children[1].props.active, true)
  h.props.presetStore.set('standard')
  h.view.render()
  assert.equal(h.view.value, null)
  h.props.presetStore.set('chat-mode')
  const restored = h.view.render()
  assert.ok(restored)
  for (const button of restored.children) assert.equal(button.props.turn, null)
  assert.equal(h.document.head.children.length, 1, 'stylesheet is installed once')
  h.view.unmount()
})

test('clicking the actual Toggle suppresses its tooltip through asynchronous rejection', async () => {
  const h = fixture()
  const toggle = h.mount(h.api.Toggle, h.view.value.children[1].props)
  const anchor = h.document.createElement('button')
  h.document.body.appendChild(anchor)
  const event = { currentTarget: anchor, pointerType: 'mouse' }
  toggle.value.props.onPointerEnter(event)
  h.clock.advance(220)
  assert.equal(h.tips().length, 1)
  const pending = toggle.value.props.onClick()
  assert.equal(h.tips().length, 0)
  h.commands[0].reject(new Error('command failed'))
  await pending
  h.view.render()
  toggle.render(h.view.value.children[1].props)
  toggle.value.props.onPointerEnter(event)
  h.clock.advance(1000)
  assert.equal(h.tips().length, 0)
  toggle.value.props.onPointerLeave()
  toggle.value.props.onPointerEnter(event)
  h.clock.advance(220)
  assert.equal(h.tips().length, 1)
  toggle.unmount()
  h.view.unmount()
  assert.equal(h.tips().length, 0)
})

