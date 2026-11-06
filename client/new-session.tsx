import { getPaseoClient, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon, Modal } from "@getpaseo/plugin/client/react-native";
import { SettingsSelect } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { createEmptySession, sessionAgentChoices, type AgentChoice, type CreationTarget } from "./session-actions";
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
  const [providers, setProviders] = useState<AgentChoice[]>([]);
  const [provider, setProvider] = useState("");
  const [model, setModel] = useState("");
  const selected = providers.find(p => p.value === provider);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const busy = useRef(false);
  const request = useRef("");
  useEffect(() => () => { generation.current++; }, []);
  const show = async () => {
    const version = ++generation.current;
    request.current = `sesiones-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setOpen(true); setLoading(true); setError(null); setTarget(null); setProviders([]); setProvider(""); setModel("");
    try {
      const resolved = await resolveTarget();
      const snapshot = await getPaseoClient(resolved.serverId).providers.waitForReady({ cwd: resolved.cwd });
      if (generation.current !== version) return;
      const choices = sessionAgentChoices(snapshot.entries);
      setTarget(resolved); setProviders(choices); setProvider(choices[0]?.value ?? ""); setModel(choices[0]?.defaultModel ?? "");
      if (!choices.length) setError(T.noProviders);
    } catch (e) {
      if (generation.current === version) setError(e instanceof Error ? e.message : String(e));
    } finally { if (generation.current === version) setLoading(false); }
  };
  const create = async () => {
    if (busy.current || !target || !model || !navigation) return;
    const version = generation.current;
    busy.current = true; setCreating(true); setError(null);
    try {
      const session = await createEmptySession(getPaseoClient(target.serverId), target, model, request.current);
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
        {loading ? <Text style={{ color: theme.colors.foregroundMuted }}>{T.loadingAgents}</Text> : null}
        {target ? <Text style={{ color: theme.colors.foregroundMuted }} numberOfLines={3}>{target.cwd}</Text> : null}
        {providers.length ? <SettingsSelect label={T.agent} value={provider} options={providers} onValueChange={value => { request.current = `sesiones-${Date.now()}-${Math.random().toString(36).slice(2)}`; setProvider(value); setModel(providers.find(p => p.value === value)?.defaultModel ?? ""); }} disabled={creating} /> : null}
        {selected ? <SettingsSelect label={T.model} value={model} options={selected.models} onValueChange={value => { request.current = `sesiones-${Date.now()}-${Math.random().toString(36).slice(2)}`; setModel(value); }} disabled={creating} /> : null}
        <Text style={{ color: theme.colors.foregroundMuted }}>{T.emptySessionHint}</Text>
        {error ? <Text accessibilityRole="alert" style={{ color: theme.colors.statusDanger }}>{error}</Text> : null}
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 12 }}>
          <Pressable accessibilityRole="button" disabled={creating} onPress={() => { generation.current++; setOpen(false); }} style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: "center" }}>
            <Text style={{ color: theme.colors.foregroundMuted }}>{T.cancel}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={loading || creating || !target || !model} onPress={() => void create()} style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: "center", opacity: loading || creating || !target || !model ? 0.4 : 1 }}>
            <Text style={{ color: theme.colors.accent }}>{creating ? T.creating : T.create}</Text>
          </Pressable>
        </View>
      </Modal.Content>
    </Modal>
  </>;
}
