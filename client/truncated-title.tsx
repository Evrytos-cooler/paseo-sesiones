import { useRef } from 'react';
import { Text, type TextProps } from 'react-native';
import { useFullName } from './web';

/** One line on every layout; browser hover and accessibility retain the uncut name. */
export function TruncatedTitle({ name, ...props }: Omit<TextProps, 'children' | 'numberOfLines' | 'ellipsizeMode'> & { name: string }) {
  const ref = useRef<Text>(null);
  // The adapter is a no-op for native refs; compact web must keep hover support too.
  useFullName(ref, true, name);
  return <Text {...props} ref={ref} numberOfLines={1} ellipsizeMode="tail" accessibilityLabel={props.accessibilityLabel ?? name}>{name}</Text>;
}
