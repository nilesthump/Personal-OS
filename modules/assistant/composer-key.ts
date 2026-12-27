import type { KeyboardEvent } from 'react';

export function handleComposerKey(event: KeyboardEvent<HTMLTextAreaElement>, send: () => void) {
  const { isComposing, keyCode } = event.nativeEvent;
  if (event.key !== 'Enter' || event.shiftKey || isComposing || keyCode === 229) return;
  event.preventDefault();
  if (!event.repeat) send();
}
