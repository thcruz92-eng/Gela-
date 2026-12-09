'use strict';
/* Gelaê - mercadoria e clientes: produtos, estoque, clientes, fiado e cascos. */

// ================================================================== PRODUTOS (só o dono)
TELAS.produtos = async el => {
  el.innerHTML = `<div class="topo"><h1>Produtos</h1><div class="acoes"><a class="btn" href="#/precos">${IC.precos} Conferir preços</a><button class="btn primario" id="npBt">${IC.mais} Novo produto</button></div></div>
    <div class="filtros"><label style="flex:1;min-width:200px">Buscar<input id="bpBusca" placeholder="Nome ou código de barras"></label>
    <label class="check"><input type="checkbox" id="bpTodos">Mostrar fora de linha</label></div><div id="bpLista"></div>`;
  let produtos = [];
  const desenhar = () => {
    const termo = norm($('#bpBusca').value);
    const lista = produtos.filter(p => !termo || norm(p.nome).includes(termo) || p.codigo_barras === $('#bpBusca').value.trim());
    $('#bpLista').innerHTML = lista.length ? `<div class="cartao">${tabela([
      ['Produto', p => `<b>${esc(p.nome)}</b>${p.ativo ? '' : ' <span class="selo">fora de linha</span>'}${p.vasilhame ? ` <span class="selo fardo">retornável</span>` : ''}${p.codigo_barras ? `<br><small>${esc(p.codigo_barras)}</small>` : ''}`],
      ['Categoria', p => esc(p.categoria || '')], ['Custo', p => brl(p.custo), 'num'], ['Preço', p => brl(p.preco), 'num'],
      ['Sobra', p => p.preco > p.custo ? pct(p.preco - p.custo, p.preco) : `<span class="negativo">${p.custo ? 'prejuízo' : 'sem custo'}</span>`, 'num'],
      ['Fardo', p => p.unidades_caixa > 1 ? `${p.unidades_caixa} un · ${brl(p.preco_caixa || p.preco * p.unidades_caixa)}` : '–', 'num'],
      ['Estoque', p => !p.controla_estoque ? '–' : p.estoque <= p.estoque_minimo ? `<span class="negativo">${qtdTxt(p.estoque)} baixo</span>` : qtdTxt(p.estoque), 'num']], lista, { clicavel: 'id' })}</div>`
      : '<div class="vazio">Nenhum produto. Use <b>Novo produto</b> para começar.</div>';
    aoClicarLinha($('#bpLista'), id => formProduto(produtos.find(p => p.id === id), carregar));
  };
  const carregar = async () => {
    const r = await tentar('GET', '/api/produtos' + ($('#bpTodos').checked ? '?todos=1' : ''));
    if (r) { produtos = r; desenhar(); }
  };
  $('#bpBusca').oninput = desenhar;
  $('#bpTodos').onchange = carregar;
  $('#npBt').onclick = () => formProduto(null, carregar);
  await carregar();
  if (window.innerWidth > 720) $('#bpBusca').focus();
};

