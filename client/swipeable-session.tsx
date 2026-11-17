import { Pressable } from "./hover-pressable";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/react-native";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  Modal as NativeModal,
  PanResponder,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { capturesSwipe, swipeOffset, settlesOpen } from "./swipe-controls";
import { T } from "./textos";
import { useContextMenu, useFullName, type MenuPoint } from "./web";

type Props = {
  theme: PluginWorkspacePanelProps["theme"];
  mobile: boolean;
  open: boolean;
  disabled: boolean;
  canDelete: boolean;
  archived: boolean;
  name: string;
  onOpenChange(open: boolean): void;
  onArchive(): void;
  onDelete(): void;
  onRename(): void;
  children: ReactNode;
};
export function SwipeableSession(props: Props) {
  const { theme, mobile, open, disabled, canDelete, archived, name, children } =
    props;
  const width = archived ? 76 : 152;
  const row = useRef<View>(null);
  useFullName(row, !mobile, name);
  const firstAction = useRef<View>(null);
  const viewport = useWindowDimensions();
  const [point, setPoint] = useState<MenuPoint>({ x: 0, y: 0 });
  useContextMenu(row, !mobile && !disabled, (location) => {
    setPoint(location);
    props.onOpenChange(true);
  });
  const offset = useRef(new Animated.Value(0)).current;
  const latest = useRef(props);
  latest.current = props;
  const start = useRef(0);
  const current = useRef(0);
  const moving = useRef(false);
  const animate = (value: number) => {
    current.current = value;
    Animated.timing(offset, {
      toValue: value,
      duration: 160,
      useNativeDriver: true,
    }).start();
  };
  useEffect(() => {
    if (!moving.current) animate(mobile && open ? -width : 0);
  }, [mobile, open, width, offset]);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
          latest.current.mobile &&
          !latest.current.disabled &&
          capturesSwipe(g.dx, g.dy),
        onMoveShouldSetPanResponderCapture: (_, g) =>
          latest.current.mobile &&
          !latest.current.disabled &&
          capturesSwipe(g.dx, g.dy),
        onPanResponderGrant: () => {
          moving.current = true;
          offset.stopAnimation((value) => {
            if (moving.current) {
              start.current = value;
              current.current = value;
            }
          });
          latest.current.onOpenChange(true);
        },
        onPanResponderMove: (_, g) => {
          current.current = swipeOffset(
            start.current,
            g.dx,
            latest.current.archived ? 76 : 152,
          );
          offset.setValue(current.current);
        },
        onPanResponderRelease: (_, g) => {
          moving.current = false;
          const actionWidth = latest.current.archived ? 76 : 152;
          const reveal = settlesOpen(current.current, g.vx, actionWidth);
          latest.current.onOpenChange(reveal);
          animate(reveal ? -actionWidth : 0);
        },
        onPanResponderTerminationRequest: () => true,
        onPanResponderTerminate: () => {
          moving.current = false;
          latest.current.onOpenChange(false);
          animate(0);
        },
      }),
    [offset],
  );
  const action = (kind: "archive" | "delete" | "rename") => {
    const deleting = kind === "delete";
    const blocked = disabled || (deleting && !canDelete);
    const color = deleting ? theme.colors.statusDanger : theme.colors.foreground;
    return (
      <Pressable
        ref={!archived && deleting ? undefined : firstAction}
        accessibilityRole={mobile ? "button" : "menuitem"}
        accessibilityLabel={
          kind === "rename" ? `Rename ${name}` : deleting
            ? canDelete
              ? T.deleteSession(name)
              : T.deleteOnHost
            : T.archiveSession(name)
        }
        accessibilityState={{ disabled: blocked }}
        disabled={blocked}
        onPress={(event) => {
          event.stopPropagation();
          props.onOpenChange(false);
          if (kind === "rename") props.onRename();
          else if (deleting) props.onDelete();
          else props.onArchive();
        }}
        style={({ pressed }) => ({
          width: mobile ? 76 : 190,
          minHeight: mobile ? 48 : 32,
          paddingHorizontal: mobile ? 0 : 14,
          flexDirection: mobile ? "column" : "row",
          alignItems: "center",
          justifyContent: mobile ? "center" : "flex-start",
          gap: 8,
          backgroundColor: theme.colors.surface2,
          opacity: blocked ? 0.4 : pressed ? 0.6 : 1,
        })}
      >
        <Icon name={deleting ? "Trash2" : kind === "rename" ? "Pencil" : "Archive"} size={17} color={color} />
        <Text style={{ color, fontSize: mobile ? 11 : 13 }}>
          {deleting ? T.delete : kind === "rename" ? "Rename" : T.archive}
        </Text>
      </Pressable>
    );
  };
  const actions = (
    <View
      pointerEvents={!mobile || open ? "auto" : "none"}
      accessibilityElementsHidden={mobile && !open}
      importantForAccessibility={
        mobile && !open ? "no-hide-descendants" : "auto"
      }
      style={
        mobile
          ? {
              position: "absolute",
              right: 0,
              top: 0,
              bottom: 0,
              flexDirection: "row",
            }
          : { flexDirection: "row" }
      }
    >
      {!archived ? action("archive") : null}
      {action("delete")}
    </View>
  );
  return (
    <>
      <View
        ref={row}
        style={{
          overflow: "hidden",
          borderRadius: 6,
          backgroundColor: theme.colors.surface0,
        }}
      >
        {mobile ? actions : null}
        <Animated.View
          {...(mobile ? pan.panHandlers : {})}
          style={{
            minWidth: 0,
            backgroundColor: theme.colors.surface0,
            transform: [{ translateX: mobile ? offset : 0 }],
          }}
        >
          {children}
        </Animated.View>
      </View>
      {!mobile ? (
        <NativeModal
          visible={open}
          transparent
          animationType="none"
          onRequestClose={() => props.onOpenChange(false)}
          onShow={() => firstAction.current?.focus()}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={T.dismissMenu}
            onPress={() => props.onOpenChange(false)}
            style={{ flex: 1 }}
          >
            <View
              accessibilityRole="menu"
              accessibilityLabel={T.showActions}
              style={{
                position: "absolute",
                left: Math.max(8, Math.min(point.x, viewport.width - 198)),
                top: Math.max(
                  8,
                  Math.min(point.y, viewport.height - (archived ? 80 : 112)),
                ),
                width: 190,
                backgroundColor: theme.colors.surface2,
                borderRadius: 10,
                paddingVertical: 4,
                borderWidth: 1,
                borderColor: theme.colors.border,
                overflow: "hidden",
              }}
            >
              {action("rename")}
              {!archived ? action("archive") : null}
              {action("delete")}
            </View>
          </Pressable>
        </NativeModal>
      ) : null}
    </>
  );
}
