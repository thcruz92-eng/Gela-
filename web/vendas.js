'use strict';
/* Gelaê - vender: comandas, tela de venda, receber, entregas e vendas feitas. */

const nomeTipo = v => v.canal ? v.canal : v.tipo === 'balcao' ? 'Venda no balcão' : v.tipo === 'entrega' ? 'Entrega' : 'Comanda';

// ================================================================== INÍCIO (comandas abertas)
TELAS[''] = async el => {
  const [vendas, painel] = await Promise.all([tentar('GET', '/api/vendas?status=aberta'), tentar('GET', '/api/painel')]);
  if (!vendas || !painel) return;
  estado.painel = painel;
  const emAberto = vendas.reduce((s, v) => s + v.restante, 0);
  const baixo = painel.abaixo_minimo;
  el.innerHTML = `
    <div class="topo"><div><h1>Comandas abertas</h1><small>${esc(estado.usuario.nome)} no balcão</small></div>
      <div class="acoes"><button class="btn" id="btEntrega">${IC.entregas} Entrega</button>
      <button class="btn" id="btBalcao">${IC.carrinho} Venda no balcão <kbd>F3</kbd></button>
      <button class="btn primario" id="btNova">${IC.mais} Nova comanda <kbd>F2</kbd></button></div></div>
    <div class="numeros">
      <div class="numero destaque"><span>Vendido hoje</span><b>${brl(painel.vendido_hoje)}</b><small>${painel.vendas_hoje} ${painel.vendas_hoje === 1 ? 'venda fechada' : 'vendas fechadas'}</small></div>
      <div class="numero"><span>Em comandas abertas</span><b>${brl(emAberto)}</b><small>${vendas.length} ${vendas.length === 1 ? 'aberta' : 'abertas'}</small></div>
      <a class="numero" href="#/entregas" style="text-decoration:none;color:inherit"><span>Entregas em andamento</span><b>${painel.entregas_pendentes}</b><small>ver entregas</small></a>
      ${painel.fiado_a_receber !== undefined ? `<a class="numero" href="#/clientes" style="text-decoration:none;color:inherit"><span>Fiado a receber</span><b>${brl(painel.fiado_a_receber)}</b><small>ver quem deve</small></a>` : ''}
    </div>
    ${(painel.contas_vencendo || []).length ? `<div class="alerta-caixa">${IC.alerta}<div><b>Contas vencendo:</b>
      ${painel.contas_vencendo.slice(0, 4).map(c => `${esc(c.descricao)} ${brl(c.valor)} (${diasAte(c.vencimento) < 0 ? 'venceu ' : 'vence '}${diaBR(c.vencimento)})`).join('; ')}${painel.contas_vencendo.length > 4 ? '…' : ''}
      <a href="#/contas">ver contas</a></div></div>` : ''}
    ${baixo.length ? `<div class="alerta-caixa">${IC.alerta}<div><b>${baixo.length} ${baixo.length === 1 ? 'produto no estoque mínimo' : 'produtos no estoque mínimo'}:</b>
      ${baixo.slice(0, 6).map(p => `${esc(p.nome)} (${qtdTxt(p.estoque)})`).join(', ')}${baixo.length > 6 ? '…' : ''}
      <a href="#/estoque">ver lista de compras</a></div></div>` : ''}
    ${vendas.length ? `<div class="grade-comandas">${vendas.map(v => `
      <a class="cartao-comanda ${v.tipo === 'balcao' ? 'balcao' : ''} ${v.pago ? 'parcial' : ''}" href="#/venda/${v.id}">
        <div class="cc-topo"><div class="cc-nome">${esc(v.nome)}</div>${v.pago ? '<span class="selo parcial">paga em parte</span>' : ''}</div>
        <div class="cc-tipo">${esc(nomeTipo(v))} · aberta ${tempoDesde(v.aberta_em)}</div>
        <div class="cc-total">${brl(v.restante)}</div>
        <div class="cc-itens"><b>${qtdTxt(v.qtd_itens)}</b> ${v.qtd_itens == 1 ? 'item' : 'itens'}${v.pago ? ' · já pagou ' + brl(v.pago) : ''}</div>
      </a>`).join('')}</div>`
    : `<div class="vazio"><b>Nenhuma comanda aberta.</b><br><br>Nova comanda: para quem senta e vai pedindo.<br>Venda no balcão: para quem compra e leva na hora.<br>Entrega: pedido por telefone, WhatsApp ou aplicativo.</div>`}`;
  $('#btNova').onclick = novaComanda;
  $('#btBalcao').onclick = vendaBalcao;
  $('#btEntrega').onclick = () => formEntrega();
};

async function vendaBalcao() {
  const v = await tentar('POST', '/api/vendas', { tipo: 'balcao' });
  if (v) location.hash = '#/venda/' + v.id;
}

function novaComanda() {
  const mesas = Math.min(Math.max(parseInt(estado.config.mesas) || 0, 0), 40);
  const c = abrirModal('Nova comanda', `<form>
    <label>Mesa ou nome do cliente<input id="ncNome" autofocus placeholder="Ex.: Mesa 4, João, Turma do futebol"></label>
    ${mesas ? `<div class="chips">${Array.from({ length: mesas }, (_, i) => `<button type="button" class="chip" data-mesa="Mesa ${i + 1}">Mesa ${i + 1}</button>`).join('')}</div>` : ''}
    <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Abrir comanda</button></div></form>`);
  const criar = async nome => {
    const v = await tentar('POST', '/api/vendas', { tipo: 'comanda', nome });
    if (v) { fecharModal(); location.hash = '#/venda/' + v.id; }
  };
  $$('[data-mesa]', c).forEach(b => b.onclick = () => criar(b.dataset.mesa));
  $('form', c).onsubmit = e => { e.preventDefault(); criar($('#ncNome', c).value); };
}

// ================================================================== TELA DE VENDA
let vendaAtual = null;
let produtosVenda = [];
let categoriaVenda = '';

function precoNaVenda(preco) {
  const canal = vendaAtual?.canal_id && (estado.painel?.canais || []).find(c => c.id === vendaAtual.canal_id);
  if (!canal || !canal.ajuste) return preco;
  const m = Math.max(parseInt(estado.config.arredondar) || 1, 1);
  return Math.ceil(preco * (1 + canal.ajuste / 100) / m - 1e-9) * m;
}

