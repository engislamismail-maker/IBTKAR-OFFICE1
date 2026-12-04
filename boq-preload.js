// واجهة حاسبة الكميات: بتقرا وتحفظ الحسبة المفتوحة في البرنامج
const { contextBridge, ipcRenderer } = require('electron');

const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=');
const fixedId = arg('boq-id');
let timer = null;
let pending = null;

contextBridge.exposeInMainWorld('boq', {
  headless: !!fixedId,
  load: () => ipcRenderer.sendSync('boq:load', fixedId || ''),
  save: (data) => {
    pending = JSON.parse(JSON.stringify(data));
    if (fixedId) { ipcRenderer.send('boq:save', { id: fixedId, data: pending }); return; }
    clearTimeout(timer);
    timer = setTimeout(() => { ipcRenderer.send('boq:save', { id: '', data: pending }); pending = null; }, 400);
  },
  flush: () => { if (pending) { clearTimeout(timer); ipcRenderer.send('boq:save', { id: fixedId || '', data: pending }); pending = null; } },
  list: () => ipcRenderer.invoke('boq:list'),
  open: (id) => ipcRenderer.invoke('boq:open', id),
  newProject: (name) => ipcRenderer.invoke('boq:newProject', name),
  newCalc: (projectId, name, copyFrom) => ipcRenderer.invoke('boq:newCalc', { projectId, name, copyFrom }),
  rename: (kind, id, name) => ipcRenderer.invoke('boq:rename', { kind, id, name }),
  remove: (kind, id) => ipcRenderer.invoke('boq:remove', { kind, id }),
  print: () => ipcRenderer.invoke('boq:print'),
  quote: () => ipcRenderer.invoke('boq:quote'),
});
window.addEventListener('beforeunload', () => { if (pending) ipcRenderer.send('boq:save', { id: fixedId || '', data: pending }); });
