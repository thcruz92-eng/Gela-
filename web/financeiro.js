'use strict';
/* Gelaê - dinheiro: caixa, contas e despesas, preços e lucro. */

// ================================================================== CAIXA
function formDespesa(depois, soGaveta = false) {
  const cats = estado.painel?.categorias_despesa || ['Outros'];
  const m = abrirModal(soGaveta ? 'Despesa paga com dinheiro da gaveta' : 'Nova despesa', `<form>
    <div class="grade-campos">${soGaveta ? '' : `<label>Data<input type="date" id="ndData" value="${hojeISO()}"></label>`}
    <label>Tipo de despesa<select id="ndCat">${cats.map(x => `<option>${esc(x)}</option>`).join('')}</select></label></div>
    <label>Descrição<input id="ndDesc" placeholder="Ex.: 10 sacos de gelo"></label>
    <label>Valor (R$)<input id="ndValor" class="dinheiro" inputmode="decimal" autofocus></label>
    ${soGaveta ? '<p class="dica">O valor sai do dinheiro esperado na gaveta.</p>'
      : `<label class="check"><input type="checkbox" id="ndCaixa" ${estado.caixa ? '' : 'disabled'}>Paguei com dinheiro da gaveta do caixa</label>`}
    <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Lançar despesa</button></div></form>`);
  $('form', m).onsubmit = async e => {
    e.preventDefault();
    const r = await tentar('POST', '/api/despesas', { data: soGaveta ? hojeISO() : $('#ndData', m).value, categoria: $('#ndCat', m).value,
      descricao: $('#ndDesc', m).value, valor: lerReais($('#ndValor', m).value), saiu_do_caixa: soGaveta || $('#ndCaixa', m).checked });
    if (r) { fecharModal(); aviso('Despesa lançada.'); atualizarStatusCaixa(); depois && depois(); }
  };
}

