/**
 * Winter form fields. Text, number and colour fields keep a local draft and commit
 * on blur or Enter, so typing does not write one history entry per keystroke. A
 * commit that returns false (for example, text that is not a number) puts the
 * field back to its stored value.
 */
import React, { useEffect, useState } from 'react';

export interface DraftFieldProps {
  value: string;
  label: string;
  onCommit: (text: string) => boolean | void;
  type?: 'text' | 'number' | 'color';
  min?: number;
  max?: number;
  step?: string;
  placeholder?: string;
  maxLength?: number;
  className?: string;
  disabled?: boolean;
}

export const DraftField: React.FC<DraftFieldProps> = ({ value, label, onCommit, type = 'text', className, ...rest }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);

  const commit = (): void => {
    if (draft === value) return;
    if (onCommit(draft) === false) setDraft(value);
  };

  return (
    <input
      {...rest}
      type={type}
      aria-label={label}
      className={className ?? 'winter-field'}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && type !== 'color') event.currentTarget.blur();
      }}
    />
  );
};
