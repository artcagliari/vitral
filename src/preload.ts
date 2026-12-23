import { contextBridge, ipcRenderer, webUtils } from 'electron';

const on = (ch: string) => (cb: (data: any) => void) => {
  const fn = (_e: unknown, d: any) => cb(d);
  ipcRenderer.on(ch, fn);
  return () => { ipcRenderer.removeListener(ch, fn); };
};
const inv = (ch: string) => (...a: any[]) => ipcRenderer.invoke(ch, ...a);

const api = {
  info: inv('app:info'),
  pickFolder: inv('project:pick'),
  openProject: inv('project:open'),
  createProject: inv('project:create'),
  jarvisProjects: inv('project:jarvis'),
  list: inv('fs:list'),
  read: inv('fs:read'),
  write: inv('fs:write'),
  mkdir: inv('fs:mkdir'),
  trash: inv('fs:trash'),
  rename: inv('fs:rename'),
  reveal: inv('fs:reveal'),
  onFs: on('fs:changed'),
  vaultList: inv('vault:list'),
  vaultRead: inv('vault:read'),
  vaultReveal: inv('vault:reveal'),
  promptsReveal: inv('prompts:reveal'),
  promptsGenerate: inv('prompts:generate'),
  promptsCancel: inv('prompts:cancel'),
  onPromptStep: on('prompts:step'),
  voiceCheck: inv('voice:check'),
  voiceStt: inv('voice:stt'),
  voiceTts: inv('voice:tts'),
  voiceSay: inv('voice:say'),
  voiceHush: inv('voice:hush'),
  saveAttachment: inv('attach:save'),
  pickAttachments: inv('attach:pick'),
  pathOf: (f: File) => webUtils.getPathForFile(f),
  claudeSend: inv('claude:send'),
  claudeSteer: inv('claude:steer'),
  claudeUnqueue: inv('claude:unqueue'),
  claudeStop: inv('claude:stop'),
  claudeReset: inv('claude:reset'),
  claudeApprove: inv('claude:approve'),
  claudeUndo: inv('claude:undo'),
  claudeInline: inv('claude:inline'),
  onClaude: on('claude:event'),
  termCreate: inv('term:create'),
  termWrite: (id: number, d: string) => ipcRenderer.send('term:write', id, d),
  termResize: (id: number, c: number, r: number) => ipcRenderer.send('term:resize', id, c, r),
  termKill: inv('term:kill'),
  onTermData: on('term:data'),
  onTermExit: on('term:exit'),
  skills: inv('skills:list'),
  onSkills: on('skills'),
  search: inv('search:text'),
  replace: inv('search:replace'),
  gitStatus: inv('git:status'),
  gitHead: inv('git:head'),
  gitInit: inv('git:init'),
  gitCommit: inv('git:commit'),
  gitMessage: inv('git:message'),
  gitSync: inv('git:sync'),
  ghStatus: inv('gh:status'),
  ghCreate: inv('gh:create'),
  setAutosaveMenu: inv('menu:autosave'),
  onMenu: on('menu'),
  openExternal: inv('open:external'),
};

contextBridge.exposeInMainWorld('api', api);
export type Api = typeof api;