async function formProduto(p, depois) {
  const [cats, cascos] = await Promise.all([tentar('GET', '/api/categorias'), tentar('GET', '/api/vasilhames')]);
  if (!cats || !cascos) return;
  const novo = !p;
  p = p || { nome: '', preco: 0, custo: 0, unidades_caixa: 1, preco_caixa: 0, estoque_minimo: 0, controla_estoque: 1, ativo: 1, unidade: 'un' };
  const c = abrirModal(novo ? 'Novo produto' : 'Editar produto', `<form>
    <label>Nome<input id="fpNome" value="${esc(p.nome)}" autofocus required placeholder="Ex.: Heineken Long Neck 330ml"></label>
    <div class="grade-campos">
      <label>Categoria<input id="fpCat" list="fpCats" value="${esc(p.categoria || '')}" placeholder="Ex.: Cervejas">
        <datalist id="fpCats">${cats.map(x => `<option value="${esc(x.nome)}">`).join('')}</datalist></label>
      <label>Código de barras<input id="fpCod" value="${esc(p.codigo_barras || '')}" placeholder="Passe o leitor aqui"></label>
    </div>
    <div class="grade-campos">
      <label>Custo da unidade (R$)<input id="fpCusto" inputmode="decimal" value="${reaisTxt(p.custo)}"></label>
      <label>Preço de venda da unidade (R$)<input id="fpPreco" inputmode="decimal" value="${reaisTxt(p.preco)}"></label>
    </div>
    <p class="dica" id="fpMargem"></p>
    <div class="grade-campos">
      <label>Unidades no fardo / caixa<input id="fpCx" inputmode="numeric" value="${p.unidades_caixa}"></label>
      <label>Preço do fardo fechado (R$)<input id="fpPrecoCx" inputmode="decimal" value="${p.preco_caixa ? reaisTxt(p.preco_caixa) : ''}" placeholder="vazio = unidade × quantidade"></label>
    </div>
    <div class="grade-campos">
      ${novo ? '<label>Estoque de hoje (unidades)<input id="fpEst" inputmode="decimal" value="0"></label>' : ''}
      <label>Avisar quando o estoque chegar a<input id="fpMin" inputmode="decimal" value="${qtdTxt(p.estoque_minimo)}"></label>
    </div>
    <div class="grade-campos">
      <label>Casco retornável<select id="fpCasco"><option value="">Não é retornável</option>${cascos.map(x => `<option value="${x.id}" ${p.vasilhame_id === x.id ? 'selected' : ''}>${esc(x.nome)}</option>`).join('')}</select></label>
      <label>Margem só deste produto (%)<input id="fpMg" inputmode="decimal" value="${p.margem ?? ''}" placeholder="vazio = a da categoria"></label>
    </div>
    <label class="check"><input type="checkbox" id="fpControla" ${p.controla_estoque ? 'checked' : ''}>Controlar o estoque deste produto</label>
    ${novo ? '' : `<label class="check"><input type="checkbox" id="fpAtivo" ${p.ativo ? 'checked' : ''}>Produto à venda (desmarque para tirar de linha)</label>`}
    <p class="dica">O custo se atualiza sozinho a cada entrada de mercadoria (custo médio). O preço certo para cobrir as contas e dar lucro está na tela Preços.</p>
    <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Salvar</button></div></form>`, { largo: true });
  const margem = () => {
    const custo = lerReais($('#fpCusto', c).value), preco = lerReais($('#fpPreco', c).value);
    $('#fpMargem', c).innerHTML = preco > 0 ? `Sobra por unidade (antes das contas da loja): <b>${comSinal(preco - custo)}</b> · ${pct(preco - custo, preco)} do preço` : '';
  };
  $('#fpCusto', c).oninput = margem; $('#fpPreco', c).oninput = margem; margem();
  $('form', c).onsubmit = async e => {
    e.preventDefault();
    const dados = {
      nome: $('#fpNome', c).value, categoria: $('#fpCat', c).value, codigo_barras: $('#fpCod', c).value,
      custo: lerReais($('#fpCusto', c).value), preco: lerReais($('#fpPreco', c).value),
      unidades_caixa: Math.max(1, parseInt($('#fpCx', c).value) || 1), preco_caixa: lerReais($('#fpPrecoCx', c).value),
      estoque_minimo: lerQtd($('#fpMin', c).value) || 0, controla_estoque: $('#fpControla', c).checked,
      ativo: novo ? true : $('#fpAtivo', c).checked, unidade: p.unidade,
      vasilhame_id: Number($('#fpCasco', c).value) || null, margem: lerPct($('#fpMg', c).value),
    };
    if (novo) dados.estoque_inicial = lerQtd($('#fpEst', c).value) || 0;
    if ([dados.custo, dados.preco, dados.preco_caixa].some(isNaN)) return aviso('Confira os valores em reais.', 'erro');
    const r = novo ? await tentar('POST', '/api/produtos', dados) : await tentar('PUT', '/api/produtos/' + p.id, dados);
    if (r) { fecharModal(); aviso('Produto salvo.'); depois && depois(); }
  };
}

// ================================================================== ESTOQUE
let abaEstoque = 'comprar';
TELAS.estoque = async el => {
  const produtos = await tentar('GET', '/api/produtos');
  if (!produtos) return;
  el.innerHTML = `<div class="topo"><h1>Estoque</h1></div>
    ${abas([['comprar', 'O que comprar'], ['entrada', 'Chegou mercadoria'], ['ajuste', 'Contagem e perdas'], ['validade', 'Validade'], ['posicao', 'Posição'], ['movimentos', 'Movimentos']], abaEstoque)}
    <div id="abaCorpo"></div>`;
  $$('.abas button', el).forEach(b => b.onclick = () => { abaEstoque = b.dataset.aba; TELAS.estoque(el); });
  const corpo = $('#abaCorpo');
  await ({ comprar: abaComprar, entrada: abaEntrada, ajuste: abaAjuste, validade: abaValidade, posicao: abaPosicao, movimentos: abaMovimentos }[abaEstoque])(corpo, produtos);
};

