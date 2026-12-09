/* Versão de teste (tablet): troca o servidor pelo mesmo código Python rodando dentro do navegador (Pyodide).
   Os dados ficam guardados só neste aparelho. Carregado antes de base.js. */
(() => {
  const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/';
  const fetchReal = window.fetch.bind(window);
  let py = null, pedir = null;
  let cookie = sessionStorage.getItem('gelae_cookie') || '';

  const faixa = document.createElement('div');
  faixa.id = 'cargaTeste';
  faixa.style.cssText = 'position:fixed;inset:0;z-index:999;display:flex;flex-direction:column;gap:14px;align-items:center;justify-content:center;background:#07303f;color:#fff;font:600 18px "Segoe UI",system-ui,sans-serif;text-align:center;padding:24px';
  faixa.innerHTML = '<img src="icone.svg" width="84" height="84" alt=""><div id="cargaTxt">Abrindo o Gelaê...</div><div style="font-weight:400;font-size:14px;opacity:.8">Na primeira vez demora um pouco e precisa de internet.</div>';
  const dizer = t => { const e = document.getElementById('cargaTxt'); if (e) e.textContent = t; };
  document.addEventListener('DOMContentLoaded', () => document.body.append(faixa));

  const carregarScript = src => new Promise((ok, erro) => {
    const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => erro(new Error('Sem internet para abrir o Gelaê pela primeira vez.'));
    document.head.append(s);
  });
  const gravar = () => new Promise(ok => py.FS.syncfs(false, () => ok()));

  const pronto = (async () => {
    await carregarScript(PYODIDE + 'pyodide.js');
    dizer('Preparando o sistema...');
    py = await loadPyodide({ indexURL: PYODIDE });
    await py.loadPackage(['sqlite3', 'hashlib']);
    py.FS.mkdirTree('/dados');
    py.FS.mount(py.FS.filesystems.IDBFS, {}, '/dados');
    await new Promise(ok => py.FS.syncfs(true, () => ok()));
    dizer('Abrindo os dados...');
    const zip = await (await fetchReal('gelae.zip', { cache: 'no-cache' })).arrayBuffer();
    py.unpackArchive(zip, 'zip', { extractDir: '/programa' });
    py.runPython('import sys; sys.path.insert(0, "/programa")');
    pedir = py.pyimport('ponte').pedir;
    await gravar();
    faixa.remove();
  })();
  pronto.catch(e => dizer(e.message || String(e)));

  async function chamar(metodo, caminho, corpo, tipo) {
    await pronto;
    const r = pedir(metodo, caminho, corpo || new Uint8Array(0), cookie, tipo || '');
    const [status, cabs, dados] = r.toJs({ dict_converter: Object.fromEntries });
    r.destroy();
    if ('set-cookie' in cabs) {
      const par = cabs['set-cookie'].split(';')[0];
      cookie = par.endsWith('=') ? '' : par;
      sessionStorage.setItem('gelae_cookie', cookie);
    }
    if (metodo !== 'GET') await gravar();
    return { status, cabs, dados };
  }

  window.fetch = async (url, op = {}) => {
    const u = typeof url === 'string' ? url : String((url && url.url) || url);
    if (!u.startsWith('/api/') && !u.startsWith('/imprimir/') && u !== '/backup') return fetchReal(url, op);
    const metodo = (op.method || 'GET').toUpperCase();
    if (u === '/api/sair' && metodo === 'POST') {
      await chamar('POST', '/api/sair-sessao');
      setTimeout(() => location.reload(), 300);
      return new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    let corpo = null;
    if (op.body instanceof Blob) corpo = new Uint8Array(await op.body.arrayBuffer());
    else if (typeof op.body === 'string') corpo = new TextEncoder().encode(op.body);
    const tipo = op.headers && (op.headers['Content-Type'] || op.headers['content-type']);
    const r = await chamar(metodo, u, corpo, tipo);
    return new Response(r.dados, { status: r.status, headers: { 'Content-Type': r.cabs['content-type'] || 'application/json' } });
  };

  // Cupom: no programa instalado sai direto na térmica; aqui abre a prévia de impressão do aparelho.
  window.addEventListener('load', () => {
    window.imprimir = async url => {
      const r = await chamar('GET', url);
      document.getElementById('impressao').srcdoc = new TextDecoder().decode(r.dados);
    };
  });
  // "Baixar uma cópia" dos dados
  document.addEventListener('click', async e => {
    const a = e.target.closest && e.target.closest('a[href="/backup"]');
    if (!a) return;
    e.preventDefault();
    const r = await chamar('GET', '/backup');
    if (r.status !== 200) return alert(new TextDecoder().decode(r.dados));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([r.dados]));
    link.download = (/filename="([^"]+)"/.exec(r.cabs['content-disposition'] || '') || [])[1] || 'gelae-copia.db';
    link.click();
  }, true);

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
