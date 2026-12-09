'use strict';
/* Gelaê - ajustes (só o dono): loja, regras, entregas, cascos, usuários, cópia de segurança e registro. */

let abaAjustes = 'loja';
TELAS.ajustes = async el => {
  const cfg = await tentar('GET', '/api/config');
  if (!cfg) return;
  estado.config = cfg;
  el.innerHTML = `<div class="topo"><div><h1>Ajustes</h1><small>Gelaê ${esc(estado.versao)}</small></div><div class="acoes"><a class="btn" href="#/registro">${IC.historico} Registro do que foi feito</a></div></div>
    ${abas([['loja', 'Loja e cupom'], ['regras', 'Regras e taxas'], ['entrega', 'Entregas e cascos'], ['usuarios', 'Usuários'], ['copia', 'Cópia de segurança']], abaAjustes)}<div id="ajCorpo" class="coluna-estreita"></div>`;
  $$('.abas button', el).forEach(b => b.onclick = () => { abaAjustes = b.dataset.aba; TELAS.ajustes(el); });
  await ({ loja: ajLoja, regras: ajRegras, entrega: ajEntrega, usuarios: ajUsuarios, copia: ajCopia }[abaAjustes])($('#ajCorpo'), cfg);
};

async function salvarConfig(dados) {
  const r = await tentar('PUT', '/api/config', dados);
  if (r) { estado.config = r; aviso('Ajustes salvos.'); }
  return r;
}

function ajLoja(corpo, cfg) {
  corpo.innerHTML = `<form class="cartao" id="cfgForm">
      <h3>Loja (sai no cupom)</h3>
      <label>Nome<input id="cNome" value="${esc(cfg.nome_loja)}"></label>
      <div class="grade-campos"><label>Endereço<input id="cEnd" value="${esc(cfg.endereco)}"></label><label>Telefone / WhatsApp<input id="cTel" value="${esc(cfg.telefone)}"></label></div>
      <div class="grade-campos"><label>CNPJ (opcional)<input id="cDoc" value="${esc(cfg.documento)}"></label><label>Chave Pix da loja<input id="cPix" value="${esc(cfg.chave_pix)}" placeholder="Sai na conta e na cobrança"></label></div>
      <label>Mensagem no fim do cupom<input id="cMsg" value="${esc(cfg.mensagem_cupom)}"></label>
      <h3 style="margin-top:12px">Impressora</h3>
      <div class="grade-campos"><label>Largura do papel<select id="cLarg"><option value="80" ${cfg.largura_cupom === '80' ? 'selected' : ''}>80 mm</option><option value="58" ${cfg.largura_cupom === '58' ? 'selected' : ''}>58 mm</option></select></label></div>
      <label class="check"><input type="checkbox" id="cAuto" ${cfg.imprimir_ao_fechar === '1' ? 'checked' : ''}>Imprimir o cupom sozinho ao fechar cada venda</label>
      <p class="dica">A impressão vai para a <b>impressora padrão do Windows</b>. Deixe a impressora térmica como padrão. O cupom é um controle da loja, não vale como nota fiscal.</p>
      <button class="btn primario">Salvar</button>
    </form>
    <div class="cartao"><h3>Sistema</h3><p class="dica">Atalhos do teclado: F2 nova comanda · F3 venda no balcão · F4 receber · 1 a 5 escolhem a forma de pagamento · Esc fecha a janela.</p>
      <button class="btn perigo-leve" id="cSair">Desligar o sistema</button></div>`;
  $('#cfgForm').onsubmit = e => {
    e.preventDefault();
    salvarConfig({ nome_loja: $('#cNome').value, endereco: $('#cEnd').value, telefone: $('#cTel').value, documento: $('#cDoc').value, chave_pix: $('#cPix').value,
      mensagem_cupom: $('#cMsg').value, largura_cupom: $('#cLarg').value, imprimir_ao_fechar: $('#cAuto').checked ? '1' : '0' });
  };
  $('#cSair').onclick = async () => {
    if (!(await confirmar('Desligar', 'Desligar o sistema? Para abrir de novo, use o ícone do Gelaê na área de trabalho.', 'Desligar', true))) return;
    await api('POST', '/api/sair', {}).catch(() => null);
    document.body.innerHTML = '<div class="vazio" style="margin:40px">Sistema desligado. Pode fechar esta janela.</div>';
  };
}