const selProduto = (container, produtos, aoEscolher) => seletor(container, produtos, aoEscolher, {
  dica: 'Digite o nome ou passe o código', extra: (p, t) => p.codigo_barras === t,
  linha2: p => (p.custo !== undefined ? brl(p.custo) + ' · ' : '') + 'estoque ' + qtdTxt(p.estoque) });

let diasCompra = 7;
async function abaComprar(corpo) {
  const r = await tentar('GET', '/api/estoque/comprar?dias=' + diasCompra);
  if (!r) return;
  const dono = ehDono();
  const colunas = [['Produto', p => `<b>${esc(p.nome)}</b>`], ['Tem', p => qtdTxt(p.estoque), 'num'], ['Vende por dia', p => qtdTxt(p.vende_por_dia), 'num'],
    ['Dura', p => p.dura_dias ? qtdTxt(p.dura_dias) + ' dias' : '<span class="negativo">acabou</span>', 'num'],
    ['Comprar', p => `<b>${p.caixas ? `${p.caixas} ${p.caixas === 1 ? 'fardo' : 'fardos'}` : qtdTxt(p.comprar) + ' un'}</b>${p.caixas ? ` <small>(${qtdTxt(p.comprar)} un)</small>` : ''}`, 'num']];
  if (dono) colunas.push(['Valor estimado', p => brl(p.valor), 'num']);
  const texto = () => `Lista de compras - ${estado.config.nome_loja || 'Gelaê'} (${dataBR(hojeISO())})\n` + r.itens.map(p => `- ${p.nome}: ${p.caixas ? p.caixas + ' fardo(s) de ' + p.unidades_caixa : qtdTxt(p.comprar) + ' un'}`).join('\n');
  corpo.innerHTML = `<div class="filtros"><div><div class="rotulo">Comprar para durar</div><div class="chips">${[3, 7, 15, 30].map(d => `<button class="chip ${diasCompra === d ? 'ativo' : ''}" data-d="${d}">${d} dias</button>`).join('')}</div></div>
    ${r.itens.length ? `<button class="btn" id="lcCopiar">Copiar lista</button><button class="btn" id="lcZap">${IC.zap} Mandar pelo WhatsApp</button>` : ''}</div>
    ${r.itens.length ? `<div class="cartao">${tabela(colunas, r.itens, { rodape: dono ? `<tr><td colspan="5">Total estimado da compra</td><td class="num">${brl(r.total)}</td></tr>` : '' })}</div>
      <p class="dica">Conta feita com o que vendeu nos últimos 30 dias e com o estoque mínimo de cada produto. Produto novo, sem venda ainda, só entra pela regra do mínimo.</p>`
      : '<div class="vazio">Nada para comprar agora: o estoque cobre o período escolhido.</div>'}`;
  $$('[data-d]', corpo).forEach(b => b.onclick = () => { diasCompra = Number(b.dataset.d); abaComprar(corpo); });
  if ($('#lcCopiar')) $('#lcCopiar').onclick = () => copiarTexto(texto());
  if ($('#lcZap')) $('#lcZap').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(texto()), '_blank', 'noopener');
}

