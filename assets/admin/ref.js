// AI Ref box for the admin queue (cards, batch rows, preview modal). Admins always see the verdict, hidden or not,
// and can re-run it or hide a bad call from the public feed. POST /api/admin/ref {id, action}.
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const WHO = { grok: '🤖 Grok', human: '🧑 Human', draw: '🤝 Draw' };
  window.refChip = ref => ref ? `<span class="${ref.shown ? 'sc' : 'mid'}" title="AI Ref${ref.shown ? '' : ' (hidden)'}">⚖️ ${esc(WHO[ref.verdict] || ref.verdict)}${ref.shown ? '' : ' · hidden'}</span>` : '';
  window.refBox = (ref, id) => {
    const btn = (a, l) => `<button type="button" class="sm" data-ref="${a}" data-rid="${esc(id)}">${l}</button>`;
    if (!ref) return `<div class="refbox" data-refbox="${esc(id)}"><b>⚖️ AI Ref</b> <small>not judged yet</small> ${btn('run', 'Run AI Ref')}</div>`;
    const f = (ref.fallacies || []).map(x => `<li>${esc(x.side === 'grok' ? 'Grok' : 'Human')}: <b>${esc(x.name)}</b> “${esc(x.quote)}”</li>`).join('');
    return `<div class="refbox${ref.shown ? '' : ' off'}" data-refbox="${esc(id)}"><div><b>⚖️ AI Ref: ${esc(WHO[ref.verdict] || ref.verdict)}</b> <small>${esc(ref.confidence)} confidence · Grok ${esc(ref.score_grok ?? '?')}/10 · Human ${esc(ref.score_human ?? '?')}/10${ref.shown ? '' : ' · HIDDEN from readers'}</small></div>
      <p>${esc(ref.summary)}</p>${ref.grok_best ? `<p><small>Grok's best: ${esc(ref.grok_best)}</small></p>` : ''}${ref.human_best ? `<p><small>Human's best: ${esc(ref.human_best)}</small></p>` : ''}${f ? `<ul>${f}</ul>` : ''}
      <div class="refacts">${ref.shown ? btn('hide', 'Hide this call') : btn('show', 'Show again')}${btn('run', 'Re-run')}<small>${esc(ref.model.split('/').pop())}</small></div></div>`;
  };
  const css = document.createElement('style');
  css.textContent = '.refbox{border:1px solid #3f3f46;border-radius:.8rem;padding:.55rem .7rem;margin:.5rem 0;font-size:.85rem;background:#111114}.refbox.off{opacity:.65;border-style:dashed}.refbox p{margin:.3rem 0}.refbox ul{margin:.3rem 0;padding-left:1.1rem}.refbox small{color:#a1a1aa}.refacts{display:flex;gap:.4rem;align-items:center;flex-wrap:wrap;margin-top:.35rem}';
  document.head.appendChild(css);
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-ref]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const id = Number(b.dataset.rid), action = b.dataset.ref;
    b.disabled = true; if (action === 'run') b.textContent = 'Judging…';
    const r = await fetch('/api/admin/ref', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, action }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { b.disabled = false; b.textContent = action === 'run' ? 'Run AI Ref' : b.textContent; return (window.toast || alert)('AI Ref: ' + (d.error || r.status)); }
    for (const box of document.querySelectorAll(`[data-refbox="${id}"]`)) box.outerHTML = window.refBox(d.ref, id);
    for (const list of [window.QUEUE_D?.posts, window.QUEUE_B?.posts]) { const p = list?.find(x => Number(x.id) === id); if (p) p.ref = d.ref; }
    (window.toast || (() => {}))(action === 'run' ? 'AI Ref updated' : action === 'hide' ? 'Hidden from readers' : 'Shown to voters again');
  }, true);
})();
