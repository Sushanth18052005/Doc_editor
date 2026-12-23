'use client';

import type { Editor } from '@tiptap/react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Code2,
  Eraser,
  Highlighter,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Table2,
  Underline,
  Undo2,
  type LucideIcon,
} from 'lucide-react';

import { IMAGE_WIDTHS, type TextAlignment } from '@/lib/editor/schema';

function Tool({
  icon: Icon,
  label,
  shortcut,
  active,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  shortcut?: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`tool ${active ? 'tool--active' : ''}`}
      onClick={onClick}
      // Keeps the text selection while the button is pressed.
      onMouseDown={(event) => event.preventDefault()}
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      title={shortcut ? `${label} (${shortcut})` : label}
    >
      <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
    </button>
  );
}

function TextTool({ label, onClick, active }: { label: string; onClick: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      className={`tool tool--text ${active ? 'tool--active' : ''}`}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      aria-pressed={active}
    >
      {label}
    </button>
  );
}

const FONTS = [
  'Arial', 'Calibri', 'Cambria', 'Courier New', 'Garamond', 'Georgia', 'Literata', 'Tahoma', 'Times New Roman',
  'Trebuchet MS', 'Verdana',
];
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];

/** Reads what the text at the cursor really looks like, wherever its style comes from. */
function readLook(editor: Editor): { font: string; size: number; color: string } {
  const fallback = { font: 'Literata', size: 13, color: '#1a1f2b' };
  try {
    const { from, empty } = editor.state.selection;
    // Look inside the selected text, or just before the cursor, which is the style typing continues.
    const { node } = empty ? editor.view.domAtPos(from, -1) : editor.view.domAtPos(from + 1);
    const element = node instanceof HTMLElement ? node : node.parentElement;
    if (!element) return fallback;
    const marks = (editor.state.storedMarks ?? []).find((mark) => mark.type.name === 'textStyle')?.attrs ?? {};
    const style = getComputedStyle(element);
    const family = String(marks.fontFamily ?? style.fontFamily).split(',')[0].replace(/["']/g, '').trim();
    const channels = style.color.match(/\d+/g)?.slice(0, 3).map(Number) ?? [0, 0, 0];
    return {
      font: /^literata/i.test(family) ? 'Literata' : family,
      size: Math.round((marks.fontSize ? parseFloat(marks.fontSize) : parseFloat(style.fontSize) * 0.75) * 2) / 2,
      color: marks.color ?? `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`,
    };
  } catch {
    return fallback;
  }
}

const WIDTH_LABELS: Record<string, string> = { '35%': 'Small', '65%': 'Medium', '100%': 'Full width' };

export function EditorToolbar({
  editor,
  onLinkClick,
  onImageClick,
}: {
  editor: Editor;
  onLinkClick: () => void;
  onImageClick: () => void;
}) {
  const run = () => editor.chain().focus();
  const level = ([1, 2, 3] as const).find((value) => editor.isActive('heading', { level: value }));
  const align: TextAlignment = editor.isActive({ align: 'center' })
    ? 'center'
    : editor.isActive({ align: 'right' })
      ? 'right'
      : editor.isActive({ align: 'justify' })
        ? 'justify'
        : 'left';
  const setAlign = (value: TextAlignment) => {
    const type = editor.isActive('heading') ? 'heading' : 'paragraph';
    run().updateAttributes(type, { align: value === 'left' ? null : value }).run();
  };
  const look = readLook(editor);
  const setText = (attributes: Record<string, string | null>) => run().setMark('textStyle', attributes).run();
  const imageSelected = editor.isActive('image');
  const inTable = editor.isActive('table');

  return (
    <div className="toolbar-wrap">
      <div className="toolbar" role="toolbar" aria-label="Text formatting">
        <div className="tool-group">
          <Tool icon={Undo2} label="Undo" shortcut="Ctrl Z" disabled={!editor.can().undo()} onClick={() => run().undo().run()} />
          <Tool icon={Redo2} label="Redo" shortcut="Ctrl Shift Z" disabled={!editor.can().redo()} onClick={() => run().redo().run()} />
        </div>
        <div className="tool-group">
          <select
            className="tool-select"
            aria-label="Text style"
            value={level ? `h${level}` : 'p'}
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'p') run().setParagraph().run();
              else run().setHeading({ level: Number(value.slice(1)) as 1 | 2 | 3 }).run();
            }}
          >
            <option value="p">Normal text</option>
            <option value="h1">Heading 1</option>
            <option value="h2">Heading 2</option>
            <option value="h3">Heading 3</option>
          </select>
          <select
            className="tool-select tool-select--font"
            aria-label="Font"
            value={look.font}
            onChange={(event) => setText({ fontFamily: event.target.value || null })}
          >
            {FONTS.includes(look.font) ? null : <option value={look.font}>{look.font}</option>}
            {FONTS.map((font) => (
              <option key={font} value={font} style={{ fontFamily: font }}>
                {font}
              </option>
            ))}
          </select>
          <select
            className="tool-select"
            aria-label="Font size"
            value={look.size}
            onChange={(event) => setText({ fontSize: `${event.target.value}pt` })}
          >
            {SIZES.includes(look.size) ? null : <option value={look.size}>{look.size}</option>}
            {SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </div>
        <div className="tool-group">
          <Tool icon={Bold} label="Bold" shortcut="Ctrl B" active={editor.isActive('bold')} onClick={() => run().toggleBold().run()} />
          <Tool icon={Italic} label="Italic" shortcut="Ctrl I" active={editor.isActive('italic')} onClick={() => run().toggleItalic().run()} />
          <Tool icon={Underline} label="Underline" shortcut="Ctrl U" active={editor.isActive('underline')} onClick={() => run().toggleUnderline().run()} />
          <Tool icon={Strikethrough} label="Strikethrough" active={editor.isActive('strike')} onClick={() => run().toggleStrike().run()} />
          <label className="tool tool--color" title="Text color">
            <span aria-hidden="true" style={{ borderColor: look.color }}>
              A
            </span>
            <input
              type="color"
              aria-label="Text color"
              value={look.color}
              onChange={(event) => setText({ color: event.target.value })}
            />
          </label>
          <Tool icon={Highlighter} label="Highlight" shortcut="Ctrl Shift H" active={editor.isActive('highlight')} onClick={() => run().toggleHighlight().run()} />
        </div>
        <div className="tool-group">
          <Tool icon={AlignLeft} label="Align left" onClick={() => setAlign('left')} />
          <Tool icon={AlignCenter} label="Align center" active={align === 'center'} onClick={() => setAlign('center')} />
          <Tool icon={AlignRight} label="Align right" active={align === 'right'} onClick={() => setAlign('right')} />
          <Tool icon={AlignJustify} label="Justify" active={align === 'justify'} onClick={() => setAlign('justify')} />
        </div>
        <div className="tool-group">
          <Tool icon={List} label="Bulleted list" active={editor.isActive('bulletList')} onClick={() => run().toggleBulletList().run()} />
          <Tool icon={ListOrdered} label="Numbered list" active={editor.isActive('orderedList')} onClick={() => run().toggleOrderedList().run()} />
          <Tool icon={Quote} label="Quote" active={editor.isActive('blockquote')} onClick={() => run().toggleBlockquote().run()} />
          <Tool icon={Code2} label="Code block" active={editor.isActive('codeBlock')} onClick={() => run().toggleCodeBlock().run()} />
        </div>
        <div className="tool-group">
          <Tool icon={ImagePlus} label="Add a picture" onClick={onImageClick} />
          <Tool icon={Link2} label="Link" shortcut="Ctrl K" active={editor.isActive('link')} onClick={onLinkClick} />
          <Tool
            icon={Table2}
            label="Insert table"
            disabled={inTable}
            onClick={() => run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
          />
          <Tool icon={Minus} label="Divider" onClick={() => run().setHorizontalRule().run()} />
          <Tool icon={Eraser} label="Clear formatting" onClick={() => run().unsetAllMarks().clearNodes().run()} />
        </div>
      </div>
      {imageSelected ? (
        <div className="toolbar toolbar--context" role="toolbar" aria-label="Picture">
          {IMAGE_WIDTHS.map((width) => (
            <TextTool
              key={width}
              label={WIDTH_LABELS[width]}
              active={editor.getAttributes('image').width === width}
              onClick={() => run().updateAttributes('image', { width }).run()}
            />
          ))}
          <TextTool label="Remove picture" onClick={() => run().deleteSelection().run()} />
        </div>
      ) : null}
      {inTable && !imageSelected ? (
        <div className="toolbar toolbar--context" role="toolbar" aria-label="Table">
          <TextTool label="Add row" onClick={() => run().addRowAfter().run()} />
          <TextTool label="Add column" onClick={() => run().addColumnAfter().run()} />
          <TextTool label="Delete row" onClick={() => run().deleteRow().run()} />
          <TextTool label="Delete column" onClick={() => run().deleteColumn().run()} />
          <TextTool label="Delete table" onClick={() => run().deleteTable().run()} />
        </div>
      ) : null}
    </div>
  );
}
