"""Regras do sistema. Cada função recebe o banco, os ids da rota e (q=consulta, d=corpo JSON, u=usuário).

u é quem está logado: {"id", "nome", "perfil"}. u=None (testes, rotinas internas) vale como dono.
"""
import calendar
import datetime
import math

from .acesso import Erro, registrar
from .banco import agora, hoje, normalizar

FORMAS = {"dinheiro": "Dinheiro", "pix": "Pix", "debito": "Débito", "credito": "Crédito", "fiado": "Fiado",
          "canal": "Aplicativo"}
FORMAS_CAIXA = ("dinheiro", "pix", "debito", "credito")   # formas em que o dinheiro entra de verdade
TIPOS_VENDA = {"comanda", "balcao", "entrega"}
STATUS_ENTREGA = {"pendente": "Separar", "saiu": "Saiu para entrega", "entregue": "Entregue"}


def eh_dono(u):
    return u is None or u.get("perfil") == "dono"


def so_dono(u, oque="fazer isso"):
    if not eh_dono(u):
        raise Erro(f"Só o dono pode {oque}.", 403)


def _uid(u):
    return u["id"] if u else None


# ---------------------------------------------------------------- validação

def _centavos(v, campo, obrigatorio=True):
    if v in (None, ""):
        if obrigatorio:
            raise Erro(f"Informe {campo}.")
        return 0
    try:
        n = int(round(float(v)))
    except (TypeError, ValueError):
        raise Erro(f"{campo}: valor inválido.")
    if n < 0:
        raise Erro(f"{campo} não pode ser negativo.")
    if n > 100_000_000_00:
        raise Erro(f"{campo}: valor alto demais. Confira o que foi digitado.")
    return n


def _qtd(v, campo="quantidade", positivo=True):
    try:
        n = float(v)
    except (TypeError, ValueError):
        raise Erro(f"{campo}: valor inválido.")
    if positivo and n <= 0:
        raise Erro(f"{campo} precisa ser maior que zero.")
    if n < 0:
        raise Erro(f"{campo} não pode ser negativa.")
    return round(n, 3)


def _pct(v, campo, maximo=100.0):
    if v in (None, ""):
        return 0.0
    try:
        n = float(str(v).replace(",", "."))
    except ValueError:
        raise Erro(f"{campo}: porcentagem inválida.")
    if n < 0 or n > maximo:
        raise Erro(f"{campo}: use um valor entre 0 e {maximo:g}.")
    return round(n, 2)


def _data(v, campo="data"):
    if not v:
        return hoje()
    try:
        return datetime.date.fromisoformat(str(v)[:10]).isoformat()
    except ValueError:
        raise Erro(f"{campo}: data inválida.")


def _data_opcional(v, campo="data"):
    return _data(v, campo) if v else None


def _texto(v):
    return (str(v).strip() if v is not None else "") or None


def _periodo(q):
    de = _data(q.get("de"), "início")
    ate = _data(q.get("ate"), "fim")
    if ate < de:
        raise Erro("O fim do período é antes do início.")
    return de, ate


def _brl(c):
    s = f"{c / 100:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return "R$ " + s


# ---------------------------------------------------------------- config

NUMERICAS = {"desconto_max_funcionario", "variaveis_pct", "taxa_media_pct", "margem_varejo", "margem_atacado"}
INTEIRAS = {"venda_mensal_esperada", "arredondar", "mesas", "validade_alerta_dias"}


def cfg(db, chave, padrao=""):
    v = db.valor("SELECT valor FROM config WHERE chave = ?", chave)
    return padrao if v is None else v


def cfg_num(db, chave, padrao=0.0):
    try:
        return float(cfg(db, chave, padrao) or 0)
    except ValueError:
        return padrao


def obter_config(db, q=None, d=None):
    return {r["chave"]: r["valor"] for r in db.todos("SELECT chave, valor FROM config")}


def salvar_config(db, q=None, d=None, u=None):
    with db.transacao():
        for chave, valor in (d or {}).items():
            if not db.um("SELECT 1 FROM config WHERE chave = ?", chave):
                continue  # só chaves conhecidas
            if chave.startswith("taxa_") or chave in NUMERICAS:
                valor = f"{_pct(valor, 'Porcentagem'):g}"
            elif chave in INTEIRAS:
                valor = str(_centavos(valor, "o valor", obrigatorio=False))
            db.exec("UPDATE config SET valor = ? WHERE chave = ?", str(valor if valor is not None else ""), chave)
        registrar(db, u, "ajustes salvos", ", ".join(sorted((d or {}).keys()))[:300])
    return obter_config(db)


def _taxa(db, forma, valor):
    return int(round(valor * cfg_num(db, "taxa_" + forma) / 100))


# ---------------------------------------------------------------- categorias e produtos

def listar_categorias(db, q=None, d=None):
    return db.todos("SELECT * FROM categorias ORDER BY nome")


def _categoria_id(db, d):
    if d.get("categoria_id"):
        return int(d["categoria_id"])
    nome = _texto(d.get("categoria"))
    if not nome:
        return None
    existente = db.um("SELECT id FROM categorias WHERE nome = ?", nome)
    if existente:
        return existente["id"]
    return db.exec("INSERT INTO categorias (nome) VALUES (?)", nome).lastrowid


def listar_produtos(db, q=None, d=None):
    q = q or {}
    sql = """SELECT p.*, c.nome AS categoria, vs.nome AS vasilhame,
                    COALESCE(s.vendidos, 0) AS vendidos_30d
             FROM produtos p
             LEFT JOIN categorias c ON c.id = p.categoria_id
             LEFT JOIN vasilhames vs ON vs.id = p.vasilhame_id
             LEFT JOIN (SELECT i.produto_id, SUM(i.quantidade * i.fator) AS vendidos
                        FROM venda_itens i JOIN vendas v ON v.id = i.venda_id
                        WHERE v.status != 'cancelada' AND i.adicionado_em >= datetime('now', 'localtime', '-30 days')
                        GROUP BY i.produto_id) s ON s.produto_id = p.id
             WHERE 1 = 1"""
    args = []
    if not q.get("todos"):
        sql += " AND p.ativo = 1"
    if q.get("categoria_id"):
        sql += " AND p.categoria_id = ?"
        args.append(int(q["categoria_id"]))
    for palavra in normalizar(q.get("busca", "")).split():
        sql += " AND (norm(p.nome) LIKE ? OR p.codigo_barras = ?)"
        args += [f"%{palavra}%", palavra]
    if q.get("ordem") == "vendidos":
        sql += " ORDER BY vendidos_30d DESC, p.nome COLLATE NOCASE"
    else:
        sql += " ORDER BY p.nome COLLATE NOCASE"
    return db.todos(sql, *args)


def obter_produto(db, pid, q=None, d=None):
    p = db.um("SELECT p.*, c.nome AS categoria, vs.nome AS vasilhame FROM produtos p "
              "LEFT JOIN categorias c ON c.id = p.categoria_id "
              "LEFT JOIN vasilhames vs ON vs.id = p.vasilhame_id WHERE p.id = ?", pid)
    if not p:
        raise Erro("Produto não encontrado.", 404)
    return p