TELAS.venda = async (el, id) => {
  const [v, prods] = await Promise.all([tentar('GET', '/api/vendas/' + id), tentar('GET', '/api/produtos?ordem=vendidos')]);
  if (!v || !prods) { location.hash = '#/'; return; }
  produtosVenda = prods;
  categoriaVenda = '';
  vendaAtual = v;
  const cats = [...new Set(prods.map(p => p.categoria).filter(Boolean))].sort();
  el.innerHTML = `<div class="venda">
    <section>
      <div class="busca-grande"><a class="btn" href="#/" aria-label="Voltar às comandas">${IC.voltar}<span class="so-pc">Comandas</span></a>
        <div class="busca-campo">${IC.busca}<input id="busca" autocomplete="off" placeholder="Produto ou código de barras (ex.: 3*skol)"></div>
        ${cats.length > 1 ? `<div class="chips" id="catChips"><button class="chip ativo" data-cat="">Mais vendidos</button>${cats.map(c => `<button class="chip" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
      </div>
      <div id="resultados" class="grade-produtos"></div>
    </section>
    <section class="venda-conta" id="conta" aria-label="Conta"></section></div>`;
  renderConta(v);
  renderResultados('');
  const b = $('#busca');
  if (v.status !== 'aberta') b.disabled = true;
  else if (window.innerWidth > 720) b.focus();
  b.oninput = () => renderResultados(b.value);
  b.onkeydown = async e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const { q, termo } = lerBusca(b.value);
    if (!termo) return;
    const lista = filtrarProdutos(termo);
    if (!lista.length) return aviso('Produto não encontrado.', 'erro');
    await adicionarItem(lista[0].id, q, 'un');
    b.value = '';
    renderResultados('');
  };
  $$('#catChips .chip').forEach(ch => ch.onclick = () => {
    categoriaVenda = ch.dataset.cat;
    $$('#catChips .chip').forEach(x => x.classList.toggle('ativo', x === ch));
    renderResultados(b.value);
  });
};

function lerBusca(txt) {
  const m = String(txt).trim().match(/^(\d+(?:[.,]\d+)?)\s*[*x]\s*(.*)$/i);
  return m ? { q: lerQtd(m[1]) || 1, termo: m[2].trim() } : { q: 1, termo: String(txt).trim() };
}
function filtrarProdutos(termo) {
  const exato = produtosVenda.filter(p => p.codigo_barras && p.codigo_barras === termo);
  if (exato.length) return exato;
  const palavras = norm(termo).split(/\s+/).filter(Boolean);
  return produtosVenda.filter(p => palavras.every(w => norm(p.nome).includes(w)));
}

function renderResultados(txt) {
  const { termo } = lerBusca(txt);
  let lista = termo ? filtrarProdutos(termo) : produtosVenda;
  if (!termo && categoriaVenda) lista = lista.filter(p => p.categoria === categoriaVenda);
  const aberta = vendaAtual?.status === 'aberta';
  $('#resultados').innerHTML = lista.length ? lista.slice(0, 80).map((p, i) => `
    <div class="produto ${termo && i === 0 ? 'primeiro' : ''}" data-id="${p.id}">
      <button type="button" class="p-un" data-emb="un" ${aberta ? '' : 'disabled'} title="${termo && i === 0 ? 'Enter lança este' : 'Lançar 1 unidade'}">
        <span class="p-nome">${esc(p.nome)}</span>
        ${p.controla_estoque ? `<span class="p-est ${p.estoque <= p.estoque_minimo ? 'baixo' : ''}">${p.estoque <= 0 ? 'Sem estoque no sistema' : 'Estoque: ' + qtdTxt(p.estoque)}</span>` : ''}
        <span class="p-preco">${brl(precoNaVenda(p.preco))}</span>
      </button>
      ${p.unidades_caixa > 1 ? `<button type="button" class="p-cx" data-emb="cx" ${aberta ? '' : 'disabled'}>Fardo c/${p.unidades_caixa}<b>${brl(precoNaVenda(p.preco_caixa || p.preco * p.unidades_caixa))}</b></button>` : ''}
    </div>`).join('')
    : `<div class="vazio pequeno">Nenhum produto ${termo ? 'com esse nome' : 'cadastrado'}.${ehDono() ? ' <a href="#/produtos">Cadastrar produtos</a>' : ''}</div>`;
  $$('#resultados [data-emb]').forEach(bt => bt.onclick = () => {
    const id = Number(bt.closest('.produto').dataset.id);
    adicionarItem(id, lerBusca($('#busca').value).q, bt.dataset.emb).then(() => {
      if ($('#busca').value) { $('#busca').value = ''; renderResultados(''); }
      if (window.innerWidth > 720) $('#busca').focus();
    });
  });
}

async function adicionarItem(produtoId, quantidade, embalagem) {
  const v = await tentar('POST', `/api/vendas/${vendaAtual.id}/itens`, { produto_id: produtoId, quantidade, embalagem });
  if (!v) return;
  const p = produtosVenda.find(x => x.id === produtoId);
  if (p) p.estoque -= quantidade * (embalagem === 'cx' ? p.unidades_caixa : 1);
  if (v.aviso) aviso(v.aviso, 'erro');
  renderConta(v, produtoId);
  $$('#resultados .produto').forEach(card => {
    const pr = produtosVenda.find(x => x.id === Number(card.dataset.id));
    const est = $('.p-est', card);
    if (pr && est) { est.textContent = pr.estoque <= 0 ? 'Sem estoque no sistema' : 'Estoque: ' + qtdTxt(pr.estoque); est.classList.toggle('baixo', pr.estoque <= pr.estoque_minimo); }
  });
}

function linhasPagamento(v, aberta) {
  return v.pagamentos.map(p => `<div class="pag ${p.estornado ? 'estornado' : ''}"><span>${p.forma === 'canal' ? esc(v.canal || 'Aplicativo') : FORMAS[p.forma]}${p.cliente ? ' · ' + esc(p.cliente) : ''} <small>${horaBR(p.data)}${p.estornado ? ' · desfeito' : ''}</small></span>
    <span>${brl(p.valor)}${aberta && !p.estornado ? ` <button class="link" type="button" data-pag="${p.id}">desfazer</button>` : ''}</span></div>`).join('');
}

function renderConta(v, destacar) {
  vendaAtual = v;
  const aberta = v.status === 'aberta';
  const quitada = aberta && v.itens.length && v.restante <= 0;
  const entrega = v.tipo === 'entrega';
  const conta = $('#conta');
  if (!conta) return;
  conta.innerHTML = `
    <div class="conta-topo">
      <div><div class="rotulo">${esc(nomeTipo(v))} · nº ${v.id}</div>
        <h2 class="conta-nome">${esc(v.nome)}</h2>
        <div class="sub">${v.cliente && v.cliente !== v.nome ? esc(v.cliente) + ' · ' : ''}aberta ${dataBR(v.aberta_em)}${v.atendente ? ' · ' + esc(v.atendente) : ''}</div>
        ${entrega ? `<div class="sub">${esc(v.endereco || 'Sem endereço')}${v.bairro ? ' · ' + esc(v.bairro) : ''} · <b>${STATUS_ENTREGA[v.entrega_status] || ''}</b></div>` : ''}</div>
      <div class="conta-lado">${aberta ? `<button class="btn leve quadrado" type="button" id="btRenomear" aria-label="Renomear" title="Renomear">${IC.lapis}</button>` : `<span class="selo ${SELO_STATUS[v.status]}">${v.status}</span>`}
        <button class="btn leve quadrado so-celular" type="button" id="btFecharConta" aria-label="Fechar a conta">${IC.x}</button></div>
    </div>
    <div class="itens">${v.itens.length ? v.itens.map(i => `
      <div class="item ${i.produto_id === destacar ? 'novo' : ''}" data-id="${i.id}">
        <div class="item-desc">${esc(i.descricao)}</div>
        <div class="item-total">${brl(i.total)}</div>
        <div class="item-controles">${aberta ? `<div class="qtd"><button type="button" data-acao="menos" aria-label="Menos um">−</button><span data-acao="qtd" role="button" tabindex="0" title="Digitar a quantidade">${qtdTxt(i.quantidade)}</span><button type="button" data-acao="mais" aria-label="Mais um">+</button></div>`
          : `<b>${qtdTxt(i.quantidade)} ×</b>`}<span class="item-preco">${brl(i.preco_unit)} cada</span></div>
        ${aberta ? `<button class="remover" type="button" data-acao="remover" aria-label="Tirar da conta" title="Tirar da conta">${IC.lixo}</button>` : ''}
      </div>`).join('') : '<div class="vazio pequeno">Nenhum item ainda.<br>Toque num produto para lançar.</div>'}</div>
    ${aberta && v.retornaveis > 0 ? `<div class="conta-casco">${IC.casco}<span><b>${qtdTxt(v.retornaveis)} retornáveis</b> na conta${v.cascos_anotados ? ` · ${qtdTxt(v.cascos_anotados)} casco(s) emprestado(s)` : '. Trouxe os cascos?'}</span>
      <button class="link" type="button" id="btCascos">anotar casco</button></div>` : ''}
    <div class="totais">
      <div><span>Subtotal</span><span>${brl(v.subtotal)}</span></div>
      ${v.desconto ? `<div><span>Desconto</span><span>− ${brl(v.desconto)}</span></div>` : ''}
      ${v.acrescimo ? `<div><span>${entrega ? 'Taxa de entrega' : 'Acréscimo'}</span><span>+ ${brl(v.acrescimo)}</span></div>` : ''}
      <div class="total"><span>Total</span><span class="valor">${brl(v.total)}</span></div>
      ${linhasPagamento(v, aberta)}
      ${v.troco ? `<div class="pag"><span>Troco</span><span>${brl(v.troco)}</span></div>` : ''}
      ${aberta && v.pago ? `<div class="restante"><span>Falta pagar</span><span>${brl(v.restante)}</span></div>` : ''}
    </div>
    <div class="conta-acoes">${aberta ? `
      ${quitada ? `<button class="btn receber grande" type="button" id="btFechar">Fechar venda</button>`
                : `<button class="btn receber grande" type="button" id="btReceber" ${v.itens.length ? '' : 'disabled'}>Receber <span class="valor">${brl(v.restante)}</span> <kbd>F4</kbd></button>`}
      <div class="linha-botoes">
        <button class="btn" type="button" id="btImprimir">${IC.impressora} Conta</button>
        <button class="btn" type="button" id="btAjuste">Desconto</button>
        <button class="btn" type="button" id="btMais">${IC.menu} Mais</button>
      </div>`
    : `<div class="linha-botoes"><button class="btn" type="button" id="btImprimir">${IC.impressora} Imprimir cupom</button>
       <button class="btn" type="button" id="btRecibo">${IC.zap} Recibo</button><a class="btn" href="#/">Voltar</a></div>`}
    </div>`;

  // barra fixa do celular
  $('#barraConta').innerHTML = location.hash.startsWith('#/venda/') ? `<button class="bc-ver" type="button" id="bcVer"><b>${esc(v.nome)} · ${qtdTxt(v.qtd_itens)} ${v.qtd_itens == 1 ? 'item' : 'itens'}</b><small>ver a conta</small></button>
    ${aberta ? (quitada ? `<button class="btn receber grande" type="button" id="bcFechar">Fechar venda</button>`
      : `<button class="btn receber grande" type="button" id="bcReceber" ${v.itens.length ? '' : 'disabled'}><span>Receber</span><span class="valor">${brl(v.restante)}</span></button>`)
      : `<a class="btn grande" href="#/">Voltar</a>`}` : '';
  const bc = $('#barraConta');
  if ($('#bcVer', bc)) $('#bcVer', bc).onclick = () => document.body.classList.add('conta-aberta');
  if ($('#bcReceber', bc)) $('#bcReceber', bc).onclick = receber;
  if ($('#bcFechar', bc)) $('#bcFechar', bc).onclick = fecharVendaQuitada;
  $('#btFecharConta', conta).onclick = () => document.body.classList.remove('conta-aberta');

  $('#btImprimir', conta).onclick = () => imprimir('/imprimir/venda/' + v.id);
  if ($('#btRecibo', conta)) $('#btRecibo', conta).onclick = () => recibo(v);
  if (!aberta) return;
  $('#btRenomear', conta).onclick = async () => {
    const nome = await perguntar('Renomear', 'Mesa ou nome do cliente', v.nome);
    if (nome === null) return;
    const r = await tentar('PUT', '/api/vendas/' + v.id, { nome });
    if (r) renderConta(r);
  };
  if ($('#btReceber', conta)) $('#btReceber', conta).onclick = receber;
  if ($('#btFechar', conta)) $('#btFechar', conta).onclick = fecharVendaQuitada;
  if ($('#btCascos', conta)) $('#btCascos', conta).onclick = () => anotarCascos(v);
  $('#btAjuste', conta).onclick = ajustarTotal;
  $('#btMais', conta).onclick = maisDaVenda;
  $$('[data-pag]', conta).forEach(b => b.onclick = async () => {
    if (!(await confirmar('Desfazer pagamento', 'Desfazer este pagamento? Ele continua aparecendo riscado na conta, com a hora e quem desfez.', 'Desfazer', true))) return;
    const r = await tentar('DELETE', `/api/vendas/${v.id}/pagamentos/${b.dataset.pag}`);
    if (r) { renderConta(r); atualizarStatusCaixa(); }
  });
  $$('.item', conta).forEach(linha => {
    const item = v.itens.find(i => i.id === Number(linha.dataset.id));
    const agir = async acao => {
      let nova = item.quantidade;
      if (acao === 'mais') nova += 1;
      if (acao === 'menos') nova -= 1;
      if (acao === 'remover') nova = 0;
      if (acao === 'qtd') {
        const t = await perguntar(item.descricao, 'Quantidade', qtdTxt(item.quantidade), { numero: true });
        if (t === null) return;
        nova = lerQtd(t);
        if (!(nova >= 0)) return aviso('Quantidade inválida.', 'erro');
      }
      if (nova <= 0 && !(await confirmar('Tirar item', `Tirar <b>${esc(item.descricao)}</b> da conta? Volta para o estoque.`, 'Tirar', true))) return;
      const r = nova <= 0 ? await tentar('DELETE', `/api/vendas/${v.id}/itens/${item.id}`)
                          : await tentar('PUT', `/api/vendas/${v.id}/itens/${item.id}`, { quantidade: nova });
      if (r) {
        const p = produtosVenda.find(x => x.id === item.produto_id);
        if (p) p.estoque -= (nova - item.quantidade) * item.fator;
        renderConta(r);
        renderResultados($('#busca').value);
      }
    };
    linha.onclick = e => { const a = e.target.closest('[data-acao]')?.dataset.acao; if (a) agir(a); };
    linha.onkeydown = e => { if (e.key === 'Enter' && e.target.dataset.acao === 'qtd') agir('qtd'); };
  });
}

async function fecharVendaQuitada() {
  const r = await tentar('POST', `/api/vendas/${vendaAtual.id}/fechar`, {});
  if (r) concluida(r);
}

function maisDaVenda() {
  const v = vendaAtual;
  const c = abrirModal('Mais opções', `<div class="lista-mais">
    <button class="btn" type="button" id="mvTransf" ${v.itens.length ? '' : 'disabled'}>${IC.troca}Passar itens para outra comanda</button>
    <button class="btn" type="button" id="mvCliente">${IC.pessoa}${v.cliente ? 'Cliente: ' + esc(v.cliente) : 'Informar o cliente'}</button>
    ${v.tipo === 'entrega' ? `<button class="btn" type="button" id="mvEntrega">${IC.entregas}Endereço e taxa de entrega</button>
      <button class="btn" type="button" id="mvVia">${IC.impressora}Imprimir via do entregador</button>` : ''}
    <button class="btn" type="button" id="mvCascos">${IC.casco}Anotar casco emprestado</button>
    <button class="btn" type="button" id="mvRecibo" ${v.itens.length ? '' : 'disabled'}>${IC.zap}Mandar a conta pelo WhatsApp</button>
    <button class="btn perigo-leve" type="button" id="mvCancelar">${IC.lixo}Cancelar ${v.tipo === 'balcao' ? 'a venda' : v.tipo === 'entrega' ? 'a entrega' : 'a comanda'}</button></div>`);
  $('#mvTransf', c).onclick = () => { fecharModal(); transferirItens(v); };
  $('#mvCliente', c).onclick = () => { fecharModal(); informarCliente(v); };
  if ($('#mvEntrega', c)) $('#mvEntrega', c).onclick = () => { fecharModal(); formEntrega(v); };
  if ($('#mvVia', c)) $('#mvVia', c).onclick = () => { fecharModal(); imprimir('/imprimir/entrega/' + v.id); };
  $('#mvCascos', c).onclick = () => { fecharModal(); anotarCascos(v); };
  $('#mvRecibo', c).onclick = () => { fecharModal(); recibo(v); };
  $('#mvCancelar', c).onclick = async () => {
    fecharModal();
    const motivo = await perguntar('Cancelar', 'Motivo (opcional)', '', { ok: 'Cancelar a venda', dica: 'Os itens voltam para o estoque. Se já houve pagamento, só o dono cancela.' });
    if (motivo === null) return;
    if (await tentar('POST', `/api/vendas/${v.id}/cancelar`, { motivo })) { aviso('Cancelada.'); location.hash = '#/'; }
  };
}

async function informarCliente(v) {
  const clientes = await tentar('GET', '/api/clientes') || [];
  const c = abrirModal('Cliente da venda', `<form><label>Nome do cliente<div id="icSel"></div></label>
    <p class="dica">Quem ainda não tem cadastro é cadastrado na hora, só com o nome.</p>
    <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Salvar</button></div></form>`);
  const inp = seletor($('#icSel', c), clientes, () => {}, { valor: v.cliente || '', linha2: x => x.telefone || '', dica: 'Nome do cliente' });
  inp.focus();
  $('form', c).onsubmit = async e => {
    e.preventDefault();
    const r = await tentar('PUT', '/api/vendas/' + v.id, { cliente: inp.value });
    if (r) { fecharModal(); renderConta(r); }
  };
}

async function transferirItens(v) {
  const abertas = (await tentar('GET', '/api/vendas?status=aberta') || []).filter(x => x.id !== v.id);
  const c = abrirModal('Passar itens para outra comanda', `<form>
    <p class="dica">Marque o que vai sair desta conta. Serve para dividir a mesa ou juntar duas comandas.</p>
    <div class="pilha">${v.itens.map(i => `<label class="check linha-transf"><input type="checkbox" data-item="${i.id}"><span>${esc(i.descricao)} <small>${brl(i.preco_unit)}</small></span>
      <input class="q" inputmode="decimal" value="${qtdTxt(i.quantidade)}" aria-label="Quantidade de ${esc(i.descricao)}"></label>`).join('')}</div>
    <label>Para onde vai<select id="trDest"><option value="">Nova comanda…</option>${abertas.map(a => `<option value="${a.id}">${esc(a.nome)} (${brl(a.total)})</option>`).join('')}</select></label>
    <label id="trNovoRot">Nome da nova comanda<input id="trNovo" placeholder="Ex.: Mesa 4 - Ana"></label>
    <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Passar itens</button></div></form>`, { largo: true });
  $('#trDest', c).onchange = () => { $('#trNovoRot', c).hidden = !!$('#trDest', c).value; };
  $$('.linha-transf .q', c).forEach(q => q.onfocus = () => { q.closest('label').querySelector('[data-item]').checked = true; });
  $('form', c).onsubmit = async e => {
    e.preventDefault();
    const itens = $$('[data-item]:checked', c).map(ch => ({ id: Number(ch.dataset.item), quantidade: lerQtd(ch.closest('label').querySelector('.q').value) }));
    if (!itens.length) return aviso('Marque pelo menos um item.', 'erro');
    if (itens.some(i => !(i.quantidade > 0))) return aviso('Confira as quantidades.', 'erro');
    const destino = $('#trDest', c).value;
    const r = await tentar('POST', `/api/vendas/${v.id}/transferir`, destino ? { itens, destino_id: Number(destino) } : { itens, novo_nome: $('#trNovo', c).value });
    if (r) { fecharModal(); aviso(`Itens passados para ${r.destino.nome}.`); renderConta(r.origem); }
  };
}

async function anotarCascos(v, clienteFixo) {
  const [tipos, clientes] = await Promise.all([tentar('GET', '/api/vasilhames'), tentar('GET', '/api/clientes')]);
  if (!tipos || !clientes) return;
  if (!tipos.length) return aviso(ehDono() ? 'Cadastre os tipos de casco em Ajustes (ex.: Garrafa 600 ml, Engradado).' : 'Peça ao dono para cadastrar os tipos de casco em Ajustes.', 'erro');
  const sugerido = v ? v.itens.find(i => i.vasilhame_id)?.vasilhame_id : null;
  const c = abrirModal('Casco emprestado', `<form>
    <p class="dica">Use quando o cliente leva retornável sem trazer o casco. Fica anotado no nome dele até devolver.</p>
    <label>Cliente<div id="csSel"></div></label>
    <div class="grade-campos"><label>Tipo de casco<select id="csTipo">${tipos.map(t => `<option value="${t.id}" ${t.id === sugerido ? 'selected' : ''}>${esc(t.nome)}</option>`).join('')}</select></label>
    <label>Quantidade<input id="csQtd" inputmode="decimal" value="${v && v.retornaveis ? qtdTxt(v.retornaveis) : ''}"></label></div>
    <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Anotar</button></div></form>`);
  const inp = seletor($('#csSel', c), clientes, () => {}, { valor: clienteFixo || v?.cliente || '', linha2: x => x.cascos ? qtdTxt(x.cascos) + ' casco(s) com ele' : '', dica: 'Nome do cliente' });
  (inp.value ? $('#csQtd', c) : inp).focus();
  return new Promise(ok => {
    pilhaModais[pilhaModais.length - 1].aoFechar = () => ok(false);
    $('form', c).onsubmit = async e => {
      e.preventDefault();
      const r = await tentar('POST', '/api/cascos', { tipo: 'emprestar', cliente: inp.value, vasilhame_id: Number($('#csTipo', c).value), quantidade: lerQtd($('#csQtd', c).value), venda_id: v?.id });
      if (!r) return;
      pilhaModais[pilhaModais.length - 1].aoFechar = () => ok(true);
      fecharModal();
      aviso(`Casco anotado para ${r.nome}.`);
      if (v && vendaAtual?.id === v.id && $('#conta')) { const nv = await tentar('GET', '/api/vendas/' + v.id); if (nv) renderConta(nv); }
    };
  });
}

function ajustarTotal() {
  const v = vendaAtual;
  const maximo = Number(estado.config.desconto_max_funcionario || 0);
  const c = abrirModal('Desconto e acréscimo', `<form>
    <label>Desconto (R$ ou %)<input id="ajDesc" inputmode="decimal" value="${v.desconto ? reaisTxt(v.desconto) : ''}" placeholder="Ex.: 5,00 ou 10%" autofocus></label>
    <label>${v.tipo === 'entrega' ? 'Taxa de entrega (R$)' : 'Acréscimo (R$)'}<input id="ajAcr" inputmode="decimal" value="${v.acrescimo ? reaisTxt(v.acrescimo) : ''}"></label>
    <label>Ou: fechei por (total combinado)<input id="ajTotal" inputmode="decimal" placeholder="${reaisTxt(v.subtotal + v.acrescimo)}"></label>
    <p class="dica">Subtotal ${brl(v.subtotal)}. Preenchendo "fechei por", o sistema calcula o desconto.${ehDono() ? '' : ` Seu limite de desconto é ${pctTxt(maximo)}; acima disso, chame o dono.`}</p>
    <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Aplicar</button></div></form>`);
  $('form', c).onsubmit = async e => {
    e.preventDefault();
    const acrescimo = lerReais($('#ajAcr', c).value);
    let desconto;
    const tTotal = $('#ajTotal', c).value.trim();
    const tDesc = $('#ajDesc', c).value.trim();
    if (tTotal) desconto = v.subtotal + acrescimo - lerReais(tTotal);
    else if (tDesc.endsWith('%')) desconto = Math.round(v.subtotal * lerQtd(tDesc.slice(0, -1)) / 100);
    else desconto = lerReais(tDesc);
    if (!(desconto >= 0) || isNaN(acrescimo)) return aviso('Valor inválido. Para cobrar mais que o subtotal, use o acréscimo.', 'erro');
    const r = await tentar('PUT', '/api/vendas/' + v.id, { desconto, acrescimo });
    if (r) { fecharModal(); renderConta(r); }
  };
}

function textoRecibo(v) {
  const l = [`*${estado.config.nome_loja || 'Gelaê'}*`, `${nomeTipo(v)} nº ${v.id} · ${dataBR(v.fechada_em || v.aberta_em)}`, ''];
  v.itens.forEach(i => l.push(`${qtdTxt(i.quantidade)} x ${i.descricao}: ${brl(i.total)}`));
  l.push('');
  if (v.desconto) l.push(`Desconto: − ${brl(v.desconto)}`);
  if (v.acrescimo) l.push(`${v.tipo === 'entrega' ? 'Taxa de entrega' : 'Acréscimo'}: + ${brl(v.acrescimo)}`);
  l.push(`*Total: ${brl(v.total)}*`);
  const pagos = v.pagamentos.filter(p => !p.estornado);
  if (pagos.length) l.push('Pago: ' + pagos.map(p => `${p.forma === 'canal' ? (v.canal || 'Aplicativo') : FORMAS[p.forma]} ${brl(p.valor)}`).join(', '));
  if (v.status === 'aberta' && v.restante > 0) {
    l.push(`Falta pagar: ${brl(v.restante)}`);
    if (estado.config.chave_pix) l.push(`Chave Pix: ${estado.config.chave_pix}`);
  }
  if (estado.config.mensagem_cupom) l.push('', estado.config.mensagem_cupom);
  return l.join('\n');
}
function recibo(v) {
  const txt = textoRecibo(v);
  const c = abrirModal('Conta pelo WhatsApp', `<label>Mensagem<textarea id="rbTxt" rows="10">${esc(txt)}</textarea></label>
    <label>WhatsApp do cliente (com DDD)<input id="rbTel" inputmode="tel" value="${esc(v.cliente_telefone || '')}" placeholder="Ex.: 32 99999-0000"></label>
    <p class="dica">Este recibo é um controle da loja. Não vale como nota fiscal.</p>
    <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button type="button" class="btn" id="rbCopiar">Copiar</button>
    <button type="button" class="btn primario" id="rbAbrir">${IC.zap} Abrir no WhatsApp</button></div>`);
  $('#rbCopiar', c).onclick = () => copiarTexto($('#rbTxt', c).value);
  $('#rbAbrir', c).onclick = () => {
    if (soDigitos($('#rbTel', c).value).length < 10) return aviso('Informe o WhatsApp com DDD.', 'erro');
    window.open(linkZap($('#rbTel', c).value, $('#rbTxt', c).value), '_blank', 'noopener');
  };
}

// ================================================================== RECEBER
async function receber() {
  const v = vendaAtual;
  if (!v || v.status !== 'aberta' || !v.itens.length || v.restante <= 0 || modalAberto()) return;
  if (!(await garantirCaixa())) return;
  document.body.classList.remove('conta-aberta');
  const formas = Object.keys(FORMAS).filter(f => f !== 'canal');
  if (v.canal_id) formas.unshift('canal');
  const rotulo = f => f === 'canal' ? esc(v.canal || 'Aplicativo') : FORMAS[f];
  const c = abrirModal('Receber · ' + v.nome, `<form>
    <div class="receber-total">Falta pagar<b>${brl(v.restante)}</b></div>
    <div class="formas" style="grid-template-columns:repeat(${Math.min(formas.length, 5)},1fr)">${formas.map((k, i) => `<button type="button" class="forma" data-forma="${k}">${rotulo(k)}<kbd>${i + 1}</kbd></button>`).join('')}</div>
    <label>Valor nesta forma<input id="rcValor" class="dinheiro" inputmode="decimal" value="${reaisTxt(v.restante)}"></label>
    <div id="rcDinheiro" hidden><label>Cliente entregou (para calcular o troco)<input id="rcRecebido" class="dinheiro" inputmode="decimal" placeholder="Ex.: 50,00"></label>
      <div class="rapidos" id="rcRapidos"></div>
      <div class="troco"><span>Troco</span><b id="rcTroco">${brl(0)}</b></div></div>
    <div id="rcFiado" hidden><label>Quem ficou devendo<div id="rcCliSel"></div></label><p class="dica" id="rcFiadoInfo"></p></div>
    <div id="rcCanal" hidden><p class="dica">Pedido pago pelo aplicativo: o dinheiro não entra na gaveta. A comissão do aplicativo já é descontada no lucro.</p></div>
    <p class="dica so-pc">Para dividir a conta, diminua o valor e receba uma parte de cada vez. A venda fecha sozinha quando o total é pago.</p>
    <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn receber" id="rcOk" disabled>Confirmar recebimento</button></div></form>`);
  let forma = null, clientes = null, inpCli = null;
  const calcTroco = () => {
    const valor = lerReais($('#rcValor', c).value), recebido = lerReais($('#rcRecebido', c).value);
    $('#rcTroco', c).textContent = brl(recebido > valor ? recebido - valor : 0);
  };
  const rapidos = () => {
    const valor = lerReais($('#rcValor', c).value) || 0;
    const sug = [...new Set([500, 1000, 2000, 5000, 10000, 20000].map(n => Math.ceil(valor / n) * n))].filter(n => n > valor).slice(0, 3);
    $('#rcRapidos', c).innerHTML = `<button type="button" class="chip" data-v="${valor}">Certinho</button>` + sug.map(n => `<button type="button" class="chip" data-v="${n}">${brl(n)}</button>`).join('');
    $$('#rcRapidos .chip', c).forEach(b => b.onclick = () => { $('#rcRecebido', c).value = reaisTxt(Number(b.dataset.v)); calcTroco(); $('#rcOk', c).focus(); });
  };
  const infoFiado = cli => {
    $('#rcFiadoInfo', c).innerHTML = cli ? `${esc(cli.nome)} ${cli.devendo > 0 ? 'já deve <b>' + brl(cli.devendo) + '</b>' : 'não deve nada'}${cli.limite_fiado ? ' · limite ' + brl(cli.limite_fiado) : ''}.`
      : 'Nome novo é cadastrado na hora.';
  };
  const escolher = async f => {
    forma = f;
    $$('.forma', c).forEach(b => b.classList.toggle('ativo', b.dataset.forma === f));
    $('#rcDinheiro', c).hidden = f !== 'dinheiro';
    $('#rcFiado', c).hidden = f !== 'fiado';
    $('#rcCanal', c).hidden = f !== 'canal';
    $('#rcOk', c).disabled = false;
    if (f === 'dinheiro') { rapidos(); $('#rcRecebido', c).focus(); }
    else if (f === 'fiado') {
      if (!clientes) {
        clientes = await tentar('GET', '/api/clientes') || [];
        inpCli = seletor($('#rcCliSel', c), clientes, infoFiado, { valor: v.cliente || '', linha2: x => x.devendo > 0 ? 'deve ' + brl(x.devendo) : (x.telefone || ''), dica: 'Nome do cliente' });
        infoFiado(clientes.find(x => norm(x.nome) === norm(v.cliente || '')) || null);
      }
      inpCli.focus();
    } else $('#rcOk', c).focus();
  };
  $$('.forma', c).forEach(b => b.onclick = () => escolher(b.dataset.forma));
  $('#rcValor', c).oninput = () => { calcTroco(); if (forma === 'dinheiro') rapidos(); };
  $('#rcRecebido', c).oninput = calcTroco;
  setTimeout(() => $$('.forma', c)[0]?.focus(), 40);
  c.onkeydown = e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    const n = Number(e.key);
    if (n >= 1 && n <= formas.length) { e.preventDefault(); escolher(formas[n - 1]); }
  };
  $('form', c).onsubmit = async e => {
    e.preventDefault();
    if (!forma) return;
    const valor = lerReais($('#rcValor', c).value);
    if (!(valor > 0)) return aviso('Informe o valor.', 'erro');
    let troco = 0;
    if (forma === 'dinheiro' && $('#rcRecebido', c).value.trim()) {
      const recebido = lerReais($('#rcRecebido', c).value);
      if (!(recebido >= valor)) return aviso('O cliente entregou menos que o valor desta forma.', 'erro');
      troco = recebido - valor;
    }
    $('#rcOk', c).disabled = true;
    const r = await tentar('POST', `/api/vendas/${v.id}/pagamentos`, { forma, valor, troco, cliente: forma === 'fiado' ? inpCli?.value : undefined });
    if (!r) { $('#rcOk', c).disabled = false; atualizarStatusCaixa(); return; }
    fecharModal();
    atualizarStatusCaixa();
    if (r.status === 'fechada') concluida(r);
    else { renderConta(r); aviso(`Recebido ${brl(valor)}. Falta ${brl(r.restante)}.`); }
  };
}

