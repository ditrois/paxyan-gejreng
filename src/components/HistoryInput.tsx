import type { InputHTMLAttributes } from 'react';
import { useEditor } from '../lib/store';

/** Continuous field changes are one undo operation, committed when focus leaves. */
export function HistoryInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const { beginGesture, endGesture } = useEditor();
  return (
    <input
      {...props}
      onFocus={(event) => {
        beginGesture('field');
        props.onFocus?.(event);
      }}
      onBlur={(event) => {
        endGesture();
        props.onBlur?.(event);
      }}
    />
  );
}
