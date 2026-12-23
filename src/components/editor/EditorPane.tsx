'use client';

import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import Placeholder from '@tiptap/extension-placeholder';
import { Selection, TextSelection } from '@tiptap/pm/state';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';

import { IMAGE_ACCEPT, LIMITS } from '@/lib/constants';
import type { LiveProvider } from '@/lib/editor/live-provider';
import { isSafeLink } from '@/lib/editor/safe-urls';
import { documentExtensions } from '@/lib/editor/schema';
import { countWords } from '@/lib/format';
import type { Attachment, User } from '@/lib/types';

import { EditorToolbar } from './EditorToolbar';
import { LinkDialog } from './LinkDialog';
import { Outline } from './Outline';

const IMAGE_TYPES = IMAGE_ACCEPT.split(',');

function renderCaret(user: { id?: string; name?: string; color?: string }): HTMLElement {
  const caret = document.createElement('span');
  caret.className = 'caret';
  caret.style.setProperty('--person', user.color ?? '#555');
  if (user.id) caret.dataset.cursorUser = user.id;
  const flag = document.createElement('span');
  flag.className = 'caret-flag';
  flag.textContent = user.name?.split(' ')[0] ?? '';
  caret.append(flag);
  return caret;
}

export function EditorPane({
  docId,
  provider,
  canEdit,
  currentUser,
  onReady,
  onWords,
  onImageAdded,
}: {
  docId: string;
  provider: LiveProvider;
  canEdit: boolean;
  currentUser: User;
  onReady: (editor: Editor | null) => void;
  onWords: (count: number) => void;
  onImageAdded: (attachment: Attachment) => void;
}) {
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [link, setLink] = useState<{ text: string; url: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const addImagesRef = useRef<(files: File[], pos?: number) => void>(() => {});
  const openLinkRef = useRef<() => void>(() => {});

  const editor = useEditor(
    {
      extensions: [
        ...documentExtensions(),
        Placeholder.configure({ placeholder: canEdit ? 'Start writing' : 'This document is empty' }),
        Collaboration.configure({ document: provider.doc }),
        CollaborationCursor.configure({
          provider,
          user: { id: currentUser.id, name: currentUser.name, color: currentUser.color },
          render: renderCaret,
        }),
      ],
      editable: canEdit,
      immediatelyRender: false,
      shouldRerenderOnTransaction: true,
      editorProps: {
        attributes: {
          class: 'doc-prose',
          'aria-label': 'Document content',
          'data-testid': 'doc-editor',
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-readonly': String(!canEdit),
        },
        handleKeyDown: (view, event) => {
          // Chromium ignores Ctrl+Home inside this editor, so both document-edge keys are handled here.
          if (event.ctrlKey && (event.key === 'Home' || event.key === 'End')) {
            const { doc, selection, tr } = view.state;
            const edge = event.key === 'Home' ? Selection.atStart(doc) : Selection.atEnd(doc);
            const next = event.shiftKey ? TextSelection.between(selection.$anchor, edge.$head) : edge;
            view.dispatch(tr.setSelection(next).scrollIntoView());
            return true;
          }
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
            event.preventDefault();
            openLinkRef.current();
            return true;
          }
          return false;
        },
        handleClick: (view, _pos, event) => {
          const target = (event.target as HTMLElement).closest('a');
          // While reading, the browser opens links by itself. While editing, a plain click places the cursor.
          if (!target || !view.editable || !(event.ctrlKey || event.metaKey) || !isSafeLink(target.href)) return false;
          window.open(target.href, '_blank', 'noopener,noreferrer');
          return true;
        },
        handleDOMEvents: {
          mouseover: (view, event) => {
            const target = (event.target as HTMLElement).closest('a');
            // The hint goes on the editor itself. Changing the link would make the editor redraw it.
            const hint = target ? `${target.href}${view.editable ? '\nCtrl+click to open' : ''}` : '';
            if (view.dom.title !== hint) view.dom.title = hint;
            return false;
          },
        },
        handlePaste: (_view, event) => {
          const files = [...(event.clipboardData?.files ?? [])].filter((file) => IMAGE_TYPES.includes(file.type));
          // Word and web pages put both text and a picture of it on the clipboard. Prefer the text.
          if (files.length === 0 || event.clipboardData?.types.includes('text/html')) return false;
          addImagesRef.current(files);
          return true;
        },
        handleDrop: (view, event) => {
          const files = [...(event.dataTransfer?.files ?? [])].filter((file) => IMAGE_TYPES.includes(file.type));
          if (files.length === 0) return false;
          event.preventDefault();
          addImagesRef.current(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
          return true;
        },
      },
      onUpdate: ({ editor: instance }) => onWords(countWords(instance.getText({ blockSeparator: ' ' }))),
    },
    [provider],
  );

  useEffect(() => {
    if (editor && editor.isEditable !== canEdit) editor.setEditable(canEdit, false);
  }, [editor, canEdit]);

  useEffect(() => {
    onReady(editor);
    if (editor) onWords(countWords(editor.getText({ blockSeparator: ' ' })));
    return () => onReady(null);
  }, [editor, onReady, onWords]);

  useEffect(() => {
    addImagesRef.current = async (files, pos) => {
      if (!editor || !canEdit) return;
      for (const file of files) {
        if (file.size > LIMITS.attachmentMaxBytes) {
          setNotice({ text: `${file.name} is over 4 MB. Choose a smaller picture.`, error: true });
          return;
        }
        setNotice({ text: `Adding ${file.name}`, error: false });
        const form = new FormData();
        // Pasted screenshots can arrive without a file extension.
        const extension = file.type.split('/')[1].replace('jpeg', 'jpg');
        form.append('file', file, /\.\w+$/.test(file.name) ? file.name : `picture.${extension}`);
        const response = await fetch(`/api/documents/${docId}/attachments`, { method: 'POST', body: form }).catch(
          () => null,
        );
        const data = (await response?.json().catch(() => null)) as { attachment?: Attachment; error?: string } | null;
        if (editor.isDestroyed) return;
        if (!response?.ok || !data?.attachment) {
          setNotice({ text: data?.error ?? 'That picture could not be added. Try again.', error: true });
          return;
        }
        onImageAdded(data.attachment);
        const image = {
          type: 'image',
          attrs: { src: `/api/attachments/${data.attachment.id}`, alt: file.name.replace(/\.\w+$/, '') },
        };
        if (pos === undefined) editor.chain().focus().insertContent(image).run();
        else editor.chain().focus().insertContentAt(Math.min(pos, editor.state.doc.content.size), image).run();
      }
      setNotice(null);
    };
    openLinkRef.current = () => {
      if (!editor || !canEdit) return;
      if (editor.isActive('link')) editor.commands.extendMarkRange('link');
      const { from, to } = editor.state.selection;
      setLink({
        text: editor.state.doc.textBetween(from, to, ' '),
        url: (editor.getAttributes('link').href as string | undefined) ?? '',
      });
    };
  });

  if (!editor) return null;

  function applyLink(text: string, url: string) {
    editor
      ?.chain()
      .focus()
      .insertContent({ type: 'text', text, marks: [{ type: 'link', attrs: { href: url } }] })
      .unsetMark('link')
      .run();
    setLink(null);
  }

  return (
    <>
      {canEdit ? (
        <EditorToolbar
          editor={editor}
          onLinkClick={() => openLinkRef.current()}
          onImageClick={() => fileRef.current?.click()}
        />
      ) : null}
      <input
        ref={fileRef}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose pictures to add"
        onChange={(event) => {
          addImagesRef.current([...(event.target.files ?? [])]);
          event.target.value = '';
        }}
      />
      {notice ? (
        <div className={`strip ${notice.error ? 'strip--error' : ''}`} role={notice.error ? 'alert' : 'status'}>
          <span>{notice.text}</span>
          {notice.error ? (
            <button type="button" className="btn btn--quiet btn--sm" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="desk">
        <Outline editor={editor} />
        <main
          className="page"
          onMouseDown={(event) => {
            if (canEdit && event.target === event.currentTarget) {
              event.preventDefault();
              editor.commands.focus('end');
            }
          }}
        >
          <EditorContent editor={editor} />
        </main>
      </div>
      {link ? (
        <LinkDialog
          initialText={link.text}
          initialUrl={link.url}
          hasExistingLink={Boolean(link.url)}
          onApply={applyLink}
          onRemove={() => {
            editor.chain().focus().unsetLink().run();
            setLink(null);
          }}
          onClose={() => setLink(null)}
        />
      ) : null}
    </>
  );
}