function abaEntrada(corpo, produtos) {
  const dono = ehDono();
  corpo.innerHTML = `<form class="cartao" id="enForm">
    <div class="grade-campos"><label>Fornecedor<input id="enForn" placeholder="Ex.: Ambev, Atacadão"></label>
    <label>Data da compra<input type="date" id="enData" value="${hojeISO()}"></label>
    <label>Nota / pedido<input id="enObs" placeholder="Nº da nota (opcional)"></label></div>
    <h3>Produtos que chegaram</h3><div id="enLinhas"></div>
    <button type="button" class="btn" id="enMais">${IC.mais} Outro produto</button>
    <div class="grade-campos" style="margin-top:14px"><label>Frete e outros custos da compra (R$)<input id="enFrete" inputmode="decimal" placeholder="0,00"></label>
    ${dono ? `<label>Vai pagar depois? Vencimento do boleto<input type="date" id="enVenc"></label>` : ''}</div>
    <p class="dica">Quantidade em <b>unidades</b>; para lançar em fardos, escreva "5 cx". O frete é dividido entre os produtos e entra no custo.${dono ? ' Com vencimento, a compra vira uma conta a pagar.' : ''}</p>
    <div class="topo" style="margin:8px 0 0"><b id="enTotal">Total: ${brl(0)}</b><button class="btn primario">Registrar entrada</button></div></form>`;
  const linhas = [];
  const total = () => {
    const t = linhas.reduce((s, l) => s + Math.round((l.qtd || 0) * (l.custo || 0)), 0) + (lerReais($('#enFrete').value) || 0);
    $('#enTotal').textContent = 'Total: ' + brl(t);
  };
  const novaLinha = () => {
    const l = { produto: null, qtd: 0, custo: 0 };
    linhas.push(l);
    const div = document.createElement('div');
    div.className = 'linha-entrada';
    div.innerHTML = `<label>Produto<div class="sel"></div></label>
      <label><span class="rq">Quantidade</span><input class="q" inputmode="text"></label>
      <label>Custo unitário<input class="cu" inputmode="decimal"></label>
      <label>Total da linha<input class="ct" inputmode="decimal"></label>
      <label>Validade<input class="va" type="date"></label>
      <button type="button" class="btn leve quadrado" aria-label="Tirar esta linha" title="Tirar esta linha">${IC.x}</button>`;
    $('#enLinhas').append(div);
    const q = $('.q', div), cu = $('.cu', div), ct = $('.ct', div);
    const inp = selProduto($('.sel', div), produtos, p => {
      l.produto = p;
      if (!p) return;
      if (!cu.value && p.custo) { cu.value = reaisTxt(p.custo); l.custo = p.custo; }
      $('.rq', div).textContent = p.unidades_caixa > 1 ? `Quantidade (cx = ${p.unidades_caixa})` : 'Quantidade';
      q.focus();
    });
    q.oninput = () => {
      const t = q.value.trim().toLowerCase();
      const m = t.match(/^(\d+(?:[.,]\d+)?)\s*(cx|fardos?|caixas?)$/);
      l.qtd = m && l.produto ? lerQtd(m[1]) * l.produto.unidades_caixa : lerQtd(t);
      if (l.qtd && l.custo) ct.value = reaisTxt(Math.round(l.qtd * l.custo));
      total();
    };
    q.onblur = () => { if (l.qtd) q.value = qtdTxt(l.qtd); };
    cu.oninput = () => { l.custo = lerReais(cu.value); if (l.qtd) ct.value = reaisTxt(Math.round(l.qtd * l.custo)); total(); };
    ct.oninput = () => { if (l.qtd) { l.custo = Math.round(lerReais(ct.value) / l.qtd); cu.value = reaisTxt(l.custo); } total(); };
    $('button.leve', div).onclick = () => { linhas.splice(linhas.indexOf(l), 1); div.remove(); total(); };
    l.validade = () => $('.va', div).value;
    inp.focus();
  };
  $('#enMais').onclick = novaLinha;
  $('#enFrete').oninput = total;
  novaLinha();
  $('#enForm').onsubmit = async e => {
    e.preventDefault();
    const validas = linhas.filter(l => l.produto);
    if (!validas.length) return aviso('Escolha pelo menos um produto.', 'erro');
    if (validas.some(l => !(l.qtd > 0) || isNaN(l.custo))) return aviso('Confira quantidade e custo de cada produto.', 'erro');
    const r = await tentar('POST', '/api/estoque/entrada', {
      fornecedor: $('#enForn').value, data: $('#enData').value, observacao: $('#enObs').value, frete: lerReais($('#enFrete').value) || 0,
      vencimento: $('#enVenc')?.value || null,
      itens: validas.map(l => ({ produto_id: l.produto.id, quantidade: l.qtd, custo_unit: l.custo, validade: l.validade() || null })),
    });
    if (r) { aviso(`Entrada registrada: ${brl(r.total)}.`); TELAS.estoque($('#conteudo')); }
  };
}

function abaAjuste(corpo, produtos) {
  corpo.innerHTML = `<form class="cartao" id="ajeForm" style="max-width:560px">
    <label>Produto<div id="ajeSel"></div></label><p class="dica" id="ajeInfo"></p>
    <div class="chips" style="margin-bottom:12px"><button type="button" class="chip ativo" data-t="contagem">Contei a prateleira</button>
      <button type="button" class="chip" data-t="perda">Quebrou, venceu ou foi consumido</button></div>
    <label><span id="ajeRot">Quantidade contada (unidades)</span><input id="ajeQtd" inputmode="decimal"></label>
    <label>Motivo / observação<input id="ajeMotivo"></label>
    <button class="btn primario">Registrar</button></form>`;
  let produto = null, tipo = 'contagem';
  selProduto($('#ajeSel'), produtos, p => { produto = p; $('#ajeInfo').textContent = p ? `No sistema: ${qtdTxt(p.estoque)} unidades` : ''; if (p) $('#ajeQtd').focus(); });
  $$('[data-t]', corpo).forEach(b => b.onclick = () => {
    tipo = b.dataset.t;
    $$('[data-t]', corpo).forEach(x => x.classList.toggle('ativo', x === b));
    $('#ajeRot').textContent = tipo === 'contagem' ? 'Quantidade contada (unidades)' : 'Quantidade perdida (unidades)';
  });
  $('#ajeForm').onsubmit = async e => {
    e.preventDefault();
    if (!produto) return aviso('Escolha o produto.', 'erro');
    if (!$('#ajeQtd').value.trim()) return aviso('Informe a quantidade.', 'erro');
    const r = await tentar('POST', '/api/estoque/ajuste', { produto_id: produto.id, tipo, quantidade: lerQtd($('#ajeQtd').value), motivo: $('#ajeMotivo').value });
    if (r) { aviso(`${r.nome}: estoque agora ${qtdTxt(r.estoque)}.`); TELAS.estoque($('#conteudo')); }
  };
}