function concluida(v) {
  renderConta(v);
  if (estado.config.imprimir_ao_fechar === '1') imprimir('/imprimir/venda/' + v.id);
  const cascos = v.retornaveis > 0 && !v.cascos_anotados;
  const c = abrirModal('Venda concluída', `<div class="concluida">
    <div>Total ${brl(v.total)}</div>
    ${v.troco ? `<div class="rotulo">Troco para o cliente</div><div class="grande-num">${brl(v.troco)}</div>` : `<div class="grande-num">Pago</div>`}
    </div>
    ${cascos ? `<div class="alerta-caixa">${IC.casco}<div><b>${qtdTxt(v.retornaveis)} retornáveis.</b> Se o cliente não trouxe os cascos, anote. <button class="link" type="button" id="cnCascos">anotar casco</button></div></div>` : ''}
    ${v.tipo === 'entrega' && v.entrega_status !== 'entregue' ? `<p class="dica">A entrega continua na lista de Entregas até ser marcada como entregue.</p>` : ''}
    <div class="modal-acoes"><button class="btn" type="button" id="cnImp">${IC.impressora} Cupom</button><button class="btn" type="button" id="cnZap">${IC.zap} Recibo</button>
    <button class="btn" type="button" id="cnBalcao">Nova venda <kbd>F3</kbd></button><button class="btn primario" type="button" id="cnOk" autofocus>Voltar às comandas</button></div>`,
    { aoFechar: () => { if (location.hash.startsWith('#/venda/' + v.id)) location.hash = '#/'; } });
  $('#cnImp', c).onclick = () => imprimir('/imprimir/venda/' + v.id);
  $('#cnZap', c).onclick = () => recibo(v);
  $('#cnOk', c).onclick = () => fecharModal();
  if ($('#cnCascos', c)) $('#cnCascos', c).onclick = () => anotarCascos(v);
  $('#cnBalcao', c).onclick = () => { pilhaModais[pilhaModais.length - 1].aoFechar = null; fecharModal(); vendaBalcao(); };
  c.onkeydown = e => { if (e.key === 'F3') { e.preventDefault(); $('#cnBalcao', c).click(); } };
}

