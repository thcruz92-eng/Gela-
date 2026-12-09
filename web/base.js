'use strict';
/* Gelaê - base da tela: utilidades, servidor, janelas, entrada no sistema e menu. JavaScript puro. */

// ------------------------------------------------------------------ utilidades
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = c => ((c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const reaisTxt = c => ((c || 0) / 100).toFixed(2).replace('.', ',');
const qtdTxt = q => Number(q || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const pctTxt = n => Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
const pct = (a, b) => b ? pctTxt(a / b * 100) : '–';
const sinal = c => c < 0 ? 'negativo' : 'positivo';
/** Valor com sinal escrito (a cor nunca vai sozinha). */
const comSinal = c => `<span class="${sinal(c)}">${c < 0 ? '− ' : '+ '}${brl(Math.abs(c))}</span>`;
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** "1.234,56" / "12,5" / "12.50" / "12" -> centavos. Vazio = 0. Inválido = NaN. */
function lerReais(txt) {
  txt = String(txt ?? '').trim().replace(/[R$\s]/g, '');
  if (!txt) return 0;
  if (txt.includes(',')) txt = txt.replace(/\./g, '').replace(',', '.');
  const n = Number(txt);
  return isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
}
const lerQtd = txt => Number(String(txt ?? '').trim().replace(',', '.'));
const lerPct = txt => String(txt ?? '').trim().replace('%', '').replace(',', '.');

function isoLocal(d) { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); }
const hojeISO = () => isoLocal(new Date());
function diasAtras(n) { const d = new Date(); d.setDate(d.getDate() - n); return isoLocal(d); }
function inicioMes(desloc = 0) { const d = new Date(); return isoLocal(new Date(d.getFullYear(), d.getMonth() + desloc, 1)); }
function fimMes(desloc = 0) { const d = new Date(); return isoLocal(new Date(d.getFullYear(), d.getMonth() + desloc + 1, 0)); }
const dataBR = s => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}${s.length > 10 ? ' ' + s.slice(11, 16) : ''}` : '';
const diaBR = s => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : '';
const horaBR = s => s ? s.slice(11, 16) : '';
function tempoDesde(s) {
  const min = Math.max(0, Math.round((Date.now() - new Date(s.replace(' ', 'T')).getTime()) / 60000));
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  if (h < 48) return `há ${h}h${m ? String(m).padStart(2, '0') : ''}`;
  return `há ${Math.floor(h / 24)} dias`;
}
function diasAte(iso) { return Math.round((new Date(iso + 'T00:00:00') - new Date(hojeISO() + 'T00:00:00')) / 86400000); }
const soDigitos = s => String(s || '').replace(/\D/g, '');

const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
const IC = {
  comandas: svg('<rect x="3" y="4" width="7" height="7" rx="1.5"/><rect x="14" y="4" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  entregas: svg('<path d="M3 7h11v9H3z"/><path d="M14 10h4l3 3v3h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/>'),
  vendas: svg('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'),
  produtos: svg('<path d="M9 3h6v4l2 3v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9l2-3z"/><path d="M7 13h10"/>'),
  estoque: svg('<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>'),
  caixa: svg('<rect x="2" y="6" width="20" height="13" rx="2"/><circle cx="12" cy="12.5" r="2.5"/><path d="M6 10v5M18 10v5"/>'),
  clientes: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.9.7 3.1 2.4 3.5 5.2"/>'),
  contas: svg('<path d="M6 2h9l4 4v16H6z"/><path d="M15 2v4h4M9 11h7M9 15h7"/>'),
  precos: svg('<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>'),
  lucro: svg('<path d="M3 20h18"/><path d="M5 16l5-5 4 3 6-7"/><path d="M15 7h5v5"/>'),
  ajustes: svg('<path d="M4 6h10M18 6h2M4 12h3M11 12h9M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
  mais: svg('<path d="M12 5v14M5 12h14"/>', 'stroke-width="2.5"'),
  menu: svg('<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>'),
  carrinho: svg('<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h7.8a2 2 0 0 0 2-1.5L22 8H6"/>'),
  impressora: svg('<path d="M6 9V2h12v7"/><rect x="2" y="9" width="20" height="9" rx="2"/><path d="M6 14h12v8H6z"/>'),
  lapis: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
  lixo: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/>'),
  x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  busca: svg('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
  ok: svg('<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>'),
  alerta: svg('<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>'),
  fardo: svg('<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>'),
  lua: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
  sol: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/>'),
  pessoa: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4 3.8-6 8-6s7.2 2 8 6"/>'),
  seta: svg('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  voltar: svg('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  zap: svg('<path d="M4 20l1.5-4.5A8 8 0 1 1 9 19z"/><path d="M9 9c0 3 3 6 6 6"/>'),
  troca: svg('<path d="M4 8h14l-3-3M20 16H6l3 3"/>'),
  casco: svg('<path d="M10 2h4v4l2 3v11a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V9l2-3z"/>'),
  cadeado: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  historico: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>'),
};

let FORMAS = { dinheiro: 'Dinheiro', pix: 'Pix', debito: 'Débito', credito: 'Crédito', fiado: 'Fiado', canal: 'Aplicativo' };
const FORMAS_CAIXA = ['dinheiro', 'pix', 'debito', 'credito'];
const STATUS_ENTREGA = { pendente: 'Separar', saiu: 'Saiu para entrega', entregue: 'Entregue' };
const SELO_STATUS = { aberta: 'aberta', fechada: 'fechada', cancelada: 'cancelada' };
const estado = { usuario: null, caixa: null, config: {}, painel: null, versao: '', loja: '' };
const ehDono = () => estado.usuario?.perfil === 'dono';

// ------------------------------------------------------------------ servidor
async function api(metodo, url, corpo) {
  const op = { method: metodo, headers: { 'X-Gelae': '1' } };
  if (corpo instanceof Blob) op.body = corpo;
  else if (corpo !== undefined) { op.headers['Content-Type'] = 'application/json'; op.body = JSON.stringify(corpo); }
  let r;
  try { r = await fetch(url, op); } catch (e) { throw new Error('Sem conexão com o sistema. Feche e abra o Gelaê de novo.'); }
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(dados.erro || 'Não foi possível concluir.');
    e.status = r.status;
    if (r.status === 401 && estado.usuario && !url.startsWith('/api/entrar')) { estado.usuario = null; mostrarEntrada(); }
    throw e;
  }
  return dados;
}
/** Chama a API e mostra o erro na tela. Devolve null se deu erro. */
async function tentar(metodo, url, corpo) {
  try { return await api(metodo, url, corpo); } catch (e) { aviso(e.message, 'erro'); return null; }
}

function aviso(msg, tipo = 'ok') {
  const el = document.createElement('div');
  el.className = 'aviso ' + tipo;
  el.setAttribute('role', tipo === 'erro' ? 'alert' : 'status');
  el.innerHTML = `${tipo === 'erro' ? IC.alerta : IC.ok}<span>${esc(msg)}</span><button class="link" type="button">fechar</button>`;
  $('button', el).onclick = () => el.remove();
  $('#avisos').append(el);
  setTimeout(() => el.remove(), tipo === 'erro' ? 9000 : 3500);
}

function imprimir(url) { $('#impressao').src = url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(); }

async function copiarTexto(txt) {
  try { await navigator.clipboard.writeText(txt); aviso('Copiado.'); }
  catch (e) { aviso('Não consegui copiar. Selecione o texto e use Ctrl+C.', 'erro'); }
}
function linkZap(telefone, texto) {
  let n = soDigitos(telefone);
  if (n.length >= 10 && n.length <= 11) n = '55' + n;
  return `https://wa.me/${n}?text=${encodeURIComponent(texto)}`;
}

