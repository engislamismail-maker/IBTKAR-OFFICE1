// موقع ويب جوه البرنامج (واتساب ويب، Meta Business Suite) بجلسة دايمة.
// الصفحة عايشة في WebContentsView: لما الشاشة المقسومة مقفولة بتفضل شغالة في شباك مستخبي،
// ولما إسلام يفتحها بتتنقل لشباك البرنامج نفسه (ثلثين الشاشة). نفس الجلسة ونفس تسجيل الدخول.
const { BrowserWindow, WebContentsView, shell } = require('electron');

class EmbedView {
  // allowPopup(url) => true لو الصفحة محتاجة تفتح شباك صغير جوه نفس الجلسة (تسجيل دخول مثلًا)
  constructor({ url, partition, ua, title, icon, allowPopup }) {
    this.url = url;
    this.partition = partition;
    this.ua = ua;
    this.title = title;
    this.icon = icon;
    this.allowPopup = allowPopup || (() => false);
    this.view = null;
    this.host = null;   // شباك مستخبي بيشيل الصفحة وهي مش ظاهرة
    this.parent = null; // الشباك اللي الصفحة متركبة فيه دلوقتي
    this.bounds = { x: 0, y: 0, width: 1100, height: 800 };
    this.quitting = false;
  }

  get alive() { return !!(this.view && !this.view.webContents.isDestroyed()); }
  get webContents() { return this.ensure().webContents; }
  get embedded() { return !!(this.parent && this.parent !== this.host); }

  ensure() {
    if (this.alive) return this.view;
    this.view = new WebContentsView({ webPreferences: { partition: this.partition, contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    const wc = this.view.webContents;
    if (this.ua) wc.setUserAgent(this.ua);
    wc.setWindowOpenHandler(({ url }) => {
      if (this.allowPopup(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: this.icon, webPreferences: { partition: this.partition } } };
      shell.openExternal(url);
      return { action: 'deny' };
    });
    this.host = new BrowserWindow({ width: 1100, height: 800, show: false, title: this.title, icon: this.icon, autoHideMenuBar: true });
    this.host.on('close', (e) => { if (!this.quitting) { e.preventDefault(); this.host.hide(); } });
    this.host.on('resize', () => { if (this.parent === this.host) this._fitHost(); });
    this._mount(this.host);
    this._fitHost();
    wc.loadURL(this.url, this.ua ? { userAgent: this.ua } : undefined);
    return this.view;
  }

  _fitHost() { const [w, h] = this.host.getContentSize(); this.view.setBounds({ x: 0, y: 0, width: w, height: h }); }

  _mount(win) {
    if (this.parent === win) return;
    if (this.parent && !this.parent.isDestroyed()) { try { this.parent.contentView.removeChildView(this.view); } catch { /* ignore */ } }
    win.contentView.addChildView(this.view);
    this.parent = win;
  }

  // يتركب جوه شباك البرنامج في المستطيل ده (بالبكسل جوه الصفحة)
  attach(win, bounds) {
    this.ensure();
    if (this.host.isVisible()) this.host.hide();
    this._mount(win);
    if (bounds) this.setBounds(bounds);
    this.view.setVisible(true);
  }

  setBounds(b) {
    if (!this.alive) return;
    const r = { x: Math.round(b.x), y: Math.round(b.y), width: Math.max(1, Math.round(b.width)), height: Math.max(1, Math.round(b.height)) };
    this.bounds = r;
    if (this.embedded) this.view.setBounds(r);
  }

  // تغطية مؤقتة (لما شباك حوار يفتح فوقه)
  setVisible(v) { if (this.alive && this.embedded) this.view.setVisible(!!v); }

  // يرجع للشباك المستخبي ويفضل شغال في الخلفية
  detach() {
    if (!this.alive || !this.embedded) return;
    this._mount(this.host);
    this._fitHost();
    this.view.setVisible(true);
  }

  // شباك لوحده (الطريقة القديمة)
  popout() { this.ensure(); this.detach(); this.host.show(); this.host.focus(); }

  reload() { if (this.alive) this.view.webContents.reload(); }
  loadURL(url, opts) { return this.ensure().webContents.loadURL(url, opts); }

  quit() {
    this.quitting = true;
    try { if (this.host && !this.host.isDestroyed()) this.host.destroy(); } catch { /* ignore */ }
    try { if (this.alive) this.view.webContents.close(); } catch { /* ignore */ }
  }
}

module.exports = { EmbedView };
