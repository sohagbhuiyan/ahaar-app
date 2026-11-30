import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * The software keyboard is up. Composers pinned to the bottom drop the
 * home-indicator inset while it is, so there is no gap above the keys.
 */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // iOS reports before the animation, Android only after it.
    const show = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setOpen(true),
    );
    const hide = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setOpen(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return open;
}