// ================================================================== ENTREGAS
TELAS.entregas = async el => {
  const lista = await tentar('GET', '/api/entregas');
  if (!lista) return;
  const grupo = s => lista.filter(v => (v.entrega_status || 'pendente') === s);
  const cartao = v => `<div class="cartao entrega" data-id="${v.id}">
    <div class="topo cabeca"><h3>${esc(v.nome)}</h3><span class="selo ${v.status === 'fechada' ? 'ok' : 'aberta'}">${v.status === 'fechada' ? 'pago' : 'a receber ' + brl(v.restante)}</span></div>
    <div>${esc(v.endereco || 'Sem endereço')}${v.bairro ? ' · ' + esc(v.bairro) : ''}</div>
    <small>${v.canal ? esc(v.canal) + ' · ' : ''}${qtdTxt(v.qtd_itens)} ${v.qtd_itens == 1 ? 'item' : 'itens'} · total ${brl(v.total)} · pedido ${tempoDesde(v.aberta_em)}${v.entregador ? ' · com ' + esc(v.entregador) : ''}${v.cliente_telefone ? ' · ' + esc(v.cliente_telefone) : ''}</small>
    <div class="linha-botoes" style="margin-top:10px">
      ${v.status === 'aberta' ? `<a class="btn" href="#/venda/${v.id}">Abrir pedido</a>` : `<button class="btn" type="button" data-ver>Ver pedido</button>`}
      <button class="btn" type="button" data-via>${IC.impressora} Via</button>
      ${v.entrega_status === 'pendente' ? `<button class="btn primario" type="button" data-st="saiu">Saiu para entrega</button>` : ''}
      ${v.entrega_status === 'saiu' ? `<button class="btn primario" type="button" data-st="entregue">Entregue</button>` : ''}
      ${v.entrega_status === 'entregue' && v.status === 'aberta' ? `<a class="btn receber" href="#/venda/${v.id}">Receber</a>` : ''}
    </div></div>`;
  const coluna = (titulo, itens, vazio) => `<section><h2 class="titulo-coluna">${titulo} <small>${itens.length}</small></h2>${itens.length ? itens.map(cartao).join('') : `<div class="vazio pequeno">${vazio}</div>`}</section>`;
  el.innerHTML = `<div class="topo"><div><h1>Entregas</h1><small>Pedidos por telefone, WhatsApp e aplicativo</small></div>
    <div class="acoes"><button class="btn primario" id="neBt">${IC.mais} Nova entrega</button></div></div>
    <div class="tres-colunas">${coluna('Separar', grupo('pendente'), 'Nada para separar.')}${coluna('Na rua', grupo('saiu'), 'Nenhuma entrega na rua.')}${coluna('Entregues hoje', grupo('entregue'), 'Nenhuma entrega concluída hoje.')}</div>`;
  $('#neBt').onclick = () => formEntrega();
  $$('.entrega', el).forEach(card => {
    const v = lista.find(x => x.id === Number(card.dataset.id));
    $('[data-via]', card).onclick = () => imprimir('/imprimir/entrega/' + v.id);
    if ($('[data-ver]', card)) $('[data-ver]', card).onclick = () => detalheVenda(v.id, recarregar);
    $$('[data-st]', card).forEach(b => b.onclick = async () => {
      const corpo = { status: b.dataset.st };
      if (b.dataset.st === 'saiu') {
        const quem = await perguntar('Saiu para entrega', 'Quem está levando? (opcional)', v.entregador || '');
        if (quem === null) return;
        corpo.entregador = quem;
      }
      if (await tentar('PUT', `/api/vendas/${v.id}/entrega`, corpo)) recarregar();
    });
  });
};