def salvar_produto(db, pid=None, q=None, d=None, u=None):
    d = d or {}
    nome = _texto(d.get("nome"))
    if not nome:
        raise Erro("Informe o nome do produto.")
    codigo = _texto(d.get("codigo_barras"))
    unidades_caixa = int(_qtd(d.get("unidades_caixa") or 1, "unidades por caixa"))
    margem = d.get("margem")
    with db.transacao():
        if codigo:
            outro = db.um("SELECT id, nome FROM produtos WHERE codigo_barras = ? AND ativo = 1 AND id != ?",
                          codigo, pid or 0)
            if outro:
                raise Erro(f"O código de barras já está no produto “{outro['nome']}”.")
        campos = {
            "nome": nome,
            "categoria_id": _categoria_id(db, d),
            "codigo_barras": codigo,
            "unidade": _texto(d.get("unidade")) or "un",
            "preco": _centavos(d.get("preco"), "o preço de venda"),
            "unidades_caixa": unidades_caixa,
            "preco_caixa": _centavos(d.get("preco_caixa"), "o preço da caixa", obrigatorio=False)
                           if unidades_caixa > 1 else 0,
            "custo": _centavos(d.get("custo"), "o custo", obrigatorio=False),
            "estoque_minimo": _qtd(d.get("estoque_minimo") or 0, "estoque mínimo", positivo=False),
            "controla_estoque": 1 if d.get("controla_estoque", True) else 0,
            "ativo": 1 if d.get("ativo", True) else 0,
            "vasilhame_id": int(d["vasilhame_id"]) if d.get("vasilhame_id") else None,
            "margem": None if margem in (None, "") else _pct(margem, "Margem", 95),
        }
        if pid:
            antes = obter_produto(db, pid)
            db.exec(f"UPDATE produtos SET {', '.join(k + ' = ?' for k in campos)} WHERE id = ?",
                    *campos.values(), pid)
            mudou = [f"{rot} {_brl(antes[k])} → {_brl(campos[k])}"
                     for k, rot in (("preco", "preço"), ("preco_caixa", "preço da caixa"), ("custo", "custo"))
                     if antes[k] != campos[k]]
            if mudou:
                registrar(db, u, "preço alterado", f"{nome}: " + "; ".join(mudou))
        else:
            campos["criado_em"] = agora()
            pid = db.exec(f"INSERT INTO produtos ({', '.join(campos)}) VALUES ({', '.join('?' * len(campos))})",
                          *campos.values()).lastrowid
            inicial = _qtd(d.get("estoque_inicial") or 0, "estoque inicial", positivo=False)
            if inicial:
                _mover(db, pid, inicial, "inicial", campos["custo"], "cadastro", u=u)
    return obter_produto(db, pid)


# ---------------------------------------------------------------- estoque

def _mover(db, produto_id, delta, tipo, custo_unit, referencia, observacao=None, u=None):
    p = db.um("SELECT controla_estoque FROM produtos WHERE id = ?", produto_id)
    if not p:
        raise Erro("Produto não encontrado.", 404)
    if p["controla_estoque"]:
        db.exec("UPDATE produtos SET estoque = ROUND(estoque + ?, 3) WHERE id = ?", delta, produto_id)
    db.exec("INSERT INTO movimentos (produto_id, data, tipo, quantidade, custo_unit, referencia, observacao, usuario_id) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)", produto_id, agora(), tipo, delta, custo_unit, referencia, observacao,
            _uid(u))


def entrada_estoque(db, q=None, d=None, u=None):
    """Compra: soma ao estoque e recalcula o custo médio de cada produto."""
    d = d or {}
    itens = d.get("itens") or []
    if not itens:
        raise Erro("Inclua pelo menos um produto na entrada.")
    frete = _centavos(d.get("frete"), "o frete", obrigatorio=False)
    vencimento = _data_opcional(d.get("vencimento"), "vencimento do boleto")
    linhas = []
    for it in itens:
        pid = int(it.get("produto_id") or 0)
        quantidade = _qtd(it.get("quantidade"))
        custo_unit = _centavos(it.get("custo_unit"), "o custo unitário")
        linhas.append([pid, quantidade, custo_unit, _data_opcional(it.get("validade"), "validade")])
    base = sum(q_ * c for _, q_, c, _v in linhas)
    with db.transacao():
        fornecedor = _texto(d.get("fornecedor"))
        cid = db.exec("INSERT INTO compras (data, fornecedor, observacao, total, criado_em, usuario_id) "
                      "VALUES (?, ?, ?, 0, ?, ?)", _data(d.get("data")), fornecedor, _texto(d.get("observacao")),
                      agora(), _uid(u)).lastrowid
        total = 0
        for pid, quantidade, custo_unit, validade in linhas:
            if frete and base:
                # Frete rateado pelo valor de cada linha.
                custo_unit += int(round(frete * (custo_unit * quantidade / base) / quantidade))
            p = obter_produto(db, pid)
            antes = max(p["estoque"], 0)
            novo_custo = custo_unit if antes <= 0 else int(round(
                (antes * p["custo"] + quantidade * custo_unit) / (antes + quantidade)))
            db.exec("UPDATE produtos SET custo = ? WHERE id = ?", novo_custo, pid)
            db.exec("INSERT INTO compra_itens (compra_id, produto_id, quantidade, custo_unit, validade) "
                    "VALUES (?, ?, ?, ?, ?)", cid, pid, quantidade, custo_unit, validade)
            _mover(db, pid, quantidade, "entrada", custo_unit, f"compra:{cid}", u=u)
            total += int(round(quantidade * custo_unit))
        db.exec("UPDATE compras SET total = ? WHERE id = ?", total, cid)
        if vencimento:
            db.exec("INSERT INTO contas_pagar (descricao, fornecedor, categoria, vencimento, valor, compra_id, criado_em) "
                    "VALUES (?, ?, NULL, ?, ?, ?, ?)", "Compra de mercadoria" + (f" - {fornecedor}" if fornecedor else ""),
                    fornecedor, vencimento, total, cid, agora())
    return {"id": cid, "total": total}


def ajuste_estoque(db, q=None, d=None, u=None):
    """tipo 'contagem': informa quanto há na prateleira. tipo 'perda': quebra, vencido, consumo próprio."""
    d = d or {}
    p = obter_produto(db, int(d.get("produto_id") or 0))
    tipo = d.get("tipo")
    with db.transacao():
        if tipo == "contagem":
            contado = _qtd(d.get("quantidade"), positivo=False)
            delta = round(contado - p["estoque"], 3)
            if delta:
                _mover(db, p["id"], delta, "ajuste", p["custo"], "contagem", _texto(d.get("motivo")), u=u)
                registrar(db, u, "contagem de estoque", f"{p['nome']}: sistema {p['estoque']:g}, contado {contado:g}")
        elif tipo == "perda":
            perdido = _qtd(d.get("quantidade"))
            _mover(db, p["id"], -perdido, "perda", p["custo"], "baixa", _texto(d.get("motivo")), u=u)
            registrar(db, u, "baixa de estoque", f"{p['nome']}: {perdido:g} ({_texto(d.get('motivo')) or 'sem motivo'})")
        else:
            raise Erro("Tipo de ajuste inválido.")
    return obter_produto(db, p["id"])


def listar_movimentos(db, q=None, d=None):
    q = q or {}
    sql = ("SELECT m.*, p.nome AS produto, us.nome AS quem FROM movimentos m "
           "JOIN produtos p ON p.id = m.produto_id LEFT JOIN usuarios us ON us.id = m.usuario_id WHERE 1 = 1")
    args = []
    if q.get("produto_id"):
        sql += " AND m.produto_id = ?"
        args.append(int(q["produto_id"]))
    if q.get("tipo"):
        sql += " AND m.tipo = ?"
        args.append(q["tipo"])
    sql += " ORDER BY m.id DESC LIMIT ?"
    args.append(min(int(q.get("limite") or 200), 2000))
    return db.todos(sql, *args)


def listar_compras(db, q=None, d=None):
    compras = db.todos("SELECT * FROM compras ORDER BY data DESC, id DESC LIMIT 100")
    for c in compras:
        c["itens"] = db.todos("SELECT ci.*, p.nome AS produto FROM compra_itens ci "
                              "JOIN produtos p ON p.id = ci.produto_id WHERE ci.compra_id = ?", c["id"])
    return compras


# ---------------------------------------------------------------- clientes (apoio às vendas)

def saldo_fiado(db, cliente_id):
    devido = db.valor("SELECT COALESCE(SUM(p.valor), 0) FROM pagamentos p JOIN vendas v ON v.id = p.venda_id "
                      "WHERE p.cliente_id = ? AND p.forma = 'fiado' AND p.estornado = 0 AND v.status != 'cancelada'",
                      cliente_id)
    pago = db.valor("SELECT COALESCE(SUM(valor), 0) FROM recebimentos_fiado WHERE cliente_id = ? AND estornado = 0",
                    cliente_id)
    return devido - pago