async function abaValidade(corpo) {
  const lista = await tentar('GET', '/api/estoque/vencendo');
  if (!lista) return;
  corpo.innerHTML = lista.length ? `<div class="cartao">${tabela([['Produto', v => `<b>${esc(v.nome)}</b>`],
    ['Validade', v => `${dataBR(v.validade)} ${v.vencido ? '<span class="selo alerta">vencido</span>' : `<span class="selo aberta">faltam ${diasAte(v.validade)} dias</span>`}`],
    ['Quantidade provável', v => qtdTxt(v.quantidade), 'num'], ['Comprado em', v => dataBR(v.comprado_em)]], lista)}</div>
    <p class="dica">Conta pela ordem de chegada: o que entrou primeiro sai primeiro. Confira na prateleira e, se venceu, dê baixa em Contagem e perdas.</p>`
    : `<div class="vazio">Nenhum produto com validade nos próximos ${esc(estado.config.validade_alerta_dias || 30)} dias.<br><small>A validade é informada na entrada da mercadoria.</small></div>`;
}

function abaPosicao(corpo, produtos) {
  const dono = ehDono();
  const ctrl = produtos.filter(p => p.controla_estoque);
  const valor = ctrl.reduce((s, p) => s + Math.max(p.estoque, 0) * (p.custo || 0), 0);
  const venda = ctrl.reduce((s, p) => s + Math.max(p.estoque, 0) * p.preco, 0);
  const colunas = [['Produto', p => esc(p.nome)], ['Estoque', p => p.estoque <= p.estoque_minimo ? `<span class="negativo">${qtdTxt(p.estoque)} baixo</span>` : qtdTxt(p.estoque), 'num'],
    ['Fardos', p => p.unidades_caixa > 1 ? qtdTxt(Math.floor(p.estoque / p.unidades_caixa)) + ' + ' + qtdTxt(p.estoque % p.unidades_caixa) + ' un' : '–', 'num'], ['Mínimo', p => qtdTxt(p.estoque_minimo), 'num']];
  if (dono) colunas.push(['Custo', p => brl(p.custo), 'num'], ['Valor', p => brl(Math.max(p.estoque, 0) * p.custo), 'num']);
  corpo.innerHTML = `<div class="numeros">${dono ? `<div class="numero"><span>Dinheiro parado em estoque (a custo)</span><b>${brl(valor)}</b></div>` : ''}
    <div class="numero"><span>Vale na prateleira (a preço de venda)</span><b>${brl(venda)}</b></div><div class="numero"><span>Produtos</span><b>${ctrl.length}</b></div></div>
    <div class="cartao">${tabela(colunas, ctrl)}</div>`;
}

async function abaMovimentos(corpo) {
  const movs = await tentar('GET', '/api/estoque/movimentos?limite=300');
  if (!movs) return;
  const nomes = { inicial: 'Estoque inicial', entrada: 'Entrada', venda: 'Venda', estorno: 'Devolvido', ajuste: 'Contagem', perda: 'Perda' };
  corpo.innerHTML = movs.length ? `<div class="cartao">${tabela([['Quando', m => dataBR(m.data)], ['Produto', m => esc(m.produto)], ['Tipo', m => nomes[m.tipo] || m.tipo],
    ['Qtd', m => `<span class="${m.quantidade < 0 ? 'negativo' : 'positivo'}">${m.quantidade > 0 ? '+' : '−'} ${qtdTxt(Math.abs(m.quantidade))}</span>`, 'num'],
    ['Quem', m => esc(m.quem || '')], ['Obs.', m => esc(m.observacao || m.referencia || '')]], movs)}</div>` : '<div class="vazio">Nenhum movimento ainda.</div>';
}

