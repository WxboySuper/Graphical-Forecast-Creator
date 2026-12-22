/**
 * Discussion editor tests. Both Winter layouts share this editor, so a change that the
 * envelope would reject must stop here, with the last saved text kept and a message shown.
 */
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { DiscussionPanel } from './DiscussionPanel';
import { MAX_WINTER_DISCUSSION_LENGTH } from '../../../../utils/winterValidation';

const renderPanel = (discussion: string, onChange: jest.Mock) =>
  render(<DiscussionPanel discussion={discussion} resetKey={0} onChange={onChange} />);

/** Types text the way the contenteditable reports it: replace the editor body, then fire input. */
const typeIntoEditor = (text: string) => {
  const editor = screen.getByRole('textbox', { name: 'Forecast discussion' });
  editor.innerHTML = text;
  fireEvent(editor, createEvent.input(editor));
  return editor;
};

describe('DiscussionPanel length limit', () => {
  it('accepts a discussion exactly at the saved-length limit', () => {
    const onChange = jest.fn();
    renderPanel('', onChange);

    typeIntoEditor('x'.repeat(MAX_WINTER_DISCUSSION_LENGTH));

    expect(onChange).toHaveBeenLastCalledWith('x'.repeat(MAX_WINTER_DISCUSSION_LENGTH));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not hand over a change the envelope would reject, and says so', () => {
    const onChange = jest.fn();
    renderPanel('Saved text', onChange);

    const editor = typeIntoEditor('x'.repeat(MAX_WINTER_DISCUSSION_LENGTH + 1));

    expect(onChange).not.toHaveBeenCalledWith('x'.repeat(MAX_WINTER_DISCUSSION_LENGTH + 1));
    expect(editor.innerHTML).toBe('Saved text');
    expect(screen.getByRole('alert').textContent).toMatch(/50,000 characters/);
  });

  it('clears the message once a change fits again', () => {
    const onChange = jest.fn();
    renderPanel('', onChange);
    typeIntoEditor('x'.repeat(MAX_WINTER_DISCUSSION_LENGTH + 1));

    typeIntoEditor('Shorter text');

    expect(onChange).toHaveBeenLastCalledWith('Shorter text');
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('lets the forecaster shorten a discussion that is already over the limit', () => {
    const onChange = jest.fn();
    const over = 'x'.repeat(MAX_WINTER_DISCUSSION_LENGTH + 5);
    renderPanel(over, onChange);

    typeIntoEditor('x'.repeat(MAX_WINTER_DISCUSSION_LENGTH + 4));

    expect(onChange).toHaveBeenLastCalledWith('x'.repeat(MAX_WINTER_DISCUSSION_LENGTH + 4));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('clears the message when the document is replaced', () => {
    const onChange = jest.fn();
    const { rerender } = renderPanel('', onChange);
    typeIntoEditor('x'.repeat(MAX_WINTER_DISCUSSION_LENGTH + 1));
    expect(screen.getByRole('alert')).toBeTruthy();

    rerender(<DiscussionPanel discussion="Sample text" resetKey={1} onChange={onChange} />);

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the message after leaving the editor with the restored text', () => {
    const onChange = jest.fn();
    renderPanel('Saved text', onChange);
    const editor = typeIntoEditor('x'.repeat(MAX_WINTER_DISCUSSION_LENGTH + 1));

    fireEvent.blur(editor);

    expect(screen.getByRole('alert')).toBeTruthy();
  });
  it('puts the caret at the end of the kept text after a refused change', () => {
    const onChange = jest.fn();
    renderPanel('Saved text', onChange);
    const editor = screen.getByRole('textbox', { name: 'Forecast discussion' });
    const caret = document.createRange();
    caret.selectNodeContents(editor);
    caret.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(caret);

    typeIntoEditor('x'.repeat(MAX_WINTER_DISCUSSION_LENGTH + 1));

    const selection = window.getSelection();
    const range = selection?.getRangeAt(0);
    expect(range?.startContainer).toBe(editor);
    expect(range?.startOffset).toBe(editor.childNodes.length);
  });
});
