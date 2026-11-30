import { useCallback, useRef } from 'react';
import {
  Dimensions,
  findNodeHandle,
  Keyboard,
  Platform,
  UIManager,
} from 'react-native';

type ValidateFn = () => string | null;
type FieldInput = {
  focus: () => void;
  measureInWindow?: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
};
type Scrollable = {
  scrollTo: (options: { y: number; animated?: boolean }) => void;
  scrollToEnd?: (options?: { animated?: boolean }) => void;
};

/**
 * Chains text fields so Enter/Next validates the current field, keeps the
 * keyboard open, focuses the next field, and scrolls it into view.
 */
export function useFormFieldChain() {
  const scrollRef = useRef<Scrollable | null>(null);
  const scrollOffsetRef = useRef(0);
  const keyboardHeightRef = useRef(0);
  const fieldRefs = useRef(new Map<string, FieldInput>());
  const fieldOrder = useRef<string[]>([]);

  const setKeyboardHeight = useCallback((height: number) => {
    keyboardHeightRef.current = Math.max(0, height);
  }, []);

  const register = useCallback((key: string) => (node: unknown) => {
    const input = node as FieldInput | null;
    if (input) {
      fieldRefs.current.set(key, input);
      if (!fieldOrder.current.includes(key)) {
        fieldOrder.current.push(key);
      }
      return;
    }
    fieldRefs.current.delete(key);
    fieldOrder.current = fieldOrder.current.filter((item) => item !== key);
  }, []);

  const scrollFieldIntoView = useCallback((
    key: string,
    options?: { belowGap?: number },
  ) => {
    const input = fieldRefs.current.get(key);
    const scroll = scrollRef.current;
    if (!input || !scroll) return;

    const order = fieldOrder.current;
    const isLastField = order.length > 0 && order[order.length - 1] === key;
    // Mid-form: keep exactly one field under the focused one above the keyboard.
    // Last field: keep Back / Next / Verify & Continue / Submit above the keyboard.
    const ONE_FIELD_BELOW = 58;
    const ACTION_ROW_BELOW = 96;
    const belowGap = options?.belowGap
      ?? (isLastField ? ACTION_ROW_BELOW : ONE_FIELD_BELOW);

    const bump = () => {
      if (typeof input.measureInWindow === 'function') {
        input.measureInWindow((_x, y, _w, height) => {
          const windowHeight = Dimensions.get('window').height;
          // Android uses softwareKeyboardLayoutMode "resize", so the window
          // height already excludes the keyboard — do not subtract it again.
          const keyboard = Platform.OS === 'ios' ? keyboardHeightRef.current : 0;
          const visibleBottom = windowHeight - Math.max(keyboard, 0) - 16;
          const neededBottom = y + height + belowGap;
          if (neededBottom <= visibleBottom) {
            // Already fits — for last field still nudge to end so action buttons show.
            if (isLastField && options?.belowGap == null) {
              scroll.scrollToEnd?.({ animated: true });
            }
            return;
          }

          const overflow = neededBottom - visibleBottom;
          const nextY = Math.max(0, scrollOffsetRef.current + overflow);
          scrollOffsetRef.current = nextY;
          scroll.scrollTo({ y: nextY, animated: true });
          if (isLastField && options?.belowGap == null) {
            setTimeout(() => scroll.scrollToEnd?.({ animated: true }), 50);
          }
        });
        return;
      }

      // Fallback when measureInWindow is unavailable.
      if (isLastField) {
        scroll.scrollToEnd?.({ animated: true });
        return;
      }

      const inputHandle = findNodeHandle(input as never);
      const scrollHandle = findNodeHandle(scroll as never);
      if (inputHandle == null || scrollHandle == null) return;

      UIManager.measureLayout(
        inputHandle,
        scrollHandle,
        () => {},
        (_x, y) => {
          const nextY = Math.max(0, y - 24);
          scrollOffsetRef.current = nextY;
          scroll.scrollTo({ y: nextY, animated: true });
        },
      );
    };

    requestAnimationFrame(bump);
    setTimeout(bump, Platform.OS === 'ios' ? 100 : 280);
  }, []);

  const onScroll = useCallback((event: { nativeEvent: { contentOffset: { y: number } } }) => {
    scrollOffsetRef.current = event.nativeEvent.contentOffset.y;
  }, []);

  const focus = useCallback((key: string) => {
    const input = fieldRefs.current.get(key);
    if (!input) return;
    input.focus();
    setTimeout(() => scrollFieldIntoView(key), Platform.OS === 'ios' ? 80 : 160);
  }, [scrollFieldIntoView]);

  const onFieldFocus = useCallback(
    (key: string) => () => {
      setTimeout(() => scrollFieldIntoView(key), Platform.OS === 'ios' ? 80 : 160);
    },
    [scrollFieldIntoView],
  );

  const submitField = useCallback(
    (key: string, options?: { validate?: ValidateFn; onInvalid?: (message: string) => void; nextKey?: string | null }) =>
      () => {
        const message = options?.validate?.() ?? null;
        if (message) {
          options?.onInvalid?.(message);
          return;
        }
        const order = fieldOrder.current;
        const index = order.indexOf(key);
        const nextKey = options?.nextKey === undefined
          ? (index >= 0 ? order[index + 1] : undefined)
          : options.nextKey;

        if (nextKey) {
          focus(nextKey);
          return;
        }
        Keyboard.dismiss();
      },
    [focus],
  );

  const clearOrder = useCallback(() => {
    fieldOrder.current = [];
    fieldRefs.current.clear();
  }, []);

  return {
    scrollRef,
    register,
    focus,
    onFieldFocus,
    submitField,
    clearOrder,
    onScroll,
    setKeyboardHeight,
    scrollFieldIntoView,
  };
}
