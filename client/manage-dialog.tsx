import { useState } from "react";
import { getPaseoClient, useRpc, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Modal } from "@getpaseo/plugin/client/react-native";
import { Text, View } from "react-native";
import { NameDialogContent, NameDialogInput } from "./name-dialog";
import { Pressable } from "./hover-pressable";
import { renameSession } from "../shared/session-actions";
export type ManageTarget = {kind: "session" | "workspace"; id:string; serverId:string; name:string; deleting?:boolean};
export function ManageDialog({target, theme, onClose, onDone}: {target:ManageTarget; theme:PluginWorkspacePanelProps["theme"]; onClose():void; onDone():void}) {
 const [name,setName]=useState(target.name), [busy,setBusy]=useState(false), [error,setError]=useState("");
 const rename=useRpc(renameSession);
 const submit=async()=>{if(busy || (!target.deleting && !name.trim())) return; setBusy(true);setError("");try {
 const client=getPaseoClient(target.serverId);
 if(target.kind === "session") {const result=await rename({agentId:target.id,serverId:target.serverId,name:name.trim()});if(!result.ok)throw new Error(result.error);}
 else if(target.deleting){
 const workspace=await client.workspaces.ref(target.id).refresh();
 if(!workspace)throw new Error("Workspace no longer exists.");
 if(workspace.workspaceKind === "worktree")throw new Error("This workspace owns a worktree. Removing it may delete local files, so deletion is blocked to preserve them.");
 const result=await client.workspaces.archive(target.id);if(result.error)throw new Error(result.error);
 } else await client.workspaces.ref(target.id).setTitle(name.trim());
 onDone();onClose();
 }catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}};
 return <Modal title={target.deleting ? "Delete workspace" : "Rename"} open onOpenChange={open=>{if(!open&&!busy)onClose();}}><NameDialogContent>
 {target.deleting ? <Text style={{color:theme.colors.foreground}}>Remove “{target.name}” and its sessions from Paseo? Local project files will be kept.</Text> : <NameDialogInput selectTextOnFocus value={name} onChangeText={setName} editable={!busy} maxLength={200} accessibilityLabel="Name" onSubmitEditing={()=>void submit()} style={{color:theme.colors.foreground,borderColor:theme.colors.border,borderWidth:1,borderRadius:6,padding:10}}/>}
 {error?<Text accessibilityRole="alert" style={{color:theme.colors.statusDanger}}>{error}</Text>:null}
 <View style={{flexDirection:"row",justifyContent:"flex-end",gap:8}}>{["Cancel",target.deleting?"Delete":"Save"].map((label,i)=><Pressable key={label} disabled={busy||Boolean(i&&!target.deleting&&!name.trim())} onPress={()=>i?void submit():onClose()} style={{padding:10}}><Text style={{color:i&&target.deleting?theme.colors.statusDanger:theme.colors.foreground}}>{busy&&i?"Saving…":label}</Text></Pressable>)}</View>
 </NameDialogContent></Modal>;
}
