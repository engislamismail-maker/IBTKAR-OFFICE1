// البرامج اللي على الكمبيوتر (أوتوكاد، سكتش اب): نعرف هي مفتوحة ولا لأ، ونفتحها أو نجيبها قدام من جوه المكتب.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const PF = [process.env.ProgramFiles || 'C:\\Program Files', process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'];

// بندوّر على أحدث نسخة متسطبة
function findExe(parent, dirRx, exe) {
  const hits = [];
  for (const base of PF) {
    const root = path.join(base, parent);
    let dirs = [];
    try { dirs = fs.readdirSync(root); } catch { continue; }
    for (const d of dirs) {
      if (!dirRx.test(d)) continue;
      const p = path.join(root, d, exe);
      if (fs.existsSync(p)) hits.push(p);
    }
  }
  return hits.sort().reverse()[0] || null;
}

const APPS = {
  acad: { image: 'acad.exe', proc: 'acad', find: () => findExe('Autodesk', /^AutoCAD/i, 'acad.exe') },
  skp: { image: 'SketchUp.exe', proc: 'SketchUp', find: () => findExe('SketchUp', /^SketchUp 20\d\d$/i, 'SketchUp.exe') },
};

const win = process.platform === 'win32';

// أسرع من الـ COM: بس بيقول البرنامج شغال ولا لأ
function running(id) {
  const a = APPS[id];
  if (!a || !win) return Promise.resolve(false);
  return new Promise((ok) => {
    execFile('tasklist', ['/FI', `IMAGENAME eq ${a.image}`, '/NH', '/FO', 'CSV'], { windowsHide: true, timeout: 8000 }, (err, out) => {
      ok(!err && String(out).toLowerCase().includes(a.image.toLowerCase()));
    });
  });
}

const FOCUS_PS = (proc) => `
$p = Get-Process -Name '${proc}' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $p) { 'none'; exit 0 }
Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int n); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);'
if ([W.U]::IsIconic($p.MainWindowHandle)) { [W.U]::ShowWindowAsync($p.MainWindowHandle, 9) | Out-Null }
(New-Object -ComObject WScript.Shell).AppActivate($p.Id) | Out-Null
[W.U]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
'focused'`;

// لو مفتوح نجيبه قدام، ولو مقفول نفتحه
function open(id) {
  const a = APPS[id];
  if (!a) return Promise.resolve({ ok: false, error: 'برنامج مش معروف' });
  if (!win) return Promise.resolve({ ok: false, error: 'ده بيشتغل على ويندوز بس.' });
  return new Promise((ok) => {
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', FOCUS_PS(a.proc)], { windowsHide: true, timeout: 15000 }, (err, out) => {
      if (!err && /focused/.test(String(out))) { ok({ ok: true, action: 'focused' }); return; }
      const exe = a.find();
      if (!exe) { ok({ ok: false, error: id === 'acad' ? 'مش لاقي الأوتوكاد متسطب في Program Files.' : 'مش لاقي السكتش اب متسطب في Program Files.' }); return; }
      try {
        spawn(exe, [], { detached: true, stdio: 'ignore', cwd: path.dirname(exe) }).unref();
        ok({ ok: true, action: 'launched', exe });
      } catch (e) { ok({ ok: false, error: e.message }); }
    });
  });
}

module.exports = { running, open, APPS };
