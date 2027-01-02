// OLIMPO-117: the little of a browser that React needs to show the pilot's screens in a test, so the
// project does not take a whole DOM library for it. No layout and no styles: those are checked in a browser.
type Listener = { type: string; run: (event: MiniEvent) => void; capture: boolean }
class MiniEvent {
  target: unknown = null; currentTarget: unknown = null; defaultPrevented = false; stopped = false; timeStamp = Date.now(); eventPhase = 0
  type: string; bubbles: boolean; cancelable = true
  constructor(type: string, { bubbles = false }: { bubbles?: boolean } = {}) { this.type = type; this.bubbles = bubbles }
  preventDefault() { this.defaultPrevented = true }
  stopPropagation() { this.stopped = true }
}
class Target {
  listeners: Listener[] = []
  addEventListener(type: string, run: Listener['run'], options?: boolean | { capture?: boolean }) { this.listeners.push({ type, run, capture: typeof options === 'object' ? !!options.capture : !!options }) }
  removeEventListener(type: string, run: Listener['run']) { this.listeners = this.listeners.filter((item) => item.type !== type || item.run !== run) }
  path(): Target[] { return [this] }
  dispatchEvent(event: MiniEvent) {
    event.target = this
    const path = this.path()
    const call = (node: Target, capture: boolean) => {
      if (event.stopped) return
      event.currentTarget = node
      for (const item of [...node.listeners]) if (item.type === event.type && item.capture === capture) item.run.call(node, event)
    }
    for (const node of [...path].reverse()) call(node, true)
    for (const node of event.bubbles ? path : [this]) call(node, false)
    return !event.defaultPrevented
  }
}
class MiniNode extends Target {
  nodeType: number; nodeName: string; parentNode: MiniNode | null = null; childNodes: MiniNode[] = []; nodeValue: string | null = null
  constructor(nodeType: number, nodeName: string) { super(); this.nodeType = nodeType; this.nodeName = nodeName }
  get ownerDocument() { return doc }
  get firstChild() { return this.childNodes[0] ?? null }
  get lastChild() { return this.childNodes.at(-1) ?? null }
  get nextSibling() { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null }
  get textContent(): string { return this.nodeType === 3 ? this.nodeValue ?? '' : this.childNodes.map((node) => node.textContent).join('') }
  set textContent(value: string) { for (const node of this.childNodes) node.parentNode = null; this.childNodes = []; if (value) this.appendChild(text(value)) }
  override path(): Target[] { const found: Target[] = []; for (let node: MiniNode | null = this; node; node = node.parentNode) found.push(node); return [...found, window as unknown as Target] }
  contains(other: MiniNode | null) { for (let node = other; node; node = node.parentNode) if (node === this) return true; return false }
  insertBefore(node: MiniNode, before: MiniNode | null) {
    node.parentNode?.removeChild(node)
    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, node)
    node.parentNode = this
    return node
  }
  appendChild(node: MiniNode) { return this.insertBefore(node, null) }
  removeChild(node: MiniNode) { this.childNodes = this.childNodes.filter((item) => item !== node); node.parentNode = null; return node }
  all(): MiniElement[] { return this.childNodes.flatMap((node) => node instanceof MiniElement ? [node, ...node.all()] : []) }
}
class MiniElement extends MiniNode {
  namespaceURI = 'http://www.w3.org/1999/xhtml'; attributes: Record<string, string> = {}
  style: Record<string, unknown> & { setProperty(name: string, value: string): void } = { setProperty(name, value) { this[name] = value } }
  scrollTop = 0; scrollHeight = 0; clientHeight = 0
  constructor(tag: string) { super(1, tag.toUpperCase()) }
  get tagName() { return this.nodeName }
  setAttribute(name: string, value: string) { this.attributes[name] = String(value) }
  getAttribute(name: string) { return this.attributes[name] ?? null }
  hasAttribute(name: string) { return name in this.attributes }
  removeAttribute(name: string) { delete this.attributes[name] }
  focus() { doc.activeElement = this }
  get disabled() { return this.hasAttribute('disabled') }
  /** Like a person's click: nothing on a disabled button, and a submit button sends its form. */
  click() {
    if (this.disabled) return
    if (!this.dispatchEvent(new MiniEvent('click', { bubbles: true }))) return
    if (this.nodeName !== 'BUTTON' || this.getAttribute('type') !== 'submit') return
    for (let node: MiniNode | null = this; node; node = node.parentNode) if (node.nodeName === 'FORM') { node.dispatchEvent(new MiniEvent('submit', { bubbles: true })); return }
  }
}
class MiniDialog extends MiniElement { showModal() { this.setAttribute('open', '') } }
class MiniField extends MiniElement {
  #value = ''
  declare defaultValue: string; type = ''; name = ''
  get value() { return this.#value }
  set value(next: string) { this.#value = String(next) }
  reportValidity() { return !!this.#value }
}
/** Its text is its first value, until the person types. */
class MiniTextarea extends MiniField {
  #typed = false
  override get value() { return this.#typed ? super.value : this.textContent }
  override set value(next: string) { this.#typed = true; super.value = next }
}
Object.defineProperty(MiniTextarea.prototype, 'defaultValue', { get(this: MiniNode) { return this.textContent }, set(this: MiniNode, next: string) { this.textContent = next } })
class MiniInput extends MiniField {
  #checked = false
  defaultChecked = false
  override type = 'text'
  get checked() { return this.#checked }
  set checked(next: boolean) { this.#checked = next }
  // React looks for the accessor on the class of the field itself.
  override get value() { return super.value }
  override set value(next: string) { super.value = next }
  override click() { this.checked = this.type === 'radio' || !this.checked; super.click() }
}
class MiniOption extends MiniElement {
  selected = false; defaultSelected = false
  get value() { return this.getAttribute('value') ?? this.textContent }
}
class MiniSelect extends MiniElement {
  multiple = false
  get options() { return this.all().filter((node) => node instanceof MiniOption) }
  get value() { return this.options.find((option) => option.selected)?.value ?? '' }
  set value(next: string) { for (const option of this.options) option.selected = option.value === next }
}
const tags: Record<string, new (tag: string) => MiniElement> = { input: MiniInput, textarea: MiniTextarea, select: MiniSelect, option: MiniOption, dialog: MiniDialog }
const create = (tag: string) => new (tags[tag] ?? MiniElement)(tag)
const text = (value: string) => { const node = new MiniNode(3, '#text'); node.nodeValue = value; return node }

const storage = () => {
  const values = new Map<string, string>()
  return { values, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, String(value)) }, removeItem: (key: string) => { values.delete(key) } }
}
const doc = Object.assign(new MiniNode(9, '#document'), { activeElement: null as MiniElement | null, hidden: false, /* How React asks whether fields say what is typed. */ oninput: null, createElement: create, createElementNS: (_: string, tag: string) => create(tag), createTextNode: text, querySelector: (tag: string): MiniElement | null => doc.all().find((node) => node.nodeName === tag.toUpperCase()) ?? null, documentElement: create('html'), body: create('body') })
doc.appendChild(doc.documentElement)
doc.documentElement.appendChild(doc.body)
const page = 'https://app.test/'
const location = { href: page, origin: 'https://app.test', pathname: '/', search: '', replaced: [] as string[], replace(url: string) { this.replaced.push(url) } }

export const browser = Object.assign(new Target(), {
  document: doc, location, localStorage: storage(), sessionStorage: storage(), HTMLIFrameElement: class {}, event: undefined,
  history: { state: null, replaceState: (_: unknown, __: string, url: string) => { location.href = url } },
  fetch: (async () => { throw new TypeError('no server') }) as unknown as typeof fetch,
  setTimeout, clearTimeout, scrollTo: () => undefined, matchMedia: () => ({ matches: false }), getSelection: () => null,
})
// The screens are read in Portuguese, whatever the language of the machine that runs the tests.
Object.defineProperties(navigator, { language: { value: 'pt-BR' }, languages: { value: ['pt-BR'] } })
Object.assign(globalThis, { window: browser, document: doc, Event: MiniEvent, IS_REACT_ACT_ENVIRONMENT: true })

// Only now: both look for a browser when they load.
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')

/** Shows a screen and acts on it like a person: by what is written on it. */
export async function show(component: Parameters<typeof createElement>[0], props: object) {
  const box = create('div')
  doc.body.appendChild(box)
  const root = createRoot(box as unknown as Element)
  const settle = (ms = 0) => act(async () => { await new Promise((done) => setTimeout(done, ms)) })
  const until = async <T,>(find: () => T | undefined | null | false, what: string): Promise<T> => {
    for (let i = 0; i < 100; i += 1) { const found = find(); if (found) return found; await settle(5) }
    throw new Error(`Not on the screen: ${what}\n${box.textContent}`)
  }
  const button = (label: string) => box.all().filter((node) => node.nodeName === 'BUTTON' && node.textContent.trim().endsWith(label)).at(-1)
  const field = (id: string) => box.all().find((node) => node.getAttribute('id') === id) as MiniField | undefined
  await act(async () => { root.render(createElement(component, props)) })
  return {
    box, settle, button, field,
    text: () => box.textContent,
    shows: (words: string) => until(() => box.textContent.includes(words), words),
    async click(label: string) { const found = await until(() => { const item = button(label); return item && !item.disabled && item }, label); await act(async () => found.click()) },
    async type(id: string, value: string) {
      const found = await until(() => field(id), id)
      await act(async () => { Object.getOwnPropertyDescriptor(found.constructor.prototype, 'value')!.set!.call(found, value); found.dispatchEvent(new MiniEvent(found.nodeName === 'SELECT' ? 'change' : 'input', { bubbles: true })) })
    },
    fire: (target: Target, type: string) => act(async () => { target.dispatchEvent(new MiniEvent(type)) }),
    async close() { await act(async () => root.unmount()); doc.body.removeChild(box) },
  }
}
