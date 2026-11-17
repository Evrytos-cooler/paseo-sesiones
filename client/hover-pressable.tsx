import { forwardRef, useState } from "react";
import { Pressable as Base, type PressableProps, type View } from "react-native";
export const Pressable = forwardRef<View, PressableProps>(function HoverPressable({style, onHoverIn, onHoverOut, ...props}, ref) {
  const [hover, setHover] = useState(false);
  return <Base {...props} ref={ref} onHoverIn={e => {setHover(true); onHoverIn?.(e);}} onHoverOut={e => {setHover(false); onHoverOut?.(e);}} style={state => [{borderRadius: 8}, typeof style === "function" ? style(state) : style, hover && !props.disabled ? {backgroundColor: "rgba(128,128,128,0.14)"} : null]} />;
});
