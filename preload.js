const { contextBridge, ipcRenderer } = require('electron');

const invoke = (ch) => (arg) => ipcRenderer.invoke(ch, arg);

contextBridge.exposeInMainWorld('office', {
  getState: invoke('state:get'),
  pickFiles: invoke('files:pick'),
  getChat: invoke('chat:get'),
  sendChat: invoke('chat:send'),
  voiceChat: invoke('chat:voice'),
  saveCv: invoke('cv:save'),
  resetCv: invoke('cv:reset'),
  clearChat: invoke('chat:clear'),
  createTask: invoke('task:create'),
  approveTask: invoke('task:approve'),
  feedbackTask: invoke('task:feedback'),
  retryTask: invoke('task:retry'),
  deleteTask: invoke('task:delete'),
  addRule: invoke('rules:add'),
  updateRule: invoke('rules:update'),
  deleteRule: invoke('rules:delete'),
  control: invoke('char:control'),
  saveSettings: invoke('settings:save'),
  makeReport: invoke('report:make'),
  testClaude: invoke('claude:test'),
  getGroup: invoke('group:get'),
  sendGroup: invoke('group:send'),
  clearGroup: invoke('group:clear'),
  makeBrief: invoke('brief:make'),
  speak: invoke('tts:speak'),
  installClaude: invoke('claude:install'),
  loginClaude: invoke('claude:login'),
  claudeLoggedIn: invoke('claude:loggedIn'),
  savePos: invoke('pos:save'),
  resetPos: invoke('pos:reset'),
  banter: invoke('chat:banter'),
  listFiles: invoke('library:list'),
  pickLibrary: invoke('library:pick'),
  addFiles: invoke('library:add'),
  deleteFile: invoke('library:delete'),
  openFile: invoke('library:open'),
  transcribe: invoke('voice:transcribe'),
  addActivity: invoke('activity:add'),
  on: (channel, fn) => {
    const allowed = ['tasks:changed', 'char:busy', 'rules:changed', 'report:new', 'voice:progress', 'group:msg', 'group:typing', 'library:changed', 'chat:delta'];
    if (!allowed.includes(channel)) return;
    ipcRenderer.on(channel, (_e, payload) => fn(payload));
  },
});