function ajRegras(corpo, cfg) {
  const n = k => String(cfg[k] || '0').replace('.', ',');
  corpo.innerHTML = `<form class="cartao" id="rgForm">
      <h3>Taxas da maquininha (%)</h3>
      <div class="grade-campos">${['pix', 'debito', 'credito'].map(k => `<label>${FORMAS[k]}<input id="cT_${k}" inputmode="decimal" value="${n('taxa_' + k)}"></label>`).join('')}</div>
      <p class="dica">São descontadas do lucro em cada venda. Confira no contrato ou no extrato da maquininha. A comissão do iFood e do Zé Delivery fica na tela Preços.</p>
      <h3 style="margin-top:12px">O que o funcionário pode fazer</h3>
      <div class="grade-campos"><label>Desconto máximo sem chamar o dono (%)<input id="rgDesc" inputmode="decimal" value="${n('desconto_max_funcionario')}"></label></div>
      <label class="check"><input type="checkbox" id="rgCego" ${cfg.fechamento_cego === '1' ? 'checked' : ''}>Fechar o caixa sem ver o valor esperado (o funcionário só conta a gaveta)</label>
      <label class="check"><input type="checkbox" id="rgBloq" ${cfg.bloquear_sem_estoque === '1' ? 'checked' : ''}>Não deixar vender produto sem estoque no sistema</label>
      <p class="dica">O funcionário nunca vê custo, lucro nem relatório, não muda preço e não cancela venda que já teve pagamento. Com a opção de estoque desmarcada, o sistema só avisa e deixa vender.</p>
      <h3 style="margin-top:12px">Balcão e estoque</h3>
      <div class="grade-campos"><label>Quantas mesas aparecem na nova comanda<input id="rgMesas" inputmode="numeric" value="${esc(cfg.mesas)}"></label>
      <label>Avisar da validade com quantos dias de antecedência<input id="rgVal" inputmode="numeric" value="${esc(cfg.validade_alerta_dias)}"></label></div>
      <button class="btn primario">Salvar</button></form>`;
  $('#rgForm').onsubmit = e => {
    e.preventDefault();
    salvarConfig({ taxa_pix: lerPct($('#cT_pix').value), taxa_debito: lerPct($('#cT_debito').value), taxa_credito: lerPct($('#cT_credito').value),
      desconto_max_funcionario: lerPct($('#rgDesc').value), fechamento_cego: $('#rgCego').checked ? '1' : '0', bloquear_sem_estoque: $('#rgBloq').checked ? '1' : '0',
      mesas: parseInt($('#rgMesas').value) || 0, validade_alerta_dias: parseInt($('#rgVal').value) || 30 });
  };
}

/** Lista simples de nome + valor em reais, com incluir, editar e apagar. */
async function listaNomeValor(caixa, { url, titulo, dica, rotuloNome, rotuloValor, campoValor, exemplo, extra = () => '' }) {
  const op = arguments[1];
  const lista = await tentar('GET', url);
  if (!lista) return;
  caixa.innerHTML = `<div class="topo cabeca"><h3>${titulo}</h3><button class="btn" type="button" data-novo>${IC.mais} Incluir</button></div><p class="dica">${dica}</p>
    ${lista.length ? tabela([[rotuloNome, x => `<b>${esc(x.nome)}</b>${extra(x)}`], [rotuloValor, x => brl(x[campoValor]), 'num']], lista, { clicavel: 'id' }) : '<div class="vazio pequeno">Nada cadastrado ainda.</div>'}`;
  const form = item => {
    const m = abrirModal(item ? item.nome : titulo, `<form><label>${rotuloNome}<input id="nvNome" value="${esc(item?.nome || '')}" required autofocus placeholder="${esc(exemplo)}"></label>
      <label>${rotuloValor} (R$)<input id="nvValor" inputmode="decimal" value="${item ? reaisTxt(item[campoValor]) : ''}"></label>
      <div class="modal-acoes">${item ? '<button type="button" class="btn perigo-leve" id="nvDel">Apagar</button>' : ''}<button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Salvar</button></div></form>`);
    $('form', m).onsubmit = async e => {
      e.preventDefault();
      if (await tentar(item ? 'PUT' : 'POST', url + (item ? '/' + item.id : ''), { nome: $('#nvNome', m).value, [campoValor]: lerReais($('#nvValor', m).value) })) { fecharModal(); listaNomeValor(caixa, op); }
    };
    if (item) $('#nvDel', m).onclick = async () => { if (await tentar('DELETE', url + '/' + item.id)) { fecharModal(); listaNomeValor(caixa, op); } };
  };
  $('[data-novo]', caixa).onclick = () => form(null);
  aoClicarLinha(caixa, id => form(lista.find(x => x.id === id)));
}

