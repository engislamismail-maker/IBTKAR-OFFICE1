/* global office, S, $, esc, byId, busy, toast, reload, openChar, openCalendar, openWorkspace, egp, calOpenTask */
// ===== لوحة الشغل: ثابتة على اليمين (محتاج موافقتك / شغال دلوقتي / مستني مراجعتك) =====
// كل الموافقات في مكان واحد: رسايل الواتساب، بوستات وستوريز ميتا، اقتراحات الكالندر، والتاسكات المتكررة.

const dkTime = (t) => new Date(t).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
const dkAgo = (t) => new Date(t).toLocaleString('ar-EG', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const dkWho = (id) => byId(id)?.name || id;
const dkDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const SOCIAL_KIND = { post: '🖼️ بوست', story: '⏱️ ستوري', reel: '🎬 ريلز' };
let dockDoneOpen = false;

function renderBoard() {
  const el = $('#board');
  if (!el || !S) return;
  const keepScroll = el.scrollTop;
  const tasks = S.tasks || [];
  const now = Date.now();
  const isTpl = (t) => !!t.recurrence?.type;
  const review = tasks.filter((t) => !isTpl(t) && (t.status === 'review' || t.status === 'error')).sort((a, b) => b.updatedAt - a.updatedAt);
  const outbox = (S.outbox || []).filter((o) => ['pending', 'sending', 'error'].includes(o.status)).sort((a, b) => (a.sendAt || a.at) - (b.sendAt || b.at));
  const sched = (S.outbox || []).filter((o) => o.status === 'scheduled').sort((a, b) => a.sendAt - b.sendAt);
  const proposed = (S.events || []).filter((e) => e.status === 'proposed' && e.at > now - 864e5);
  const propTasks = tasks.filter((t) => isTpl(t) && t.status === 'proposed');
  const collects = (S.collects || []).filter((c) => c.status === 'ask');
  const socialNeed = (S.social || []).filter((x) => x.status === 'pending');
  const socialReady = (S.social || []).filter((x) => x.status === 'approved');
  const todayEv = (S.events || []).filter((e) => e.status === 'ok' && dkDay(e.at) === dkDay(now));
  const todayDue = tasks.filter((t) => !isTpl(t) && t.dueAt && dkDay(t.dueAt) === dkDay(now) && t.status !== 'approved');
  const todayRec = tasks.filter((t) => isTpl(t) && t.status === 'scheduled' && !t.paused && t.nextAt && dkDay(t.nextAt) === dkDay(now));
  const running = tasks.filter((t) => t.status === 'running' || (t.status === 'queued' && t.bg));
  const busyOnly = [...busy.entries()].filter(([id]) => !running.some((t) => t.charId === id));
  const late = tasks.filter((t) => !isTpl(t) && t.dueAt && t.dueAt < now && !['approved', 'review'].includes(t.status));
  const dayAgo = now - 3 * 864e5;
  const done = [
    ...tasks.filter((t) => t.status === 'approved' && t.updatedAt > dayAgo).map((t) => ({ at: t.updatedAt, html: `<b>${esc(dkWho(t.charId))}</b>: ${esc(t.title)}`, task: t.id })),
    ...(S.social || []).filter((x) => x.status === 'published' && (x.publishedAt || 0) > dayAgo).map((x) => ({ at: x.publishedAt, html: `📸 اتنشر ${SOCIAL_KIND[x.kind] || ''}` })),
    ...(S.approvals || []).filter((a) => a.at > dayAgo).map((a) => ({ at: a.at, html: `${a.kind === 'post' ? '📣 بوست' : '✅'} <b>${esc(dkWho(a.charId))}</b>: ${esc(String(a.text).replace(/[*#>`_]/g, '').split('\n').find((x) => x.trim()) || '').slice(0, 70)}` })),
  ].sort((a, b) => b.at - a.at).slice(0, 15);
  const needN = outbox.length + proposed.length + propTasks.length + collects.length + socialNeed.length;
  const todayN = todayEv.length + todayDue.length + todayRec.length;
  const thumb = (x) => { const m = x.media?.[0]; if (!m) return ''; return m.video ? '<span class="dk-thumb vid">🎬</span>' : `<img class="dk-thumb" src="${esc(m.url)}" alt="" />`; };

  el.innerHTML = `
    <div class="bh"><b>🧭 لوحة الشغل</b><small>${new Date().toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'short' })}</small></div>
    ${todayN ? `<section class="bs today"><h4>📅 النهارده <span>${todayN}</span></h4>
      ${todayEv.map((e) => `<div class="bi" data-cal="1"><div>${dkTime(e.at)} · ${esc(e.title)}</div></div>`).join('')}
      ${todayRec.map((t) => `<div class="bi" data-ctask="${t.id}"><div>🔁 ${dkTime(t.nextAt)} · <b>${esc(dkWho(t.charId))}</b>: ${esc(t.title)}</div></div>`).join('')}
      ${todayDue.map((t) => `<div class="bi" data-ctask="${t.id}"><div>⏰ تسليم ${dkTime(t.dueAt)} · <b>${esc(dkWho(t.charId))}</b>: ${esc(t.title)}</div></div>`).join('')}
    </section>` : ''}
    <section class="bs need"><h4>🔔 محتاج موافقتك <span>${needN}</span></h4>
      ${socialNeed.map((x) => `<div class="bi so" data-so="${x.id}">${thumb(x)}<div>📸 <b>كيرو</b> جهّز ${SOCIAL_KIND[x.kind] || 'بوست'}${x.media?.length > 1 ? ` (${x.media.length} ملف)` : ''}</div>
        <small>${esc((x.caption || '⏳ بيكتب الكابشن...').slice(0, 110))}</small>
        <div class="ba"><button data-s="ok">✅ موافق</button><button data-s="open">افتح في ميتا</button><button data-s="no">إلغاء</button></div></div>`).join('')}
      ${outbox.map((o) => `<div class="bi wa" data-wa="${o.id}"><div>📱 <b>${esc(dkWho(o.charId))}</b> جهّز رسالة لـ <b>${esc(o.chat || o.phone)}</b></div>
        ${o.why ? `<small>${esc(o.why)}</small>` : ''}${o.sendAt && o.sendAt > now ? `<small>⏰ هتتبعت ${dkAgo(o.sendAt)} بعد موافقتك</small>` : ''}${o.files?.length ? `<small>📷 معاها ${o.files.length} صورة</small>` : ''}<textarea rows="3">${esc(o.text)}</textarea>
        ${o.status === 'error' ? `<small class="err">⚠️ ${esc(o.error || '')}</small>` : ''}
        <div class="ba">${o.status === 'sending' ? '<small>بيتبعت...</small>' : `<button data-w="send">${o.sendAt && o.sendAt > now ? '✅ موافق' : '📤 ابعت'}</button><button data-w="reject">إلغاء</button>`}</div></div>`).join('')}
      ${propTasks.map((t) => `<div class="bi" data-ptask="${t.id}"><div>🔁 <b>${esc(dkWho(t.by))}</b> اقترح تاسك متكرر لـ ${esc(dkWho(t.charId))}: ${esc(t.title)}</div><small>${esc(t.recLabel || '')}${t.notifyTelegram ? ' · 📲 تليجرام' : ''}</small><div class="ba"><button data-pt="ok">✅ موافق</button><button data-pt="edit">تعديل</button><button data-pt="no">رفض</button></div></div>`).join('')}
      ${proposed.map((e) => `<div class="bi" data-pev="${e.id}"><div>📅 <b>${esc(dkWho(e.by))}</b> اقترح: ${esc(e.title)}</div><small>${new Date(e.at).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</small><div class="ba"><button data-pe="ok">✅ موافق</button><button data-pe="no">رفض</button></div></div>`).join('')}
      ${collects.map((c) => `<div class="bi col" data-col="${c.id}"><div>💰 <b>محمود</b>: ${esc(c.client || c.name)} عليه <b>${egp(c.amount)}</b>. أبعتله تذكير على الواتساب؟</div>
        <small>${esc(c.reason)}${c.name && c.client ? ` · ${esc(c.name)}` : ''}</small>
        <input class="col-to" value="${esc(c.phone || c.client || '')}" placeholder="اسم الشات في الواتساب أو الرقم" />
        <div class="ba"><button data-c="yes">✍️ أيوه جهّز الرسالة</button><button data-c="no">لأ</button></div></div>`).join('')}
      ${needN ? '' : '<div class="be">مفيش حاجة مستنياك 👌</div>'}
    </section>
    <section class="bs run"><h4>⏳ شغال دلوقتي <span>${running.length + busyOnly.length + sched.length + socialReady.length}</span></h4>
      ${running.map((t) => `<div class="bi" data-task="${t.id}"><div><b>${esc(dkWho(t.charId))}</b>: ${esc(t.title)}</div><small>${t.status === 'queued' ? '🕒 مستني دوره من' : 'بدأ'} ${dkAgo(t.createdAt)}${t.dueAt ? ` · التسليم ${dkAgo(t.dueAt)}` : ''}</small></div>`).join('')}
      ${busyOnly.map(([id, label]) => `<div class="bi" data-char="${id}"><div><b>${esc(dkWho(id))}</b>: ${esc(label)}</div></div>`).join('')}
      ${socialReady.map((x) => `<div class="bi so ready" data-so="${x.id}">${thumb(x)}<div>📸 ${SOCIAL_KIND[x.kind] || 'بوست'} جاهز تنشره</div><small>${esc((x.caption || '').slice(0, 70))}</small><div class="ba"><button data-s="open">افتح ميتا</button><button data-s="pub">✅ اتنشر</button></div></div>`).join('')}
      ${sched.map((o) => `<div class="bi" data-wsch="${o.id}"><div>🕒 📱 ${esc(dkWho(o.charId))} ← <b>${esc(o.chat || o.phone)}</b> · ${dkAgo(o.sendAt)}</div><small>${esc(o.text.slice(0, 80))}</small><div class="ba"><button data-ws="now">ابعت دلوقتي</button><button data-ws="cancel">إلغاء</button></div></div>`).join('')}
      ${running.length + busyOnly.length + sched.length + socialReady.length ? '' : '<div class="be">محدش شغال على حاجة دلوقتي.</div>'}
    </section>
    <section class="bs rev"><h4>👀 مستني مراجعتك <span>${review.length + late.length}</span></h4>
      ${review.map((t) => `<div class="bi" data-task="${t.id}"><div><b>${esc(dkWho(t.charId))}</b>: ${esc(t.title)}</div>
        <small>${t.status === 'error' ? '⚠️ اتعطل' : 'خلّص ومستني رأيك'} · ${dkAgo(t.updatedAt)}</small>
        <div class="ba">${t.status === 'review' ? '<button data-b="approve">✅ موافق</button><button data-b="open">شوف</button>' : '<button data-b="retry">إعادة</button>'}</div></div>`).join('')}
      ${late.map((t) => `<div class="bi late" data-ctask="${t.id}"><div>⚠️ <b>${esc(dkWho(t.charId))}</b>: ${esc(t.title)}</div><small>ميعاد التسليم عدّى (${dkAgo(t.dueAt)})</small></div>`).join('')}
      ${review.length + late.length ? '' : '<div class="be">مفيش حاجة مستنية رأيك.</div>'}
    </section>
    <details class="bs done" ${dockDoneOpen ? 'open' : ''}><summary><h4>✅ خلص (آخر ٣ أيام) <span>${done.length}</span></h4></summary>
      ${done.map((d) => `<div class="bi"${d.task ? ` data-task="${d.task}"` : ''}><div>${d.html}</div><small>${dkAgo(d.at)}</small></div>`).join('') || '<div class="be">لسه.</div>'}
    </details>
    <div class="bhint">في أي شات: <b>#تاسك</b> تنزّل تاسك، <b>#ابروف</b> موافقة، <b>#بوست</b> بوست اتوافق عليه.</div>`;
  el.scrollTop = keepScroll;
  el.querySelector('details.done')?.addEventListener('toggle', (e) => { dockDoneOpen = e.target.open; });

  el.querySelectorAll('.bi[data-task]').forEach((bi) => {
    const id = bi.dataset.task;
    bi.querySelectorAll('[data-b]').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (b.dataset.b === 'approve') { await office.approveTask(id); await reload(); toast('✅ اتوافق'); }
      if (b.dataset.b === 'retry') { await office.retryTask(id); await reload(); }
      if (b.dataset.b === 'open') calOpenTask(id);
    }));
    bi.addEventListener('click', () => calOpenTask(id));
  });
  el.querySelectorAll('.bi[data-ctask]').forEach((bi) => bi.addEventListener('click', () => calOpenTask(bi.dataset.ctask)));
  el.querySelectorAll('.bi[data-ptask]').forEach((bi) => bi.querySelectorAll('[data-pt]').forEach((b) => b.addEventListener('click', async (e) => {
    e.stopPropagation();
    const id = bi.dataset.ptask;
    if (b.dataset.pt === 'edit') { calOpenTask(id, true); return; }
    await office.scheduleTask({ id, ok: b.dataset.pt === 'ok' }); await reload();
    toast(b.dataset.pt === 'ok' ? '🔁 اتجدول في الكالندر' : 'اترفض');
  })));
  el.querySelectorAll('.bi[data-pev]').forEach((bi) => bi.querySelectorAll('[data-pe]').forEach((b) => b.addEventListener('click', async (e) => {
    e.stopPropagation();
    await office.updateEvent({ id: bi.dataset.pev, status: b.dataset.pe === 'ok' ? 'ok' : 'rejected' }); await reload();
  })));
  el.querySelectorAll('.bi[data-col]').forEach((bi) => bi.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', async () => {
    const r = await office.collectAnswer({ id: bi.dataset.col, yes: b.dataset.c === 'yes', chat: bi.querySelector('.col-to').value });
    if (r.error) { toast(r.error, 5000); return; }
    await reload(); if (b.dataset.c === 'yes') toast('محمود جهّز الرسالة، راجعها ودوس ابعت 📤');
  })));
  el.querySelectorAll('.bi[data-cal]').forEach((bi) => bi.addEventListener('click', () => openCalendar()));
  el.querySelectorAll('.bi[data-wsch]').forEach((bi) => bi.querySelectorAll('[data-ws]').forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.ws === 'cancel') await office.rejectOutbox(bi.dataset.wsch);
    else { toast('بيتبعت...'); const r = await office.outboxNow(bi.dataset.wsch); toast(r.ok ? '✅ اتبعتت' : `ما اتبعتتش: ${r.error}`, 6000); }
    await reload();
  })));
  el.querySelectorAll('.bi[data-wa]').forEach((bi) => {
    const id = bi.dataset.wa;
    bi.querySelectorAll('[data-w]').forEach((b) => b.addEventListener('click', async () => {
      if (b.dataset.w === 'reject') { await office.rejectOutbox(id); await reload(); return; }
      b.disabled = true; b.textContent = 'بيتبعت...';
      const r = await office.sendOutbox({ id, text: bi.querySelector('textarea').value });
      toast(r.scheduled ? `✅ تمام، هتتبعت لوحدها ${dkTime(r.scheduled)}` : r.ok ? '✅ اتبعتت على الواتساب' : `ما اتبعتتش: ${r.error}`, 6000);
      await reload();
    }));
  });
  el.querySelectorAll('.bi[data-so]').forEach((bi) => bi.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', async (e) => {
    e.stopPropagation();
    const id = bi.dataset.so; const a = b.dataset.s;
    if (a === 'open') { openWorkspace('meta', id); return; }
    await office.socialUpdate({ id, patch: { status: a === 'ok' ? 'approved' : a === 'pub' ? 'published' : 'rejected' } });
    toast(a === 'ok' ? '✅ جاهز تنشره من ميتا' : a === 'pub' ? '🎉 اتسجل إنه اتنشر' : 'اتلغى');
    await reload();
  })));
  el.querySelectorAll('.bi[data-char]').forEach((bi) => bi.addEventListener('click', () => openChar(bi.dataset.char)));
}
// متوافق مع الكود القديم: اللوحة بقت ثابتة
function toggleBoard() { renderBoard(); }
