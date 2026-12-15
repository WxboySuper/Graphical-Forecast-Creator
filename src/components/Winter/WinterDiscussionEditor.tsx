/**
 * Winter discussion editor: the app discussion editor pattern (formatting
 * toolbar over a markdown textarea) with Winter wording. The draft lives in
 * Winter state and autosaves with the rest of the prototype.
 */
import React, { useRef } from 'react';
import '../DiscussionEditor/DIYDiscussionEditor.css';
import './WinterDiscussionEditor.css';

interface Props {
  value: string;
  onChange: (value: string) => void;
}

/** Renders the inline Winter discussion editor with formatting tools. */
export const WinterDiscussionEditor: React.FC<Props> = ({ value, onChange }) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  /** Wraps the current textarea selection in markdown markers. */
  const insertAroundSelection = (before: string, after: string): void => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const { selectionStart: start, selectionEnd: end } = textarea;
    const selected = value.substring(start, end) || 'text';
    onChange(value.substring(0, start) + before + selected + after + value.substring(end));
    window.setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + before.length, start + before.length + selected.length);
    }, 0);
  };

  /** Adds a heading marker at the start of the line holding the cursor. */
  const insertHeading = (prefix: string): void => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const lineStart = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
    onChange(value.substring(0, lineStart) + prefix + value.substring(lineStart));
    window.setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + prefix.length, start + prefix.length);
    }, 0);
  };

  const words = value.trim() ? value.trim().split(/\s+/).length : 0;

  return (
    <div className="diy-editor winter-discussion-editor">
      <div className="diy-toolbar" role="toolbar" aria-label="Discussion formatting">
        <button type="button" onClick={() => insertAroundSelection('**', '**')} title="Bold" className="toolbar-button" aria-label="Bold">
          <strong>B</strong>
        </button>
        <button type="button" onClick={() => insertAroundSelection('*', '*')} title="Italic" className="toolbar-button" aria-label="Italic">
          <em>I</em>
        </button>
        <div className="toolbar-divider" />
        <button type="button" onClick={() => insertHeading('# ')} title="Heading 1" className="toolbar-button">H1</button>
        <button type="button" onClick={() => insertHeading('## ')} title="Heading 2" className="toolbar-button">H2</button>
        <span className="winter-editor-scope">Winter discussion, written on this page</span>
      </div>
      <label className="sr-only" htmlFor="winter-discussion-text">Discussion</label>
      <textarea
        id="winter-discussion-text"
        ref={textareaRef}
        className="diy-textarea"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Write your winter forecast discussion here. Say what you expect, where you are unsure, and what would change your mind."
        spellCheck
      />
      <div className="character-count">
        {value.length.toLocaleString()} characters · {words} words
      </div>
    </div>
  );
};