def _cliente(db, d, criar=True):
    """Acha o cliente pelo id ou pelo nome; com criar=True, cadastra na hora quem ainda não existe."""
    if d.get("cliente_id"):
        c = db.um("SELECT * FROM clientes WHERE id = ?", int(d["cliente_id"]))
        if not c:
            raise Erro("Cliente não encontrado.", 404)
        return c
    nome = _texto(d.get("cliente"))
    if not nome:
        return None
    c = db.um("SELECT * FROM clientes WHERE norm(nome) = ? AND ativo = 1", normalizar(nome))
    if c or not criar:
        return c
    cid = db.exec("INSERT INTO clientes (nome, telefone, criado_em) VALUES (?, ?, ?)",
                  nome, _texto(d.get("telefone")), agora()).lastrowid
    return db.um("SELECT * FROM clientes WHERE id = ?", cid)


# ---------------------------------------------------------------- vendas e comandas

def _venda(db, vid):
    v = db.um("SELECT * FROM v_vendas WHERE id = ?", vid)
    if not v:
        raise Erro("Venda não encontrada.", 404)
    return v


def _aberta(db, vid):
    v = _venda(db, vid)
    if v["status"] != "aberta":
        raise Erro("Esta venda já foi encerrada.")
    return v


def obter_venda(db, vid, q=None, d=None):
    v = _venda(db, vid)
    v["itens"] = db.todos("SELECT i.*, p.vasilhame_id FROM v_itens i JOIN produtos p ON p.id = i.produto_id "
                          "WHERE i.venda_id = ? ORDER BY i.id", vid)
    v["pagamentos"] = db.todos("SELECT p.*, us.nome AS quem FROM pagamentos p "
                               "LEFT JOIN usuarios us ON us.id = p.usuario_id WHERE p.venda_id = ? ORDER BY p.id", vid)
    v["troco"] = sum(p["troco"] for p in v["pagamentos"] if not p["estornado"])
    v["atendente"] = db.valor("SELECT nome FROM usuarios WHERE id = ?", v["usuario_id"])
    v["canal"] = db.valor("SELECT nome FROM canais WHERE id = ?", v["canal_id"])
    v["bairro"] = db.valor("SELECT nome FROM bairros WHERE id = ?", v["bairro_id"])
    cli = db.um("SELECT id, nome, telefone FROM clientes WHERE id = ?", v["cliente_id"]) if v["cliente_id"] else None
    v["cliente"] = cli["nome"] if cli else None
    v["cliente_telefone"] = cli["telefone"] if cli else None
    # Retornáveis na conta: lembra o balconista de conferir os cascos.
    v["retornaveis"] = sum(i["quantidade"] * i["fator"] for i in v["itens"] if i["vasilhame_id"])
    v["cascos_anotados"] = db.valor("SELECT COALESCE(SUM(quantidade), 0) FROM vasilhame_movimentos "
                                    "WHERE venda_id = ? AND quantidade > 0", vid)
    return v


def listar_vendas(db, q=None, d=None):
    q = q or {}
    status = q.get("status", "aberta")
    if status == "aberta":
        return db.todos("SELECT v.*, c.nome AS cliente, cn.nome AS canal FROM v_vendas v "
                        "LEFT JOIN clientes c ON c.id = v.cliente_id LEFT JOIN canais cn ON cn.id = v.canal_id "
                        "WHERE v.status = 'aberta' ORDER BY v.aberta_em")
    de, ate = _periodo(q)
    return db.todos(
        "SELECT v.*, us.nome AS atendente, cn.nome AS canal, "
        "       (SELECT GROUP_CONCAT(DISTINCT forma) FROM pagamentos p "
        "        WHERE p.venda_id = v.id AND p.estornado = 0) AS formas "
        "FROM v_vendas v LEFT JOIN usuarios us ON us.id = v.usuario_id LEFT JOIN canais cn ON cn.id = v.canal_id "
        "WHERE v.status IN ('fechada', 'cancelada') "
        "AND date(COALESCE(v.fechada_em, v.aberta_em)) BETWEEN ? AND ? "
        "ORDER BY COALESCE(v.fechada_em, v.aberta_em) DESC LIMIT 2000", de, ate)


def _dados_entrega(db, d):
    bairro = db.um("SELECT * FROM bairros WHERE id = ?", int(d["bairro_id"])) if d.get("bairro_id") else None
    return _texto(d.get("endereco")), bairro


def criar_venda(db, q=None, d=None, u=None):
    d = d or {}
    tipo = d.get("tipo") or "comanda"
    if tipo not in TIPOS_VENDA:
        raise Erro("Tipo de venda inválido.")
    with db.transacao():
        cliente = _cliente(db, d)
        canal = db.um("SELECT * FROM canais WHERE id = ? AND ativo = 1", int(d["canal_id"])) if d.get("canal_id") else None
        nome = _texto(d.get("nome"))
        if tipo == "balcao":
            nome = nome or "Balcão"
        elif tipo == "entrega":
            nome = nome or (cliente["nome"] if cliente else None) or (canal["nome"] if canal else None)
            if not nome:
                raise Erro("Informe o cliente da entrega.")
        if not nome:
            raise Erro("Dê um nome para a comanda (mesa ou cliente).")
        if tipo == "comanda" and db.um("SELECT 1 FROM vendas WHERE status = 'aberta' AND tipo = 'comanda' "
                                       "AND norm(nome) = ?", normalizar(nome)):
            raise Erro(f"Já existe uma comanda aberta com o nome “{nome}”.")
        endereco, bairro, acrescimo, status_entrega = None, None, 0, None
        if tipo == "entrega":
            endereco, bairro = _dados_entrega(db, d)
            endereco = endereco or (cliente["endereco"] if cliente else None)
            if not bairro and cliente and cliente["bairro_id"]:
                bairro = db.um("SELECT * FROM bairros WHERE id = ?", cliente["bairro_id"])
            acrescimo = bairro["taxa"] if bairro else 0
            status_entrega = "pendente"
        vid = db.exec("INSERT INTO vendas (tipo, nome, aberta_em, usuario_id, cliente_id, canal_id, endereco, bairro_id, "
                      "acrescimo, entrega_status, observacao) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                      tipo, nome, agora(), _uid(u), cliente["id"] if cliente else None,
                      canal["id"] if canal else None, endereco, bairro["id"] if bairro else None,
                      acrescimo, status_entrega, _texto(d.get("observacao"))).lastrowid
    return obter_venda(db, vid)


def atualizar_venda(db, vid, q=None, d=None, u=None):
    d = d or {}
    with db.transacao():
        v = _aberta(db, vid)
        nome = _texto(d.get("nome")) if "nome" in d else v["nome"]
        if not nome:
            raise Erro("O nome não pode ficar vazio.")
        desconto = _centavos(d["desconto"], "o desconto", False) if "desconto" in d else v["desconto"]
        acrescimo = _centavos(d["acrescimo"], "o acréscimo", False) if "acrescimo" in d else v["acrescimo"]
        cliente_id, endereco, bairro_id = v["cliente_id"], v["endereco"], v["bairro_id"]
        if "cliente_id" in d or "cliente" in d:
            c = _cliente(db, d)
            cliente_id = c["id"] if c else None
        if "endereco" in d:
            endereco = _texto(d["endereco"])
        if "bairro_id" in d:
            bairro = db.um("SELECT * FROM bairros WHERE id = ?", int(d["bairro_id"] or 0))
            bairro_id = bairro["id"] if bairro else None
            if "acrescimo" not in d and v["tipo"] == "entrega":
                acrescimo = bairro["taxa"] if bairro else 0
        if v["subtotal"] - desconto + acrescimo < v["pago"]:
            raise Erro("Com esse desconto o total fica menor do que já foi pago. Desfaça um pagamento antes.")
        if desconto > v["subtotal"] + acrescimo:
            raise Erro("O desconto é maior que o total.")
        if desconto > v["desconto"] and not eh_dono(u):
            maximo = cfg_num(db, "desconto_max_funcionario")
            if desconto > int(v["subtotal"] * maximo / 100):
                raise Erro(f"Desconto acima do permitido ({maximo:g}%). Chame o dono para liberar.", 403)
        db.exec("UPDATE vendas SET nome = ?, desconto = ?, acrescimo = ?, observacao = ?, cliente_id = ?, endereco = ?, "
                "bairro_id = ? WHERE id = ?", nome, desconto, acrescimo, _texto(d.get("observacao", v["observacao"])),
                cliente_id, endereco, bairro_id, vid)
        if desconto != v["desconto"]:
            registrar(db, u, "desconto", f"{v['nome']}: {_brl(v['desconto'])} → {_brl(desconto)} "
                                         f"(subtotal {_brl(v['subtotal'])})", vid)
    return obter_venda(db, vid)


