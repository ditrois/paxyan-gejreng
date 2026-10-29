import type { InputHTMLAttributes, TextareaHTMLAttributes } from 'react';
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
export function HistoryTextarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const { beginGesture, endGesture } = useEditor();
  return (
    <textarea
      {...props}
      onFocus={(e) => {
        beginGesture('field');
        props.onFocus?.(e);
      }}
      onBlur={(e) => {
        endGesture();
        props.onBlur?.(e);
      }}
    />
  );
}
