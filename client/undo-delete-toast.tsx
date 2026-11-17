import { useEffect } from "react";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Text, View } from "react-native";
import { Pressable } from "./hover-pressable";
export function UndoDeleteToast({ count, errors, theme, onUndo, onClearErrors, inline = false }: {
  count: number; errors: readonly string[];
  theme: PluginWorkspacePanelProps["theme"]; onUndo(): void; onClearErrors(): void; inline?: boolean;
}) {
  useEffect(() => {
    if (!errors.length) return;
    const timer = setTimeout(onClearErrors, 5000);
    return () => clearTimeout(timer);
  }, [errors, onClearErrors]);
  if (!count && !errors.length) return null;
  return <View pointerEvents="box-none" testID="delete-toast-layer"
    style={inline ? {alignItems:"center"} : {position:"absolute",bottom:12,left:12,right:12,alignItems:"center"}}>
    <View accessibilityLiveRegion="polite" testID="delete-toast"
      style={{maxWidth:360,width:"100%",minHeight:44,flexDirection:"row",alignItems:"center",gap:8,paddingLeft:12,paddingRight:4,borderRadius:10,borderWidth:1,borderColor:theme.colors.border,backgroundColor:theme.colors.surface2}}>
      <Text accessibilityRole={count ? undefined : "alert"} numberOfLines={2}
        style={{flex:1,fontSize:12,color:count?theme.colors.foreground:theme.colors.statusDanger}}>
        {count ? (count === 1 ? "Session removed" : count + " sessions removed") : "Deletion failed. Check session state before retrying."}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={count ? "Undo deletion" : "Dismiss deletion error"}
        onPress={count ? onUndo : onClearErrors} style={{minHeight:44,paddingHorizontal:10,justifyContent:"center"}}>
        <Text style={{color:theme.colors.foreground,fontSize:12}}>{count ? "Undo" : "Close"}</Text>
      </Pressable>
    </View>
  </View>;
}
