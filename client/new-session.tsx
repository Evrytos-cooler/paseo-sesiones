import { getPaseoClient, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon, Modal, TextInput } from "@getpaseo/plugin/client/react-native";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { createEmptySession, type CreationTarget } from "./session-actions";
import { T } from "./textos";

type Props = {
  theme: PluginWorkspacePanelProps["theme"];
  navigation: PluginWorkspacePanelProps["navigation"];
  name: string;
  resolveTarget(): Promise<CreationTarget>;
};
export function NewSessionButton({ theme, navigation, name, resolveTarget }: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [target, setTarget] = useState<CreationTarget | null>(null);
  const [sessionName, setSessionName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const busy = useRef(false);
  const request = useRef("");
  const canCreate = !loading && !creating && target !== null && Boolean(sessionName.trim());
  const resetRequest = () => { request.current = `sesiones-${Date.now()}-${Math.random().toString(36).slice(2)}`; };
  useEffect(() => () => { generation.current++; }, []);
  const show = async () => {
    const version = ++generation.current;
    resetRequest();
    setOpen(true); setLoading(true); setError(null); setTarget(null); setSessionName("");
    try {
      const resolved = await resolveTarget();
      if (generation.current === version) setTarget(resolved);
    } catch (e) {
      if (generation.current === version) setError(e instanceof Error ? e.message : String(e));
    } finally { if (generation.current === version) setLoading(false); }
  };
  const create = async () => {
    if (busy.current || !target || !sessionName.trim() || !navigation) return;
    const version = generation.current;
    busy.current = true; setCreating(true); setError(null);
    try {
      const session = await createEmptySession(getPaseoClient(target.serverId), target, sessionName, request.current);
      if (version !== generation.current) return;
      setOpen(false);
      navigation.openAgent({ agentId: session.id, serverId: target.serverId });
    } catch (e) { if (version === generation.current) setError(e instanceof Error ? e.message : String(e)); }
    finally { busy.current = false; if (version === generation.current) setCreating(false); }
  };
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={T.newSessionIn(name)} disabled={!navigation || loading || creating}
      onPress={() => void show()} style={({ pressed }) => ({ minHeight: 44, minWidth: 44, paddingHorizontal: 6, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, opacity: !navigation ? 0.4 : pressed ? 0.6 : 1 })}>
      <Icon name="Plus" color={theme.colors.accent} size={16} />
      <Text style={{ color: theme.colors.accent, fontSize: 12 }}>{T.newSession}</Text>
    </Pressable>
    <Modal title={T.newSession} open={open} onOpenChange={value => { if (!busy.current) { if (!value) generation.current++; setOpen(value); } }}>
      <Modal.Content>
        <Text style={{ color: theme.colors.foreground, fontSize: 14 }} numberOfLines={2}>{name}</Text>
        {loading ? <Text style={{ color: theme.colors.foregroundMuted }}>{T.loadingWorkspace}</Text> : null}
        {target ? <Text style={{ color: theme.colors.foregroundMuted }} numberOfLines={3}>{target.cwd}</Text> : null}
        <Text style={{ color: theme.colors.foreground, fontSize: 14 }}>{T.sessionName}</Text>
        <TextInput value={sessionName} onChangeText={value => { resetRequest(); setSessionName(value); }}
          accessibilityLabel={T.sessionName} placeholder={T.sessionNamePlaceholder} placeholderTextColor={theme.colors.foregroundMuted}
          editable={!creating} autoFocus autoCorrect={false} returnKeyType="done" onSubmitEditing={() => void create()}
          style={{ minHeight: 44, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 8, paddingHorizontal: 12, color: theme.colors.foreground, backgroundColor: theme.colors.surface0, fontSize: 14 }} />
        <Text style={{ color: theme.colors.foregroundMuted }}>{T.emptySessionHint}</Text>
        {error ? <Text accessibilityRole="alert" style={{ color: theme.colors.statusDanger }}>{error}</Text> : null}
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 12 }}>
          <Pressable accessibilityRole="button" disabled={creating} onPress={() => { generation.current++; setOpen(false); }} style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: "center" }}>
            <Text style={{ color: theme.colors.foregroundMuted }}>{T.cancel}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={!canCreate} onPress={() => void create()} style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: "center", opacity: canCreate ? 1 : 0.4 }}>
            <Text style={{ color: theme.colors.accent }}>{creating ? T.creating : T.create}</Text>
          </Pressable>
        </View>
      </Modal.Content>
    </Modal>
  </>;
}