// ================================================================== CLIENTES, FIADO E CASCOS
let abaClientes = 'devendo';
TELAS.clientes = async el => {
  el.innerHTML = `<div class="topo"><h1>Clientes e fiado</h1><div class="acoes"><button class="btn primario" id="ncBt">${IC.mais} Novo cliente</button></div></div>
    ${abas([['devendo', 'Quem deve'], ['todos', 'Todos os clientes'], ['cascos', 'Cascos na rua']], abaClientes)}<div id="clCorpo"></div>`;
  $$('.abas button', el).forEach(b => b.onclick = () => { abaClientes = b.dataset.aba; TELAS.clientes(el); });
  $('#ncBt').onclick = () => formCliente(null, recarregar);
  const corpo = $('#clCorpo');
  if (abaClientes === 'cascos') {
    const lista = await tentar('GET', '/api/cascos');
    if (!lista) return;
    corpo.innerHTML = lista.length ? `<div class="cartao">${tabela([['Cliente', x => `<b>${esc(x.cliente)}</b>${x.telefone ? `<br><small>${esc(x.telefone)}</small>` : ''}`], ['Casco', x => esc(x.vasilhame)],
      ['Quantidade', x => qtdTxt(x.saldo), 'num'], ['Desde', x => dataBR(x.desde).slice(0, 10)], ['Vale', x => x.valor ? brl(x.valor * x.saldo) : '–', 'num']], lista, { clicavel: 'cliente_id' })}</div>`
      : '<div class="vazio">Nenhum casco emprestado.<br><small>Quando o cliente leva retornável sem trazer o casco, anote na conta dele.</small></div>';
    aoClicarLinha(corpo, id => detalheCliente(id, recarregar));
    return;
  }
  const lista = await tentar('GET', '/api/clientes' + (abaClientes === 'devendo' ? '?devendo=1' : ''));
  if (!lista) return;
  const soFiado = abaClientes === 'devendo' ? lista.filter(c => c.devendo > 0) : lista;
  const total = soFiado.reduce((s, c) => s + Math.max(c.devendo, 0), 0);
  corpo.innerHTML = `${abaClientes === 'devendo' ? `<div class="numeros"><div class="numero destaque"><span>Fiado a receber</span><b>${brl(total)}</b><small>${soFiado.length} ${soFiado.length === 1 ? 'cliente' : 'clientes'}</small></div></div>`
    : `<div class="filtros"><label style="flex:1">Buscar<input id="clBusca" placeholder="Nome ou telefone"></label></div>`}<div id="clLista"></div>`;
  const desenhar = () => {
    const t = norm($('#clBusca')?.value || '');
    const filtrada = soFiado.filter(c => !t || norm(c.nome).includes(t) || soDigitos(c.telefone).includes(soDigitos(t) || 'x'));
    $('#clLista').innerHTML = filtrada.length ? `<div class="cartao">${tabela([['Cliente', c => `<b>${esc(c.nome)}</b>${c.telefone ? `<br><small>${esc(c.telefone)}</small>` : ''}`],
      ['Bairro', c => esc(c.bairro || '')], ['Deve', c => c.devendo > 0 ? `<b>${brl(c.devendo)}</b>` : '–', 'num'],
      ['Desde', c => c.devendo > 0 && c.fiado_desde ? `${dataBR(c.fiado_desde).slice(0, 10)}<br><small>${tempoDesde(c.fiado_desde)}</small>` : ''],
      ['Limite', c => c.limite_fiado ? (c.devendo > c.limite_fiado ? `<span class="negativo">${brl(c.limite_fiado)} passou</span>` : brl(c.limite_fiado)) : '–', 'num'],
      ['Cascos', c => c.cascos > 0 ? qtdTxt(c.cascos) : '–', 'num']], filtrada, { clicavel: 'id' })}</div>`
      : `<div class="vazio">${abaClientes === 'devendo' ? 'Ninguém devendo. Fiado em dia.' : 'Nenhum cliente encontrado.'}</div>`;
    aoClicarLinha($('#clLista'), id => detalheCliente(id, recarregar));
  };
  if ($('#clBusca')) $('#clBusca').oninput = desenhar;
  desenhar();
};

