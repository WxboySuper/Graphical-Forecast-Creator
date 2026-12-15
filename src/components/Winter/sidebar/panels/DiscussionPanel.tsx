/** Discussion rail tab: Winter's own inline rich-text editor, saved with the forecast. */
import React, { useEffect, useRef } from 'react';
import { sanitizeDiscussionHtml, wordCount as countWords } from '../../core/winterModel';

interface ToolbarAction {
  label: string;
  title: string;
  content: React.ReactNode;
  run: () => void;
}

export interface DiscussionPanelProps {
  discussion: string;
  resetKey: number;
  onChange: (html: string) => void;
}

const syncEditor = (editor: HTMLDivElement, onChange: (html: string) => void): void => {
  if ((editor.textContent ?? '').trim() === '' && editor.innerHTML !== '') {
    editor.innerHTML = '';
  }
  const sanitized = sanitizeDiscussionHtml(editor.innerHTML);
  if (sanitized !== editor.innerHTML) editor.innerHTML = sanitized;
  onChange(sanitized);
};

const runEditorCommand = (editor: HTMLDivElement | null, command: string, value?: string): void => {
  if (!editor) return;
  editor.focus();
  try {
    if (command === 'formatBlock') {
      document.execCommand('formatBlock', false, value ?? 'p');
    } else {
      document.execCommand(command, false);
    }
  } catch {
    // Formatting commands are best-effort in older browsers.
  }
};

export const DiscussionPanel: React.FC<DiscussionPanelProps> = ({ discussion, resetKey, onChange }) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const latestOnChange = useRef(onChange);
  latestOnChange.current = onChange;

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (editor.innerHTML !== discussion) editor.innerHTML = discussion;
    // Only replace the editor contents when the parent replaces the document
    // (import, example, new forecast); typing must never reset the caret.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  const sync = (): void => {
    const editor = editorRef.current;
    if (editor) syncEditor(editor, latestOnChange.current);
  };

  const runCommand = (command: string, value?: string): void => {
    runEditorCommand(editorRef.current, command, value);
    sync();
  };

  const actions: ToolbarAction[] = [
    { label: 'Bold', title: 'Bold', content: <strong>B</strong>, run: () => runCommand('bold') },
    { label: 'Italic', title: 'Italic', content: <em>I</em>, run: () => runCommand('italic') },
    { label: 'Underline', title: 'Underline', content: <u>U</u>, run: () => runCommand('underline') },
    { label: 'Heading', title: 'Heading', content: 'H', run: () => runCommand('formatBlock', 'h3') },
    { label: 'Bulleted list', title: 'Bulleted list', content: '• List', run: () => runCommand('insertUnorderedList') },
    { label: 'Quote', title: 'Quote', content: 'Quote', run: () => runCommand('formatBlock', 'blockquote') },
    { label: 'Clear formatting', title: 'Clear formatting', content: 'Clear', run: () => runCommand('removeFormat') },
  ];

  return (
    <div className="winter-rail__sections">
      <section className="winter-section" aria-label="Discussion">
        <div className="winter-section__head">
          <div>
            <h2 className="winter-section__title">Discussion</h2>
            <p className="winter-section__hint">Written inline with the forecast. Autosaves on this device.</p>
          </div>
          <span className="winter-section__count">{countWords(discussion)} word{countWords(discussion) === 1 ? '' : 's'}</span>
        </div>

        <div className="winter-editor-toolbar" role="toolbar" aria-label="Discussion formatting">
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              className="winter-editor-btn"
              aria-label={action.label}
              title={action.title}
              onMouseDown={(event) => event.preventDefault()}
              onClick={action.run}
            >
              {action.content}
            </button>
          ))}
        </div>

        <div
          ref={editorRef}
          className="winter-editor"
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="Forecast discussion"
          data-placeholder="Write your forecast discussion here. Explain your thinking, your areas, and what would change your mind."
          onInput={sync}
          onBlur={sync}
        />
        <p className="winter-editor__foot">Winter&apos;s own editor. Bold, headings, lists, and quotes stay with the forecast.</p>
      </section>
    </div>
  );
};

export default DiscussionPanel;
