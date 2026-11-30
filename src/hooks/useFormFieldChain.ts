import { useCallback, useRef } from 'react';
import { findNodeHandle, Keyboard, Platform, UIManager } from 'react-native';

type ValidateFn = () => string | null;
type FieldInput = { focus: () => void };
type Scrollable = { scrollTo: (options: { y: number; animated?: boolean }) => void };

/**
 * Chains text fields so Enter/Next validates the current field, keeps the
 * keyboard open, focuses the next field, and scrolls it into view.
 */
export function useFormFieldChain() {
  const scrollRef = useRef<Scrollable | null>(null);
  const fieldRefs = useRef(new Map<string, FieldInput>());
  const fieldOrder = useRef<string[]>([]);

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

  const scrollFieldIntoView = useCallback((key: string) => {
    const input = fieldRefs.current.get(key);
    const scroll = scrollRef.current;
    if (!input || !scroll) return;

    const inputHandle = findNodeHandle(input as never);
    const scrollHandle = findNodeHandle(scroll as never);
    if (inputHandle == null || scrollHandle == null) return;

    requestAnimationFrame(() => {
      UIManager.measureLayout(
        inputHandle,
        scrollHandle,
        () => {},
        (_x, y) => {
          scroll.scrollTo({ y: Math.max(0, y - 28), animated: true });
        },
      );
    });
  }, []);

  const focus = useCallback((key: string) => {
    const input = fieldRefs.current.get(key);
    if (!input) return;
    input.focus();
    setTimeout(() => scrollFieldIntoView(key), Platform.OS === 'ios' ? 80 : 120);
  }, [scrollFieldIntoView]);

  const onFieldFocus = useCallback(
    (key: string) => () => {
      setTimeout(() => scrollFieldIntoView(key), Platform.OS === 'ios' ? 80 : 120);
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
  };
}