def _teto(valor, multiplo):
    multiplo = max(int(multiplo or 1), 1)
    return int(math.ceil(valor / multiplo - 1e-9) * multiplo)


def preco_no_canal(db, preco, canal):
    """Preço do aplicativo: o do balcão com o acréscimo do canal, arredondado para cima."""
    if not canal or not canal["ajuste"]:
        return preco
    return _teto(preco * (1 + canal["ajuste"] / 100), cfg_num(db, "arredondar", 10))


def adicionar_item(db, vid, q=None, d=None, u=None):
    d = d or {}
    quantidade = _qtd(d.get("quantidade") or 1)
    embalagem = d.get("embalagem") or "un"
    aviso = None
    with db.transacao():
        v = _aberta(db, vid)
        p = obter_produto(db, int(d.get("produto_id") or 0))
        if not p["ativo"]:
            raise Erro("Este produto está fora de linha.")
        canal = db.um("SELECT * FROM canais WHERE id = ?", v["canal_id"]) if v["canal_id"] else None
        if embalagem == "cx":
            if p["unidades_caixa"] <= 1:
                raise Erro("Este produto não é vendido em caixa fechada.")
            fator = p["unidades_caixa"]
            preco = preco_no_canal(db, p["preco_caixa"] or p["preco"] * fator, canal)
            descricao = f"{p['nome']} (fardo c/{fator})"
        else:
            embalagem, fator, descricao = "un", 1, p["nome"]
            preco = preco_no_canal(db, p["preco"], canal)
        if p["controla_estoque"] and p["estoque"] < quantidade * fator:
            if cfg(db, "bloquear_sem_estoque") == "1":
                raise Erro(f"Estoque insuficiente de {p['nome']}: o sistema tem {p['estoque']:g}.")
            aviso = (f"Estoque de {p['nome']} no sistema: {p['estoque']:g}. "
                     "Se tem na prateleira, faça a contagem depois.")
        custo = p["custo"] * fator
        igual = db.um("SELECT id, quantidade FROM venda_itens WHERE venda_id = ? AND produto_id = ? "
                      "AND embalagem = ? AND preco_unit = ?", vid, p["id"], embalagem, preco)
        if igual:
            db.exec("UPDATE venda_itens SET quantidade = ROUND(quantidade + ?, 3) WHERE id = ?",
                    quantidade, igual["id"])
        else:
            db.exec("INSERT INTO venda_itens (venda_id, produto_id, descricao, embalagem, fator, quantidade, "
                    "preco_unit, custo_unit, adicionado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    vid, p["id"], descricao, embalagem, fator, quantidade, preco, custo, agora())
        _mover(db, p["id"], -quantidade * fator, "venda", p["custo"], f"venda:{vid}", u=u)
    v = obter_venda(db, vid)
    v["aviso"] = aviso
    return v


def alterar_item(db, vid, iid, q=None, d=None, u=None):
    d = d or {}
    nova = _qtd(d.get("quantidade"), positivo=False)
    if nova == 0:
        return remover_item(db, vid, iid, u=u)
    with db.transacao():
        v = _aberta(db, vid)
        item = db.um("SELECT * FROM venda_itens WHERE id = ? AND venda_id = ?", iid, vid)
        if not item:
            raise Erro("Item não encontrado.", 404)
        delta = round(nova - item["quantidade"], 3)
        novo_total = v["total"] + int(round(delta * item["preco_unit"]))
        if novo_total < v["pago"]:
            raise Erro("O total ficaria menor do que já foi pago. Desfaça um pagamento antes.")
        db.exec("UPDATE venda_itens SET quantidade = ? WHERE id = ?", nova, iid)
        p_custo = item["custo_unit"] // max(item["fator"], 1)
        _mover(db, item["produto_id"], -delta * item["fator"], "venda" if delta > 0 else "estorno",
               p_custo, f"venda:{vid}", u=u)
        if delta < 0:
            registrar(db, u, "item reduzido", f"{v['nome']}: {item['descricao']} de {item['quantidade']:g} "
                                              f"para {nova:g}", vid)
    return obter_venda(db, vid)


def remover_item(db, vid, iid, q=None, d=None, u=None):
    with db.transacao():
        v = _aberta(db, vid)
        item = db.um("SELECT * FROM v_itens WHERE id = ? AND venda_id = ?", iid, vid)
        if not item:
            raise Erro("Item não encontrado.", 404)
        if v["total"] - item["total"] < v["pago"]:
            raise Erro("O total ficaria menor do que já foi pago. Desfaça um pagamento antes.")
        db.exec("DELETE FROM venda_itens WHERE id = ?", iid)
        _mover(db, item["produto_id"], item["quantidade"] * item["fator"], "estorno",
               item["custo_unit"] // max(item["fator"], 1), f"venda:{vid}", u=u)
        registrar(db, u, "item retirado", f"{v['nome']}: {item['quantidade']:g} x {item['descricao']} "
                                          f"({_brl(item['total'])})", vid)
    return obter_venda(db, vid)


def transferir_itens(db, vid, q=None, d=None, u=None):
    """Passa itens de uma comanda para outra (ou para uma nova). Não mexe no estoque."""
    d = d or {}
    pedidos = d.get("itens") or []
    if not pedidos:
        raise Erro("Escolha os itens para transferir.")
    with db.transacao():
        origem = _aberta(db, vid)
        if d.get("destino_id"):
            destino = _aberta(db, int(d["destino_id"]))
            if destino["id"] == vid:
                raise Erro("Escolha outra comanda.")
        else:
            destino = criar_venda(db, d={"tipo": "comanda", "nome": d.get("novo_nome")}, u=u)
        saiu = 0
        for ped in pedidos:
            item = db.um("SELECT * FROM venda_itens WHERE id = ? AND venda_id = ?", int(ped.get("id") or 0), vid)
            if not item:
                raise Erro("Item não encontrado.", 404)
            qtd = min(_qtd(ped.get("quantidade") or item["quantidade"]), item["quantidade"])
            saiu += int(round(qtd * item["preco_unit"]))
            if qtd >= item["quantidade"]:
                db.exec("DELETE FROM venda_itens WHERE id = ?", item["id"])
            else:
                db.exec("UPDATE venda_itens SET quantidade = ROUND(quantidade - ?, 3) WHERE id = ?", qtd, item["id"])
            igual = db.um("SELECT id FROM venda_itens WHERE venda_id = ? AND produto_id = ? AND embalagem = ? "
                          "AND preco_unit = ?", destino["id"], item["produto_id"], item["embalagem"], item["preco_unit"])
            if igual:
                db.exec("UPDATE venda_itens SET quantidade = ROUND(quantidade + ?, 3) WHERE id = ?", qtd, igual["id"])
            else:
                db.exec("INSERT INTO venda_itens (venda_id, produto_id, descricao, embalagem, fator, quantidade, "
                        "preco_unit, custo_unit, adicionado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        destino["id"], item["produto_id"], item["descricao"], item["embalagem"], item["fator"], qtd,
                        item["preco_unit"], item["custo_unit"], item["adicionado_em"])
        depois = _venda(db, vid)
        if depois["total"] < depois["pago"]:
            raise Erro("O que sobra na comanda fica menor do que já foi pago. Desfaça um pagamento antes.")
        registrar(db, u, "itens transferidos", f"{origem['nome']} → {destino['nome']}: {_brl(saiu)}", vid)
    return {"origem": obter_venda(db, vid), "destino": obter_venda(db, destino["id"])}


def pagar(db, vid, q=None, d=None, u=None):
    """Recebe parte ou todo o valor. Vários pagamentos = conta dividida. Fecha sozinha quando quita."""
    d = d or {}
    forma = d.get("forma")
    if forma not in FORMAS:
        raise Erro("Escolha a forma de pagamento.")
    valor = _centavos(d.get("valor"), "o valor")
    if valor == 0:
        raise Erro("O valor precisa ser maior que zero.")
    troco = _centavos(d.get("troco"), "o troco", obrigatorio=False) if forma == "dinheiro" else 0
    with db.transacao():
        v = _aberta(db, vid)
        if not db.valor("SELECT COUNT(*) FROM venda_itens WHERE venda_id = ?", vid):
            raise Erro("A comanda está vazia.")
        if valor > v["restante"]:
            raise Erro("O valor é maior do que falta pagar. Em dinheiro, informe o valor recebido para calcular o troco.")
        cliente, taxa = None, 0
        if forma == "fiado":
            cliente = _cliente(db, d) or (_cliente(db, {"cliente_id": v["cliente_id"]}) if v["cliente_id"] else None)
            if not cliente:
                raise Erro("No fiado, informe quem ficou devendo.")
            devendo = saldo_fiado(db, cliente["id"])
            if cliente["limite_fiado"] and devendo + valor > cliente["limite_fiado"] and not eh_dono(u):
                raise Erro(f"{cliente['nome']} já deve {_brl(devendo)} e o limite é {_brl(cliente['limite_fiado'])}. "
                           "Chame o dono para liberar.", 403)
        elif forma == "canal":
            canal = db.um("SELECT * FROM canais WHERE id = ?", v["canal_id"] or 0)
            if not canal:
                raise Erro("Esta venda não é de aplicativo.")
            taxa = int(round(valor * canal["comissao"] / 100))
        else:
            taxa = _taxa(db, forma, valor)
        caixa = caixa_aberto(db)
        if not caixa:
            raise Erro("Abra o caixa antes de receber.", 409)
        db.exec("INSERT INTO pagamentos (venda_id, caixa_id, data, forma, valor, troco, taxa, cliente, cliente_id, usuario_id) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                vid, caixa["id"], agora(), forma, valor, troco, taxa, cliente["nome"] if cliente else None,
                cliente["id"] if cliente else None, _uid(u))
        if cliente and not v["cliente_id"]:
            db.exec("UPDATE vendas SET cliente_id = ? WHERE id = ?", cliente["id"], vid)
        if valor == v["restante"]:
            _fechar(db, vid, caixa["id"])
    return obter_venda(db, vid)


def desfazer_pagamento(db, vid, pgid, q=None, d=None, u=None):
    """Pagamento lançado errado numa conta ainda aberta. Não apaga: fica riscado, com hora e autor."""
    with db.transacao():
        v = _aberta(db, vid)
        pg = db.um("SELECT * FROM pagamentos WHERE id = ? AND venda_id = ? AND estornado = 0", pgid, vid)
        if not pg:
            raise Erro("Pagamento não encontrado.", 404)
        db.exec("UPDATE pagamentos SET estornado = 1, estornado_em = ?, estornado_por = ? WHERE id = ?",
                agora(), _uid(u), pgid)
        registrar(db, u, "pagamento desfeito", f"{v['nome']}: {FORMAS[pg['forma']]} {_brl(pg['valor'])}", vid)
    return obter_venda(db, vid)


def _fechar(db, vid, caixa_id):
    db.exec("UPDATE vendas SET status = 'fechada', fechada_em = ?, caixa_id = ? WHERE id = ?",
            agora(), caixa_id, vid)


def fechar_venda(db, vid, q=None, d=None, u=None):
    """Fecha uma venda já quitada (ou de total zero, como cortesia)."""
    with db.transacao():
        v = _aberta(db, vid)
        if not db.valor("SELECT COUNT(*) FROM venda_itens WHERE venda_id = ?", vid):
            raise Erro("A comanda está vazia. Para descartar, use Cancelar.")
        if v["restante"] > 0:
            raise Erro("Ainda falta receber " + _brl(v["restante"]) + ".")
        caixa = caixa_aberto(db)
        if not caixa:
            raise Erro("Abra o caixa antes de fechar a venda.", 409)
        if v["total"] == 0:
            so_dono(u, "fechar uma venda de valor zero (cortesia)")
            registrar(db, u, "cortesia", f"{v['nome']}: venda fechada com total zero", vid)
        _fechar(db, vid, caixa["id"])
    return obter_venda(db, vid)


def cancelar_venda(db, vid, q=None, d=None, u=None):
    """Itens voltam ao estoque. Dinheiro já recebido: sai do caixa aberto ou vira devolução no caixa de hoje."""
    d = d or {}
    with db.transacao():
        v = _venda(db, vid)
        if v["status"] == "cancelada":
            raise Erro("Esta venda já está cancelada.")
        if v["status"] == "fechada" or v["pago"]:
            so_dono(u, "cancelar uma venda que já teve pagamento")
        motivo = _texto(d.get("motivo"))
        if v["status"] == "fechada" and not motivo:
            raise Erro("Informe o motivo do cancelamento.")
        for item in db.todos("SELECT * FROM venda_itens WHERE venda_id = ?", vid):
            _mover(db, item["produto_id"], item["quantidade"] * item["fator"], "estorno",
                   item["custo_unit"] // max(item["fator"], 1), f"venda:{vid}", "venda cancelada", u=u)
        devolvido = 0
        for pg in db.todos("SELECT p.*, c.fechado_em FROM pagamentos p LEFT JOIN caixas c ON c.id = p.caixa_id "
                           "WHERE p.venda_id = ? AND p.estornado = 0", vid):
            if pg["forma"] in ("fiado", "canal") or not pg["fechado_em"]:
                db.exec("UPDATE pagamentos SET estornado = 1, estornado_em = ?, estornado_por = ? WHERE id = ?",
                        agora(), _uid(u), pg["id"])
                continue
            # O caixa em que entrou já foi fechado e conferido: não se mexe nele. A devolução sai do caixa de hoje.
            caixa = caixa_aberto(db)
            if not caixa:
                raise Erro("Abra o caixa antes de cancelar: a devolução do dinheiro sai do caixa de hoje.", 409)
            db.exec("INSERT INTO caixa_movimentos (caixa_id, data, tipo, valor, motivo, usuario_id, forma) "
                    "VALUES (?, ?, 'devolucao', ?, ?, ?, ?)", caixa["id"], agora(), pg["valor"],
                    f"Venda nº {vid} cancelada ({v['nome']})", _uid(u), pg["forma"])
            db.exec("UPDATE pagamentos SET devolvido = 1, estornado_em = ?, estornado_por = ? WHERE id = ?",
                    agora(), _uid(u), pg["id"])
            devolvido += pg["valor"]
        db.exec("DELETE FROM vasilhame_movimentos WHERE venda_id = ?", vid)
        obs = " | ".join(x for x in [v["observacao"], "Cancelada: " + motivo if motivo else "Cancelada"] if x)
        db.exec("UPDATE vendas SET status = 'cancelada', fechada_em = COALESCE(fechada_em, ?), observacao = ?, "
                "cancelada_em = ?, cancelada_por = ? WHERE id = ?", agora(), obs, agora(), _uid(u), vid)
        registrar(db, u, "venda cancelada", f"{v['nome']}: {_brl(v['total'])}"
                  + (f", devolvido {_brl(devolvido)} do caixa de hoje" if devolvido else "")
                  + (f". Motivo: {motivo}" if motivo else ""), vid)
    return obter_venda(db, vid)


# ---------------------------------------------------------------- caixa

def caixa_aberto(db):
    return db.um("SELECT * FROM caixas WHERE fechado_em IS NULL ORDER BY id DESC LIMIT 1")


def resumo_caixa(db, cid):
    c = db.um("SELECT c.*, a.nome AS aberto_por_nome, f.nome AS fechado_por_nome FROM caixas c "
              "LEFT JOIN usuarios a ON a.id = c.aberto_por LEFT JOIN usuarios f ON f.id = c.fechado_por "
              "WHERE c.id = ?", cid)
    if not c:
        raise Erro("Caixa não encontrado.", 404)
    formas = {f: {"valor": 0, "troco": 0, "quantidade": 0} for f in FORMAS}
    for r in db.todos("SELECT forma, SUM(valor) AS valor, SUM(troco) AS troco, COUNT(*) AS quantidade "
                      "FROM pagamentos WHERE caixa_id = ? AND estornado = 0 GROUP BY forma", cid):
        formas[r["forma"]] = {"valor": r["valor"], "troco": r["troco"], "quantidade": r["quantidade"]}
    fiado_recebido = {f: 0 for f in FORMAS_CAIXA}
    for r in db.todos("SELECT forma, SUM(valor) AS valor FROM recebimentos_fiado WHERE caixa_id = ? AND estornado = 0 "
                      "GROUP BY forma", cid):
        fiado_recebido[r["forma"]] = r["valor"]
    mov = {r["tipo"]: r["valor"] for r in db.todos(
        "SELECT tipo, SUM(valor) AS valor FROM caixa_movimentos WHERE caixa_id = ? AND tipo != 'devolucao' "
        "GROUP BY tipo", cid)}
    devolucoes = {r["forma"]: r["valor"] for r in db.todos(
        "SELECT COALESCE(forma, 'dinheiro') AS forma, SUM(valor) AS valor FROM caixa_movimentos "
        "WHERE caixa_id = ? AND tipo = 'devolucao' GROUP BY 1", cid)}
    despesas = db.valor("SELECT COALESCE(SUM(valor), 0) FROM despesas WHERE caixa_id = ?", cid)
    esperado = (c["valor_abertura"] + formas["dinheiro"]["valor"] + fiado_recebido["dinheiro"]
                + mov.get("reforco", 0) - mov.get("sangria", 0) - despesas - devolucoes.get("dinheiro", 0))
    c.update({
        "formas": formas,
        "fiado_recebido": fiado_recebido,
        "fiado_recebido_total": sum(fiado_recebido.values()),
        "reforcos": mov.get("reforco", 0),
        "sangrias": mov.get("sangria", 0),
        "devolucoes": devolucoes,
        "devolucoes_total": sum(devolucoes.values()),
        "despesas": despesas,
        "esperado_dinheiro": esperado,
        # Recebido de verdade: fiado e aplicativo ainda não são dinheiro na mão.
        "total_recebido": sum(formas[f]["valor"] for f in FORMAS_CAIXA) + sum(fiado_recebido.values()),
        "vendas": db.valor("SELECT COUNT(*) FROM vendas WHERE caixa_id = ? AND status = 'fechada'", cid),
        "desfeitos": db.valor("SELECT COUNT(*) FROM pagamentos WHERE caixa_id = ? AND estornado = 1", cid),
        "diferenca": None if c["valor_contado"] is None else c["valor_contado"] - esperado,
        "movimentos": db.todos("SELECT m.*, us.nome AS quem FROM caixa_movimentos m "
                               "LEFT JOIN usuarios us ON us.id = m.usuario_id WHERE m.caixa_id = ? ORDER BY m.id", cid),
    })
    return c


def _cego(db, u):
    return not eh_dono(u) and cfg(db, "fechamento_cego") == "1"


def obter_caixa(db, q=None, d=None, u=None):
    c = caixa_aberto(db)
    resumo = resumo_caixa(db, c["id"]) if c else None
    if resumo and _cego(db, u):
        # Fechamento cego: o funcionário conta a gaveta sem saber quanto o sistema espera.
        resumo = {k: resumo[k] for k in ("id", "aberto_em", "aberto_por_nome", "vendas", "movimentos")}
        resumo["cego"] = True
    return {"caixa": resumo,
            "comandas_abertas": db.valor("SELECT COUNT(*) FROM vendas WHERE status = 'aberta'")}


def abrir_caixa(db, q=None, d=None, u=None):
    d = d or {}
    with db.transacao():
        if caixa_aberto(db):
            raise Erro("Já existe um caixa aberto.")
        db.exec("INSERT INTO caixas (aberto_em, valor_abertura, aberto_por) VALUES (?, ?, ?)",
                agora(), _centavos(d.get("valor_abertura"), "o troco inicial", obrigatorio=False), _uid(u))
    return obter_caixa(db, u=u)


def movimento_caixa(db, q=None, d=None, u=None):
    d = d or {}
    tipo = d.get("tipo")
    if tipo not in ("sangria", "reforco"):
        raise Erro("Tipo inválido.")
    valor = _centavos(d.get("valor"), "o valor")
    if not valor:
        raise Erro("O valor precisa ser maior que zero.")
    motivo = _texto(d.get("motivo"))
    if tipo == "sangria" and not motivo:
        raise Erro("Diga para onde foi o dinheiro retirado (ex.: depósito, cofre, pagamento).")
    with db.transacao():
        c = caixa_aberto(db)
        if not c:
            raise Erro("Não há caixa aberto.", 409)
        db.exec("INSERT INTO caixa_movimentos (caixa_id, data, tipo, valor, motivo, usuario_id) VALUES (?, ?, ?, ?, ?, ?)",
                c["id"], agora(), tipo, valor, motivo, _uid(u))
        registrar(db, u, "retirada do caixa" if tipo == "sangria" else "reforço do caixa",
                  f"{_brl(valor)}" + (f" - {motivo}" if motivo else ""))
    return obter_caixa(db, u=u)


def fechar_caixa(db, q=None, d=None, u=None):
    d = d or {}
    contado = _centavos(d.get("valor_contado"), "o dinheiro contado na gaveta")
    with db.transacao():
        c = caixa_aberto(db)
        if not c:
            raise Erro("Não há caixa aberto.", 409)
        db.exec("UPDATE caixas SET fechado_em = ?, valor_contado = ?, observacao = ?, fechado_por = ? WHERE id = ?",
                agora(), contado, _texto(d.get("observacao")), _uid(u), c["id"])
        r = resumo_caixa(db, c["id"])
        registrar(db, u, "caixa fechado", f"esperado {_brl(r['esperado_dinheiro'])}, contado {_brl(contado)}, "
                                          f"diferença {_brl(abs(r['diferenca']))}"
                                          + (" (sobra)" if r["diferenca"] > 0 else " (falta)" if r["diferenca"] < 0 else ""))
    return r


def listar_caixas(db, q=None, d=None):
    return [resumo_caixa(db, r["id"]) for r in db.todos("SELECT id FROM caixas ORDER BY id DESC LIMIT 60")]


def obter_resumo_caixa(db, cid, q=None, d=None):
    return resumo_caixa(db, cid)


# ---------------------------------------------------------------- despesas e custos fixos

CATEGORIAS_DESPESA = ["Aluguel", "Energia", "Água", "Internet e telefone", "Funcionários", "Pró-labore",
                      "Gelo", "Frete", "Embalagens", "Manutenção", "Impostos", "Contador", "Outros"]


def listar_despesas(db, q=None, d=None):
    de, ate = _periodo(q or {})
    return db.todos("SELECT d.*, us.nome AS quem FROM despesas d LEFT JOIN usuarios us ON us.id = d.usuario_id "
                    "WHERE d.data BETWEEN ? AND ? ORDER BY d.data DESC, d.id DESC", de, ate)


def criar_despesa(db, q=None, d=None, u=None):
    d = d or {}
    categoria = _texto(d.get("categoria"))
    if not categoria:
        raise Erro("Escolha a categoria da despesa.")
    valor = _centavos(d.get("valor"), "o valor")
    if not valor:
        raise Erro("O valor precisa ser maior que zero.")
    if not eh_dono(u) and not d.get("saiu_do_caixa"):
        raise Erro("O funcionário só lança despesa paga com dinheiro da gaveta.", 403)
    with db.transacao():
        caixa_id = None
        if d.get("saiu_do_caixa"):
            c = caixa_aberto(db)
            if not c:
                raise Erro("Não há caixa aberto para tirar o dinheiro.", 409)
            caixa_id = c["id"]
        did = db.exec("INSERT INTO despesas (data, categoria, descricao, valor, caixa_id, criado_em, usuario_id) "
                      "VALUES (?, ?, ?, ?, ?, ?, ?)", _data(d.get("data")), categoria,
                      _texto(d.get("descricao")), valor, caixa_id, agora(), _uid(u)).lastrowid
        if caixa_id:
            registrar(db, u, "despesa paga da gaveta", f"{categoria}: {_brl(valor)}")
    return db.um("SELECT * FROM despesas WHERE id = ?", did)


def remover_despesa(db, did, q=None, d=None, u=None):
    with db.transacao():
        desp = db.um("SELECT * FROM despesas WHERE id = ?", did)
        if not desp:
            raise Erro("Despesa não encontrada.", 404)
        if desp["caixa_id"] and db.valor("SELECT fechado_em FROM caixas WHERE id = ?", desp["caixa_id"]):
            raise Erro("Esta despesa saiu de um caixa já fechado e não pode ser apagada.")
        db.exec("UPDATE contas_pagar SET paga_em = NULL, despesa_id = NULL WHERE despesa_id = ?", did)
        db.exec("DELETE FROM despesas WHERE id = ?", did)
        registrar(db, u, "despesa apagada", f"{desp['categoria']}: {_brl(desp['valor'])} de {desp['data']}")
    return {"ok": True}


def _primeiro_do_mes():
    return datetime.date.today().replace(day=1).isoformat()


def listar_custos_fixos(db, q=None, d=None):
    """Custos fixos que valem hoje."""
    return db.todos("SELECT * FROM custos_fixos WHERE ativo = 1 AND (desde IS NULL OR desde <= ?) "
                    "AND (ate IS NULL OR ate >= ?) ORDER BY descricao", hoje(), hoje())


def salvar_custo_fixo(db, cfid=None, q=None, d=None, u=None):
    """Mudar o valor cria uma nova vigência: o lucro dos meses anteriores continua com o valor antigo."""
    d = d or {}
    descricao = _texto(d.get("descricao"))
    if not descricao:
        raise Erro("Informe a descrição do custo fixo.")
    valor = _centavos(d.get("valor"), "o valor mensal")
    desde = _data(d.get("desde")) if d.get("desde") else _primeiro_do_mes()
    with db.transacao():
        if cfid:
            atual = db.um("SELECT * FROM custos_fixos WHERE id = ?", cfid)
            if not atual:
                raise Erro("Custo fixo não encontrado.", 404)
            if atual["valor"] == valor or (atual["desde"] and atual["desde"] >= desde):
                db.exec("UPDATE custos_fixos SET descricao = ?, valor = ? WHERE id = ?", descricao, valor, cfid)
            else:
                vespera = (datetime.date.fromisoformat(desde) - datetime.timedelta(days=1)).isoformat()
                db.exec("UPDATE custos_fixos SET ate = ? WHERE id = ?", vespera, cfid)
                cfid = db.exec("INSERT INTO custos_fixos (descricao, valor, desde) VALUES (?, ?, ?)",
                               descricao, valor, desde).lastrowid
                registrar(db, u, "custo fixo alterado", f"{descricao}: {_brl(atual['valor'])} → {_brl(valor)} "
                                                        f"a partir de {desde}")
        else:
            cfid = db.exec("INSERT INTO custos_fixos (descricao, valor, desde) VALUES (?, ?, ?)",
                           descricao, valor, desde).lastrowid
    return db.um("SELECT * FROM custos_fixos WHERE id = ?", cfid)


def remover_custo_fixo(db, cfid, q=None, d=None, u=None):
    """Deixa de valer a partir de hoje; o que já passou continua contado."""
    with db.transacao():
        atual = db.um("SELECT * FROM custos_fixos WHERE id = ?", cfid)
        if not atual:
            raise Erro("Custo fixo não encontrado.", 404)
        ontem = (datetime.date.today() - datetime.timedelta(days=1)).isoformat()
        if atual["desde"] and atual["desde"] > ontem:
            db.exec("UPDATE custos_fixos SET ativo = 0 WHERE id = ?", cfid)
        else:
            db.exec("UPDATE custos_fixos SET ate = ? WHERE id = ?", ontem, cfid)
        registrar(db, u, "custo fixo encerrado", f"{atual['descricao']}: {_brl(atual['valor'])}")
    return {"ok": True}


def custos_fixos_no_dia(fixos, dia):
    """Soma mensal dos custos fixos que valiam naquele dia (dia em texto AAAA-MM-DD)."""
    return sum(f["valor"] for f in fixos
               if (not f["desde"] or f["desde"] <= dia) and (not f["ate"] or f["ate"] >= dia))


# ---------------------------------------------------------------- lucro

def relatorio(db, q=None, d=None):
    de, ate = _periodo(q or {})
    filtro = "status = 'fechada' AND date(fechada_em) BETWEEN ? AND ?"
    filtro_v = filtro.replace("status", "v.status").replace("fechada_em", "v.fechada_em")
    vendas = db.um(f"SELECT COUNT(*) AS quantidade, COALESCE(SUM(subtotal), 0) AS bruto, "
                   f"COALESCE(SUM(desconto), 0) AS descontos, COALESCE(SUM(acrescimo), 0) AS acrescimos, "
                   f"COALESCE(SUM(total), 0) AS receita, COALESCE(SUM(custo), 0) AS cmv "
                   f"FROM v_vendas WHERE {filtro}", de, ate)
    taxas = db.valor(f"SELECT COALESCE(SUM(p.taxa), 0) FROM pagamentos p JOIN vendas v ON v.id = p.venda_id "
                     f"WHERE p.estornado = 0 AND {filtro_v}", de, ate)
    taxas += db.valor("SELECT COALESCE(SUM(taxa), 0) FROM recebimentos_fiado WHERE estornado = 0 "
                      "AND date(data) BETWEEN ? AND ?", de, ate)
    despesas = db.valor("SELECT COALESCE(SUM(valor), 0) FROM despesas WHERE data BETWEEN ? AND ?", de, ate)
    # Perda = quebra, vencido, consumo e falta na contagem. Sobra de contagem aparece separada.
    perdas = int(round(db.valor(
        "SELECT COALESCE(SUM(-quantidade * custo_unit), 0) FROM movimentos "
        "WHERE (tipo = 'perda' OR (tipo = 'ajuste' AND quantidade < 0)) AND date(data) BETWEEN ? AND ?", de, ate)))
    sobras = int(round(db.valor(
        "SELECT COALESCE(SUM(quantidade * custo_unit), 0) FROM movimentos "
        "WHERE tipo = 'ajuste' AND quantidade > 0 AND date(data) BETWEEN ? AND ?", de, ate)))
    lista_fixos = db.todos("SELECT * FROM custos_fixos WHERE ativo = 1")
    fixos_mes = custos_fixos_no_dia(lista_fixos, min(ate, hoje()))

    dias = {}
    d0, d1 = datetime.date.fromisoformat(de), datetime.date.fromisoformat(ate)
    dia = d0
    while dia <= d1:
        iso = dia.isoformat()
        fixo_dia = custos_fixos_no_dia(lista_fixos, iso) / calendar.monthrange(dia.year, dia.month)[1]
        dias[iso] = {"data": iso, "vendas": 0, "receita": 0, "cmv": 0, "taxas": 0,
                     "despesas": 0, "perdas": 0, "fixos": fixo_dia}
        dia += datetime.timedelta(days=1)
    for r in db.todos(f"SELECT date(fechada_em) AS dia, COUNT(*) AS n, SUM(total) AS receita, SUM(custo) AS cmv "
                      f"FROM v_vendas WHERE {filtro} GROUP BY dia", de, ate):
        dias[r["dia"]].update(vendas=r["n"], receita=r["receita"], cmv=r["cmv"])
    for r in db.todos(f"SELECT date(v.fechada_em) AS dia, SUM(p.taxa) AS taxas FROM pagamentos p "
                      f"JOIN vendas v ON v.id = p.venda_id WHERE p.estornado = 0 AND {filtro_v} GROUP BY dia", de, ate):
        dias[r["dia"]]["taxas"] = r["taxas"]
    for r in db.todos("SELECT date(data) AS dia, SUM(taxa) AS taxas FROM recebimentos_fiado WHERE estornado = 0 "
                      "AND date(data) BETWEEN ? AND ? GROUP BY dia", de, ate):
        dias[r["dia"]]["taxas"] += r["taxas"]
    for r in db.todos("SELECT data AS dia, SUM(valor) AS v FROM despesas WHERE data BETWEEN ? AND ? GROUP BY data",
                      de, ate):
        dias[r["dia"]]["despesas"] = r["v"]
    for r in db.todos("SELECT date(data) AS dia, SUM(-quantidade * custo_unit) AS v FROM movimentos "
                      "WHERE tipo IN ('perda', 'ajuste') AND date(data) BETWEEN ? AND ? GROUP BY dia", de, ate):
        dias[r["dia"]]["perdas"] = int(round(r["v"]))
    fixos, exato = 0, 0.0
    for x in dias.values():
        # Arredonda pelo acumulado: o mês inteiro soma exatamente o valor mensal.
        exato += x["fixos"]
        x["fixos"] = int(round(exato)) - fixos
        fixos += x["fixos"]
        x["lucro"] = x["receita"] - x["cmv"] - x["taxas"] - x["despesas"] - x["perdas"] - x["fixos"]

    produtos = db.todos(
        f"SELECT i.produto_id, p.nome, SUM(i.quantidade * i.fator) AS unidades, SUM(i.total) AS receita, "
        f"SUM(i.custo_total) AS custo, SUM(i.total) - SUM(i.custo_total) AS lucro "
        f"FROM v_itens i JOIN vendas v ON v.id = i.venda_id JOIN produtos p ON p.id = i.produto_id "
        f"WHERE {filtro_v} GROUP BY i.produto_id ORDER BY lucro DESC", de, ate)
    formas = db.todos(
        f"SELECT p.forma, COUNT(*) AS quantidade, SUM(p.valor) AS valor, SUM(p.taxa) AS taxa "
        f"FROM pagamentos p JOIN vendas v ON v.id = p.venda_id "
        f"WHERE p.estornado = 0 AND {filtro_v} GROUP BY p.forma ORDER BY valor DESC", de, ate)
    categorias = db.todos("SELECT categoria, SUM(valor) AS valor FROM despesas WHERE data BETWEEN ? AND ? "
                          "GROUP BY categoria ORDER BY valor DESC", de, ate)
    vendedores = db.todos(
        f"SELECT COALESCE(us.nome, 'Sem usuário') AS nome, COUNT(*) AS vendas, SUM(v.total) AS receita, "
        f"SUM(v.total) - SUM(v.custo) AS lucro, SUM(v.desconto) AS descontos "
        f"FROM v_vendas v LEFT JOIN usuarios us ON us.id = v.usuario_id WHERE {filtro_v} "
        f"GROUP BY v.usuario_id ORDER BY receita DESC", de, ate)
    canais = db.todos(
        f"SELECT CASE WHEN v.canal_id IS NOT NULL THEN cn.nome WHEN v.tipo = 'entrega' THEN 'Entrega própria' "
        f"            WHEN v.tipo = 'comanda' THEN 'Comanda (mesa)' ELSE 'Balcão' END AS nome, "
        f"COUNT(*) AS vendas, SUM(v.total) AS receita, SUM(v.total) - SUM(v.custo) AS lucro, "
        f"COALESCE(SUM((SELECT SUM(p.taxa) FROM pagamentos p WHERE p.venda_id = v.id AND p.estornado = 0)), 0) AS taxas "
        f"FROM v_vendas v LEFT JOIN canais cn ON cn.id = v.canal_id WHERE {filtro_v} GROUP BY 1 ORDER BY receita DESC",
        de, ate)
    canceladas = db.todos(
        "SELECT v.id, v.nome, v.total, v.cancelada_em, v.observacao, us.nome AS quem FROM v_vendas v "
        "LEFT JOIN usuarios us ON us.id = v.cancelada_por WHERE v.status = 'cancelada' AND v.qtd_itens > 0 "
        "AND date(COALESCE(v.cancelada_em, v.fechada_em)) BETWEEN ? AND ? ORDER BY v.id DESC", de, ate)
    fiado_vendido = db.valor(f"SELECT COALESCE(SUM(p.valor), 0) FROM pagamentos p JOIN vendas v ON v.id = p.venda_id "
                             f"WHERE p.forma = 'fiado' AND p.estornado = 0 AND {filtro_v}", de, ate)
    fiado_recebido = db.valor("SELECT COALESCE(SUM(valor), 0) FROM recebimentos_fiado WHERE estornado = 0 "
                              "AND date(data) BETWEEN ? AND ?", de, ate)

    lucro_bruto = vendas["receita"] - vendas["cmv"] - taxas
    perda_liquida = perdas - sobras
    lucro = lucro_bruto - despesas - fixos - perda_liquida
    return {
        "de": de, "ate": ate,
        "vendas": vendas["quantidade"],
        "bruto": vendas["bruto"], "descontos": vendas["descontos"], "acrescimos": vendas["acrescimos"],
        "receita": vendas["receita"], "cmv": vendas["cmv"], "taxas": taxas,
        "lucro_bruto": lucro_bruto,
        "despesas": despesas, "custos_fixos": fixos, "custos_fixos_mes": fixos_mes,
        "perdas": perda_liquida, "perdas_brutas": perdas, "sobras": sobras,
        "lucro": lucro,
        "ticket_medio": vendas["receita"] // vendas["quantidade"] if vendas["quantidade"] else 0,
        "por_dia": list(dias.values()),
        "por_produto": produtos,
        "por_forma": formas,
        "por_vendedor": vendedores,
        "por_canal": canais,
        "canceladas": canceladas,
        "despesas_por_categoria": categorias,
        "fiado_vendido": fiado_vendido, "fiado_recebido": fiado_recebido,
        "fiado_a_receber": total_fiado(db),
    }


def total_fiado(db):
    devido = db.valor("SELECT COALESCE(SUM(p.valor), 0) FROM pagamentos p JOIN vendas v ON v.id = p.venda_id "
                      "WHERE p.forma = 'fiado' AND p.estornado = 0 AND v.status != 'cancelada'")
    pago = db.valor("SELECT COALESCE(SUM(valor), 0) FROM recebimentos_fiado WHERE estornado = 0")
    return devido - pago


def painel(db, q=None, d=None, u=None):
    """Números da tela inicial."""
    hj = hoje()
    vendido = db.um("SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS total FROM v_vendas "
                    "WHERE status = 'fechada' AND date(fechada_em) = ?", hj)
    abaixo = db.todos("SELECT id, nome, estoque, estoque_minimo FROM produtos WHERE ativo = 1 AND controla_estoque = 1 "
                      "AND estoque <= estoque_minimo ORDER BY estoque - estoque_minimo, nome LIMIT 50")
    r = {"hoje": hj, "vendas_hoje": vendido["n"], "vendido_hoje": vendido["total"], "abaixo_minimo": abaixo,
         "categorias_despesa": CATEGORIAS_DESPESA, "formas": FORMAS,
         "entregas_pendentes": db.valor("SELECT COUNT(*) FROM vendas WHERE tipo = 'entrega' AND status != 'cancelada' "
                                        "AND entrega_status IN ('pendente', 'saiu')"),
         "canais": db.todos("SELECT id, nome, ajuste, comissao FROM canais WHERE ativo = 1 ORDER BY nome")}
    if eh_dono(u):
        limite = (datetime.date.today() + datetime.timedelta(days=3)).isoformat()
        r["contas_vencendo"] = db.todos("SELECT id, descricao, vencimento, valor FROM contas_pagar "
                                        "WHERE paga_em IS NULL AND vencimento <= ? ORDER BY vencimento", limite)
        r["fiado_a_receber"] = total_fiado(db)
    return r
