/**
 * Finding the page's elements, each of the kind it must be.
 */

/** An element class, such as HTMLButtonElement. */
export interface ElementClass<T extends Element> { readonly prototype: T; readonly name: string; new (): T }

/**
 * The element matching a selector under a root.
 *
 * Args:
 *   root (ParentNode): where to look.
 *   selector (string): a CSS selector.
 *   kind (ElementClass<T>): the class it must be.
 *
 * Returns:
 *   T: the element.
 *
 * Raises:
 *   Error: ELEMENT_MISSING when nothing matches, ELEMENT_WRONG_KIND when it is another kind of element.
 */
export function find<T extends Element>(root: ParentNode, selector: string, kind: ElementClass<T>): T {
  const el = root.querySelector(selector);
  if (el === null) throw new Error(`ELEMENT_MISSING: nothing matches "${selector}"`);
  if (!(el instanceof kind)) throw new Error(`ELEMENT_WRONG_KIND: "${selector}" is a ${el.tagName}, not a ${kind.name}`);
  return el;
}

/** A new element of a tag with a class and text. */
export function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}