async function formCliente(cli, depois) {
  const bairros = await tentar('GET', '/api/bairros');
  if (!bairros) return;
  const dono = ehDono();
  const c = abrirModal(cli ? 'Editar cliente' : 'Novo cliente', `<form>
    <label>Nome<input id="fcNome" value="${esc(cli?.nome || '')}" required autofocus placeholder="Ex.: João da oficina"></label>
    <div class="grade-campos"><label>WhatsApp / telefone<input id="fcTel" inputmode="tel" value="${esc(cli?.telefone || '')}"></label>
    <label>Bairro<select id="fcBairro"><option value=""></option>${bairros.map(b => `<option value="${b.id}" ${cli?.bairro_id === b.id ? 'selected' : ''}>${esc(b.nome)}</option>`).join('')}</select></label></div>
    <label>Endereço<input id="fcEnd" value="${esc(cli?.endereco || '')}"></label>
    ${dono ? `<label>Limite de fiado (R$)<input id="fcLim" inputmode="decimal" value="${cli?.limite_fiado ? reaisTxt(cli.limite_fiado) : ''}" placeholder="vazio = sem limite"></label>
      <p class="dica">Passando do limite, só o dono libera o fiado.</p>` : ''}
    <label>Observação<input id="fcObs" value="${esc(cli?.observacao || '')}"></label>
    <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Salvar</button></div></form>`);
  $('form', c).onsubmit = async e => {
    e.preventDefault();
    const dados = { nome: $('#fcNome', c).value, telefone: $('#fcTel', c).value, endereco: $('#fcEnd', c).value, bairro_id: Number($('#fcBairro', c).value) || null,
      observacao: $('#fcObs', c).value, limite_fiado: dono ? lerReais($('#fcLim', c).value) : (cli?.limite_fiado || 0) };
    if (isNaN(dados.limite_fiado)) return aviso('Limite inválido.', 'erro');
    const r = await tentar(cli ? 'PUT' : 'POST', '/api/clientes' + (cli ? '/' + cli.id : ''), dados);
    if (r) { fecharModal(); aviso('Cliente salvo.'); depois && depois(r); }
  };
}