/** Nova entrega (sem v) ou dados de uma entrega aberta (com v). */
async function formEntrega(v) {
  const [clientes, bairros] = await Promise.all([tentar('GET', '/api/clientes'), tentar('GET', '/api/bairros')]);
  if (!clientes || !bairros) return;
  const canais = estado.painel?.canais || [];
  const c = abrirModal(v ? 'Dados da entrega' : 'Nova entrega', `<form>
    ${v ? '' : `<label>Como chegou o pedido<select id="feCanal"><option value="">Telefone ou WhatsApp (entrega própria)</option>${canais.map(x => `<option value="${x.id}">${esc(x.nome)}</option>`).join('')}</select></label>`}
    <label>Cliente<div id="feSel"></div></label>
    <label>WhatsApp / telefone<input id="feTel" inputmode="tel" value="${esc(v?.cliente_telefone || '')}"></label>
    <label>Endereço<input id="feEnd" value="${esc(v?.endereco || '')}" placeholder="Rua, número, complemento, referência"></label>
    <label>Bairro (define a taxa)<select id="feBairro"><option value="">Sem taxa</option>${bairros.map(b => `<option value="${b.id}" ${v?.bairro_id === b.id ? 'selected' : ''}>${esc(b.nome)}: ${brl(b.taxa)}</option>`).join('')}</select></label>
    ${bairros.length ? '' : `<p class="dica">${ehDono() ? 'Cadastre os bairros e as taxas em Ajustes.' : 'O dono cadastra os bairros e as taxas em Ajustes.'}</p>`}
    ${v ? '' : `<label>Observação<input id="feObs" placeholder="Ex.: troco para 100, sem campainha"></label>`}
    <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">${v ? 'Salvar' : 'Abrir pedido'}</button></div></form>`);
  let escolhido = null;
  const inp = seletor($('#feSel', c), clientes, cli => {
    escolhido = cli;
    if (!cli) return;
    if (cli.telefone) $('#feTel', c).value = cli.telefone;
    if (cli.endereco) $('#feEnd', c).value = cli.endereco;
    if (cli.bairro_id) $('#feBairro', c).value = cli.bairro_id;
  }, { valor: v?.cliente || '', linha2: x => [x.telefone, x.endereco].filter(Boolean).join(' · '), dica: 'Nome do cliente', extra: (x, t) => soDigitos(t).length >= 4 && soDigitos(x.telefone).includes(soDigitos(t)) });
  inp.focus();
  $('form', c).onsubmit = async e => {
    e.preventDefault();
    const nome = inp.value.trim();
    const dados = { endereco: $('#feEnd', c).value, bairro_id: Number($('#feBairro', c).value) || null };
    if (v) {
      const r = await tentar('PUT', '/api/vendas/' + v.id, { ...dados, bairro_id: dados.bairro_id || 0, cliente: nome });
      if (r) { fecharModal(); renderConta(r); }
      return;
    }
    const canalId = Number($('#feCanal', c).value) || null;
    if (!nome && !canalId) return aviso('Informe o cliente da entrega.', 'erro');
    let clienteId = escolhido?.id || clientes.find(x => norm(x.nome) === norm(nome))?.id;
    if (nome && !clienteId) {
      const novo = await tentar('POST', '/api/clientes', { nome, telefone: $('#feTel', c).value, ...dados });
      if (!novo) return;
      clienteId = novo.id;
    }
    const r = await tentar('POST', '/api/vendas', { tipo: 'entrega', cliente_id: clienteId, canal_id: canalId, observacao: $('#feObs', c).value, ...dados });
    if (r) { fecharModal(); location.hash = '#/venda/' + r.id; }
  };
}