function baixarCsv(nome, linhas) {
  const txt = '﻿' + linhas.map(l => l.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ------------------------------------------------------------------ janelas (empilháveis: uma pergunta por cima não apaga o que foi digitado embaixo)
const pilhaModais = [];
function abrirModal(titulo, html, { largo = false, aoFechar = null } = {}) {
  const fundo = document.createElement('div');
  fundo.className = 'modal-fundo';
  fundo.innerHTML = `<div class="modal ${largo ? 'largo' : ''}" role="dialog" aria-modal="true">
    <header><h2>${esc(titulo)}</h2><button class="x" type="button" aria-label="Fechar" data-fechar>${IC.x}</button></header>
    <div class="modal-corpo">${html}</div></div>`;
  $('#modais').append(fundo);
  const corpo = $('.modal-corpo', fundo);
  pilhaModais.push({ fundo, aoFechar });
  fundo.addEventListener('mousedown', e => { if (e.target === fundo && !$('form', corpo)) fecharModal(); });
  const foco = $('[autofocus]', corpo) || $('input:not([type=checkbox]):not([type=hidden]), select, textarea', corpo) || $('.btn.primario, .btn.receber', corpo);
  if (foco) setTimeout(() => { foco.focus(); foco.select?.(); }, 30);
  return corpo;
}
function fecharModal() {
  const m = pilhaModais.pop();
  if (!m) return false;
  m.fundo.remove();
  if (m.aoFechar) m.aoFechar();
  return true;
}
function fecharTodosModais() { while (pilhaModais.length) { const m = pilhaModais.pop(); m.fundo.remove(); } }
const modalAberto = () => pilhaModais.length > 0;
document.addEventListener('click', e => { if (e.target.closest('[data-fechar]')) fecharModal(); });

/** Pergunta simples com botões. Devolve true/false. */
function confirmar(titulo, texto, rotuloSim = 'Sim', perigo = false) {
  return new Promise(ok => {
    let resp = false;
    const c = abrirModal(titulo, `<p>${texto}</p><div class="modal-acoes"><button class="btn" type="button" data-fechar>Voltar</button>
      <button class="btn ${perigo ? 'perigo' : 'primario'}" type="button" id="cfSim">${esc(rotuloSim)}</button></div>`, { aoFechar: () => ok(resp) });
    $('#cfSim', c).onclick = () => { resp = true; fecharModal(); };
    setTimeout(() => $('#cfSim', c)?.focus(), 40);
  });
}
/** Formulário de um campo. Devolve o texto ou null. */
function perguntar(titulo, rotulo, valor = '', { dica = '', numero = false, ok: rotuloOk = 'OK', obrigatorio = false } = {}) {
  return new Promise(ok => {
    let resp = null;
    const c = abrirModal(titulo, `<form><label>${esc(rotulo)}<input class="pg" value="${esc(valor)}" autofocus ${numero ? 'inputmode="decimal"' : ''} ${obrigatorio ? 'required' : ''}></label>
      ${dica ? `<p class="dica">${dica}</p>` : ''}
      <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">${esc(rotuloOk)}</button></div></form>`,
      { aoFechar: () => ok(resp) });
    $('form', c).onsubmit = e => { e.preventDefault(); resp = $('.pg', c).value; fecharModal(); };
  });
}

/** Tabela simples. colunas: [rótulo, função(linha) -> html, 'num'?]. */
function tabela(colunas, linhas, { clicavel = null, rodape = '' } = {}) {
  return `<div class="tabela-rolagem"><table><thead><tr>${colunas.map(c => `<th class="${c[2] || ''}">${c[0]}</th>`).join('')}</tr></thead>
    <tbody>${linhas.map(l => `<tr ${clicavel ? `class="clicavel" data-id="${l[clicavel]}" tabindex="0"` : ''}>${colunas.map(c => `<td class="${c[2] || ''}">${c[1](l) ?? ''}</td>`).join('')}</tr>`).join('')}</tbody>
    ${rodape ? `<tfoot>${rodape}</tfoot>` : ''}</table></div>`;
}
/** Liga o clique (e Enter) das linhas clicáveis de uma tabela. */
function aoClicarLinha(el, f) {
  $$('tr.clicavel', el).forEach(tr => {
    tr.onclick = e => { if (!e.target.closest('button, a, input')) f(Number(tr.dataset.id)); };
    tr.onkeydown = e => { if (e.key === 'Enter') f(Number(tr.dataset.id)); };
  });
}
function abas(lista, ativa) {
  return `<div class="abas" role="tablist">${lista.map(([k, n]) => `<button role="tab" data-aba="${k}" class="${ativa === k ? 'ativo' : ''}">${n}</button>`).join('')}</div>`;
}

/** Campo de busca com lista. itens: objetos com .nome; aoEscolher(item); linha2(item) = texto de apoio. */
function seletor(container, itens, aoEscolher, { valor = '', linha2 = () => '', dica = 'Digite o nome', extra = null } = {}) {
  container.classList.add('seletor');
  container.innerHTML = `<input placeholder="${esc(dica)}" value="${esc(valor)}" autocomplete="off"><div class="seletor-lista" hidden></div>`;
  const input = $('input', container), lista = $('.seletor-lista', container);
  let achados = [], idx = 0;
  const mostrar = () => {
    const t = input.value.trim();
    const palavras = norm(t).split(/\s+/).filter(Boolean);
    achados = !t ? [] : itens.filter(p => (extra && extra(p, t)) || palavras.every(w => norm(p.nome).includes(w))).slice(0, 12);
    idx = 0;
    lista.hidden = !achados.length;
    lista.innerHTML = achados.map((p, i) => `<button type="button" data-i="${i}" class="${i === 0 ? 'ativo' : ''}"><span>${esc(p.nome)}</span><small>${linha2(p)}</small></button>`).join('');
    $$('button', lista).forEach(b => b.onmousedown = e => { e.preventDefault(); escolher(achados[Number(b.dataset.i)]); });
  };
  const escolher = p => { input.value = p.nome; lista.hidden = true; aoEscolher(p); };
  input.oninput = () => { aoEscolher(null); mostrar(); };
  input.onblur = () => setTimeout(() => lista.hidden = true, 150);
  input.onkeydown = e => {
    if (lista.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      idx = (idx + (e.key === 'ArrowDown' ? 1 : -1) + achados.length) % achados.length;
      $$('button', lista).forEach((b, i) => b.classList.toggle('ativo', i === idx));
    }
    if (e.key === 'Enter') { e.preventDefault(); if (achados[idx]) escolher(achados[idx]); }
  };
  return input;
}

// ------------------------------------------------------------------ tema
function aplicarTema(tema) {
  document.documentElement.dataset.tema = tema === 'escuro' ? 'escuro' : 'claro';
  try { localStorage.setItem('gelae_tema', tema); } catch (e) { /* sem armazenamento */ }
  const b = $('#btTema');
  if (b) { b.innerHTML = tema === 'escuro' ? IC.sol : IC.lua; b.title = tema === 'escuro' ? 'Mudar para o tema claro' : 'Mudar para o tema escuro'; b.setAttribute('aria-label', b.title); }
}
function temaAtual() { try { return localStorage.getItem('gelae_tema') || 'claro'; } catch (e) { return 'claro'; } }

// ------------------------------------------------------------------ entrada no sistema
function mostrarEntrada(sessao) {
  fecharTodosModais();
  document.body.className = 'fora';
  $('#app').hidden = true;
  const el = $('#entrada');
  el.hidden = false;
  const desenhar = s => {
    estado.versao = s.versao; estado.loja = s.loja;
    const topo = `<img src="/icone.svg" alt="" width="64" height="64"><h1>${esc(s.loja || 'Gelaê')}</h1>`;
    if (s.primeiro_acesso) {
      el.innerHTML = `<form class="entrada-cartao" id="paForm">${topo}
        <p>Bem-vindo. Antes de começar, crie a conta do <b>dono</b>. É ela que vê o lucro, muda preço e cadastra os funcionários.</p>
        <label>Nome da loja<input id="paLoja" value="${esc(s.loja || '')}"></label>
        <label>Seu nome<input id="paNome" required autofocus placeholder="Ex.: Marcelo"></label>
        <label>Usuário (uma palavra, para entrar)<input id="paUsuario" required autocapitalize="none" placeholder="Ex.: marcelo"></label>
        <div class="grade-campos"><label>Senha (6 ou mais)<input id="paSenha" type="password" required minlength="6"></label>
        <label>Repita a senha<input id="paSenha2" type="password" required></label></div>
        <p class="dica">Guarde bem a senha do dono: sem ela não dá para ver o lucro nem mudar os ajustes.</p>
        <button class="btn primario grande">Criar conta e entrar</button><small>Gelaê ${esc(s.versao)}</small></form>`;
      $('#paNome').oninput = () => { if (!$('#paUsuario').dataset.mexeu) $('#paUsuario').value = norm($('#paNome').value).split(/\s+/)[0] || ''; };
      $('#paUsuario').oninput = () => { $('#paUsuario').dataset.mexeu = '1'; };
      $('#paForm').onsubmit = async e => {
        e.preventDefault();
        if ($('#paSenha').value !== $('#paSenha2').value) return aviso('As duas senhas não são iguais.', 'erro');
        const r = await tentar('POST', '/api/primeiro-acesso', { nome_loja: $('#paLoja').value, nome: $('#paNome').value, usuario: $('#paUsuario').value, senha: $('#paSenha').value });
        if (r) entrou(r.usuario);
      };
      return;
    }
    let escolhido = s.usuarios.length === 1 ? s.usuarios[0].usuario : null;
    el.innerHTML = `<form class="entrada-cartao" id="enForm">${topo}
      <div class="rotulo">Quem está no balcão?</div>
      <div class="entrada-nomes">${s.usuarios.map(u => `<button type="button" class="chip ${escolhido === u.usuario ? 'ativo' : ''}" data-u="${esc(u.usuario)}">${IC.pessoa}${esc(u.nome)}${u.perfil === 'dono' ? ' <small>dono</small>' : ''}</button>`).join('')}</div>
      <label>Senha<input id="enSenha" type="password" required autocomplete="current-password"></label>
      <button class="btn primario grande">Entrar</button><small>Gelaê ${esc(s.versao)}</small></form>`;
    $$('[data-u]', el).forEach(b => b.onclick = () => {
      escolhido = b.dataset.u;
      $$('[data-u]', el).forEach(x => x.classList.toggle('ativo', x === b));
      $('#enSenha').focus();
    });
    if (escolhido) setTimeout(() => $('#enSenha')?.focus(), 30);
    $('#enForm').onsubmit = async e => {
      e.preventDefault();
      if (!escolhido) return aviso('Toque no seu nome.', 'erro');
      const r = await tentar('POST', '/api/entrar', { usuario: escolhido, senha: $('#enSenha').value });
      if (r) entrou(r.usuario); else { $('#enSenha').value = ''; $('#enSenha').focus(); }
    };
  };
  if (sessao) desenhar(sessao);
  else api('GET', '/api/sessao').then(desenhar).catch(e => { el.innerHTML = `<div class="entrada-cartao"><p>${esc(e.message)}</p></div>`; });
}

async function entrou(usuario, manter = false) {
  estado.usuario = usuario;
  $('#entrada').hidden = true;
  $('#entrada').innerHTML = '';
  $('#app').hidden = false;
  document.body.className = '';
  const [cfg, painel] = await Promise.all([api('GET', '/api/config').catch(() => ({})), api('GET', '/api/painel').catch(() => null)]);
  estado.config = cfg;
  estado.painel = painel;
  if (painel?.formas) FORMAS = painel.formas;
  montarMenu();
  if (!manter && location.hash && location.hash !== '#/') location.hash = '#/'; else navegar();
}

// ------------------------------------------------------------------ menu e navegação
const TELAS = {};
// [rota, nome, ícone, só dono?, aparece na barra do celular?]
const MENU = [
  ['Vender'],
  ['', 'Comandas', 'comandas', false, true],
  ['entregas', 'Entregas', 'entregas', false, true],
  ['vendas', 'Vendas feitas', 'vendas', false, false],
  ['Mercadoria'],
  ['produtos', 'Produtos', 'produtos', true, false],
  ['estoque', 'Estoque', 'estoque', false, false],
  ['Dinheiro'],
  ['caixa', 'Caixa', 'caixa', false, true],
  ['clientes', 'Clientes e fiado', 'clientes', false, true],
  ['contas', 'Contas e despesas', 'contas', true, false],
  ['precos', 'Preços', 'precos', true, false],
  ['lucro', 'Lucro', 'lucro', true, false],
  ['Sistema'],
  ['ajustes', 'Ajustes', 'ajustes', true, false],
];
const itensMenu = () => MENU.filter(m => m.length > 1 && (!m[3] || ehDono()));
const ROTAS_DONO = new Set(MENU.filter(m => m[3]).map(m => m[0]).concat(['registro']));

function montarMenu() {
  $('#nav').innerHTML = MENU.filter(m => m.length === 1 || !m[3] || ehDono()).map((m, i, lista) => {
    if (m.length === 1) return lista[i + 1] && lista[i + 1].length > 1 ? `<div class="nav-grupo">${m[0]}</div>` : '';
    const curto = { 'Clientes e fiado': 'Clientes', 'Vendas feitas': 'Vendas' }[m[1]] || m[1];
    return `<a href="#/${m[0]}" data-rota="${m[0]}" class="${m[4] ? '' : 'so-largo'}">${IC[m[2]]}<span class="so-pc">${m[1]}</span><span class="so-celular">${curto}</span></a>`;
  }).join('') + `<button class="nav-mais" type="button" id="navMais">${IC.menu}<span>Mais</span></button>`;
  $('#navMais').onclick = menuMais;
  $('#btUsuario').innerHTML = `${IC.pessoa}<span>${esc(estado.usuario.nome)}</span>`;
  $('#btUsuario').onclick = menuUsuario;
  $('#btTema').onclick = () => aplicarTema(temaAtual() === 'escuro' ? 'claro' : 'escuro');
  aplicarTema(temaAtual());
}

function menuMais() {
  const c = abrirModal('Mais', `<div class="lista-mais">${itensMenu().filter(m => !m[4]).map(m => `<a class="btn" href="#/${m[0]}">${IC[m[2]]}${m[1]}</a>`).join('')}
    <button class="btn" type="button" id="mmUsuario">${IC.pessoa}${esc(estado.usuario.nome)}: trocar de usuário ou senha</button>
    <button class="btn" type="button" id="mmTema">${temaAtual() === 'escuro' ? IC.sol + 'Tema claro' : IC.lua + 'Tema escuro'}</button></div>`);
  $$('a', c).forEach(a => a.addEventListener('click', () => fecharModal()));
  $('#mmUsuario', c).onclick = () => { fecharModal(); menuUsuario(); };
  $('#mmTema', c).onclick = () => { aplicarTema(temaAtual() === 'escuro' ? 'claro' : 'escuro'); fecharModal(); };
}

function menuUsuario() {
  const u = estado.usuario;
  const c = abrirModal(u.nome, `<p>Você entrou como <b>${esc(u.nome)}</b> (${u.perfil === 'dono' ? 'dono' : 'funcionário'}).</p>
    <div class="lista-mais"><button class="btn primario" type="button" id="muTrocar">${IC.troca}Trocar de usuário</button>
    <button class="btn" type="button" id="muSenha">${IC.cadeado}Trocar minha senha</button></div>
    <p class="dica">Ao sair do balcão, troque de usuário: cada venda fica no nome de quem atendeu.</p>`);
  $('#muTrocar', c).onclick = async () => { await api('POST', '/api/sair-sessao', {}).catch(() => null); estado.usuario = null; mostrarEntrada(); };
  $('#muSenha', c).onclick = () => {
    const m = abrirModal('Trocar minha senha', `<form><label>Senha atual<input id="msAtual" type="password" required autofocus></label>
      <label>Senha nova<input id="msNova" type="password" required></label><label>Repita a senha nova<input id="msNova2" type="password" required></label>
      <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Trocar senha</button></div></form>`);
    $('form', m).onsubmit = async e => {
      e.preventDefault();
      if ($('#msNova', m).value !== $('#msNova2', m).value) return aviso('As duas senhas novas não são iguais.', 'erro');
      if (await tentar('POST', '/api/minha-senha', { atual: $('#msAtual', m).value, nova: $('#msNova', m).value })) { fecharTodosModais(); aviso('Senha trocada.'); }
    };
  };
}

let navegando = 0;
async function navegar() {
  if (!estado.usuario) return;
  const [rota = '', arg] = location.hash.replace(/^#\/?/, '').split('/');
  let tela = TELAS[rota] || TELAS[''];
  if (ROTAS_DONO.has(rota) && !ehDono()) { aviso('Só o dono acessa esta parte.', 'erro'); tela = TELAS['']; }
  const ativa = rota === 'venda' ? '' : rota === 'registro' ? 'ajustes' : (TELAS[rota] ? rota : '');
  $$('#nav a').forEach(a => a.classList.toggle('ativo', a.dataset.rota === ativa));
  fecharTodosModais();
  document.body.classList.toggle('na-venda', rota === 'venda');
  document.body.classList.remove('conta-aberta');
  const el = $('#conteudo');
  const vez = ++navegando;
  el.innerHTML = '';
  $('#barraConta').innerHTML = '';
  try { await tela(el, arg); } catch (e) { if (vez === navegando) throw e; }
  if (vez === navegando) { atualizarStatusCaixa(); window.scrollTo(0, 0); }
}
/** Redesenha a tela atual sem mudar de endereço. */
const recarregar = () => navegar();

async function atualizarStatusCaixa() {
  const r = await api('GET', '/api/caixa').catch(() => null);
  if (!r) return;
  estado.caixa = r.caixa;
  const el = $('#caixaStatus');
  el.className = 'caixa-status' + (r.caixa ? ' aberto' : '');
  el.innerHTML = r.caixa
    ? `<b>${IC.ok}Caixa aberto</b>desde ${dataBR(r.caixa.aberto_em)}${r.caixa.total_recebido !== undefined ? `<span class="valor">${brl(r.caixa.total_recebido)}</span>recebido` : ''}`
    : `<b>${IC.alerta}Caixa fechado</b>Abra para receber`;
}

/** Abre o caixa na hora, se estiver fechado. Devolve true quando há caixa aberto. */
async function garantirCaixa() {
  if (estado.caixa) return true;
  return new Promise(ok => {
    let aberto = false;
    const c = abrirModal('Abrir o caixa', `<form><p>O caixa está fechado. Abra para começar a receber.</p>
      <label>Dinheiro de troco que está na gaveta (R$)<input id="acValor" class="dinheiro" inputmode="decimal" placeholder="0,00" autofocus></label>
      <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Abrir caixa</button></div></form>`,
      { aoFechar: () => ok(aberto) });
    $('form', c).onsubmit = async e => {
      e.preventDefault();
      const valor = lerReais($('#acValor', c).value);
      if (isNaN(valor)) return aviso('Valor inválido.', 'erro');
      const r = await tentar('POST', '/api/caixa/abrir', { valor_abertura: valor });
      if (r) { estado.caixa = r.caixa; aberto = true; atualizarStatusCaixa(); fecharModal(); }
    };
  });
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (fecharModal()) return;
    document.body.classList.remove('conta-aberta');
    return;
  }
  if (modalAberto() || !estado.usuario) return;
  if (e.key === 'F2') { e.preventDefault(); novaComanda(); }
  if (e.key === 'F3') { e.preventDefault(); vendaBalcao(); }
  if (e.key === 'F4' && location.hash.startsWith('#/venda/')) { e.preventDefault(); receber(); }
});
window.addEventListener('hashchange', navegar);
