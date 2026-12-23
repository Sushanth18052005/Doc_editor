'use client';

import type { Editor } from '@tiptap/react';
import { useEffect, useState } from 'react';

interface Heading {
  pos: number;
  level: number;
  text: string;
}

function readHeadings(editor: Editor): Heading[] {
  const headings: Heading[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'heading' && node.textContent.trim()) {
      headings.push({ pos, level: Number(node.attrs.level), text: node.textContent });
    }
    return !node.isTextblock;
  });
  return headings;
}

export function Outline({ editor }: { editor: Editor }) {
  const [headings, setHeadings] = useState<Heading[]>(() => readHeadings(editor));
  const [current, setCurrent] = useState(-1);

  useEffect(() => {
    const refresh = () => setHeadings(readHeadings(editor));
    refresh();
    editor.on('update', refresh);
    return () => {
      editor.off('update', refresh);
    };
  }, [editor]);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      let index = -1;
      headings.forEach((heading, i) => {
        const element = editor.view.nodeDOM(heading.pos);
        if (element instanceof HTMLElement && element.getBoundingClientRect().top < 220) index = i;
      });
      setCurrent(index);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [editor, headings]);

  function goTo(heading: Heading) {
    const element = editor.view.nodeDOM(heading.pos);
    if (element instanceof HTMLElement) element.scrollIntoView({ block: 'start', behavior: 'smooth' });
    if (editor.isEditable) editor.commands.setTextSelection(heading.pos + 1);
  }

  return (
    <nav className="outline" aria-label="Document outline">
      <h2 className="outline-title">Outline</h2>
      {headings.length === 0 ? (
        <p className="outline-empty">Headings you add will show up here.</p>
      ) : (
        <ul>
          {headings.map((heading, index) => (
            <li key={`${heading.pos}-${heading.text}`}>
              <button
                type="button"
                className={`outline-item outline-item--${heading.level} ${index === current ? 'outline-item--current' : ''}`}
                aria-current={index === current ? 'location' : undefined}
                onClick={() => goTo(heading)}
              >
                {heading.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </nav>
  );
}