// ================================================================== VENDAS FEITAS
const filtroVendas = { de: hojeISO(), ate: hojeISO() };
TELAS.vendas = async el => {
  el.innerHTML = `<div class="topo"><h1>Vendas feitas</h1></div>
    <div class="filtros"><label>De<input type="date" id="fvDe" value="${filtroVendas.de}"></label>
    <label>Até<input type="date" id="fvAte" value="${filtroVendas.ate}"></label>
    <button class="btn" id="fvHoje">Hoje</button><button class="btn" id="fvOntem">Ontem</button></div><div id="fvLista"></div>`;
  const carregar = async () => {
    filtroVendas.de = $('#fvDe').value; filtroVendas.ate = $('#fvAte').value;
    const vendas = await tentar('GET', `/api/vendas?status=encerradas&de=${filtroVendas.de}&ate=${filtroVendas.ate}`);
    if (!vendas || !$('#fvLista')) return;
    const fechadas = vendas.filter(v => v.status === 'fechada');
    $('#fvLista').innerHTML = vendas.length ? `<div class="cartao">${tabela([
      ['Quando', v => dataBR(v.fechada_em || v.aberta_em)], ['Nº', v => v.id], ['Comanda / cliente', v => esc(v.nome) + (v.canal ? ` <span class="selo">${esc(v.canal)}</span>` : '')],
      ['Atendente', v => esc(v.atendente || '')], ['Pagamento', v => (v.formas || '').split(',').filter(Boolean).map(f => f === 'canal' ? 'Aplicativo' : FORMAS[f]).join(', ')],
      ['Total', v => brl(v.total), 'num'], ['Situação', v => `<span class="selo ${SELO_STATUS[v.status]}">${v.status}</span>`]], vendas,
      { clicavel: 'id', rodape: `<tr><td colspan="5">${fechadas.length} ${fechadas.length === 1 ? 'venda fechada' : 'vendas fechadas'}</td><td class="num">${brl(fechadas.reduce((s, v) => s + v.total, 0))}</td><td></td></tr>` })}</div>`
      : '<div class="vazio">Nenhuma venda no período.</div>';
    aoClicarLinha($('#fvLista'), id => detalheVenda(id, carregar));
  };
  $('#fvDe').onchange = carregar; $('#fvAte').onchange = carregar;
  $('#fvHoje').onclick = () => { $('#fvDe').value = $('#fvAte').value = hojeISO(); carregar(); };
  $('#fvOntem').onclick = () => { $('#fvDe').value = $('#fvAte').value = diasAtras(1); carregar(); };
  carregar();
};

