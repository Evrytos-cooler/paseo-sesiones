import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react';
import { View, type TextInputProps, type TextInput as NativeTextInput } from 'react-native';
import { Modal, TextInput } from '@getpaseo/plugin/client/react-native';
import { createDialogInitialFocus, type NameInputHandle } from './dialog-initial-focus';

const Context = createContext<ReturnType<typeof createDialogInitialFocus> | null>(null);
export function NameDialogContent({ children }: { children: ReactNode }) {
  const controller = useRef<ReturnType<typeof createDialogInitialFocus> | null>(null);
  if (!controller.current) controller.current = createDialogInitialFocus();
  const focus = controller.current;
  useEffect(() => { focus.resume(); return () => focus.pause(); }, [focus]);
  return <Modal.Content><Context.Provider value={focus}>
    <View style={{ gap: 16 }} onPointerDown={focus.interaction} onTouchStart={focus.interaction}>{children}</View>
  </Context.Provider></Modal.Content>;
}
export function NameDialogInput({ selectTextOnFocus = false, onLayout, onChangeText, onKeyPress, onBlur, onSubmitEditing, ...props }: TextInputProps) {
  const focus = useContext(Context);
  if (!focus) throw Error('NameDialogInput requires NameDialogContent');
  const initialLength = useRef(selectTextOnFocus ? String(props.value ?? props.defaultValue ?? '').length : undefined).current;
  const attach = useCallback((node: NativeTextInput | null) => { focus.attach(node as NameInputHandle | null, initialLength); }, [focus, initialLength]);
  return <TextInput {...props} ref={attach} autoFocus selectTextOnFocus={selectTextOnFocus}
    onLayout={event => { const { width, height } = event.nativeEvent.layout; focus.layout(width, height); onLayout?.(event); }}
    onChangeText={text => { focus.interaction(); onChangeText?.(text); }}
    onKeyPress={event => { focus.interaction(); onKeyPress?.(event); }}
    onBlur={event => {
      // Native Keyboard.dismiss has no relatedTarget. Browser Tab/click does.
      if ((event.nativeEvent as unknown as { relatedTarget?: unknown }).relatedTarget) focus.interaction();
      onBlur?.(event);
    }}
    onSubmitEditing={event => { focus.interaction(); onSubmitEditing?.(event); }} />;
}
