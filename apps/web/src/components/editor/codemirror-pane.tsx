import { useEffect, useRef } from 'react';
import { basicSetup, EditorView } from 'codemirror';
import { Compartment, EditorState, Prec } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { useTheme } from '~/components/theme-provider';
import { suggest } from '~/server/notes';

function buildHoardTheme(dark: boolean) {
  return EditorView.theme(
    {
      '&': {
        backgroundColor: 'var(--card)',
        color: 'var(--foreground)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        fontSize: '0.9rem',
        minHeight: '55dvh',
      },
      '&.cm-focused': {
        outline: '2px solid var(--ring)',
        outlineOffset: '1px',
      },
      '.cm-scroller': {
        fontFamily: 'var(--font-mono)',
        lineHeight: '1.65',
        minHeight: '55dvh',
      },
      '.cm-content': {
        padding: '0.875rem 0.25rem',
        caretColor: 'var(--primary)',
      },
      '.cm-line': {
        padding: '0 0.75rem',
      },
      '.cm-gutters': {
        backgroundColor: 'var(--muted)',
        color: 'var(--muted-foreground)',
        borderRight: '1px solid var(--border)',
        borderTopLeftRadius: 'var(--radius)',
        borderBottomLeftRadius: 'var(--radius)',
      },
      '.cm-activeLine': {
        backgroundColor: 'color-mix(in oklch, var(--muted) 55%, transparent)',
      },
      '.cm-activeLineGutter': {
        backgroundColor: 'var(--accent)',
        color: 'var(--foreground)',
      },
      '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': {
        backgroundColor: 'color-mix(in oklch, var(--primary) 22%, transparent)',
      },
      '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: 'var(--primary)',
      },
      '.cm-tooltip': {
        backgroundColor: 'var(--popover)',
        color: 'var(--popover-foreground)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        boxShadow: '0 10px 25px -5px rgb(0 0 0 / 0.15)',
      },
      '.cm-tooltip.cm-tooltip-autocomplete > ul': {
        fontFamily: 'var(--font-sans)',
        fontSize: '0.825rem',
        maxHeight: '16rem',
      },
      '.cm-tooltip.cm-tooltip-autocomplete > ul > li': {
        padding: '0.35rem 0.625rem',
      },
      '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
        backgroundColor: 'var(--accent)',
        color: 'var(--accent-foreground)',
      },
      '.cm-completionDetail': {
        color: 'var(--muted-foreground)',
        marginLeft: '0.5rem',
        fontStyle: 'normal',
        fontSize: '0.75rem',
      },
    },
    { dark },
  );
}

async function hoardCompletionSource(context: CompletionContext): Promise<CompletionResult | null> {
  const citeMatch = context.matchBefore(/\[@([^\[\]\n]*)/);
  if (citeMatch) {
    const q = citeMatch.text.slice(2);
    const items = await suggest({ data: { kind: 'cite', q } });
    if (context.aborted || items.length === 0) return null;
    const options: Completion[] = items.map((item) => ({
      label: item.label,
      detail: item.detail,
      type: item.badge === 'anchor' ? 'keyword' : 'variable',
      apply(view, _completion, from, to) {
        const hasClosing = view.state.sliceDoc(to, to + 1) === ']';
        const insert = hasClosing ? item.insertText : `${item.insertText}]`;
        view.dispatch({
          changes: { from, to, insert },
          selection: { anchor: from + insert.length + (hasClosing ? 1 : 0) },
        });
      },
    }));
    return {
      from: citeMatch.from + 2,
      to: context.pos,
      options,
      filter: false,
    };
  }

  const noteMatch = context.matchBefore(/\[\[([^\[\]\n]*)/);
  if (noteMatch) {
    const q = noteMatch.text.slice(2);
    const items = await suggest({ data: { kind: 'note', q } });
    if (context.aborted || items.length === 0) return null;
    const options: Completion[] = items.map((item) => ({
      label: item.label,
      detail: item.detail,
      type: 'text',
      apply(view, _completion, from, to) {
        const hasClosing = view.state.sliceDoc(to, to + 2) === ']]';
        const insert = hasClosing ? item.insertText : `${item.insertText}]]`;
        view.dispatch({
          changes: { from, to, insert },
          selection: { anchor: from + insert.length + (hasClosing ? 2 : 0) },
        });
      },
    }));
    return {
      from: noteMatch.from + 2,
      to: context.pos,
      options,
      filter: false,
    };
  }

  return null;
}

export interface CodeMirrorPaneProps {
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  ariaLabel?: string;
}

export function CodeMirrorPane({
  value,
  onChange,
  onSave,
  ariaLabel = 'Note markdown editor',
}: CodeMirrorPaneProps) {
  const { resolvedTheme } = useTheme();
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompartmentRef = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  onChangeRef.current = onChange;
  onSaveRef.current = onSave;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const themeCompartment = themeCompartmentRef.current;
    const state = EditorState.create({
      doc: value,
      extensions: [
        basicSetup,
        markdown({ base: markdownLanguage }),
        markdownLanguage.data.of({ autocomplete: hoardCompletionSource }),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': ariaLabel }),
        themeCompartment.of(buildHoardTheme(resolvedTheme === 'dark')),
        Prec.highest(
          keymap.of([
            {
              key: 'Mod-s',
              run: () => {
                onSaveRef.current();
                return true;
              },
            },
          ]),
        ),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          const next = update.state.doc.toString();
          onChangeRef.current(next);

          // Open autocomplete immediately as soon as `[[` or `[@` is typed.
          const head = update.state.selection.main.head;
          const prefix = update.state.sliceDoc(Math.max(0, head - 2), head);
          if (prefix === '[[' || prefix === '[@') {
            startCompletion(update.view);
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Initialize once on mount; external `value` updates are synced in the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ariaLabel]);

  // Sync theme changes without recreating the editor.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(buildHoardTheme(resolvedTheme === 'dark')),
    });
  }, [resolvedTheme]);

  // Sync external value changes (e.g. reload from disk after conflict).
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  return <div ref={hostRef} className="w-full" />;
}

export default CodeMirrorPane;