async function detalheCliente(id, depois) {
  const cli = await tentar('GET', '/api/clientes/' + id);
  if (!cli) return;
  const dono = ehDono();
  const reabrir = () => { fecharModal(); detalheCliente(id, depois); };
  const cobranca = `Olá, ${cli.nome}! Aqui é do ${estado.config.nome_loja || 'Gelaê'}. Sua conta em aberto está em ${brl(cli.devendo)}.` +
    (estado.config.chave_pix ? ` Chave Pix: ${estado.config.chave_pix}.` : '') + ' Obrigado!';
  const c = abrirModal(cli.nome, `
    <p>${[cli.telefone, cli.endereco, cli.bairro].filter(Boolean).map(esc).join(' · ') || '<small>Sem telefone nem endereço.</small>'}${cli.observacao ? `<br><small>${esc(cli.observacao)}</small>` : ''}</p>
    <div class="numeros"><div class="numero ${cli.devendo > 0 ? 'destaque' : ''}"><span>Deve no fiado</span><b>${brl(cli.devendo)}</b>${cli.limite_fiado ? `<small>limite ${brl(cli.limite_fiado)}</small>` : ''}</div>
      <div class="numero"><span>Cascos com ele</span><b>${qtdTxt(cli.cascos.reduce((s, x) => s + x.saldo, 0))}</b><small>${cli.cascos.map(x => `${qtdTxt(x.saldo)} ${esc(x.nome)}`).join(', ') || 'nenhum'}</small></div></div>
    <div class="linha-botoes" style="margin-bottom:16px">
      ${cli.devendo > 0 ? `<button class="btn receber" type="button" id="dcReceber">Receber fiado</button><button class="btn" type="button" id="dcCobrar">${IC.zap} Cobrar</button>` : ''}
      <button class="btn" type="button" id="dcEmprestar">${IC.casco} Emprestar casco</button>
      ${cli.cascos.length ? `<button class="btn" type="button" id="dcDevolver">Devolveu casco</button>` : ''}
      <button class="btn" type="button" id="dcEditar">${IC.lapis} Editar</button>
    </div>
    <h3>Fiado: compras e pagamentos</h3>
    ${cli.extrato.length ? tabela([['Quando', x => dataBR(x.data)], ['O quê', x => x.tipo === 'fiado' ? `Comprou fiado <small>${esc(x.descricao || '')} (venda nº ${x.venda_id})</small>` : `Pagou em ${FORMAS[x.forma]}`],
      ['Valor', x => x.tipo === 'fiado' ? `<span class="negativo">+ ${brl(x.valor)}</span>` : `<span class="positivo">− ${brl(x.valor)}</span>`, 'num'],
      ['', x => dono && x.tipo === 'recebido' ? `<button class="link" type="button" data-estorno="${x.id}">desfazer</button>` : '']], cli.extrato)
      : '<p class="dica">Nunca comprou fiado.</p>'}
    <div class="modal-acoes">${dono ? `<button class="btn perigo-leve" type="button" id="dcRemover">Apagar cliente</button>` : ''}<button class="btn primario" type="button" data-fechar>OK</button></div>`, { largo: true, aoFechar: depois });
  const semDepois = () => { pilhaModais[pilhaModais.length - 1].aoFechar = null; };
  if ($('#dcReceber', c)) $('#dcReceber', c).onclick = async () => {
    if (!(await garantirCaixa())) return;
    const m = abrirModal('Receber fiado · ' + cli.nome, `<form><div class="receber-total">Deve<b>${brl(cli.devendo)}</b></div>
      <div class="formas" style="grid-template-columns:repeat(4,1fr)">${FORMAS_CAIXA.map(f => `<button type="button" class="forma" data-forma="${f}">${FORMAS[f]}</button>`).join('')}</div>
      <label>Valor que ele pagou agora<input id="rfValor" class="dinheiro" inputmode="decimal" value="${reaisTxt(cli.devendo)}"></label>
      <p class="dica">Pode receber só uma parte. O dinheiro entra no caixa de hoje.</p>
      <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn receber" id="rfOk" disabled>Confirmar recebimento</button></div></form>`);
    let forma = null;
    $$('.forma', m).forEach(b => b.onclick = () => { forma = b.dataset.forma; $$('.forma', m).forEach(x => x.classList.toggle('ativo', x === b)); $('#rfOk', m).disabled = false; $('#rfValor', m).focus(); });
    $('form', m).onsubmit = async e => {
      e.preventDefault();
      if (!forma) return;
      if (await tentar('POST', `/api/clientes/${id}/receber`, { forma, valor: lerReais($('#rfValor', m).value) })) {
        fecharModal(); aviso('Fiado recebido.'); atualizarStatusCaixa(); semDepois(); reabrir();
      }
    };
  };
  if ($('#dcCobrar', c)) $('#dcCobrar', c).onclick = () => {
    if (soDigitos(cli.telefone).length >= 10) window.open(linkZap(cli.telefone, cobranca), '_blank', 'noopener');
    else { copiarTexto(cobranca); aviso('Cliente sem WhatsApp cadastrado: a mensagem foi copiada.'); }
  };
  $('#dcEmprestar', c).onclick = async () => { if (await anotarCascos(null, cli.nome)) { semDepois(); reabrir(); } };
  if ($('#dcDevolver', c)) $('#dcDevolver', c).onclick = () => {
    const m = abrirModal('Devolveu casco · ' + cli.nome, `<form>
      <label>Tipo de casco<select id="dvTipo">${cli.cascos.map(x => `<option value="${x.vasilhame_id}" data-s="${x.saldo}">${esc(x.nome)} (está com ${qtdTxt(x.saldo)})</option>`).join('')}</select></label>
      <label>Quantos devolveu<input id="dvQtd" inputmode="decimal" value="${qtdTxt(cli.cascos[0].saldo)}"></label>
      <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Registrar devolução</button></div></form>`);
    $('#dvTipo', m).onchange = () => { $('#dvQtd', m).value = qtdTxt(Number($('#dvTipo', m).selectedOptions[0].dataset.s)); };
    $('form', m).onsubmit = async e => {
      e.preventDefault();
      if (await tentar('POST', '/api/cascos', { tipo: 'receber', cliente_id: id, vasilhame_id: Number($('#dvTipo', m).value), quantidade: lerQtd($('#dvQtd', m).value) })) {
        fecharModal(); aviso('Devolução registrada.'); semDepois(); reabrir();
      }
    };
  };
  $('#dcEditar', c).onclick = () => formCliente(cli, () => { semDepois(); reabrir(); });
  $$('[data-estorno]', c).forEach(b => b.onclick = async () => {
    if (!(await confirmar('Desfazer recebimento', 'Desfazer este recebimento de fiado? O valor volta a constar como dívida.', 'Desfazer', true))) return;
    if (await tentar('DELETE', '/api/recebimentos/' + b.dataset.estorno)) { atualizarStatusCaixa(); semDepois(); reabrir(); }
  });
  if ($('#dcRemover', c)) $('#dcRemover', c).onclick = async () => {
    if (!(await confirmar('Apagar cliente', `Apagar <b>${esc(cli.nome)}</b> da lista? As vendas antigas continuam no histórico.`, 'Apagar', true))) return;
    if (await tentar('DELETE', '/api/clientes/' + id)) { fecharModal(); aviso('Cliente apagado.'); }
  };
}
