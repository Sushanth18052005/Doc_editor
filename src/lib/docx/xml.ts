import { DOMParser } from '@xmldom/xmldom';

/** Small helpers for reading WordprocessingML. Names are used without checking the namespace prefix. */
export interface Xml {
  name: string;
  attributes: Record<string, string>;
  children: Xml[];
  text: string;
}

interface DomNode {
  nodeType: number;
  nodeName: string;
  nodeValue: string | null;
  childNodes: ArrayLike<DomNode>;
  attributes?: ArrayLike<{ name: string; value: string }>;
}

function convert(node: DomNode): Xml {
  const attributes: Record<string, string> = {};
  Array.from(node.attributes ?? []).forEach((attribute) => {
    attributes[attribute.name.replace(/^w:/, '')] = attribute.value;
  });
  const children: Xml[] = [];
  let text = '';
  Array.from(node.childNodes).forEach((child) => {
    if (child.nodeType === 1) children.push(convert(child));
    else if (child.nodeType === 3 || child.nodeType === 4) text += child.nodeValue ?? '';
  });
  return { name: node.nodeName, attributes, children, text };
}

export function parseXml(source: string | undefined): Xml | null {
  if (!source) return null;
  const document = new DOMParser().parseFromString(source, 'text/xml');
  return document.documentElement ? convert(document.documentElement as unknown as DomNode) : null;
}

export const child = (node: Xml | null | undefined, name: string) => node?.children.find((item) => item.name === name);
export const childrenOf = (node: Xml | null | undefined, name: string) =>
  node?.children.filter((item) => item.name === name) ?? [];
export const value = (node: Xml | null | undefined, name: string, attribute = 'val') =>
  child(node, name)?.attributes[attribute];

export function find(node: Xml | null | undefined, name: string): Xml | undefined {
  if (!node) return undefined;
  for (const item of node.children) {
    if (item.name === name) return item;
    const nested = find(item, name);
    if (nested) return nested;
  }
  return undefined;
}

/** On/off properties such as <w:b/>: present means on unless the value says otherwise. */
export function toggle(node: Xml | null | undefined, name: string): boolean | undefined {
  const element = child(node, name);
  if (!element) return undefined;
  return !['0', 'false', 'off', 'none'].includes(element.attributes.val ?? 'true');
}

export const number = (input: string | undefined) => {
  const parsed = Number(input);
  return input !== undefined && input !== '' && Number.isFinite(parsed) ? parsed : undefined;
};