async function detalheVenda(id, depois) {
  const v = await tentar('GET', '/api/vendas/' + id);
  if (!v) return;
  const dono = ehDono();
  const trilha = dono ? (await api('GET', '/api/registro?venda_id=' + id).catch(() => [])) : [];
  const lucro = dono ? v.total - v.custo - v.pagamentos.filter(p => !p.estornado).reduce((s, p) => s + p.taxa, 0) : 0;
  const colunas = [['Item', i => esc(i.descricao)], ['Qtd', i => qtdTxt(i.quantidade), 'num'], ['Preço', i => brl(i.preco_unit), 'num'], ['Total', i => brl(i.total), 'num']];
  if (dono) colunas.push(['Custo', i => brl(i.custo_total), 'num']);
  const c = abrirModal(`Venda nº ${v.id} · ${v.nome}`, `
    <p><span class="selo ${SELO_STATUS[v.status]}">${v.status}</span> ${esc(nomeTipo(v))} · aberta ${dataBR(v.aberta_em)}${v.fechada_em ? ' · encerrada ' + dataBR(v.fechada_em) : ''}${v.atendente ? ' · ' + esc(v.atendente) : ''}${v.cliente ? ' · cliente ' + esc(v.cliente) : ''}</p>
    ${tabela(colunas, v.itens)}
    <div class="totais solto">
      ${v.desconto ? `<div><span>Desconto</span><span>− ${brl(v.desconto)}</span></div>` : ''}
      ${v.acrescimo ? `<div><span>${v.tipo === 'entrega' ? 'Taxa de entrega' : 'Acréscimo'}</span><span>+ ${brl(v.acrescimo)}</span></div>` : ''}
      <div class="total"><span>Total</span><span class="valor">${brl(v.total)}</span></div>
      ${v.pagamentos.map(p => `<div class="pag ${p.estornado ? 'estornado' : ''}"><span>${p.forma === 'canal' ? esc(v.canal || 'Aplicativo') : FORMAS[p.forma]}${p.cliente ? ' · ' + esc(p.cliente) : ''}${p.devolvido ? ' · devolvido' : ''}</span><span>${brl(p.valor)}${dono && p.taxa ? ` <small>(taxa ${brl(p.taxa)})</small>` : ''}</span></div>`).join('')}
      ${dono && v.status === 'fechada' ? `<div><span>Lucro da venda (sem custos fixos)</span><b>${comSinal(lucro)}</b></div>` : ''}
    </div>${v.observacao ? `<p class="dica">${esc(v.observacao)}</p>` : ''}
    ${trilha.length ? `<h3>O que aconteceu nesta venda</h3>${tabela([['Quando', t => dataBR(t.data)], ['Quem', t => esc(t.usuario || '')], ['O quê', t => `<b>${esc(t.acao)}</b> ${esc(t.detalhe || '')}`]], trilha)}` : ''}
    <div class="modal-acoes">${dono && v.status === 'fechada' ? '<button class="btn perigo-leve" type="button" id="dvCancelar">Cancelar venda</button>' : ''}
      <button class="btn" type="button" id="dvZap">${IC.zap} Recibo</button><button class="btn" type="button" id="dvImp">${IC.impressora} Reimprimir</button><button class="btn primario" type="button" data-fechar>OK</button></div>`, { largo: true });
  $('#dvImp', c).onclick = () => imprimir('/imprimir/venda/' + v.id);
  $('#dvZap', c).onclick = () => recibo(v);
  if ($('#dvCancelar', c)) $('#dvCancelar', c).onclick = async () => {
    const motivo = await perguntar('Cancelar venda nº ' + v.id, 'Motivo', '', { obrigatorio: true, ok: 'Cancelar a venda',
      dica: 'Os itens voltam para o estoque. Se o caixa em que ela entrou já foi fechado, o dinheiro sai como devolução do caixa de hoje.' });
    if (motivo === null) return;
    if (await tentar('POST', `/api/vendas/${v.id}/cancelar`, { motivo })) { fecharTodosModais(); aviso('Venda cancelada.'); depois && depois(); atualizarStatusCaixa(); }
  };
}