TELAS.caixa = async el => {
  const dono = ehDono();
  const [r, hist] = await Promise.all([tentar('GET', '/api/caixa'), dono ? tentar('GET', '/api/caixas') : []]);
  if (!r || !hist) return;
  estado.caixa = r.caixa;
  const c = r.caixa;
  const cego = c?.cego;
  const historico = hist.filter(h => h.fechado_em);
  const nomeMov = { sangria: 'Retirada', reforco: 'Reforço', devolucao: 'Devolução de venda cancelada' };
  const linhaGaveta = (rot, v, sinalTxt) => v ? `<tr><td>${rot}</td><td class="num">${sinalTxt} ${brl(v)}</td></tr>` : '';
  el.innerHTML = `<div class="topo"><div><h1>Caixa</h1>${c ? `<small>Aberto ${dataBR(c.aberto_em)}${c.aberto_por_nome ? ' por ' + esc(c.aberto_por_nome) : ''} · ${c.vendas} ${c.vendas === 1 ? 'venda fechada' : 'vendas fechadas'}</small>` : ''}</div>
    ${c ? `<div class="acoes"><button class="btn" id="cxSangria">Retirar dinheiro</button><button class="btn" id="cxReforco">Colocar troco</button>
      <button class="btn" id="cxDespesa">Despesa da gaveta</button><button class="btn escuro" id="cxFechar">Fechar o caixa</button></div>` : ''}</div>
    ${c && r.comandas_abertas ? `<div class="alerta-caixa">${IC.alerta}<div><b>${r.comandas_abertas} ${r.comandas_abertas === 1 ? 'comanda ainda aberta' : 'comandas ainda abertas'}.</b> Receba antes de fechar, ou elas ficam para o próximo caixa.</div></div>` : ''}
    ${!c ? `<form class="cartao" id="cxAbrir" style="max-width:440px"><h3>O caixa está fechado</h3>
      <label>Dinheiro de troco que está na gaveta (R$)<input id="cxValor" class="dinheiro" inputmode="decimal" placeholder="0,00" autofocus></label>
      <button class="btn primario grande">Abrir o caixa</button></form>`
    : cego ? `<div class="gaveta"><div><div class="rotulo">Conferência do caixa</div><div class="g-valor">Conte a gaveta</div>
        <small>Na hora de fechar, conte o dinheiro e informe o valor. O sistema confere sozinho.</small></div><div></div></div>`
    : `<div class="gaveta"><div><div class="rotulo">Deve ter na gaveta agora</div><div class="g-valor">${brl(c.esperado_dinheiro)}</div><small>só dinheiro em espécie</small></div>
        <table><tbody>
          ${linhaGaveta('Troco da abertura', c.valor_abertura, '+')}
          ${linhaGaveta('Vendas em dinheiro', c.formas.dinheiro.valor, '+')}
          ${linhaGaveta('Fiado recebido em dinheiro', c.fiado_recebido.dinheiro, '+')}
          ${linhaGaveta('Troco colocado', c.reforcos, '+')}
          ${linhaGaveta('Retiradas', c.sangrias, '−')}
          ${linhaGaveta('Despesas pagas da gaveta', c.despesas, '−')}
          ${linhaGaveta('Devoluções de venda cancelada', c.devolucoes.dinheiro, '−')}
          <tr><td>Na gaveta</td><td class="num">${brl(c.esperado_dinheiro)}</td></tr></tbody></table></div>
      <div class="numeros">
        ${FORMAS_CAIXA.map(k => `<div class="numero"><span>${FORMAS[k]}</span><b>${brl(c.formas[k].valor)}</b><small>${c.formas[k].quantidade} ${c.formas[k].quantidade === 1 ? 'pagamento' : 'pagamentos'}</small></div>`).join('')}
        <div class="numero"><span>Recebido no total</span><b>${brl(c.total_recebido)}</b><small>${c.fiado_recebido_total ? 'inclui ' + brl(c.fiado_recebido_total) + ' de fiado antigo' : 'dinheiro, Pix e cartões'}</small></div>
        <div class="numero"><span>Vendido fiado</span><b>${brl(c.formas.fiado.valor)}</b><small>ainda não é dinheiro</small></div>
        ${c.formas.canal.valor ? `<div class="numero"><span>Aplicativos</span><b>${brl(c.formas.canal.valor)}</b><small>o aplicativo repassa depois</small></div>` : ''}
      </div>
      ${c.desfeitos ? `<p class="dica">${c.desfeitos} ${c.desfeitos === 1 ? 'pagamento foi desfeito' : 'pagamentos foram desfeitos'} neste caixa. Os detalhes estão no Registro.</p>` : ''}`}
    ${c && c.movimentos.length ? `<div class="cartao"><h3>Entradas e saídas da gaveta</h3>${tabela([['Quando', m => dataBR(m.data)], ['O quê', m => nomeMov[m.tipo] || m.tipo],
      ['Motivo', m => esc(m.motivo || '')], ['Quem', m => esc(m.quem || '')], ['Valor', m => (m.tipo === 'reforco' ? '+ ' : '− ') + brl(m.valor), 'num']], c.movimentos)}</div>` : ''}
    ${dono ? `<div class="cartao"><h3>Caixas anteriores</h3>${historico.length ? tabela([['Aberto', h => dataBR(h.aberto_em)], ['Fechado', h => dataBR(h.fechado_em) + (h.fechado_por_nome ? `<br><small>${esc(h.fechado_por_nome)}</small>` : '')],
      ['Recebido', h => brl(h.total_recebido), 'num'], ['Devia ter', h => brl(h.esperado_dinheiro), 'num'], ['Contado', h => brl(h.valor_contado), 'num'],
      ['Conferência', h => h.diferenca === 0 ? '<span class="selo ok">bateu</span>' : h.diferenca > 0 ? `<span class="selo parcial">sobrou ${brl(h.diferenca)}</span>` : `<span class="selo alerta">faltou ${brl(-h.diferenca)}</span>`],
      ['', h => `<button class="link" type="button" data-imp="${h.id}">imprimir</button>`]], historico) : '<p class="dica">Nenhum caixa fechado ainda.</p>'}</div>` : ''}`;
  $$('[data-imp]', el).forEach(b => b.onclick = () => imprimir('/imprimir/caixa/' + b.dataset.imp));
  if (!c) {
    $('#cxAbrir').onsubmit = async e => {
      e.preventDefault();
      const valor = lerReais($('#cxValor').value);
      if (isNaN(valor)) return aviso('Valor inválido.', 'erro');
      if (await tentar('POST', '/api/caixa/abrir', { valor_abertura: valor })) { aviso('Caixa aberto.'); recarregar(); }
    };
    return;
  }
  const movimento = tipo => {
    const m = abrirModal(tipo === 'sangria' ? 'Retirar dinheiro da gaveta' : 'Colocar troco na gaveta', `<form>
      <label>Valor (R$)<input id="mvValor" class="dinheiro" inputmode="decimal" autofocus></label>
      <label>${tipo === 'sangria' ? 'Para onde foi o dinheiro' : 'Motivo (opcional)'}<input id="mvMotivo" ${tipo === 'sangria' ? 'required' : ''} placeholder="${tipo === 'sangria' ? 'Ex.: depósito no banco, cofre, retirada do dono' : 'Ex.: troco extra'}"></label>
      <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Registrar</button></div></form>`);
    $('form', m).onsubmit = async e => {
      e.preventDefault();
      if (await tentar('POST', '/api/caixa/movimento', { tipo, valor: lerReais($('#mvValor', m).value), motivo: $('#mvMotivo', m).value })) { fecharModal(); recarregar(); }
    };
  };
  $('#cxSangria').onclick = () => movimento('sangria');
  $('#cxReforco').onclick = () => movimento('reforco');
  $('#cxDespesa').onclick = () => formDespesa(recarregar, true);
  $('#cxFechar').onclick = () => {
    const m = abrirModal('Fechar o caixa', `<form>
      ${r.comandas_abertas ? `<div class="alerta-caixa">${IC.alerta}<div>${r.comandas_abertas} comanda(s) continuam abertas e ficam para o próximo caixa.</div></div>` : ''}
      ${cego ? '<p>Conte o dinheiro da gaveta e informe o valor.</p>' : `<p>Deve ter na gaveta: <b>${brl(c.esperado_dinheiro)}</b></p>`}
      <label>Dinheiro contado na gaveta (R$)<input id="fcValor" class="dinheiro" inputmode="decimal" autofocus></label><p id="fcDif" class="dica"></p>
      <label>Observação<input id="fcObs"></label>
      <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn escuro">Fechar o caixa</button></div></form>`);
    if (!cego) $('#fcValor', m).oninput = () => {
      const d = lerReais($('#fcValor', m).value) - c.esperado_dinheiro;
      $('#fcDif', m).innerHTML = isNaN(d) || !$('#fcValor', m).value.trim() ? '' : d === 0 ? '<b class="positivo">Bateu certinho.</b>' : `<b class="${sinal(d)}">${d > 0 ? 'Sobrou' : 'Faltou'} ${brl(Math.abs(d))}</b>`;
    };
    $('form', m).onsubmit = async e => {
      e.preventDefault();
      const contado = lerReais($('#fcValor', m).value);
      if (!$('#fcValor', m).value.trim() || isNaN(contado)) return aviso('Informe o dinheiro contado.', 'erro');
      const f = await tentar('POST', '/api/caixa/fechar', { valor_contado: contado, observacao: $('#fcObs', m).value });
      if (f) { fecharModal(); imprimir('/imprimir/caixa/' + f.id); aviso('Caixa fechado.'); recarregar(); }
    };
  };
};

