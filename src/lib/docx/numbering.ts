import { child, childrenOf, number, value, type Xml } from './xml';

interface Level {
  start: number;
  format: string;
  text: string;
  left?: number;
  firstLine?: number;
}

export interface ListMarker {
  ordered: boolean;
  /** CSS list-style-type. */
  type: string;
  start: number;
  text: string;
  /** The number cannot be produced by a plain list, such as "2.1" or "Step 3". */
  custom: boolean;
  left?: number;
  firstLine?: number;
}

const FORMATS: Record<string, string> = {
  decimal: 'decimal', decimalZero: 'decimal-leading-zero', lowerLetter: 'lower-alpha', upperLetter: 'upper-alpha',
  lowerRoman: 'lower-roman', upperRoman: 'upper-roman',
};
// Word draws bullets with symbol fonts, whose characters mean nothing in other fonts.
const BULLETS: Record<string, string> = {
  '\uf0b7': 'disc', '•': 'disc', '●': 'disc', '·': 'disc', o: 'circle', '○': 'circle', '◦': 'circle',
  '\uf0a7': 'square', '■': 'square', '▪': 'square',
};
const SYMBOLS: Record<string, string> = { '\uf0fc': '✓', '\uf0d8': '➢', '\uf076': '❖', '\uf0e0': '→', '\uf0a8': '◻' };

function roman(input: number): string {
  const table: [number, string][] = [
    [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'],
    [5, 'v'], [4, 'iv'], [1, 'i'],
  ];
  let rest = input;
  return table.reduce((text, [size, letters]) => {
    const count = Math.floor(rest / size);
    rest %= size;
    return text + letters.repeat(count);
  }, '');
}

function format(count: number, kind: string): string {
  const letter = String.fromCharCode(97 + ((count - 1) % 26)).repeat(Math.floor((count - 1) / 26) + 1);
  if (kind === 'lowerLetter') return letter;
  if (kind === 'upperLetter') return letter.toUpperCase();
  if (kind === 'lowerRoman') return roman(count);
  if (kind === 'upperRoman') return roman(count).toUpperCase();
  if (kind === 'decimalZero') return String(count).padStart(2, '0');
  return String(count);
}

export class Numbering {
  private levels = new Map<string, Map<number, Level>>();
  private lists = new Map<string, { abstractId: string; starts: Map<number, number> }>();
  private counters = new Map<string, number[]>();
  private started = new Set<string>();

  constructor(root: Xml | null) {
    childrenOf(root, 'w:abstractNum').forEach((node) => {
      const levels = new Map<number, Level>();
      childrenOf(node, 'w:lvl').forEach((level) => {
        const indent = child(child(level, 'w:pPr'), 'w:ind')?.attributes ?? {};
        const hanging = number(indent.hanging);
        levels.set(number(level.attributes.ilvl) ?? 0, {
          start: number(value(level, 'w:start')) ?? 1,
          format: value(level, 'w:numFmt') ?? 'decimal',
          text: value(level, 'w:lvlText') ?? '',
          left: number(indent.left ?? indent.start),
          firstLine: hanging !== undefined ? -hanging : number(indent.firstLine),
        });
      });
      this.levels.set(node.attributes.abstractNumId, levels);
    });
    childrenOf(root, 'w:num').forEach((node) => {
      const starts = new Map<number, number>();
      childrenOf(node, 'w:lvlOverride').forEach((item) => {
        const start = number(value(item, 'w:startOverride'));
        if (start !== undefined) starts.set(number(item.attributes.ilvl) ?? 0, start);
      });
      this.lists.set(node.attributes.numId, { abstractId: value(node, 'w:abstractNumId') ?? '', starts });
    });
  }

  /** Advances the list and returns the marker for this paragraph. */
  next(numId: string, level: number): ListMarker | null {
    const list = this.lists.get(numId);
    const levels = list && this.levels.get(list.abstractId);
    const definition = levels?.get(level);
    if (!list || !levels || !definition) return null;

    // Lists that share a definition continue each other's numbers unless told to restart.
    const counters = this.counters.get(list.abstractId) ?? [];
    this.counters.set(list.abstractId, counters);
    const restart = !this.started.has(`${numId}:${level}`) ? list.starts.get(level) : undefined;
    this.started.add(`${numId}:${level}`);
    counters[level] = restart ?? (counters[level] === undefined ? definition.start : counters[level] + 1);
    counters.length = level + 1;

    const { left, firstLine } = definition;
    if (definition.format === 'bullet' || definition.format === 'none') {
      const glyph = definition.format === 'none' ? '' : definition.text;
      const type = glyph ? (BULLETS[glyph] ?? `"${(SYMBOLS[glyph] ?? glyph).replace(/[\ue000-\uf8ff]/g, '•')}  "`) : 'none';
      return { ordered: false, type, start: 1, text: '', custom: false, left, firstLine };
    }
    const text = definition.text.replace(/%(\d)/g, (_match, digit: string) => {
      const index = Number(digit) - 1;
      return format(counters[index] ?? levels.get(index)?.start ?? 1, levels.get(index)?.format ?? 'decimal');
    });
    return {
      ordered: true,
      type: FORMATS[definition.format] ?? 'decimal',
      start: counters[level],
      text,
      custom: definition.text !== `%${level + 1}.`,
      left,
      firstLine,
    };
  }
}