function ajEntrega(corpo) {
  corpo.innerHTML = `<div class="cartao" id="ajBairros"></div><div class="cartao" id="ajCascos"></div>`;
  listaNomeValor($('#ajBairros'), { url: '/api/bairros', titulo: 'Bairros e taxa de entrega', rotuloNome: 'Bairro', rotuloValor: 'Taxa de entrega', campoValor: 'taxa', exemplo: 'Ex.: Cidade Alta',
    dica: 'Ao abrir uma entrega e escolher o bairro, a taxa entra sozinha na conta.' });
  listaNomeValor($('#ajCascos'), { url: '/api/vasilhames', titulo: 'Tipos de casco retornável', rotuloNome: 'Casco', rotuloValor: 'Quanto vale cada um', campoValor: 'valor', exemplo: 'Ex.: Garrafa 600 ml, Engradado, Garrafão 20 L',
    dica: 'Depois de cadastrar, marque no produto qual casco ele usa. Assim o sistema lembra de conferir o casco na venda e guarda quem ficou devendo.',
    extra: x => x.na_rua > 0 ? ` <small>${qtdTxt(x.na_rua)} na rua</small>` : '' });
}

async function ajUsuarios(corpo) {
  const lista = await tentar('GET', '/api/usuarios');
  if (!lista) return;
  corpo.innerHTML = `<div class="cartao"><div class="topo cabeca"><h3>Quem usa o sistema</h3><button class="btn primario" type="button" id="usNovo">${IC.mais} Novo usuário</button></div>
    <p class="dica">Cada pessoa entra com o próprio nome e senha: assim cada venda, desconto e cancelamento fica no nome de quem fez.</p>
    ${tabela([['Nome', u => `<b>${esc(u.nome)}</b><br><small>${esc(u.usuario)}</small>`], ['Perfil', u => u.perfil === 'dono' ? 'Dono (vê e faz tudo)' : 'Funcionário'],
      ['Acesso', u => u.ativo ? '<span class="selo ok">liberado</span>' : '<span class="selo">desligado</span>']], lista, { clicavel: 'id' })}</div>`;
  const form = u => {
    const m = abrirModal(u ? u.nome : 'Novo usuário', `<form><label>Nome<input id="usNome" value="${esc(u?.nome || '')}" required autofocus></label>
      <div class="grade-campos"><label>Usuário (uma palavra)<input id="usUsuario" value="${esc(u?.usuario || '')}" required autocapitalize="none"></label>
      <label>Perfil<select id="usPerfil"><option value="funcionario">Funcionário</option><option value="dono" ${u?.perfil === 'dono' ? 'selected' : ''}>Dono</option></select></label></div>
      <label>${u ? 'Senha nova (deixe vazio para não mudar)' : 'Senha'}<input id="usSenha" type="password" ${u ? '' : 'required'} autocomplete="new-password"></label>
      <p class="dica">Funcionário: senha de 4 ou mais caracteres. Dono: 6 ou mais.</p>
      ${u ? `<label class="check"><input type="checkbox" id="usAtivo" ${u.ativo ? 'checked' : ''}>Acesso liberado (desmarque quando a pessoa sair da loja)</label>` : ''}
      <div class="modal-acoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn primario">Salvar</button></div></form>`);
    $('form', m).onsubmit = async e => {
      e.preventDefault();
      const dados = { nome: $('#usNome', m).value, usuario: $('#usUsuario', m).value, perfil: $('#usPerfil', m).value, ativo: u ? $('#usAtivo', m).checked : true };
      if ($('#usSenha', m).value) dados.senha = $('#usSenha', m).value;
      if (await tentar(u ? 'PUT' : 'POST', '/api/usuarios' + (u ? '/' + u.id : ''), dados)) { fecharModal(); aviso('Usuário salvo.'); ajUsuarios(corpo); }
    };
  };
  $('#usNovo').onclick = () => form(null);
  aoClicarLinha(corpo, id => form(lista.find(u => u.id === id)));
}