// ================================================================== CONTAS E DESPESAS (só o dono)
let abaContas = 'pagar';
const filtroDespesas = { de: inicioMes(), ate: fimMes() };
TELAS.contas = async el => {
  el.innerHTML = `<div class="topo"><h1>Contas e despesas</h1><div class="acoes" id="ctAcoes"></div></div>
    ${abas([['pagar', 'Contas a pagar'], ['fixos', 'Custos fixos do mês'], ['despesas', 'Despesas lançadas']], abaContas)}<div id="ctCorpo"></div>`;
  $$('.abas button', el).forEach(b => b.onclick = () => { abaContas = b.dataset.aba; TELAS.contas(el); });
  await ({ pagar: abaPagar, fixos: abaFixos, despesas: abaDespesas }[abaContas])($('#ctCorpo'), $('#ctAcoes'));
};

async function abaPagar(corpo, acoes) {
  const [abertas, pagas] = await Promise.all([tentar('GET', '/api/contas'), tentar('GET', '/api/contas?pagas=1')]);
  if (!abertas || !pagas) return;
  acoes.innerHTML = `<button class="btn primario" id="ncBt">${IC.mais} Nova conta</button>`;
  const vencidas = abertas.filter(c => diasAte(c.vencimento) < 0);
  const semana = abertas.filter(c => diasAte(c.vencimento) >= 0 && diasAte(c.vencimento) <= 7);
  const soma = l => l.reduce((s, c) => s + c.valor, 0);
  const prazo = c => { const d = diasAte(c.vencimento); return d < 0 ? `<span class="selo alerta">venceu há ${-d} ${d === -1 ? 'dia' : 'dias'}</span>` : d === 0 ? '<span class="selo aberta">vence hoje</span>' : d <= 7 ? `<span class="selo aberta">em ${d} ${d === 1 ? 'dia' : 'dias'}</span>` : ''; };
  corpo.innerHTML = `<div class="numeros"><div class="numero"><span>Vencidas</span><b class="${vencidas.length ? 'negativo' : ''}">${brl(soma(vencidas))}</b><small>${vencidas.length} ${vencidas.length === 1 ? 'conta' : 'contas'}</small></div>
    <div class="numero"><span>Vencem em 7 dias</span><b>${brl(soma(semana))}</b><small>${semana.length} ${semana.length === 1 ? 'conta' : 'contas'}</small></div>
    <div class="numero"><span>Tudo que falta pagar</span><b>${brl(soma(abertas))}</b><small>${abertas.length} ${abertas.length === 1 ? 'conta' : 'contas'}</small></div></div>
    ${abertas.length ? `<div class="cartao">${tabela([['Vencimento', c => `${dataBR(c.vencimento)} ${prazo(c)}`], ['Conta', c => `<b>${esc(c.descricao)}</b>${c.fornecedor ? `<br><small>${esc(c.fornecedor)}</small>` : ''}`],
      ['Tipo', c => c.compra_id ? 'Mercadoria' : esc(c.categoria || '')], ['Valor', c => brl(c.valor), 'num'],
      ['', c => `<button class="btn" type="button" data-pagar="${c.id}">Paguei</button> <button class="link" type="button" data-editar="${c.id}">editar</button>`]], abertas)}</div>`
      : '<div class="vazio">Nenhuma conta a pagar.<br><small>Lance aqui os boletos de fornecedor, a luz, a água. Na entrada de mercadoria dá para informar o vencimento do boleto e a conta nasce sozinha.</small></div>'}
    ${pagas.length ? `<div class="cartao"><h3>Pagas recentemente</h3>${tabela([['Paga em', c => dataBR(c.paga_em)], ['Conta', c => esc(c.descricao)], ['Valor', c => brl(c.valor), 'num']], pagas.slice(0, 30))}</div>` : ''}`;
  const form = conta => {
    const cats = estado.painel?.categorias_despesa || [];
    const m = abrirModal(conta ? 'Editar conta' : 'Nova conta a pagar', `<form>
      <label>O que é<input id="cpDesc" value="${esc(conta?.descricao || '')}" required autofocus placeholder="Ex.: Boleto Ambev, Luz de dezembro"></label>
      <div class="grade-campos"><label>Vencimento<input type="date" id="cpVenc" value="${conta?.vencimento || hojeISO()}" required></label>
      <label>Valor (R$)<input id="cpValor" inputmode="decimal" value="${conta ? reaisTxt(conta.valor) : ''}"></label></div>
      <div class="grade-campos"><label>Fornecedor (opcional)<input id="cpForn" value="${esc(conta?.fornecedor || '')}"></label>
      <label>Tipo<select id="cpCat" ${conta?.compra_id ? 'disabled' : ''}><option value="">Compra de mercadoria</option>${cats.map(x => `<option ${conta?.categoria === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label></div>
      <p class="dica">Compra de mercadoria não vira despesa ao pagar: o custo já entra no lucro quando o produto é vendido. Os outros tipos viram despesa no dia do pagamento.</p>
      <div class="modal-acoes">${conta ? '<button type="button" class="btn perigo-leve" id="cpDel">Apagar</button>' : ''}<button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Salvar</button></div></form>`);
    $('form', m).onsubmit = async e => {
      e.preventDefault();
      const dados = { descricao: $('#cpDesc', m).value, vencimento: $('#cpVenc', m).value, valor: lerReais($('#cpValor', m).value), fornecedor: $('#cpForn', m).value, categoria: $('#cpCat', m).value };
      if (await tentar(conta ? 'PUT' : 'POST', '/api/contas' + (conta ? '/' + conta.id : ''), dados)) { fecharModal(); abaPagar(corpo, acoes); }
    };
    if (conta) $('#cpDel', m).onclick = async () => {
      if (!(await confirmar('Apagar conta', 'Apagar esta conta a pagar?', 'Apagar', true))) return;
      if (await tentar('DELETE', '/api/contas/' + conta.id)) { fecharModal(); abaPagar(corpo, acoes); }
    };
  };
  $('#ncBt').onclick = () => form(null);
  $$('[data-editar]', corpo).forEach(b => b.onclick = () => form(abertas.find(c => c.id === Number(b.dataset.editar))));
  $$('[data-pagar]', corpo).forEach(b => b.onclick = () => {
    const conta = abertas.find(c => c.id === Number(b.dataset.pagar));
    const m = abrirModal('Paguei: ' + conta.descricao, `<form><div class="receber-total">Valor<b>${brl(conta.valor)}</b></div>
      <label>Dia do pagamento<input type="date" id="pgData" value="${hojeISO()}"></label>
      <label class="check"><input type="checkbox" id="pgCaixa" ${estado.caixa ? '' : 'disabled'}>Paguei com dinheiro da gaveta do caixa</label>
      <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Marcar como paga</button></div></form>`);
    $('form', m).onsubmit = async e => {
      e.preventDefault();
      if (await tentar('POST', `/api/contas/${conta.id}/pagar`, { data: $('#pgData', m).value, saiu_do_caixa: $('#pgCaixa', m).checked })) { fecharModal(); aviso('Conta paga.'); atualizarStatusCaixa(); abaPagar(corpo, acoes); }
    };
  });
}

async function abaFixos(corpo, acoes) {
  const fixos = await tentar('GET', '/api/custos-fixos');
  if (!fixos) return;
  acoes.innerHTML = `<button class="btn primario" id="cfNovo">${IC.mais} Custo fixo</button>`;
  const total = fixos.reduce((s, f) => s + f.valor, 0);
  corpo.innerHTML = `<div class="numeros"><div class="numero destaque"><span>Custo fixo por mês</span><b>${brl(total)}</b><small>${brl(Math.round(total / 30))} por dia, com a porta aberta ou fechada</small></div></div>
    <p class="dica">Contas de todo mês: aluguel, luz, internet, salários, contador e a sua retirada (pró-labore). Não precisa lançar de novo a cada mês: entram no lucro sozinhas, proporcionais aos dias.</p>
    ${fixos.length ? `<div class="cartao">${tabela([['Custo', f => `<b>${esc(f.descricao)}</b>`], ['Vale desde', f => f.desde ? dataBR(f.desde) : 'sempre'], ['Por mês', f => brl(f.valor), 'num']], fixos, { clicavel: 'id' })}</div>`
      : '<div class="vazio">Nenhum custo fixo cadastrado.<br><small>Sem eles, o lucro líquido aparece maior do que é.</small></div>'}`;
  const form = f => {
    const m = abrirModal(f ? 'Custo fixo' : 'Novo custo fixo', `<form><label>Descrição<input id="cfDesc" value="${esc(f?.descricao || '')}" autofocus required placeholder="Ex.: Aluguel"></label>
      <div class="grade-campos"><label>Valor por mês (R$)<input id="cfValor" inputmode="decimal" value="${f ? reaisTxt(f.valor) : ''}"></label>
      <label>${f ? 'Valor novo vale a partir de' : 'Vale a partir de'}<input type="date" id="cfDesde" value="${inicioMes()}"></label></div>
      ${f ? '<p class="dica">Mudou o valor (reajuste do aluguel, por exemplo)? Informe a data: o lucro dos meses anteriores continua com o valor antigo.</p>' : ''}
      <div class="modal-acoes">${f ? '<button type="button" class="btn perigo-leve" id="cfDel">Não pago mais</button>' : ''}<button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Salvar</button></div></form>`);
    $('form', m).onsubmit = async e => {
      e.preventDefault();
      const dados = { descricao: $('#cfDesc', m).value, valor: lerReais($('#cfValor', m).value), desde: $('#cfDesde', m).value };
      if (await tentar(f ? 'PUT' : 'POST', '/api/custos-fixos' + (f ? '/' + f.id : ''), dados)) { fecharModal(); abaFixos(corpo, acoes); }
    };
    if (f) $('#cfDel', m).onclick = async () => {
      if (!(await confirmar('Encerrar custo fixo', `<b>${esc(f.descricao)}</b> deixa de contar a partir de hoje. O que já passou continua no lucro dos meses anteriores.`, 'Encerrar', true))) return;
      if (await tentar('DELETE', '/api/custos-fixos/' + f.id)) { fecharModal(); abaFixos(corpo, acoes); }
    };
  };
  $('#cfNovo').onclick = () => form(null);
  aoClicarLinha(corpo, id => form(fixos.find(f => f.id === id)));
}

async function abaDespesas(corpo, acoes) {
  acoes.innerHTML = `<button class="btn primario" id="ndBt">${IC.mais} Despesa</button>`;
  corpo.innerHTML = `<div class="filtros"><label>De<input type="date" id="fdDe" value="${filtroDespesas.de}"></label><label>Até<input type="date" id="fdAte" value="${filtroDespesas.ate}"></label></div><div id="fdLista"></div>`;
  const carregar = async () => {
    filtroDespesas.de = $('#fdDe').value; filtroDespesas.ate = $('#fdAte').value;
    const lista = await tentar('GET', `/api/despesas?de=${filtroDespesas.de}&ate=${filtroDespesas.ate}`);
    if (!lista || !$('#fdLista')) return;
    $('#fdLista').innerHTML = lista.length ? `<div class="cartao">${tabela([['Data', d => dataBR(d.data)], ['Tipo', d => esc(d.categoria)],
      ['Descrição', d => esc(d.descricao || '') + (d.caixa_id ? ' <span class="selo">saiu da gaveta</span>' : '')], ['Quem', d => esc(d.quem || '')], ['Valor', d => brl(d.valor), 'num'],
      ['', d => `<button class="link" type="button" data-del="${d.id}">apagar</button>`]], lista,
      { rodape: `<tr><td colspan="4">Total</td><td class="num">${brl(lista.reduce((s, d) => s + d.valor, 0))}</td><td></td></tr>` })}</div>`
      : '<div class="vazio">Nenhuma despesa lançada no período.<br><small>Despesa é o gasto que não se repete igual todo mês: gelo, frete, conserto, embalagem.</small></div>';
    $$('[data-del]', corpo).forEach(b => b.onclick = async () => {
      if (!(await confirmar('Apagar despesa', 'Apagar esta despesa?', 'Apagar', true))) return;
      if (await tentar('DELETE', '/api/despesas/' + b.dataset.del)) carregar();
    });
  };
  $('#fdDe').onchange = carregar; $('#fdAte').onchange = carregar;
  $('#ndBt').onclick = () => formDespesa(carregar);
  carregar();
}

// ================================================================== PREÇOS (só o dono)
let filtroPrecos = 'rever';
TELAS.precos = async el => {
  const t = await tentar('GET', '/api/precos');
  if (!t) return;
  const par = t.parametros;
  const num = v => String(v ?? 0).replace('.', ',');
  const rever = t.produtos.filter(p => p.situacao !== 'ok');
  const lista = filtroPrecos === 'rever' ? rever : t.produtos;
  const selo = { ok: '<span class="selo ok">ok</span>', abaixo: '<span class="selo aberta">abaixo do sugerido</span>', 'prejuízo': '<span class="selo alerta">dá prejuízo</span>', 'sem custo': '<span class="selo">sem custo</span>' };
  el.innerHTML = `<div class="topo"><div><h1>Preços</h1><small>Quanto cobrar para pagar as contas da loja e sobrar o lucro que você quer</small></div></div>
    <div class="duas-colunas">
      <form class="cartao" id="prForm"><h3>De cada R$ 100 vendidos, quanto já tem dono</h3>
        <table><tbody>
          <tr><td>Custos fixos <small>(${brl(par.fixos_mes)} por mês ÷ ${brl(par.venda_mensal)} de venda ${par.venda_mensal_origem === 'informada' ? 'esperada' : 'dos últimos 30 dias'})</small></td><td class="num"><b>${pctTxt(par.fixos_pct)}</b></td></tr>
          <tr><td>Imposto, sacola e outros gastos por venda</td><td class="num"><input id="prVar" class="curto" inputmode="decimal" value="${num(par.variaveis_pct)}" aria-label="Gastos por venda em %"> %</td></tr>
          <tr><td>Taxa média de cartão e Pix</td><td class="num"><input id="prTaxa" class="curto" inputmode="decimal" value="${num(par.taxa_pct)}" aria-label="Taxa média em %"> %</td></tr>
          <tr class="soma"><td>Total antes do lucro</td><td class="num">${pctTxt(t.encargos_pct)}</td></tr>
        </tbody></table>
        <div class="grade-campos" style="margin-top:12px">
          <label>Lucro que quero na unidade (%)<input id="prMv" inputmode="decimal" value="${num(par.margem_varejo)}"></label>
          <label>Lucro que quero no fardo (%)<input id="prMa" inputmode="decimal" value="${num(par.margem_atacado)}"></label>
          <label>Venda esperada por mês (R$)<input id="prVenda" inputmode="decimal" value="${par.venda_mensal_origem === 'informada' ? reaisTxt(par.venda_mensal) : ''}" placeholder="vazio = últimos 30 dias"></label>
          <label>Arredondar o preço para cima de<select id="prArr">${[[1, 'não arredondar'], [5, '5 centavos'], [10, '10 centavos'], [50, '50 centavos'], [100, '1 real']].map(([v, n]) => `<option value="${v}" ${par.arredondar === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        </div>
        <p class="dica">Conta do preço sugerido: custo ÷ (1 − total antes do lucro − lucro que quero). ${par.fixos_mes ? '' : 'Cadastre os custos fixos em <a href="#/contas">Contas e despesas</a> para a conta ficar certa.'}</p>
        <button class="btn primario">Salvar e recalcular</button></form>
      <div class="cartao"><div class="topo cabeca"><h3>Aplicativos de entrega</h3><button class="btn" type="button" id="cnNovo">${IC.mais} Aplicativo</button></div>
        <p class="dica">O aplicativo fica com uma comissão. Para sobrar no pedido do aplicativo o mesmo dinheiro que sobra no balcão, o preço lá precisa ser maior. O sistema calcula de quanto.</p>
        ${t.canais.length ? tabela([['Aplicativo', c => `<b>${esc(c.nome)}</b>`], ['Comissão', c => pctTxt(c.comissao), 'num'], ['Preço no app', c => c.ajuste ? '+ ' + pctTxt(c.ajuste) : 'igual ao balcão', 'num'],
          ['Para sobrar o mesmo', c => c.ajuste_sugerido === null ? '–' : Math.abs(c.ajuste_sugerido - c.ajuste) < 0.05 ? '<span class="selo ok">certo</span>' : `<button class="link" type="button" data-usar="${c.id}">usar + ${pctTxt(c.ajuste_sugerido)}</button>`]], t.canais, { clicavel: 'id' })
          : '<div class="vazio pequeno">Nenhum aplicativo cadastrado. Cadastre o iFood e o Zé Delivery com a comissão de cada um.</div>'}
        <h3 style="margin-top:16px">Lucro por categoria</h3>
        <p class="dica">Categoria sem valor usa o lucro padrão da unidade (${pctTxt(par.margem_varejo)}).</p>
        <div class="grade-campos">${t.categorias.map(c => `<label>${esc(c.nome)} (%)<input class="mgCat" data-id="${c.id}" inputmode="decimal" value="${c.margem ?? ''}" placeholder="padrão"></label>`).join('') || '<small>Nenhuma categoria ainda.</small>'}</div>
      </div>
    </div>
    <div class="filtros"><div class="chips"><button class="chip ${filtroPrecos === 'rever' ? 'ativo' : ''}" data-f="rever">Para rever (${rever.length})</button><button class="chip ${filtroPrecos === 'todos' ? 'ativo' : ''}" data-f="todos">Todos (${t.produtos.length})</button></div>
      <button class="btn primario" id="prAplicar" disabled>Usar o preço sugerido nos marcados</button><button class="btn" id="prCsv">Baixar tabela (CSV)</button></div>
    ${lista.length ? `<div class="cartao">${tabela([
      ['<input type="checkbox" id="prTodos" aria-label="Marcar todos">', p => p.sugerido && p.sugerido !== p.preco ? `<input type="checkbox" class="prMarca" value="${p.id}" aria-label="Marcar ${esc(p.nome)}">` : ''],
      ['Produto', p => `<b>${esc(p.nome)}</b><br><small>${esc(p.categoria || 'sem categoria')} · lucro pedido ${pctTxt(p.margem)} (${p.margem_origem})</small>`],
      ['Custo', p => brl(p.custo), 'num'], ['Preço hoje', p => brl(p.preco), 'num'], ['Sugerido', p => p.sugerido ? `<b>${brl(p.sugerido)}</b>` : '–', 'num'],
      ['Sobra hoje', p => p.margem_real === null ? '–' : `${comSinal(p.lucro_real)}<br><small>${pctTxt(p.margem_real)} do preço</small>`, 'num'],
      ['Fardo', p => p.unidades_caixa > 1 ? `${brl(p.preco_caixa || p.preco * p.unidades_caixa)}${p.sugerido_caixa ? `<br><small>sugerido ${brl(p.sugerido_caixa)}</small>` : ''}` : '–', 'num'],
      ...t.canais.map(c => [esc(c.nome), p => brl(p.canais[c.id]), 'num']),
      ['Situação', p => selo[p.situacao]]], lista)}</div>` : '<div class="vazio">Nenhum preço para rever: todos cobrem as contas e o lucro pedido.</div>'}`;
  $$('[data-f]', el).forEach(b => b.onclick = () => { filtroPrecos = b.dataset.f; TELAS.precos(el); });
  const marcas = () => $$('.prMarca:checked', el).map(x => Number(x.value));
  const atualizarBotao = () => { $('#prAplicar').disabled = !marcas().length; };
  $$('.prMarca', el).forEach(x => x.onchange = atualizarBotao);
  if ($('#prTodos')) $('#prTodos').onchange = () => { $$('.prMarca', el).forEach(x => x.checked = $('#prTodos').checked); atualizarBotao(); };
  $('#prAplicar').onclick = async () => {
    const ids = marcas();
    if (!(await confirmar('Mudar preços', `Passar o preço sugerido para <b>${ids.length}</b> ${ids.length === 1 ? 'produto' : 'produtos'}? A mudança fica anotada no Registro.`, 'Mudar preços'))) return;
    const r = await tentar('POST', '/api/precos/aplicar', { ids });
    if (r) { aviso(`${r.alterados} ${r.alterados === 1 ? 'preço alterado' : 'preços alterados'}.`); TELAS.precos(el); }
  };
  $('#prCsv').onclick = () => baixarCsv('tabela-de-precos.csv', [['Produto', 'Categoria', 'Custo', 'Preço', 'Sugerido', 'Fardo', ...t.canais.map(c => c.nome)],
    ...t.produtos.map(p => [p.nome, p.categoria || '', reaisTxt(p.custo), reaisTxt(p.preco), p.sugerido ? reaisTxt(p.sugerido) : '', p.unidades_caixa > 1 ? reaisTxt(p.preco_caixa) : '', ...t.canais.map(c => reaisTxt(p.canais[c.id]))])]);
  $('#prForm').onsubmit = async e => {
    e.preventDefault();
    const venda = lerReais($('#prVenda').value);
    if (isNaN(venda)) return aviso('Venda esperada inválida.', 'erro');
    for (const inp of $$('.mgCat', el)) {
      const cat = t.categorias.find(c => c.id === Number(inp.dataset.id));
      if (String(cat.margem ?? '') !== lerPct(inp.value) && !(await tentar('PUT', `/api/categorias/${cat.id}/margem`, { margem: lerPct(inp.value) }))) return;
    }
    const r = await tentar('PUT', '/api/config', { variaveis_pct: lerPct($('#prVar').value), taxa_media_pct: lerPct($('#prTaxa').value), margem_varejo: lerPct($('#prMv').value),
      margem_atacado: lerPct($('#prMa').value), venda_mensal_esperada: venda, arredondar: $('#prArr').value });
    if (r) { estado.config = r; aviso('Salvo.'); TELAS.precos(el); }
  };
  const formCanal = canal => {
    const m = abrirModal(canal ? canal.nome : 'Novo aplicativo', `<form><label>Nome<input id="cnNome" value="${esc(canal?.nome || '')}" required autofocus placeholder="Ex.: iFood, Zé Delivery"></label>
      <div class="grade-campos"><label>Comissão que ele cobra (%)<input id="cnCom" inputmode="decimal" value="${canal ? num(canal.comissao) : ''}" placeholder="Ex.: 23"></label>
      <label>Quanto o preço sobe lá (%)<input id="cnAj" inputmode="decimal" value="${canal ? num(canal.ajuste) : ''}" placeholder="0 = igual ao balcão"></label></div>
      <p class="dica">Some na comissão tudo que o aplicativo desconta de você (comissão, taxa de pagamento online). ${canal?.ajuste_sugerido != null ? `Para sobrar o mesmo que no balcão, o preço lá deve subir <b>${pctTxt(canal.ajuste_sugerido)}</b>.` : 'Depois de salvar, o sistema mostra de quanto o preço deve subir.'}</p>
      <div class="modal-acoes">${canal ? '<button type="button" class="btn perigo-leve" id="cnDel">Apagar</button>' : ''}<button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Salvar</button></div></form>`);
    $('form', m).onsubmit = async e => {
      e.preventDefault();
      if (await tentar(canal ? 'PUT' : 'POST', '/api/canais' + (canal ? '/' + canal.id : ''), { nome: $('#cnNome', m).value, comissao: lerPct($('#cnCom', m).value), ajuste: lerPct($('#cnAj', m).value) })) { fecharModal(); TELAS.precos(el); }
    };
    if (canal) $('#cnDel', m).onclick = async () => { if (await tentar('DELETE', '/api/canais/' + canal.id)) { fecharModal(); TELAS.precos(el); } };
  };
  $('#cnNovo').onclick = () => formCanal(null);
  $$('[data-usar]', el).forEach(b => b.onclick = async () => {
    const canal = t.canais.find(c => c.id === Number(b.dataset.usar));
    if (await tentar('PUT', '/api/canais/' + canal.id, { nome: canal.nome, comissao: canal.comissao, ajuste: canal.ajuste_sugerido })) { aviso(`${canal.nome}: preço no aplicativo ajustado.`); TELAS.precos(el); }
  });
  $$('.duas-colunas tr.clicavel', el).forEach(tr => tr.onclick = e => { if (!e.target.closest('button')) formCanal(t.canais.find(c => c.id === Number(tr.dataset.id))); });
};

// ================================================================== LUCRO (só o dono)
const filtroLucro = { de: inicioMes(), ate: hojeISO(), rotulo: 'mes' };
TELAS.lucro = async el => {
  const periodos = [['hoje', 'Hoje', hojeISO(), hojeISO()], ['7d', '7 dias', diasAtras(6), hojeISO()],
    ['mes', 'Este mês', inicioMes(), hojeISO()], ['passado', 'Mês passado', inicioMes(-1), fimMes(-1)]];
  el.innerHTML = `<div class="topo"><h1>Lucro</h1></div>
    <div class="filtros"><div class="chips">${periodos.map(([k, n]) => `<button class="chip ${filtroLucro.rotulo === k ? 'ativo' : ''}" data-p="${k}">${n}</button>`).join('')}</div>
    <label>De<input type="date" id="flDe" value="${filtroLucro.de}"></label><label>Até<input type="date" id="flAte" value="${filtroLucro.ate}"></label></div><div id="flCorpo"></div>`;
  $$('[data-p]', el).forEach(b => b.onclick = () => {
    const p = periodos.find(x => x[0] === b.dataset.p);
    Object.assign(filtroLucro, { rotulo: p[0], de: p[2], ate: p[3] });
    TELAS.lucro(el);
  });
  const mudar = () => { Object.assign(filtroLucro, { rotulo: '', de: $('#flDe').value, ate: $('#flAte').value }); TELAS.lucro(el); };
  $('#flDe').onchange = mudar; $('#flAte').onchange = mudar;
  const r = await tentar('GET', `/api/relatorio?de=${filtroLucro.de}&ate=${filtroLucro.ate}`);
  if (!r || !$('#flCorpo')) return;
  const linha = (rot, v, menos = true) => `<tr><td>${rot}</td><td class="num">${menos && v ? '− ' : ''}${brl(v)}</td></tr>`;
  const bloco = (titulo, html) => `<div class="cartao"><h3>${titulo}</h3>${html}</div>`;
  $('#flCorpo').innerHTML = `
    <div class="numeros">
      <div class="numero destaque"><span>Lucro líquido (o que sobrou)</span><b>${comSinal(r.lucro)}</b><small>${pct(r.lucro, r.receita)} do vendido</small></div>
      <div class="numero"><span>Vendido</span><b>${brl(r.receita)}</b><small>${r.vendas} ${r.vendas === 1 ? 'venda' : 'vendas'} · média ${brl(r.ticket_medio)}</small></div>
      <div class="numero"><span>Sobra das vendas</span><b>${comSinal(r.lucro_bruto)}</b><small>${pct(r.lucro_bruto, r.receita)} · depois do custo e das taxas</small></div>
      <div class="numero"><span>Contas da loja no período</span><b>${brl(r.despesas + r.custos_fixos + r.perdas)}</b><small>fixos, despesas e perdas</small></div>
    </div>
    <div class="duas-colunas">
    ${bloco('Como o lucro se formou', `<table><tbody>
      ${linha('Vendido (já com descontos)', r.receita, false)}
      ${linha('Custo das mercadorias vendidas', r.cmv)}
      ${linha('Taxas de cartão, Pix e aplicativos', r.taxas)}
      <tr class="soma"><td>Sobra das vendas</td><td class="num">${comSinal(r.lucro_bruto)}</td></tr>
      ${linha(`Custos fixos (${brl(r.custos_fixos_mes)} por mês, proporcional aos dias)`, r.custos_fixos)}
      ${linha('Despesas lançadas', r.despesas)}
      ${linha('Perdas de estoque' + (r.sobras ? ` (${brl(r.perdas_brutas)} de perdas − ${brl(r.sobras)} de sobras na contagem)` : ''), r.perdas)}
      <tr class="soma"><td>Lucro líquido</td><td class="num">${comSinal(r.lucro)}</td></tr>
    </tbody></table>
    ${r.descontos ? `<p class="dica">Descontos dados no período: ${brl(r.descontos)}.</p>` : ''}
    ${r.custos_fixos_mes ? '' : '<p class="dica">Nenhum custo fixo cadastrado. Lance aluguel, luz e salários em <a href="#/contas">Contas e despesas</a> para o lucro líquido sair certo.</p>'}`)}
    <div>
    ${bloco('Fiado', `<table><tbody><tr><td>Vendido fiado no período</td><td class="num">${brl(r.fiado_vendido)}</td></tr><tr><td>Fiado recebido no período</td><td class="num">${brl(r.fiado_recebido)}</td></tr>
      <tr class="soma"><td>Total que a loja tem a receber hoje</td><td class="num">${brl(r.fiado_a_receber)}</td></tr></tbody></table><p class="dica">O fiado já conta como venda no lucro, mas só vira dinheiro quando o cliente paga.</p>`)}
    ${bloco('Por forma de pagamento', r.por_forma.length ? tabela([['Forma', f => FORMAS[f.forma]], ['Pagamentos', f => f.quantidade, 'num'], ['Valor', f => brl(f.valor), 'num'], ['Taxa', f => brl(f.taxa), 'num']], r.por_forma) : '<p class="dica">Sem pagamentos.</p>')}
    </div></div>
    ${bloco('Por onde vendeu', r.por_canal.length ? tabela([['Canal', c => `<b>${esc(c.nome)}</b>`], ['Vendas', c => c.vendas, 'num'], ['Vendido', c => brl(c.receita), 'num'], ['Taxas e comissão', c => brl(c.taxas), 'num'],
      ['Sobra', c => comSinal(c.lucro - c.taxas), 'num'], ['% do vendido', c => pct(c.lucro - c.taxas, c.receita), 'num']], r.por_canal)
      + '<p class="dica">Compare a porcentagem do balcão com a dos aplicativos: se a do aplicativo for menor, ajuste o preço de lá na tela Preços.</p>' : '<p class="dica">Sem vendas no período.</p>')}
    ${r.por_vendedor.length ? bloco('Por atendente', tabela([['Atendente', v => `<b>${esc(v.nome)}</b>`], ['Vendas', v => v.vendas, 'num'], ['Vendido', v => brl(v.receita), 'num'], ['Descontos dados', v => brl(v.descontos), 'num'], ['Sobra', v => comSinal(v.lucro), 'num']], r.por_vendedor)) : ''}
    ${bloco('Por dia', tabela([['Dia', d => diaBR(d.data)], ['Vendas', d => d.vendas, 'num'], ['Vendido', d => brl(d.receita), 'num'], ['Custo merc.', d => brl(d.cmv), 'num'], ['Taxas', d => brl(d.taxas), 'num'],
      ['Contas da loja', d => brl(d.despesas + d.fixos + d.perdas), 'num'], ['Lucro', d => comSinal(d.lucro), 'num']], r.por_dia.slice().reverse()))}
    <div class="cartao"><div class="topo cabeca"><h3>Por produto</h3><button class="btn" id="flCsv">Baixar planilha (CSV)</button></div>
      ${r.por_produto.length ? tabela([['Produto', p => esc(p.nome)], ['Unidades', p => qtdTxt(p.unidades), 'num'], ['Vendido', p => brl(p.receita), 'num'], ['Custo', p => brl(p.custo), 'num'],
        ['Sobra', p => comSinal(p.lucro), 'num'], ['%', p => pct(p.lucro, p.receita), 'num']], r.por_produto) : '<p class="dica">Sem vendas no período.</p>'}</div>
    ${r.canceladas.length ? bloco('Vendas canceladas', tabela([['Quando', v => dataBR(v.cancelada_em)], ['Venda', v => `nº ${v.id} · ${esc(v.nome)}`], ['Quem cancelou', v => esc(v.quem || '')], ['Motivo', v => esc(v.observacao || '')], ['Valor', v => brl(v.total), 'num']], r.canceladas)) : ''}
    ${r.despesas_por_categoria.length ? bloco('Despesas por tipo', tabela([['Tipo', d => esc(d.categoria)], ['Valor', d => brl(d.valor), 'num']], r.despesas_por_categoria)) : ''}`;
  $('#flCsv').onclick = () => baixarCsv(`lucro-por-produto-${r.de}-a-${r.ate}.csv`,
    [['Produto', 'Unidades', 'Vendido', 'Custo', 'Sobra'], ...r.por_produto.map(p => [p.nome, qtdTxt(p.unidades), reaisTxt(p.receita), reaisTxt(p.custo), reaisTxt(p.lucro)])]);
};
