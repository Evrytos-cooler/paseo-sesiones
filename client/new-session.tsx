import { Pressable } from "./hover-pressable";
import {
  getPaseoClient,
  useSettings,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import { Modal, TextInput } from "@getpaseo/plugin/client/react-native";
import { SettingsSelect } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Platform, Text, View } from "react-native";
import { workspaceDefaults } from "../shared/workspace-defaults";
import {
  createEmptySession,
  createEmptyWorkspace,
  providerModel,
  type ProviderInfo,
} from "./session-actions";
import { identity, type ProjectInfo, type WorkspaceInfo } from "./hierarchy";
import { T } from "./textos";
export type CreationIntent =
  | { kind: "workspace"; project: ProjectInfo }
  | { kind: "session"; workspace: WorkspaceInfo };
type Props = {
  theme: PluginWorkspacePanelProps["theme"];
  navigation: PluginWorkspacePanelProps["navigation"];
  intent: CreationIntent;
  ownerServerId: string;
  onClose(): void;
  onCreated(): void;
};
export function CreationDialog({
  theme,
  navigation,
  intent,
  ownerServerId,
  onClose,
  onCreated,
}: Props) {
  const defaults = useSettings(workspaceDefaults);
  const [name, setName] = useState("");
  const nameRef = useRef("");
  const nativeInput = Platform.OS === "ios" || Platform.OS === "android";
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [provider, setProvider] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const busy = useRef(false),
    alive = useRef(true);
  const key = useRef(
    `sesiones-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  const requestWorkspace = useRef<string | null>(null);
  const isWorkspace = intent.kind === "workspace";
  const target = isWorkspace ? intent.project : intent.workspace;
  const serverId = target.serverId;
  useEffect(() => {
    alive.current = true;
    void getPaseoClient(serverId)
      .providers.waitForReady()
      .then(({ entries }) => {
        if (!alive.current) return;
        const available = entries.filter((p) => {
          try {
            providerModel([p], p.provider);
            return true;
          } catch {
            return false;
          }
        });
        setProviders(available);
        if (!available.length) setError("No available providers on this host.");
      })
      .catch((e) => {
        if (alive.current) setError(String(e));
      })
      .finally(() => {
        if (alive.current) setLoading(false);
      });
    return () => {
      alive.current = false;
    };
  }, [serverId]);
  useEffect(() => {
    if (provider || !providers.length || defaults.status !== "ready") return;
    const preferred =
      intent.kind === "session"
        ? defaults.values.providers[identity(serverId, intent.workspace.id)]
        : "codex";
    setProvider(
      (intent.kind === "session"
        ? providers.find((p) => p.provider === "pi-codex")?.provider
        : undefined) ||
      providers.find((p) => p.provider === preferred)?.provider ||
        providers.find((p) => p.provider === "codex")?.provider ||
        providers[0].provider,
    );
  }, [provider, providers, defaults, intent, serverId]);
  const create = async () => {
    // End-edit events can commit a CJK candidate before React renders the new name.
    const requestedName = nameRef.current;
    if (
      busy.current ||
      !requestedName.trim() ||
      !provider ||
      defaults.status !== "ready"
    )
      return;
    busy.current = true;
    setCreating(true);
    setError(null);
    try {
      if (serverId !== ownerServerId)
        throw new Error(
          "Open Sessions on this host to create a workspace or session.",
        );
      const client = getPaseoClient(serverId);
      if (intent.kind === "workspace") {
        if (!requestWorkspace.current) {
          // Revalidate against the live project directory instead of a stale displayed label.
          const { projects } = await client.projects.list();
          const project = projects.find(
            (p) => p.projectId === intent.project.projectId,
          );
          if (!project) throw new Error("Project is no longer available.");
          const workspace = await createEmptyWorkspace(
            client,
            project,
            requestedName,
            key.current,
          );
          requestWorkspace.current = workspace.id;
          if (alive.current) setCreated(workspace.id);
        }
        const workspaceId = requestWorkspace.current;
        const next = {
          ...defaults.values,
          providers: {
            ...defaults.values.providers,
            [identity(serverId, workspaceId)]: provider,
          },
        };
        if (!(await defaults.save(next, defaults.revision)))
          throw new Error(
            "Workspace created. Its provider preference could not be saved. Retry to save it; no extra workspace will be created.",
          );
        onCreated();
        if (alive.current) {
          onClose();
          navigation?.openWorkspace({ workspaceId, serverId });
        }
      } else {
        const current = await client.workspaces
          .ref(intent.workspace.id)
          .refresh();
        if (!current || current.archivingAt)
          throw new Error("Workspace is no longer available.");
        const snapshot = await client.providers.waitForReady();
        const model = providerModel(snapshot.entries, provider);
        const session = await createEmptySession(
          client,
          {
            serverId,
            workspaceId: current.id,
            cwd: current.workspaceDirectory || current.projectRootPath,
          },
          requestedName,
          key.current,
          model,
        );
        onCreated();
        if (alive.current) {
          onClose();
          navigation?.openAgent({ agentId: session.id, serverId });
        }
      }
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      busy.current = false;
      if (alive.current) setCreating(false);
    }
  };
  const canCreate =
    !loading &&
    !creating &&
    defaults.status === "ready" &&
    !defaults.saving &&
    Boolean(name.trim() && provider);
  const changeKey = () => {
    if (!requestWorkspace.current)
      key.current = `sesiones-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  };
  const changeName = (value: string) => {
    if (nameRef.current === value) return;
    nameRef.current = value;
    changeKey();
    setName(value);
  };
  return (
    <Modal
      title={isWorkspace ? "New workspace" : T.newSession}
      open
      onOpenChange={(open) => {
        if (!open && !busy.current) onClose();
      }}
    >
      <Modal.Content>
        <Text style={{ color: theme.colors.foregroundMuted }} numberOfLines={2}>
          {intent.kind === "workspace"
            ? intent.project.projectCustomName ||
              intent.project.projectDisplayName
            : intent.workspace.title || intent.workspace.name}
        </Text>
        <Text style={{ color: theme.colors.foreground }}>
          {isWorkspace ? "Workspace name" : T.sessionName}
        </Text>
        <TextInput
          // Let the native IME own marked text; controlled value echoes can replace candidates.
          {...(nativeInput ? { defaultValue: "" } : { value: name })}
          onChangeText={changeName}
          onEndEditing={nativeInput ? event => changeName(event.nativeEvent.text) : undefined}
          editable={!creating && !created}
          accessibilityLabel={isWorkspace ? "Workspace name" : T.sessionName}
          placeholder={
            isWorkspace ? "Enter a workspace name" : T.sessionNamePlaceholder
          }
          placeholderTextColor={theme.colors.foregroundMuted}
          autoFocus
          autoCorrect={false}
          maxLength={200}
          returnKeyType="done"
          onSubmitEditing={nativeInput
            ? event => changeName(event.nativeEvent.text)
            : () => { if (canCreate) void create(); }}
          style={{
            minHeight: 44,
            borderWidth: 1,
            borderColor: theme.colors.border,
            borderRadius: 8,
            paddingHorizontal: 12,
            color: theme.colors.foreground,
            backgroundColor: theme.colors.surface0,
            fontSize: 14,
          }}
        />
        {loading ? (
          <Text style={{ color: theme.colors.foregroundMuted }}>
            Loading providers…
          </Text>
        ) : (
          <SettingsSelect
            label="Provider"
            value={provider}
            options={providers.map((p) => ({
              value: p.provider,
              label: p.label || p.provider,
            }))}
            onValueChange={(value) => {
              changeKey();
              setProvider(value);
            }}
            disabled={creating || Boolean(created)}
          />
        )}
        <Text style={{ color: theme.colors.foregroundMuted }}>
          {isWorkspace
            ? "Creates an empty workspace in this project."
            : T.emptySessionHint}
        </Text>
        {defaults.status === "error" ||
        defaults.status === "invalid" ||
        defaults.saveError ? (
          <Pressable
            onPress={() => void defaults.reload()}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: theme.colors.statusDanger }}>
              Reload provider preferences
            </Text>
          </Pressable>
        ) : null}
        {error ? (
          <Text
            accessibilityRole="alert"
            style={{ color: theme.colors.statusDanger }}
          >
            {error}
          </Text>
        ) : null}
        <View
          style={{ flexDirection: "row", justifyContent: "flex-end", gap: 12 }}
        >
          <Pressable
            disabled={creating}
            accessibilityRole="button"
            onPress={onClose}
            style={{
              minHeight: 44,
              paddingHorizontal: 12,
              justifyContent: "center",
            }}
          >
            <Text style={{ color: theme.colors.foregroundMuted }}>
              {T.cancel}
            </Text>
          </Pressable>
          <Pressable
            disabled={!canCreate}
            accessibilityRole="button"
            onPress={() => void create()}
            style={{
              minHeight: 44,
              paddingHorizontal: 12,
              justifyContent: "center",
              opacity: canCreate ? 1 : 0.4,
            }}
          >
            <Text style={{ color: theme.colors.foreground }}>
              {creating ? T.creating : created ? "Retry" : T.create}
            </Text>
          </Pressable>
        </View>
      </Modal.Content>
    </Modal>
  );
}