function ajCopia(corpo, cfg) {
  corpo.innerHTML = `<div class="cartao"><h3>Cópia de segurança</h3>
      <p>O sistema guarda uma cópia sozinho no próprio computador. Se o computador quebrar ou for roubado, essa cópia vai junto. Por isso, tenha sempre uma segunda cópia fora dele.</p>
      <form id="cpForm"><label>Pasta da segunda cópia (pen drive ou outro disco)<input id="cpPasta" value="${esc(cfg.pasta_copia)}" placeholder="Ex.: E:\\Gelae"></label>
      <p class="dica">Com a pasta informada e o pen drive conectado, o sistema grava uma cópia nela de hora em hora, sem avisar. Guarda as últimas e apaga as antigas.</p>
      <div class="linha-botoes"><button class="btn primario">Salvar pasta</button><button type="button" class="btn" id="cpAgora">Copiar agora</button><a class="btn" href="/backup" download>Baixar uma cópia</a></div></form></div>
    <div class="cartao"><h3>Voltar uma cópia</h3>
      <p>Use só se trocou de computador ou perdeu os dados. Tudo que foi lançado depois da cópia escolhida deixa de aparecer.</p>
      <label>Arquivo da cópia (termina em .db)<input type="file" id="rsArq" accept=".db"></label>
      <button class="btn perigo-leve" id="rsBt" disabled>Voltar esta cópia</button></div>`;
  $('#cpForm').onsubmit = e => { e.preventDefault(); salvarConfig({ pasta_copia: $('#cpPasta').value }); };
  $('#cpAgora').onclick = async () => {
    const r = await tentar('POST', '/api/copia', { pasta: $('#cpPasta').value });
    if (r) aviso('Cópia gravada: ' + r.arquivo);
  };
  $('#rsArq').onchange = () => { $('#rsBt').disabled = !$('#rsArq').files.length; };
  $('#rsBt').onclick = async () => {
    const arq = $('#rsArq').files[0];
    if (!arq) return;
    if (!(await confirmar('Voltar uma cópia', `Trocar os dados de hoje pelos da cópia <b>${esc(arq.name)}</b>? Os dados de hoje ficam guardados numa cópia à parte antes da troca.`, 'Voltar a cópia', true))) return;
    const r = await tentar('POST', '/api/restaurar', arq);
    if (!r) return;
    await confirmar('Cópia conferida', `A cópia tem ${r.vendas} vendas e ${r.produtos} produtos. Para concluir, o sistema precisa ser fechado e aberto de novo.`, 'Desligar agora');
    await api('POST', '/api/sair', {}).catch(() => null);
    document.body.innerHTML = '<div class="vazio" style="margin:40px">Sistema desligado. Abra o Gelaê de novo pelo ícone da área de trabalho para carregar a cópia.</div>';
  };
}

// ================================================================== REGISTRO (só o dono)
const filtroRegistro = { de: diasAtras(6), ate: hojeISO() };
TELAS.registro = async el => {
  el.innerHTML = `<div class="topo"><div><h1>Registro do que foi feito</h1><small>Descontos, itens tirados, cancelamentos, preços, retiradas do caixa. Nada aqui pode ser apagado.</small></div>
    <div class="acoes"><a class="btn" href="#/ajustes">${IC.voltar} Ajustes</a></div></div>
    <div class="filtros"><label>De<input type="date" id="rgDe" value="${filtroRegistro.de}"></label><label>Até<input type="date" id="rgAte" value="${filtroRegistro.ate}"></label>
    <label style="flex:1">Procurar<input id="rgBusca" placeholder="Ex.: desconto, cancelada, nome do funcionário"></label></div><div id="rgLista"></div>`;
  let lista = [];
  const desenhar = () => {
    const t = norm($('#rgBusca').value);
    const f = lista.filter(x => !t || norm(`${x.usuario} ${x.acao} ${x.detalhe}`).includes(t));
    $('#rgLista').innerHTML = f.length ? `<div class="cartao">${tabela([['Quando', x => dataBR(x.data)], ['Quem', x => esc(x.usuario || 'sistema')], ['O quê', x => `<b>${esc(x.acao)}</b>`],
      ['Detalhe', x => esc(x.detalhe || '') + (x.venda_id ? ` <button class="link" type="button" data-venda="${x.venda_id}">ver venda</button>` : '')]], f)}</div>${lista.length >= 500 ? '<p class="dica">Mostrando os 500 registros mais recentes do período. Diminua o período para ver os mais antigos.</p>' : ''}`
      : '<div class="vazio">Nada registrado no período.</div>';
    $$('[data-venda]', el).forEach(b => b.onclick = () => detalheVenda(Number(b.dataset.venda)));
  };
  const carregar = async () => {
    filtroRegistro.de = $('#rgDe').value; filtroRegistro.ate = $('#rgAte').value;
    const r = await tentar('GET', `/api/registro?de=${filtroRegistro.de}&ate=${filtroRegistro.ate}`);
    if (r && $('#rgLista')) { lista = r; desenhar(); }
  };
  $('#rgDe').onchange = carregar; $('#rgAte').onchange = carregar; $('#rgBusca').oninput = desenhar;
  carregar();
};

// ------------------------------------------------------------------ início
(async function iniciar() {
  let s;
  try { s = await api('GET', '/api/sessao'); }
  catch (e) { $('#entrada').innerHTML = `<div class="entrada-cartao"><p>${esc(e.message)}</p></div>`; return; }
  estado.versao = s.versao; estado.loja = s.loja;
  if (s.usuario) entrou(s.usuario, true); else mostrarEntrada(s);
})();
