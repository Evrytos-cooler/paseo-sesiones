import type { PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { Text, View } from 'react-native';
import { Pressable } from './hover-pressable';
export function OrderSaveNotice({theme,error,retrying,saving,onRetry}: {
  theme:PluginWorkspacePanelProps['theme'];error:string|null;retrying:boolean;saving:boolean;onRetry():Promise<void>;
}) {
  if(!error&&!retrying)return null;
  const busy=retrying||saving;
  return <View testID="order-save-notice" accessibilityRole="alert"
    style={{flexShrink:0,gap:6,padding:10,borderBottomWidth:1,borderColor:theme.colors.border,backgroundColor:theme.colors.surface2}}>
    <Text numberOfLines={3} style={{fontSize:12,color:error?theme.colors.statusDanger:theme.colors.foreground}}>
      {error?'Order not saved: '+error:'正在重新保存排序…'}
    </Text>
    <Pressable testID="retry-saving-order" accessibilityRole="button" accessibilityLabel="Retry saving order"
      accessibilityState={{disabled:busy,busy}} disabled={busy} onPress={()=>void onRetry()}
      style={{alignSelf:'flex-start',minHeight:44,paddingHorizontal:12,justifyContent:'center',borderRadius:6,borderWidth:1,borderColor:theme.colors.foreground,opacity:busy?0.5:1}}>
      <Text style={{fontSize:12,color:theme.colors.foreground}}>{busy?'重试中…':'重试保存'}</Text>
    </Pressable>
  </View>;
}
